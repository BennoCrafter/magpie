"""Self-check for naming, matching and the job flow, with fake TMDB/qBittorrent: venv/bin/python test_grabbr.py"""

import os
import tempfile
from pathlib import Path

tmp = Path(tempfile.mkdtemp())
os.environ.update(GRABBR_DATA=str(tmp / "data"), DOWNLOADS=str(tmp / "media/downloads"),
                  LIBRARY=str(tmp / "media/library"), QBIT_DOWNLOADS="/downloads")
import clients  # noqa: E402
import identify  # noqa: E402
import jobs  # noqa: E402

GB = 1 << 30
TMDB = {
    ("tv", "Dexter Resurrection"): [{"kind": "tv", "id": 259909, "title": "Dexter: Resurrection", "original": "", "year": 2025, "popularity": 90, "poster": None}],
    ("movie", "Dune"): [{"kind": "movie", "id": 438631, "title": "Dune", "original": "", "year": 2021, "popularity": 80, "poster": None},
                        {"kind": "movie", "id": 841, "title": "Dune", "original": "", "year": 1984, "popularity": 20, "poster": None}],
}
clients.tmdb_search = lambda kind, q, year=None: [dict(r) for r in TMDB.get((kind, q), []) if not year or r["year"] == year]
clients.tmdb_seasons = lambda _id: 2
clients.llm_guess = lambda text, prompt=None: None
clients.jellyfin_updated = lambda paths: updated.extend(paths)
updated, deleted, notes = [], [], []
clients.discord = lambda hook, text: notes.append(text)

# --- identify ---
m = identify.identify("Dexter.Resurrection.S02E05-06.1080p.AMZN.WEB-DL.ITA.ENG.DDP5")
assert (m["id"], m["season"], m["confidence"]) == (259909, 2, "high"), m
m2 = identify.identify("Dune.1080p.WEB")
assert m2["confidence"] == "medium" and "no year" in m2["reasons"][0], m2
assert identify.identify("Dune.2021.2160p")["confidence"] == "high"
assert identify.identify("Dexter.Resurrection.S07E01.1080p")["confidence"] == "low"  # TMDB knows 2 seasons
assert identify.identify("Totally.Unknown.Thing.1080p")["id"] is None
assert identify.safe('Dexter: Resurrection') == "Dexter - Resurrection"
assert identify.release_info("The Mentalist S05 MULTi 1080p AMZN WEB DL REPACK DDP2 0 H264 Ralf")["seasons"] == [5]
assert identify.release_info("Breaking Bad S01-S05 Complete 1080p")["seasons"] == [1, 2, 3, 4, 5]
r = identify.release_info("The Mentalist (2011) S4E01-24 WEBRip 1080p HEVC")
assert r["seasons"] == [4] and len(r["episodes"]) == 24, r
assert identify.release_info("Inception.2010.1080p.BluRay")["kind"] == "movie"

# --- plan: reuses the existing old-style folder, names episodes, keeps subtitle language, skips samples ---
lib = tmp / "media/library"
(lib / "shows/Dexter - Resurrection (2025)/Season 02").mkdir(parents=True)
pack = "Dexter Resurrection S02 1080p"
files = [{"name": f"{pack}/Dexter.Resurrection.S02E01.1080p.mkv", "size": GB},
         {"name": f"{pack}/Dexter.Resurrection.S02E02.1080p.mkv", "size": GB},
         {"name": f"{pack}/Dexter.Resurrection.S02E02.1080p.deu.forced.srt", "size": 50_000},
         {"name": f"{pack}/Sample/sample.mkv", "size": 30 << 20},
         {"name": f"{pack}/Bonus.mkv", "size": GB},
         {"name": f"{pack}/info.nfo", "size": 1000}]
rows = {r["name"].split("/")[-1]: r for r in identify.plan(m, files, lib)}
assert rows["Dexter.Resurrection.S02E01.1080p.mkv"]["dest"] == \
    "shows/Dexter - Resurrection (2025)/Season 02/Dexter - Resurrection (2025) S02E01.mkv", rows
assert rows["Dexter.Resurrection.S02E02.1080p.deu.forced.srt"]["dest"].endswith("S02E02.deu.forced.srt")
assert rows["sample.mkv"]["skip"] and rows["info.nfo"]["skip"]
assert rows["Bonus.mkv"]["dest"] is None and rows["Bonus.mkv"]["confidence"] == "low"  # no episode number: needs a fix
assert identify.overall(list(rows.values())) == "low"
new = identify.plan({**m2, "id": 438631, "year": 2021, "title": "Dune"}, [{"name": "Dune.2021.mkv", "size": GB}], lib)
assert new[0]["dest"] == "movies/Dune (2021) [tmdbid-438631]/Dune (2021).mkv", new

