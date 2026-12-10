#!/bin/sh
# Run magpie dev: real search (your Prowlarr), real TMDB, your Ollama, fake qBittorrent.
# Needs TMDB_KEY and PROWLARR_KEY in .env; PROWLARR_URL and OLLAMA_URL there if not on localhost.
# State lives in dev/data, "downloads" and the library in dev/media.
set -e
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "missing .env: copy .env.example and fill in TMDB_KEY and PROWLARR_KEY"; exit 1; }
set -a; . ./.env; set +a
export MAGPIE_DATA=dev/data DOWNLOADS=dev/media/downloads LIBRARY=dev/media/library QBIT_DOWNLOADS=/downloads \
  PROWLARR_URL=${PROWLARR_URL:-http://localhost:9696} OLLAMA_URL=${OLLAMA_URL:-http://localhost:11434} \
  PROWLARR_FOR_QBIT=${PROWLARR_FOR_QBIT:-${PROWLARR_URL:-http://localhost:9696}} \
  QBIT_URL=http://localhost:8091 QBIT_USER=dev QBIT_PASS=dev JELLYFIN_KEY= PORT=${PORT:-8000}
mkdir -p dev/media/downloads dev/media/library
venv/bin/python dev/fake_qbit.py &
(cd web && pnpm install --silent && pnpm dev --port 5173) &  # the UI, with /api forwarded to server.py
trap 'kill $(jobs -p) 2>/dev/null' EXIT INT TERM
echo "open http://localhost:5173"
venv/bin/python server.py
