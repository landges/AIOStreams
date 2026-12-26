#!/bin/sh
# Run in the server's checkout after a fast-forward pull of ru.
set -eu
cd "$(dirname "$0")/../.."
case "${1:-}" in
  compose|check|build|apply) mode=$1 ;;
  *) echo "Usage: sh deploy/home/release.sh compose|check|build|apply" >&2; exit 2 ;;
esac
state=${AIOSTREAMS_HOME:-"$HOME/aiostreams"}
state=$(cd "$state" && pwd -P)
test -s "$state/.env" && { [ "$mode" = compose ] || test -s "$state/data/db.sqlite"; } || {
  echo "Missing .env or existing SQLite database in $state" >&2
  exit 1
}
test "$(git branch --show-current)" = ru || { echo "Expected branch ru" >&2; exit 1; }
test -z "$(git status --porcelain --untracked-files=normal)" || {
  echo "Uncommitted files in deployment checkout" >&2
  exit 1
}
exec 9>"$state/.release.lock"
flock -n 9 || exit 1
SOURCE_COMMIT=$(git rev-parse HEAD)
AIOSTREAMS_SOURCE=$(pwd -P)
export SOURCE_COMMIT AIOSTREAMS_SOURCE
compose() {
  docker compose -p aiostreams-home --project-directory "$state" \
    --env-file "$state/.env" -f "$AIOSTREAMS_SOURCE/deploy/home/compose.yaml" "$@"
}
if [ "$mode" = compose ]; then shift; compose "$@"; exit 0; fi
compose config --quiet
echo "AIOStreams $SOURCE_COMMIT; state in $state"
if [ "$mode" = check ]; then exit 0; fi
compose build aiostreams
image=aiostreams-home-aiostreams:$SOURCE_COMMIT
test "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" = "$SOURCE_COMMIT"
python3 deploy/home/invitations/test.py "$image"
if [ "$mode" = build ]; then exit 0; fi
test "$(git rev-parse HEAD)" = "$SOURCE_COMMIT"
compose up -d --no-deps --no-build --wait --wait-timeout 120 aiostreams
compose ps aiostreams
