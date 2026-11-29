#!/bin/bash
# Deploys OpenSkies to Cloudflare: the multiplayer server (Worker) and the game (Pages).
# Usage (from anywhere):  cd ~/Microsoft-Flight && git fetch origin && git reset --hard origin/main && bash deploy.sh
# Deploys straight from this folder (no temporary copy). Cloudflare's uploader skips .git, node_modules and .wrangler.
set -eo pipefail
cd "$(dirname "$0")"

echo "==> Deploying the multiplayer server (Cloudflare Worker)"
(cd multiplayer && npx wrangler deploy 2>&1 | tee /tmp/openskies-mp.log)
rm -rf multiplayer/.wrangler
MP=$(grep -o 'https://[a-zA-Z0-9.-]*\.workers\.dev' /tmp/openskies-mp.log | head -1 || true)
if [ -z "$MP" ]; then
  echo
  echo "Couldn't read the multiplayer server address from the output above."
  echo "Find it in the Cloudflare dashboard: Workers & Pages > openskies-mp (it ends in .workers.dev)."
  read -r -p "Paste it here (or press Enter to skip multiplayer): " MP
fi
MP="${MP%/}"
if [ -n "$MP" ]; then
  echo "==> Checking the multiplayer server at $MP"
  if curl -fsS "$MP/servers" >/dev/null; then echo "    Multiplayer server is up"; else echo "    Warning: no answer yet (it can take a minute after the first deploy)"; fi
fi

echo "==> Connecting the game to the multiplayer server (config.js, never committed)"
touch config.js
{ grep -v 'mpUrl' config.js || true; } > config.js.new && mv config.js.new config.js
[ -n "$MP" ] && printf 'window.OPENSKIES_CONFIG = Object.assign(window.OPENSKIES_CONFIG || {}, { mpUrl: "%s" });\n' "$MP" >> config.js

echo "==> Deploying the game (Cloudflare Pages)"
npx wrangler pages deploy . --project-name openskies-flight --branch main --commit-dirty=true

echo
echo "Done! Game: https://openskies-flight.pages.dev"
[ -n "$MP" ] && echo "Multiplayer server: $MP"
open https://openskies-flight.pages.dev 2>/dev/null || true
