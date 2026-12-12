#!/bin/sh
# Ships web/ to the VPS, builds it there as the unless user and restarts the app (and the keeper if it
# is running). Run from the project folder after the one-time setup in README ("Hosting on a VPS").
#   deploy/deploy.sh
#   HOST=root@203.0.113.7 SSH_KEY=~/.ssh/other_key deploy/deploy.sh
# The usual server and key come from deploy/.env, which stays out of git so the address behind
# Cloudflare is not published. Its two lines:
#   : "${HOST:=root@203.0.113.7}"
#   : "${SSH_KEY:=$HOME/.ssh/id_ed25519}"
set -eu
cd "$(dirname "$0")/.."
if [ -f deploy/.env ]; then . deploy/.env; fi
: "${HOST:?set HOST, see the top of this file}" "${SSH_KEY:?set SSH_KEY, see the top of this file}"
SSH="ssh -i $SSH_KEY -o IdentitiesOnly=yes"

# One deploy at a time from this machine: a second one's npm ci deletes node_modules under the first
# one's build. The lock is local to this machine: use flock on the server if deploys ever come from two.
LOCK=${TMPDIR:-/tmp}/unless-deploy.lock
mkdir "$LOCK" 2>/dev/null || { echo "another deploy is running (or one crashed: remove $LOCK)" >&2; exit 1; }
trap 'rmdir "$LOCK"' EXIT INT TERM

rsync -az --delete -e "$SSH" \
  --exclude node_modules --exclude .next --exclude tsconfig.tsbuildinfo --exclude '.env*' \
  web/ "$HOST:/opt/unless/web/"

# The heap cap keeps the build from starving the other apps on the server; the build reads the public
# variables from /etc/unless/web.env because Next.js bakes NEXT_PUBLIC_ values in at build time.
$SSH "$HOST" 'set -e
chown -R unless:unless /opt/unless/web
cd /opt/unless/web
runuser -u unless -- sh -c "set -a; . /etc/unless/web.env; set +a
  export NODE_OPTIONS=--max-old-space-size=2048
  npm ci --no-audit --no-fund && npm run build"
systemctl restart unless-web
systemctl try-restart unless-keeper
sleep 3
systemctl is-active unless-web
curl -fsS -o /dev/null -w "app on 127.0.0.1:3500 answers %{http_code}\n" http://127.0.0.1:3500/'
