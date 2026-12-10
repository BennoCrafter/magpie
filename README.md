# magpie

Search torrent indexers (through Prowlarr) with fuzzy ranking, download with one click to qBittorrent, and get finished
files hardlinked into the Jellyfin library under their TMDB name.

```sh
venv/bin/python tests/test_magpie.py   # naming, matching, job flow and routes
node tests/search.test.mjs             # ranking, badges and filters
dev/dev.sh                             # run on this Mac: http://localhost:8000
```

`dev/dev.sh` searches minibob's Prowlarr for real (TMDB and Ollama too), but downloads go to `dev/fake_qbit.py`: it
reads the file list, "downloads" in 30 s by writing tiny stand-in files, then stops seeding, so linking and cleanup
run end to end into `dev/media/library`. Put `TMDB_KEY` and `PROWLARR_KEY` in `.env`.

- **Search:** every indexer is asked on its own, so fast ones show results right away. A second query with typos fixed
  (TMDB, then the LLM) runs alongside. Results are cached for 10 minutes.
- **Identify:** on download, guessit parses the release name and TMDB confirms it. The LLM (`OLLAMA_MODEL`, default
  `qwen3:4b`) only steps in when that finds nothing, and its guess is never better than "medium".
- **Link:** when qBittorrent finishes, each file gets a Jellyfin name
  (`shows/Title (Year) [tmdbid-N]/Season 02/Title (Year) S02E01.mkv`). An existing `Title (Year)` folder is reused.
  Whether it links on its own depends on the policy in Settings; anything unsure waits in the job list.
- **Cleanup:** qBittorrent stops seeding at its share limit; magpie then deletes the torrent and its download.
  Library files are hardlinks, so they stay. Deleting a job never touches the library.
- Downloads and library must sit under one mount (`/media/downloads`, `/media/library`), or hardlinks fail.

**Release:** publish a GitHub Release `vX.Y.Z`; the workflow tests, then pushes `ghcr.io/bennocrafter/magpie` (`X.Y.Z`,
`X.Y`, `X`, `latest`; amd64 + arm64). The version shows next to the logo.

Runs as the homie app `magpie` on minibob from `:latest` (`compose.yml`, secrets in `.env`, see `.env.example`):
`homie update magpie` pulls the newest release.
