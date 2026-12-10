"""Thin HTTP clients for Prowlarr, qBittorrent, TMDB, Jellyfin, Ollama and Discord (stdlib only)."""

from http.cookiejar import CookieJar
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

ENV = os.environ.get
PROWLARR, PROWLARR_KEY = ENV("PROWLARR_URL", "http://localhost:9696"), ENV("PROWLARR_KEY", "")
# qBittorrent fetches .torrent links itself, from inside the VPN network, where Prowlarr is on localhost
PROWLARR_FOR_QBIT = ENV("PROWLARR_FOR_QBIT", "http://localhost:9696")
QBIT, QBIT_USER, QBIT_PASS = ENV("QBIT_URL", "http://localhost:8090"), ENV("QBIT_USER", ""), ENV("QBIT_PASS", "")
TMDB_KEY = ENV("TMDB_KEY", "")
JELLYFIN, JELLYFIN_KEY = ENV("JELLYFIN_URL", "http://localhost:8096"), ENV("JELLYFIN_KEY", "")
OLLAMA, OLLAMA_MODEL = ENV("OLLAMA_URL", "http://localhost:11434"), ENV("OLLAMA_MODEL", "qwen3:4b")


def http(url, data=None, headers=None, opener=None, timeout=30, raw=False):
    """GET, or POST when data is given (dict -> form, anything else -> JSON). Returns parsed JSON or text."""
    body = None
    headers = {"User-Agent": "magpie", **(headers or {})}  # Discord's Cloudflare blocks urllib's default agent
    if isinstance(data, dict) and headers.get("Content-Type") != "application/json":
        body = urllib.parse.urlencode(data).encode()
    elif data is not None:
        body = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, body, headers)
    with (opener or urllib.request.build_opener()).open(req, timeout=timeout) as r:
        text = r.read().decode()
    if raw:
        return text
    try:
        return json.loads(text) if text else None
    except ValueError:
        return text


# --- Prowlarr: the hidden search backend ---

def indexers():
    return [{"id": i["id"], "name": i["name"]}
            for i in http(f"{PROWLARR}/api/v1/indexer", headers={"X-Api-Key": PROWLARR_KEY}) if i.get("enable")]


_unpaused = {}


def search(query, indexer_id, retry=True):
    q = urllib.parse.urlencode({"query": query, "indexerIds": indexer_id, "type": "search", "limit": 100})
    try:
        rows = http(f"{PROWLARR}/api/v1/search?{q}", headers={"X-Api-Key": PROWLARR_KEY}, timeout=90)
    except urllib.error.HTTPError as e:
        try:
            message = json.loads(e.read()).get("message", "")
        except ValueError:
            message = ""
        if "unavailable" not in message:
            raise RuntimeError(message or str(e))
        # Prowlarr pauses an indexer for minutes after one failed request (e.g. a VPN DNS hiccup);
        # its "test" lifts the pause when the site answers again. At most once a minute per indexer.
        if retry and time.time() - _unpaused.get(indexer_id, 0) > 60:
            _unpaused[indexer_id] = time.time()
            try:
                ix = http(f"{PROWLARR}/api/v1/indexer/{indexer_id}", headers={"X-Api-Key": PROWLARR_KEY})
                http(f"{PROWLARR}/api/v1/indexer/test", ix, headers={"X-Api-Key": PROWLARR_KEY,
                                                                      "Content-Type": "application/json"}, timeout=90)
                return search(query, indexer_id, retry=False)
            except (urllib.error.URLError, RuntimeError):
                pass
        raise RuntimeError("unreachable right now (Prowlarr paused it after connection errors)")
    return [{"title": r["title"], "size": r.get("size") or 0, "seeders": r.get("seeders") or 0,
             "leechers": r.get("leechers") or 0, "indexer": r.get("indexer"), "date": r.get("publishDate"),
             "info": r.get("infoUrl"), "hash": (r.get("infoHash") or "").lower(),
             "url": r.get("magnetUrl") or r.get("downloadUrl")} for r in rows if r.get("magnetUrl") or r.get("downloadUrl")]


# --- qBittorrent: session cookie, logs in again when it expires ---

_qbit = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))


