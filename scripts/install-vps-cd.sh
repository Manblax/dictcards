#!/bin/bash
# Run as root on the VPS. Supply one dedicated Ed25519 public key on stdin.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 ]]
cd "$(dirname "$0")"
account=dictcards-deploy
home=/var/lib/dictcards-deploy
command=/usr/local/sbin/dictcards-release
rule=/etc/sudoers.d/dictcards-release
for tool in jq curl flock docker sudo visudo ssh-keygen; do command -v "$tool" >/dev/null; done
bash -n release-vps.sh
read -r type key _
[[ $type == ssh-ed25519 && $key =~ ^[A-Za-z0-9+/]+={0,2}$ ]]
printf '%s %s\n' "$type" "$key" | ssh-keygen -lf -
if ! id "$account" >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir "$home" --shell /bin/sh "$account"
fi
[[ $(getent passwd "$account" | cut -d: -f6-7) == "$home:/bin/sh" ]]
[[ $(id -Gn "$account") == "$account" ]]
install -d -o root -g root -m 755 "$home" "$home/.ssh"
tmp=$(mktemp -d)
trap 'rm -f "$tmp/rule" "$tmp/authorized_keys"; rmdir "$tmp"' EXIT
printf '%s ALL=(root) NOPASSWD: %s ""\n' "$account" "$command" > "$tmp/rule"
visudo -cf "$tmp/rule"
printf 'restrict,command="/usr/bin/sudo -n %s" %s %s\n' "$command" "$type" "$key" > "$tmp/authorized_keys"
install -o root -g root -m 755 release-vps.sh "$command"
install -o root -g root -m 440 "$tmp/rule" "$rule"
install -o root -g root -m 644 "$tmp/authorized_keys" "$home/.ssh/authorized_keys"
