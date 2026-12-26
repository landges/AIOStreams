#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
export AIOSTREAMS_HOME=${AIOSTREAMS_HOME:-"$HOME/aiostreams"}
export HTTPS_STATE="$AIOSTREAMS_HOME/https/state"
mkdir -p "$HTTPS_STATE/letsencrypt" "$HTTPS_STATE/work" "$HTTPS_STATE/log"
exec 9>"$HTTPS_STATE/manage.lock"
flock -w 180 9
domain=$(python3 ../settings.py https)
compose() { docker compose --env-file "$AIOSTREAMS_HOME/.env" -f compose.yaml "$@"; }
cert="$HTTPS_STATE/letsencrypt/live/$domain/fullchain.pem"
loaded="$HTTPS_STATE/loaded.sha256"
case "${1:-}" in
    check) compose config --quiet ;;
    ipv4)
        compose run --rm -T --entrypoint python certbot /hooks/duckdns.py ipv4
        ;;
    issue|renew)
        if [ "$1" = renew ] && [ ! -f "$cert" ]; then
            echo 'Initial certificate missing.' >&2
            exit 1
        fi
        compose run --rm -T certbot certonly --non-interactive --agree-tos \
            --register-unsafely-without-email --keep-until-expiring \
            --cert-name "$domain" -d "$domain" \
            --manual --preferred-challenges dns \
            --manual-auth-hook 'python /hooks/duckdns.py auth' \
            --manual-cleanup-hook 'python /hooks/duckdns.py cleanup'
        openssl x509 -in "$cert" -noout -checkend 0 -checkhost "$domain"
        if [ "$1" = renew ] && sha256sum -c "$loaded" >/dev/null 2>&1; then
            exit 0
        fi
        compose run --rm -T web -t
        compose up -d web
        compose exec -T web nginx -c /config/nginx.conf -t
        compose kill -s HUP web
        sha256sum "$cert" >"$loaded"
        ;;
    *)
        echo 'Usage: sh manage.sh check|ipv4|issue|renew' >&2
        exit 1
        ;;
esac
