#!/usr/bin/env bash
# Removes SpareMe installed by scripts/install.sh.
#
# Usage: sudo scripts/uninstall.sh [--purge] [-n]
#   --purge       also delete the configuration and TLS files
#                 (/etc/spareme), the data with scores and profiles
#                 (/var/lib/spareme), the Let's Encrypt deploy hook
#                 and the system user. Without it they are kept.
#   -n, --dry-run print what would be done
#   -h, --help    this help
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }
purge=0 dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    --purge) purge=1 ;;
    -n|--dry-run) dry=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done
run() {
  if [ "$dry" -eq 1 ]; then echo "+ $*"; else "$@"; fi
}
[ "$dry" -eq 1 ] || [ "$(id -u)" -eq 0 ] || { echo "uninstall: run as root (sudo)" >&2; exit 1; }

units=(spareme.service spareme-certs-reload.path spareme-certs-reload.service)
if [ -d /run/systemd/system ]; then
  run systemctl disable --now spareme-certs-reload.path spareme.service 2>/dev/null || true
fi
for u in "${units[@]}"; do run rm -f "/etc/systemd/system/$u"; done
if [ -d /run/systemd/system ]; then run systemctl daemon-reload; fi

run rm -f /usr/local/bin/spareme
run rm -rf /usr/local/share/doc/spareme

if command -v semodule >/dev/null && semodule -l 2>/dev/null | grep -qw spareme; then
  run "$root/deploy/selinux/build.sh" --remove
fi
if [ -f /etc/apparmor.d/usr.local.bin.spareme ]; then
  if command -v apparmor_parser >/dev/null; then
    run apparmor_parser -R /etc/apparmor.d/usr.local.bin.spareme 2>/dev/null || true
  fi
  run rm -f /etc/apparmor.d/usr.local.bin.spareme
fi

if [ "$purge" -eq 1 ]; then
  run rm -rf /etc/spareme /var/lib/spareme
  run rm -f /etc/letsencrypt/renewal-hooks/deploy/spareme.sh
  if getent passwd spareme >/dev/null; then run userdel spareme; fi
  if getent group spareme >/dev/null; then run groupdel spareme 2>/dev/null || true; fi
  echo "SpareMe removed, including configuration, data and the system user."
  echo "A Let's Encrypt certificate, if any, remains in /etc/letsencrypt (certbot delete --cert-name DOMAIN)."
else
  echo "SpareMe removed. Kept: /etc/spareme (configuration, TLS) and"
  echo "/var/lib/spareme (scores, profiles), and the user spareme. Use --purge to delete them."
fi