# --- job flow with a fake qBittorrent ---
torrent = {"hash": "abc", "tags": "grabbr, g1", "state": "downloading", "progress": 0.5, "dlspeed": 1000, "eta": 60,
           "total_size": 2 * GB, "save_path": "/downloads/"}
clients.add_torrent = lambda url, tag: None
clients.torrents = lambda: [torrent]
clients.torrent_files = lambda h: files
clients.delete_torrent = lambda h: deleted.append(h)
src = tmp / "media/downloads" / pack
src.mkdir(parents=True)
for f in files:
    (tmp / "media/downloads" / f["name"]).parent.mkdir(parents=True, exist_ok=True)
    (tmp / "media/downloads" / f["name"]).write_text(f["name"])

jid = jobs.add("Dexter.Resurrection.S02.1080p", "magnet:?xt=urn:btih:abc")
jobs.sync()
j = jobs.job(jid)
assert j["status"] == "downloading" and j["hash"] == "abc" and j["match"]["id"] == 259909 and len(j["files"]) == 6, j

torrent.update(state="uploading", progress=1)
jobs.sync()
j = jobs.job(jid)
assert j["status"] == "review", j  # Bonus.mkv has no episode number -> low -> wait for the user
assert any("Needs review" in n for n in notes), notes

jobs.rematch(jid, {"files": [{"name": f"{pack}/Bonus.mkv", "season": 2, "episodes": [3]}]})
j = jobs.job(jid)
assert j["status"] == "linked" and len(j["linked"]) == 4, j
ep1 = lib / "shows/Dexter - Resurrection (2025)/Season 02/Dexter - Resurrection (2025) S02E01.mkv"
assert ep1.stat().st_ino == (src / "Dexter.Resurrection.S02E01.1080p.mkv").stat().st_ino  # a hardlink, not a copy
assert (lib / "shows/Dexter - Resurrection (2025)/Season 02/Dexter - Resurrection (2025) S02E03.mkv").exists()
assert updated and updated[0].startswith("/media/shows/"), updated

torrent.update(state="stoppedUP")  # share limit reached
jobs.sync()
assert deleted == ["abc"] and jobs.job(jid)["cleaned"] == 1

jobs.unlink(jid)
assert not ep1.exists() and jobs.job(jid)["linked"] == []
assert (lib / "shows").is_dir()  # empty show folders go, the library root stays

# --- a confident pack: finished episodes reach the library while the rest still downloads ---
pack2 = "Dexter Resurrection S02 720p"
files2 = [{"name": f"{pack2}/Dexter.Resurrection.S02E0{n}.720p.mkv", "size": GB, "progress": 0} for n in (4, 5)]
torrent2 = dict(torrent, hash="def", tags="grabbr, g2", state="downloading", progress=0.5)
clients.torrents = lambda: [torrent2]
clients.torrent_files = lambda h: files2
for f in files2:
    (tmp / "media/downloads" / f["name"]).parent.mkdir(parents=True, exist_ok=True)
    (tmp / "media/downloads" / f["name"]).write_text(f["name"])
jobs.save_settings({"notify": {"review": True, "stalled": True, "failed": True, "added": True}})
jid2 = jobs.add("Dexter.Resurrection.S02.720p", "magnet:?xt=urn:btih:def")
jobs.sync()
assert jobs.job(jid2)["linked"] in (None, []), jobs.job(jid2)  # nothing finished yet
files2[0]["progress"] = 1
jobs.sync()
j = jobs.job(jid2)
assert any("In Jellyfin now" in n and "S02E04" in n for n in notes), notes
# the old folder was emptied by unlink above, so this lands in a new id-tagged folder
assert j["status"] == "downloading" and j["linked"] == [
    "shows/Dexter - Resurrection (2025) [tmdbid-259909]/Season 02/Dexter - Resurrection (2025) S02E04.mkv"], j
assert (lib / j["linked"][0]).exists()
files2[1]["progress"] = 1
torrent2.update(state="uploading", progress=1)
jobs.sync()
j = jobs.job(jid2)
assert j["status"] == "linked" and len(j["linked"]) == 2, j

# --- settings and login ---
for bad in [{"link_policy": "sometimes"}, {"discord_webhook": "http://evil"}, {"username": "ben"}, {"stalled_hours": "x"}]:
    try:
        jobs.save_settings(bad)
        raise AssertionError(f"accepted {bad}")
    except ValueError:
        pass
assert jobs.check_login("", "")  # no login configured
s = jobs.save_settings({"username": "ben", "password": "pw"})
assert s["auth"] and s["password"] == ""
assert jobs.check_login("ben", "pw") and not jobs.check_login("ben", "nope") and not jobs.check_login("", "")
jobs.save_settings({"username": ""})
assert jobs.check_login("", "")
try:
    jobs.add("x", "file:///etc/passwd")
    raise AssertionError("accepted a file url")
except ValueError:
    pass
print("grabbr ok")
