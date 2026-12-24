#!/usr/bin/env bash
# Creates a self-signed TLS certificate (ECDSA P-256, no CA) for SpareMe.
#
# Usage: scripts/gen-selfsigned.sh [-d DIR] [-n NAMES]... [--days N] [-f]
#   -d DIR       output directory (default: /etc/spareme/tls as root,
#                ./tls otherwise). Writes DIR/cert.pem and DIR/key.pem.
#   -n NAMES     host names and/or IP addresses, comma separated, repeatable
#                (default: localhost, 127.0.0.1, ::1 and this host's names).
#                IP addresses become IP SANs, everything else DNS SANs.
#   --days N     validity in days (default 397, the most browsers accept;
#                -days works too)
#   -u USER      service group that may read the key (default spareme;
#                only applied when run as root and the group exists)
#   -f           replace an existing certificate
#   -h, --help   this help
#
# Browsers warn about a self-signed certificate until you accept it once or
# import cert.pem into the browser's or system's trust store. For a public
# server use scripts/letsencrypt.sh instead.
set -euo pipefail

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }
die() { echo "gen-selfsigned: $*" >&2; exit 1; }

if [ "$(id -u)" -eq 0 ]; then dir=/etc/spareme/tls; else dir=./tls; fi
days=397 force=0 group=spareme
names=()
while [ $# -gt 0 ]; do
  case "$1" in
    -d) [ $# -ge 2 ] || die "-d needs a directory"; dir=$2; shift ;;
    -n) [ $# -ge 2 ] || die "-n needs names"; IFS=, read -r -a more <<<"$2"; names+=("${more[@]}"); shift ;;
    --days|-days) [ $# -ge 2 ] || die "$1 needs a number"; days=$2; shift ;;
    -u) [ $# -ge 2 ] || die "-u needs a group"; group=$2; shift ;;
    -f|--force) force=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done

command -v openssl >/dev/null || die "openssl is required"
if ! [[ "$days" =~ ^[0-9]+$ ]] || [ "$days" -lt 1 ]; then die "--days must be a positive number"; fi

if [ ${#names[@]} -eq 0 ]; then
  names=(localhost 127.0.0.1 ::1)
  h=$(hostname 2>/dev/null || true)
  f=$(hostname -f 2>/dev/null || true)
  for n in "$h" "$f"; do
    if [ -n "$n" ] && [ "$n" != localhost ]; then names+=("$n"); fi
  done
fi

dns_re='^(\*\.)?([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$'
ipv4_re='^([0-9]{1,3}\.){3}[0-9]{1,3}$'
ipv6_re='^[0-9A-Fa-f:.]*:[0-9A-Fa-f:.]*$'
san="" seen=" " cn=""
for n in "${names[@]}"; do
  n=${n// /}
  [ -n "$n" ] || continue
  case "$seen" in *" $n "*) continue ;; esac
  seen+="$n "
  if [[ "$n" =~ $ipv4_re ]] || [[ "$n" =~ $ipv6_re ]]; then
    san+="IP:$n,"
  elif [[ "$n" =~ $dns_re ]]; then
    san+="DNS:$n,"
    [ -n "$cn" ] || cn=$n
  else
    die "invalid host name or IP address: $n"
  fi
done
san=${san%,}
[ -n "$san" ] || die "no names given"
[ -n "$cn" ] || cn=${names[0]}

if [ -e "$dir/cert.pem" ] && [ "$force" -eq 0 ]; then
  die "$dir/cert.pem exists; use -f to replace it"
fi

umask 077
mkdir -p "$dir"
tmp=$(mktemp -d "$dir/.gen.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

openssl req -x509 -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout "$tmp/key.pem" -out "$tmp/cert.pem" -sha256 -days "$days" \
  -subj "/O=SpareMe/CN=$cn" \
  -addext "subjectAltName=$san" \
  -addext "basicConstraints=critical,CA:FALSE" \
  -addext "keyUsage=critical,digitalSignature" \
  -addext "extendedKeyUsage=serverAuth" 2>/dev/null \
  || die "openssl failed (OpenSSL >= 1.1.1 is required for -addext)"

chmod 0644 "$tmp/cert.pem"
chmod 0640 "$tmp/key.pem"
if [ "$(id -u)" -eq 0 ] && getent group "$group" >/dev/null 2>&1; then
  chown root:"$group" "$tmp/key.pem" "$tmp/cert.pem"
  chown root:"$group" "$dir"
  chmod 0750 "$dir"
  parent=$(cd "$dir/.." && pwd)
  if [ "$parent" = /etc/spareme ]; then
    chown root:"$group" "$parent"
    chmod 0750 "$parent"
  fi
elif [ "$(id -u)" -eq 0 ]; then
  echo "note: group $group does not exist (yet); key.pem is readable by root only" >&2
fi
# atomic replacement: a running server never reads half a file
mv -f "$tmp/key.pem" "$dir/key.pem"
mv -f "$tmp/cert.pem" "$dir/cert.pem"
if command -v restorecon >/dev/null 2>&1; then restorecon -R "$dir" 2>/dev/null || true; fi

absdir=$(cd "$dir" && pwd)
fp=$(openssl x509 -in "$absdir/cert.pem" -noout -fingerprint -sha256 | cut -d= -f2)
cat <<MSG
Self-signed certificate created:
  $absdir/cert.pem   (certificate, valid $days days)
  $absdir/key.pem    (private key, mode 0640)
  SANs:   $san
  SHA-256 fingerprint: $fp

Use it on the command line:
  spareme -port 8443 -tls-cert $absdir/cert.pem -tls-key $absdir/key.pem
or in /etc/spareme/config.json:
  "tlsCert": "$absdir/cert.pem",
  "tlsKey":  "$absdir/key.pem"
or in the environment:
  SPAREME_TLS_CERT=$absdir/cert.pem SPAREME_TLS_KEY=$absdir/key.pem
A running server picks up a replaced certificate on SIGHUP
(systemctl reload spareme) or by itself when the files change.
MSG
