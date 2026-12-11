#!/usr/bin/env bash
# Run the actual deployment logic against a temporary project and stubbed services.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export work
sed -e 's|^export PATH=.*|cd "$work"|' \
    -e 's|^cd /opt/dictcards$|cd "$work"|' \
    -e 's|/run/dictcards-|./dictcards-|g' \
    -e 's|^backups=.*|backups=./backups|' release-vps.sh > "$work/release"
cd "$work"
export sha_test digest_test
sha_test=$(printf '%040d' 1)
digest_test=sha256:$(printf '%064d' 2)
printf '%s\n' "$sha_test" "$digest_test" "$digest_test" "$digest_test" ci test > request

stub_services() {
  flock() { :; }
  sleep() { :; }
  if ! command -v sha256sum >/dev/null; then
    sha256sum() { shasum -a 256 "$@"; }
  fi
  if [[ $(uname) == Darwin ]]; then
    sed() {
      if [[ $1 == -i ]]; then
        shift
        command sed -i '' "$@"
      else
        command sed "$@"
      fi
    }
  fi
  curl() {
    case "${!#}" in
      */heads/main)
        if [[ $scenario == stale ]]; then echo '{"object":{"sha":"other"}}'
        else printf '{"object":{"sha":"%s"}}\n' "$sha_test"; fi ;;
      */login) echo 200 ;;
      */dictcards) [[ $scenario == health && $tag == ghcr-* ]] && echo 502 || echo 401 ;;
      *) return 1 ;;
    esac
  }
  docker() {
    case "$*" in
      'compose '*" config --quiet"|'compose '*" exec -T nginx "*|'image ls '*|'tag '*) ;;
      'compose '*" ps -q "*) echo "${!#}" ;;
      'inspect '*) echo "dictcards-$2:$previous" ;;
      'compose '*" pg_dump "*) echo dump >> events; echo archive ;;
      'compose '*" pg_restore "*) [[ $(cat) == archive && $scenario != backup ]] ;;
      '--config '*" login "*) [[ $(cat) == test ]] ;;
      '--config '*" pull "*) [[ ${!#} == ghcr.io/manblax/dictcards-*@"$digest_test" ]] ;;
      'image inspect '*'.Config.Env'*) echo NEXT_PUBLIC_API_URL=https://dictcards.com ;;
      'image inspect '*) [[ $scenario == wrong_image ]] && echo other || echo "$sha_test" ;;
      'compose '*" run "*backend-migrate) echo migrate >> events; [[ $scenario != migration ]] ;;
      'compose '*" up "*) echo "$IMAGE_TAG" >> events ;;
      *) echo "Unexpected docker command" >&2; exit 1 ;;
    esac
  }
}
run_case() {
  local scenario=$1 expected=$2 result=0
  local initial=vps-1234567
  [[ $scenario == repeat ]] && initial=ghcr-$sha_test
  printf 'PUBLIC_HOST=dictcards.com\nIMAGE_TAG=%s\n' "$initial" > .env.vps
  : > events
  # Use a separate bash process so failures trigger errexit and the EXIT trap.
  (declare -f stub_services; echo stub_services; cat release) > harness
  scenario=$scenario bash harness < request > log 2>&1 || result=$?
  if [[ $result != "$expected" || $(cat events) != "$3" ]] ||
      ! grep -Fxq "IMAGE_TAG=${4:-$initial}" .env.vps; then
    echo "$scenario failed (exit $result)" >&2
    cat log events >&2
    exit 1
  fi
  echo "Passed: $scenario"
}
run_case stale 1 ''
run_case backup 1 dump
run_case wrong_image 1 dump
run_case migration 1 $'dump\nmigrate'
run_case health 1 $'dump\nmigrate\n'"ghcr-$sha_test"$'\nvps-1234567'
run_case success 0 $'dump\nmigrate\n'"ghcr-$sha_test" "ghcr-$sha_test"
run_case repeat 0 ''
