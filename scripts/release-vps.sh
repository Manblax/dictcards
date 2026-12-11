#!/bin/bash
# Installed by the operator as /usr/local/sbin/dictcards-release. The SSH
# account may run this fixed command with no arguments, never a remote script.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd /opt/dictcards
exec 9>/run/dictcards-release.lock
flock -n 9 || { echo "Another release is running." >&2; exit 1; }

# Each value is one line on stdin. The registry token is valid only for this job.
read_value() { IFS= read -r -t 20 "$1"; }
read_value sha
[[ $sha =~ ^[0-9a-f]{40}$ ]]
services=(backend dictionary-service frontend)
digests=()
for _ in "${services[@]}"; do
  read_value digest
  [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
  digests+=("$digest")
done
read_value actor
[[ $actor =~ ^[a-zA-Z0-9_-]+(\[bot\])?$ ]]
read_value token
[[ -n $token ]]
exec </dev/null

compose=(docker compose --env-file .env.vps -f docker-compose.vps.yml)
dc() { IMAGE_TAG="$tag" "${compose[@]}" "$@"; }
previous=$(sed -n 's/^IMAGE_TAG=//p' .env.vps)
[[ $previous =~ ^(vps-[0-9a-f]{7,40}|ghcr-[0-9a-f]{40})$ ]]
tag=$previous
target=ghcr-$sha
grep -qx 'PUBLIC_HOST=dictcards.com' .env.vps
dc config --quiet
for service in "${services[@]}"; do
  running=$(docker inspect "$(dc ps -q "$service")" --format '{{.Config.Image}}')
  [[ $running == "dictcards-$service:$previous" ]] || {
    echo "$service and the configured release differ. Check the VPS before deploying." >&2
    exit 1
  }
done

check_head() {
  local head
  head=$(curl -fsS --max-time 15 --retry 2 -H 'Cache-Control: no-cache' \
    https://api.github.com/repos/Manblax/dictcards/git/ref/heads/main | jq -er '.object.sha')
  [[ $head == "$sha" ]] || { echo "Release superseded by a newer main." >&2; exit 1; }
}

check_site() {
  local url=https://dictcards.com
  local probe=(curl --silent --show-error --max-time 8 --resolve dictcards.com:443:127.0.0.1
    --output /dev/null --write-out '%{http_code}')
  dc exec -T nginx nginx -t || return 1
  dc exec -T nginx nginx -s reload || return 1
  for _ in {1..12}; do
    if [[ $("${probe[@]}" "$url/login") == 200 && $("${probe[@]}" "$url/dictcards") == 401 ]]; then
      echo "HTTPS and API checks passed for $tag."
      return 0
    fi
    sleep 2
  done
  echo "HTTPS or API check failed for $tag." >&2
  return 1
}

start_application() {
  # Postgres, Nginx and the migration job are managed separately.
  dc up -d --no-deps --no-build --pull never --wait --wait-timeout 240 "${services[@]}" || return 1
  check_site
}

check_head
if [[ $previous == "$target" ]]; then
  check_site
  exit 0
fi
auth=$(mktemp -d /run/dictcards-registry.XXXXXXXX)
switching=0
finish() {
  local status=$?
  trap - EXIT INT TERM HUP
  rm -f "$auth/config.json" || true
  rmdir "$auth" || true
  if (( switching )); then
    echo "Restoring application images $previous. Database changes are retained." >&2
    tag=$previous
    if ! start_application; then
      echo "Rollback failed. Operator intervention required." >&2
    fi
    exit 1
  fi
  exit "$status"
}
trap finish EXIT
trap 'exit 1' INT TERM HUP

backups=/var/backups/dictcards/automatic
install -d -m 700 "$backups"
release=$(mktemp -d "$backups/$(date -u +%Y%m%dT%H%M%SZ)-${sha:0:12}.XXXXXXXX")
echo "Backing up PostgreSQL in $release"
dc exec -T postgres pg_dump -Fc -U dictcards -d dictcards --lock-wait-timeout=15s > "$release/partial"
# Read the entire archive including table data. Do not write to the live DB.
dc exec -T postgres pg_restore --exit-on-error --file=/dev/null < "$release/partial"
mv "$release/partial" "$release/dictcards.dump"
(cd "$release" && sha256sum dictcards.dump > dictcards.dump.sha256 && sha256sum -c dictcards.dump.sha256)
printf '%s\n' "$previous" > "$release/previous-tag"

printf '%s\n' "$token" | docker --config "$auth" login ghcr.io -u "$actor" --password-stdin
unset token
for index in "${!services[@]}"; do
  service=${services[$index]}
  ref="ghcr.io/manblax/dictcards-$service@${digests[$index]}"
  echo "Pulling $ref"
  docker --config "$auth" pull --quiet "$ref"
  revision=$(docker image inspect "$ref" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
  [[ $revision == "$sha" ]] || { echo "Incorrect commit for $service." >&2; exit 1; }
  if [[ $service == frontend ]]; then
    docker image inspect "$ref" --format '{{range .Config.Env}}{{println .}}{{end}}' |
      grep -Fx 'NEXT_PUBLIC_API_URL=https://dictcards.com' >/dev/null
  fi
  docker tag "$ref" "dictcards-$service:$target"
done
rm -f "$auth/config.json"
check_head
tag=$target
dc config --quiet
echo "Applying database migrations before switching the application."
dc run --no-deps --rm --pull never -T backend-migrate > "$release/migration.log" 2>&1 || {
  echo "Migration failed. Check $release/migration.log on the VPS." >&2
  exit 1
}
switching=1
start_application
grep -Fxq "IMAGE_TAG=$previous" .env.vps
sed -i "s/^IMAGE_TAG=$previous$/IMAGE_TAG=$target/" .env.vps
switching=0
echo "Deployed $target. Previous release: $previous."

# Only retire images tagged by this script. Keep the last working release.
for service in "${services[@]}"; do
  while read -r old; do
    if [[ $old =~ ^ghcr-[0-9a-f]{40}$ && $old != "$target" && $old != "$previous" ]]; then
      docker image rm "dictcards-$service:$old" || echo "Could not retire $service:$old" >&2
    fi
  done < <(docker image ls "dictcards-$service" --format '{{.Tag}}')
done
