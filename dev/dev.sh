#!/bin/sh
# Run magpie dev: real search (your Prowlarr), real TMDB, your Ollama, fake qBittorrent.
# Needs TMDB_KEY and PROWLARR_KEY in .env; PROWLARR_URL and OLLAMA_URL there if not on localhost.
# State lives in dev/data, "downloads" and the library in dev/media. The end-to-end test (web/e2e) runs a second
# copy next to yours by setting DEV_DIR, PORT, UI_PORT and FAKE_QBIT_PORT.
set -e
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "missing .env: copy .env.example and fill in TMDB_KEY and PROWLARR_KEY"; exit 1; }
set -a; . ./.env; set +a
DEV_DIR=${DEV_DIR:-dev} UI_PORT=${UI_PORT:-5173}
export MAGPIE_DATA=$DEV_DIR/data DOWNLOADS=$DEV_DIR/media/downloads FAKE_DOWNLOADS=$DEV_DIR/media/downloads \
  LIBRARY=$DEV_DIR/media/library QBIT_DOWNLOADS=/downloads FAKE_QBIT_PORT=${FAKE_QBIT_PORT:-8091} \
  PROWLARR_URL=${PROWLARR_URL:-http://localhost:9696} OLLAMA_URL=${OLLAMA_URL:-http://localhost:11434} \
  PROWLARR_FOR_QBIT=${PROWLARR_FOR_QBIT:-${PROWLARR_URL:-http://localhost:9696}} \
  QBIT_USER=dev QBIT_PASS=dev JELLYFIN_KEY= PORT=${PORT:-8000}
export QBIT_URL=http://localhost:$FAKE_QBIT_PORT
mkdir -p "$DOWNLOADS" "$LIBRARY"
venv/bin/python dev/fake_qbit.py &
(cd web && pnpm install --silent && pnpm dev --port "$UI_PORT" --strictPort) &  # the UI, with /api forwarded to server.py
trap 'kill $(jobs -p) 2>/dev/null' EXIT INT TERM
echo "open http://localhost:$UI_PORT"
venv/bin/python server.py
