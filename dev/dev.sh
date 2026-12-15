#!/bin/sh
# Run magpie dev: real search (your Prowlarr), real TMDB, your LLM, and the demo download client.
# Needs TMDB_KEY and PROWLARR_KEY in .env; PROWLARR_URL and OLLAMA_URL (or LLM_URL) there if not on localhost.
# State lives in dev/data, "downloads" and the library in dev/media. The end-to-end test (web/e2e) runs a second
# copy next to yours by setting DEV_DIR, PORT and UI_PORT.
set -e
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "missing .env: copy .env.example and fill in TMDB_KEY and PROWLARR_KEY"; exit 1; }
set -a; . ./.env; set +a
DEV_DIR=${DEV_DIR:-dev} UI_PORT=${UI_PORT:-5173}
export MAGPIE_DATA=$DEV_DIR/data DOWNLOADS=$DEV_DIR/media/downloads LIBRARY=$DEV_DIR/media/library \
  PROWLARR_URL=${PROWLARR_URL:-http://localhost:9696} OLLAMA_URL=${OLLAMA_URL:-http://localhost:11434} \
  JELLYFIN_KEY= PORT=${PORT:-8000}
# a dev.sh whose terminal is gone keeps running and holds the ports: name it, instead of "address in use"
for port in "$PORT" "$UI_PORT"; do
  pid=$(lsof -ti ":$port" -sTCP:LISTEN 2>/dev/null) && { echo "port $port is taken by pid $pid: kill $pid"; exit 1; }
done
mkdir -p "$DOWNLOADS" "$LIBRARY" "$MAGPIE_DATA"
# the demo client instead of qBittorrent, unless a client was picked in Settings
venv/bin/python - "$MAGPIE_DATA/settings.json" <<'PY'
import json, sys
from pathlib import Path
f = Path(sys.argv[1])
s = json.loads(f.read_text()) if f.exists() else {}
if "client" not in s.get("use", {}):
    s.setdefault("use", {})["client"] = "demo"
    f.write_text(json.dumps(s, indent=2))
PY
(cd web && pnpm install --silent && pnpm dev --port "$UI_PORT" --strictPort) &  # the UI, with /api forwarded to magpie
trap 'kill $(jobs -p) 2>/dev/null' EXIT INT TERM HUP  # HUP: the terminal was closed
echo "open http://localhost:$UI_PORT"
venv/bin/python -m magpie
