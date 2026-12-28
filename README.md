# magpie

Search torrent indexers (through Prowlarr) with fuzzy ranking, download with one click to qBittorrent, and get finished
files hardlinked into the Jellyfin library under their TMDB name.

```sh
venv/bin/python -m pytest -q           # naming, search ranking, job flow, settings and routes
(cd web && pnpm test)                  # filters and sorting in the browser
(cd web && pnpm e2e)                   # the whole flow in a browser, real search (needs Prowlarr), demo client
(cd web && pnpm shots)                 # the same, and saves the screenshots for ../portfolio/public/apps/magpie
dev/dev.sh                             # run on this Mac: http://localhost:5173
ruff format . && ruff check .          # Python style
```

The UI is Solid + TypeScript + Tailwind in `web/` (`pnpm build` writes `web/dist`, which magpie serves; the
Docker image builds it). Appearance and layout are per browser, in Settings → Appearance.

In `web/src/components/` each feature has its folder: `search/`, `downloads/`, `settings/` (`sections/` lists what each page
shows, `cards/` and `plugins/` draw it), `setup/` the wizard, `shell/` header and login, `ui/` shared controls.

The backend is the `magpie/` package (`python -m magpie`): `api/` the HTTP server and routes, `store/` settings, jobs
and login sessions, `jobs/` what you do with downloads (`actions.py`), the thread that follows them (`worker.py`),
messages (`notifier.py`) and the library on disk, `naming/` release names, `plugins/` everything
swappable, `app.py` wires them together.

`dev/dev.sh` searches your Prowlarr for real (TMDB and the LLM too), but downloads go to the demo client: it reads the
file list, "downloads" in 30 s by writing tiny stand-in files, then stops seeding, so linking and cleanup run end to
end into `dev/media/library`. Put `TMDB_KEY` and `PROWLARR_KEY` in `.env`, plus `PROWLARR_URL` and `OLLAMA_URL` (or
`LLM_URL`) if they don't run on localhost.

- **Search:** runs on the server (`magpie/plugins/search.py`) and streams to the browser as server-sent events. Every indexer is asked on
  its own, so fast ones show results right away; "s9" goes out as "S09", the form indexers match. A second query with
  typos fixed runs alongside: TMDB first, then a fuzzy match against TMDB's 8,000 most voted and popular titles, in the indexers' languages too,
  and your library (kept a week in `data/titles.json`), then the LLM; it is also asked when nothing turns up within 4 s. Indexers with other title languages (Settings, from
  Prowlarr's language by default) also get TMDB's title in those ("Die Verurteilten"), and Best match counts the title
  in any of them. Results are recognized, scored and cached on the server; the browser
  only filters and sorts.
- **Plugins:** the indexer backend, download client, recognizers, scorers, filters and service settings are classes in
  `magpie/plugins/`; their options (connections, paths, weights, word lists) are in Settings. To add one, see
  `.claude/skills/extend-magpie/SKILL.md`.
- **Identify:** on download, guessit parses the release name and TMDB confirms it. The LLM (any OpenAI-compatible API, Ollama's
  by default, model `qwen3:4b`) only steps in when that finds nothing. The match gets a 0–100 score from title similarity, capped
  by every doubt (LLM guess, year, same-named titles, season); 85+ is "high", 60+ "medium", an LLM guess at most 80.
- **Link:** when qBittorrent finishes, each file gets a Jellyfin name
  (`shows/Title (Year) [tmdbid-N]/Season 02/Title (Year) S02E01.mkv`, templates in Settings → Library → Library
  layout, where `{episode_name}` adds the episode's name). An existing `Title (Year)` folder is reused. Folder rules send releases by indexer category or indexer
  elsewhere (e.g. `TV/Anime` → `anime/`); the review can change the folder.
  Whether it links on its own depends on the policy in Settings; anything unsure waits in the job list.
- **Cleanup:** qBittorrent stops seeding at its share limit; magpie then deletes the torrent and its download.
  Settings → Library → How long to seed sets a ratio and days per indexer (either, both or forever); without a rule
  qBittorrent's own limits count. A rule applies to torrents added after it.
  Library files are hardlinks, so they stay. Deleting a job never touches the library.
- **Setup:** a new install opens a wizard that connects and checks each service; Settings → System runs it again.
- **Refused login:** when qBittorrent turns magpie's login down, magpie stops asking (qBittorrent bans an address after a
  few wrong ones) until the connection changes, you press Test, or magpie restarts.
- **Import:** a torrent added in qBittorrent by hand becomes a job when you tag it `magpie` there, or pick it under
  "Import from qBittorrent" below the downloads. It is named and linked like the others, but never cleaned up.
- Downloads and library must sit under one mount (`/media/downloads`, `/media/library`), or hardlinks fail.

**Release:** publish a GitHub Release `vX.Y.Z`; the workflow tests, then pushes `ghcr.io/bennocrafter/magpie` (`X.Y.Z`,
`X.Y`, `X`, `latest`; amd64 + arm64). The version shows next to the logo.

**Run it:** copy `compose.yml` and `.env.example` (as `.env`) to the server, fill in the keys, `docker compose up -d`,
then open port 8014. Service URLs default to Prowlarr, qBittorrent, Jellyfin and Ollama on the Docker host; set
`PROWLARR_URL` etc. in `.env` otherwise. The variables are only defaults: everything can be changed in Settings,
where saved values win. Data goes to `./data`, downloads and library to `./media` (or set `DATA`).
`docker compose pull && docker compose up -d` updates to the newest release.

**Under a subpath:** magpie uses relative URLs, so a reverse proxy can serve it at e.g. `/magpie/`. The proxy must
strip the prefix, and set Settings → Connections → Discord → "Link to this site" to `https://example.com/magpie`. Caddy:

```
redir /magpie /magpie/
handle_path /magpie/* {
	reverse_proxy localhost:8014
}
```

nginx: `location /magpie/ { proxy_pass http://localhost:8014/; }` (the trailing slash strips the prefix).
