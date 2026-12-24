#!/usr/bin/env bash
# Obtains a Let's Encrypt certificate for SpareMe with certbot, installs
# it as /etc/spareme/tls/cert.pem + key.pem and reloads the server.
# Renewals (certbot's timer or cron job) run the same deploy hook.
#
# Usage: sudo scripts/letsencrypt.sh -d DOMAIN [-d DOMAIN]... [options]
#   -d DOMAIN        domain name (repeatable; the first one names the cert)
#   -m, --email ADDR account e-mail for expiry notices (recommended)
#   --staging        use the Let's Encrypt staging CA (for testing)
#   --webroot [DIR]  http-01 via the running server (default mode). DIR is
#                    the server's -acme-webroot (default
#                    /var/lib/spareme/acme). The server must run with
#                    TLS and -http-redirect-port 80: it then answers
#                    /.well-known/acme-challenge/ from DIR on port 80, with
#                    no downtime. For the very first certificate, start it
#                    with a self-signed one (scripts/gen-selfsigned.sh).
#   --standalone     http-01 with certbot's own web server on port 80
#                    (port 80 must be free: stop the server or use
#                    -http-redirect-port 0 while requesting)
#   -t DIR           target directory (default /etc/spareme/tls)
#   --config-dir DIR certbot configuration directory (default /etc/letsencrypt)
#   --hook-only      only (re)install the renewal deploy hook
#   --no-reload      do not reload spareme.service
#   -h, --help       this help
#
# Port 80 must be reachable from the internet for http-01. The server needs
# CAP_NET_BIND_SERVICE for ports 80/443 (see deploy/systemd/spareme.service)
# or a firewall redirect, e.g. 443 -> 8443 and 80 -> 8080.
set -euo pipefail

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }
die() { echo "letsencrypt: $*" >&2; exit 1; }

domains=() email="" staging=0 mode=webroot webroot=/var/lib/spareme/acme
target=/etc/spareme/tls hook_only=0 reload=1 group=spareme le=/etc/letsencrypt
while [ $# -gt 0 ]; do
  case "$1" in
    -d|--domain) [ $# -ge 2 ] || die "$1 needs a domain"; domains+=("$2"); shift ;;
    -m|--email) [ $# -ge 2 ] || die "$1 needs an address"; email=$2; shift ;;
    --staging) staging=1 ;;
    --webroot)
      mode=webroot
      if [ $# -ge 2 ] && [ "${2#/}" != "$2" ]; then webroot=$2; shift; fi ;;
    --standalone) mode=standalone ;;
    -t) [ $# -ge 2 ] || die "-t needs a directory"; target=$2; shift ;;
    --config-dir) [ $# -ge 2 ] || die "$1 needs a directory"; le=$2; shift ;;
    --hook-only) hook_only=1 ;;
    --no-reload) reload=0 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
[ ${#domains[@]} -gt 0 ] || die "at least one -d DOMAIN is required"
name_re='^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$'
for d in "${domains[@]}"; do [[ "$d" =~ $name_re ]] || die "invalid domain: $d"; done
if [ -n "$email" ] && ! [[ "$email" =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]]; then die "invalid e-mail: $email"; fi
case "$target" in /*) ;; *) die "-t needs an absolute path" ;; esac
case "$webroot" in /*) ;; *) die "--webroot needs an absolute path" ;; esac
case "$le" in /*) ;; *) die "--config-dir needs an absolute path" ;; esac
name=${domains[0]}

tgrp=$group
getent group "$group" >/dev/null 2>&1 || tgrp=root
install -d -o root -g "$tgrp" -m 0750 "$target"

# --- deploy hook: runs after every successful issuance or renewal ----------
hookdir=$le/renewal-hooks/deploy
hook=$hookdir/spareme.sh
install -d -m 0755 "$hookdir"
reload_cmd="systemctl reload spareme.service 2>/dev/null || true"
[ "$reload" -eq 1 ] || reload_cmd=":"
cat > "$hook.new" <<HOOK
#!/bin/sh
# Installed by SpareMe scripts/letsencrypt.sh: copies the renewed
# certificate for $name to $target and reloads the server (SIGHUP).
set -eu
live=$le/live/$name
# certbot sets RENEWED_LINEAGE; ignore renewals of other certificates
if [ -n "\${RENEWED_LINEAGE:-}" ] && [ "\$RENEWED_LINEAGE" != "\$live" ]; then exit 0; fi
grp=root
if getent group $group >/dev/null 2>&1; then grp=$group; fi
umask 077
install -o root -g "\$grp" -m 0644 "\$live/fullchain.pem" "$target/.cert.pem.new"
install -o root -g "\$grp" -m 0640 "\$live/privkey.pem" "$target/.key.pem.new"
# key first, then certificate; each rename is atomic
mv -f "$target/.key.pem.new" "$target/key.pem"
mv -f "$target/.cert.pem.new" "$target/cert.pem"
if command -v restorecon >/dev/null 2>&1; then restorecon -R "$target" || true; fi
$reload_cmd
HOOK
chmod 0755 "$hook.new"
mv -f "$hook.new" "$hook"
echo "deploy hook installed: $hook"
[ "$hook_only" -eq 1 ] && exit 0

command -v certbot >/dev/null || die "certbot not found (e.g. apt install certbot / dnf install certbot)"

args=(certonly --non-interactive --agree-tos --keep-until-expiring --expand
      --config-dir "$le" --cert-name "$name" --key-type ecdsa --elliptic-curve secp256r1)
for d in "${domains[@]}"; do args+=(-d "$d"); done
if [ -n "$email" ]; then args+=(--email "$email"); else args+=(--register-unsafely-without-email); fi
[ "$staging" -eq 1 ] && args+=(--staging)
case "$mode" in
  webroot)
    # owned by the service so systemd's StateDirectory handling leaves it be;
    # certbot (root) writes the challenge files, the server only reads them
    install -d -m 0755 "$webroot" "$webroot/.well-known" "$webroot/.well-known/acme-challenge"
    if getent passwd spareme >/dev/null 2>&1; then
      chown spareme:spareme "$webroot" "$webroot/.well-known" "$webroot/.well-known/acme-challenge"
    fi
    if command -v restorecon >/dev/null 2>&1; then restorecon -R "$webroot" || true; fi
    args+=(--webroot -w "$webroot") ;;
  standalone)
    args+=(--standalone --preferred-challenges http) ;;
esac

ca=production
[ "$staging" -eq 1 ] && ca=staging
echo "requesting a certificate for: ${domains[*]} ($mode, $ca CA)"
certbot "${args[@]}"
# certbot runs deploy hooks only when a certificate was actually issued;
# run it once now so the files are in place in any case.
RENEWED_LINEAGE=$le/live/$name "$hook"

cat <<MSG

Certificate for $name installed:
  $target/cert.pem  (full chain)
  $target/key.pem
Configure /etc/spareme/config.json, e.g.:
  "port": 443,
  "tlsCert": "$target/cert.pem",
  "tlsKey": "$target/key.pem",
  "httpRedirectPort": 80,
  "acmeWebroot": "$webroot"
(command line: -port 443 -tls-cert $target/cert.pem -tls-key $target/key.pem
 -http-redirect-port 80 -acme-webroot $webroot)
Ports 80/443 need CAP_NET_BIND_SERVICE: see the comments in
/etc/systemd/system/spareme.service. Then: systemctl restart spareme
Renewal: certbot's systemd timer or cron job; the deploy hook reloads the server.
Test it with:  certbot renew --dry-run
MSG