def qbit(path, data=None):
    for attempt in (1, 2):
        try:
            return http(f"{QBIT}/api/v2/{path}", data, headers={"Referer": QBIT}, opener=_qbit)
        except urllib.error.HTTPError as e:
            if e.code != 403 or attempt == 2:
                raise
            try:  # qBittorrent 4 answers "Ok." / "Fails.", 5 answers 204 on success
                ok = http(f"{QBIT}/api/v2/auth/login", {"username": QBIT_USER, "password": QBIT_PASS},
                          headers={"Referer": QBIT}, opener=_qbit, raw=True)
            except urllib.error.HTTPError:
                ok = "Fails."
            if ok.strip() not in ("Ok.", ""):
                raise RuntimeError("qBittorrent login failed: check QBIT_USER / QBIT_PASS")


def add_torrent(url, tag):
    if url.startswith(PROWLARR):
        url = PROWLARR_FOR_QBIT + url[len(PROWLARR):]
    if qbit("torrents/add", {"urls": url, "tags": tag}) == "Fails.":
        raise RuntimeError("qBittorrent rejected the torrent (already added?)")


def torrents():
    return qbit("torrents/info?tag=magpie")


def torrent_files(h):
    return qbit(f"torrents/files?hash={h}")


def delete_torrent(h):
    qbit("torrents/delete", {"hashes": h, "deleteFiles": "true"})


# --- TMDB ---

_tmdb_cache = {}


def tmdb(path, **params):
    if not TMDB_KEY:
        raise RuntimeError("TMDB_KEY is not set")
    url = f"https://api.themoviedb.org/3/{path}?" + urllib.parse.urlencode({"api_key": TMDB_KEY, **params})
    hit = _tmdb_cache.get(url)
    if hit and hit[0] > time.time():
        return hit[1]
    data = http(url, timeout=15)
    _tmdb_cache[url] = (time.time() + 3600, data)
    return data


def tmdb_search(kind, query, year=None):
    """kind: tv, movie or multi. Results as {kind, id, title, original, year, popularity, poster}."""
    params = {"query": query}
    if year:
        params["first_air_date_year" if kind == "tv" else "year"] = year
    out = []
    for r in tmdb(f"search/{kind}", **params).get("results", []):
        k = r.get("media_type", kind)
        if k not in ("tv", "movie"):
            continue
        date = r.get("first_air_date") or r.get("release_date") or ""
        out.append({"kind": k, "id": r["id"], "title": r.get("name") or r.get("title"),
                    "original": r.get("original_name") or r.get("original_title") or "",
                    "year": int(date[:4]) if date[:4].isdigit() else None, "popularity": r.get("popularity") or 0,
                    "poster": r.get("poster_path")})
    return out


def tmdb_seasons(tv_id):
    return tmdb(f"tv/{tv_id}").get("number_of_seasons") or 0


# --- Ollama: fallback when guessit + TMDB find nothing ---

PROMPT = """Which movie or TV show does this text refer to? It is a torrent release name or a file path.
Text: {text}
Reply with JSON only: {{"title": "official English title", "year": number or null, "type": "movie" or "tv", "season": number or null, "episode": number or null}}"""


SPELL = """Fix the spelling of this movie or TV show search. Keep every word the user meant, only correct typos.
Search: {text}
Reply with JSON only: {{"title": "corrected official title"}}"""


def llm_guess(text, prompt=PROMPT):
    try:
        r = http(f"{OLLAMA}/api/generate", {"model": OLLAMA_MODEL, "prompt": prompt.format(text=text), "format": "json",
                                            "stream": False, "think": False},
                 headers={"Content-Type": "application/json"}, timeout=60)
        g = json.loads(r["response"])
        return g if isinstance(g, dict) and isinstance(g.get("title"), str) and g["title"].strip() else None
    except Exception:
        return None  # the LLM is only a fallback; no answer means "no match"


# --- Jellyfin: tell it which paths changed instead of waiting for a scheduled scan ---

def jellyfin_updated(paths):
    if JELLYFIN_KEY and paths:
        http(f"{JELLYFIN}/Library/Media/Updated", {"Updates": [{"Path": p, "UpdateType": "Created"} for p in paths]},
             headers={"Authorization": f'MediaBrowser Token="{JELLYFIN_KEY}"',  # newer Jellyfin rejects X-Emby-Token
                      "Content-Type": "application/json"})


def discord(webhook, text):
    if webhook:
        http(webhook, {"content": text[:1900]}, headers={"Content-Type": "application/json"})
