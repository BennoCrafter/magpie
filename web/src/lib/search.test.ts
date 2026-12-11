// @ts-nocheck -- fixtures are partial releases, only the fields each function reads
// Ranking, release badges and filters: pnpm test
import assert from "node:assert";
import { test } from "vitest";
import { FILTERS, view } from "./filters";
import { fits, rank, score, wanted } from "./rank";
import { describe, scopeLabel } from "./release";

test("ranking, badges and filters", () => {
  const items = ["The.Lord.of.the.Rings.2001/", "Lord.of.War.2005/", "Inception (2010)/", "Interstellar.2014/", "Amélie (2001)/"];
  const best = (q) => items.filter((n) => score(q, n) > 0).sort((a, b) => score(q, b) - score(q, a))[0];
  assert.equal(best("lord rings"), "The.Lord.of.the.Rings.2001/");
  assert.equal(best("inceptoin"), "Inception (2010)/");   // typo
  assert.equal(best("lotr"), "The.Lord.of.the.Rings.2001/"); // scattered letters
  assert.equal(best("amelie"), "Amélie (2001)/");           // accents
  assert.equal(score("xyzq", "Inception"), 0);
  const d = (t) => describe(t);
  let r = d("The Mentalist (2011) S4E01-24 WEBRip 1080p HEVC AAC ITA ENG SUB ENG ITA Lullozzo");
  assert.deepEqual([r.scope, r.res, r.codec, r.source, r.audio, r.subs, r.group],
    ["S04 · E1–24", "1080p", "x265", "WEBRip", ["IT", "EN"], ["EN", "IT"], "Lullozzo"]);
  r = d("Dexter.Resurrection.S02E05.Out.of.the.Past.1080p.WEBRip.10Bit.DDP5.1.x265-NeoNoir");
  assert.deepEqual([r.scope, r.source, r.group, r.audio], ["S02 · E05", "WEBRip", "NeoNoir", []]);
  r = d("Dexter Resurrection S02 AMZN DV HDR WEB DL 2160p German");
  assert.deepEqual([r.scope, r.res, r.hdr, r.source, r.audio], ["Season 2", "2160p", "DV", "WEB-DL", ["DE"]]);
  r = d("Some Korean Drama E01 720p ENG SUB");
  assert.deepEqual([r.audio, r.subs], [["KO"], ["EN"]]);  // Korean audio, English subtitles
  r = d("Breaking Bad S01-S05 Complete 1080p BluRay x264 ESub");
  assert.deepEqual([r.scope, r.source, r.subs], ["Seasons 1–5", "BluRay", ["EN"]]);
  assert.equal(d("Inception.2010.1080p.BluRay.x264-SPARKS").scope, "");
  assert.equal(d("Movie 2020 HDCAM x264").source, "CAM");
  assert.deepEqual(d("The Mentalist S04E24 HDTV NL Subs StRaLa").subs, ["NL"]);
  assert.deepEqual(d("It Follows 2014 1080p").audio, []);
  assert.deepEqual(wanted("Mentalist S6"), { season: 6, episode: null });
  assert.deepEqual(wanted("dexter s02e05"), { season: 2, episode: 5 });
  assert.deepEqual(wanted("dexter season 3"), { season: 3, episode: null });
  assert.equal(wanted("inception"), null);
  const w6 = wanted("mentalist s6"), w6e3 = wanted("mentalist s06e03");
  assert.equal(fits({ seasons: [5], episodes: [] }, w6), false);
  assert.equal(fits({ seasons: [6], episodes: [] }, w6), true);
  assert.equal(fits({ seasons: [1, 2, 3, 4, 5, 6, 7], episodes: [] }, w6e3), true);   // complete series
  assert.equal(fits({ seasons: [6], episodes: [] }, w6e3), true);                     // season pack
  assert.equal(fits({ seasons: [6], episodes: [4] }, w6e3), false);
  assert.equal(fits({ seasons: [], episodes: [] }, w6), true);                         // unknown: keep
  assert.equal(scopeLabel({ seasons: [4], episodes: Array.from({ length: 24 }, (_, i) => i + 1) }), "S04 · E1–24");
  assert.equal(scopeLabel({ seasons: [1, 2, 3, 4, 5], episodes: [] }), "Seasons 1–5");
  assert.equal(scopeLabel({ seasons: [6], episodes: [3] }), "S06 · E03");
  assert.equal(scopeLabel({ seasons: [], episodes: [], kind: "movie" }), "Movie");
  const pool = [
    { title: "Murder Obsession (1981) [720p] [BluRay]", name: "Murder Obsession", seeders: 0 },
    { title: "Fatal.Obsession.2019.1080p.WEB", name: "Fatal Obsession", seeders: 200 },
    { title: "Obsession.1976.1080p.BluRay", name: "Obsession", seeders: 5 },
    { title: "Obsession 2023 S01 1080p WEB", name: "Obsession", seeders: 50 },
  ];
  assert.deepEqual(rank("obsession", pool).map((r) => r.title), [
    "Obsession 2023 S01 1080p WEB", "Obsession.1976.1080p.BluRay", "Fatal.Obsession.2019.1080p.WEB", "Murder Obsession (1981) [720p] [BluRay]"]);
  assert.equal(rank("obsesion", pool)[0].title, "Obsession 2023 S01 1080p WEB");  // typo still finds the exact title
  assert.equal(rank("obsession s1", pool)[0].title, "Obsession 2023 S01 1080p WEB"); // season token is not part of the title
  const rm = [
    { title: "Rick.and.Morty.S09E02.1080p.x265-ELiTE", name: "Rick and Morty", seeders: 5000, seasons: [9], episodes: [2] },
    { title: "Rick and Morty (2013) S09 (1080p Bluray x265)", name: "Rick and Morty", seeders: 171, seasons: [9], episodes: [] },
    { title: "Rick and Morty (2013) S01 S09 (1080p Bluray x265)", name: "Rick and Morty", seeders: 43, seasons: [1, 9], episodes: [] },
  ];
  assert.equal(rank("rick and morty s9", rm)[0].seasons.length + rank("rick and morty s9", rm)[0].episodes.length, 1); // season pack first
  assert.equal(rank("rick and morty s9e2", rm)[0].episodes[0], 2); // the asked episode first
  const rows = [
    { title: "A", seeders: 9, size: 1, d: describe("Show S01 1080p x265 German") },
    { title: "B", seeders: 3, size: 5, d: describe("Show S01 2160p x264 MULTi") },
    { title: "C", seeders: 6, size: 3, d: describe("Show S01 720p x264 ITA") },
  ];
  const titles = (state) => view([...rows], state, "").map((r) => r.title);
  assert.deepEqual(titles({ sort: "size" }), ["B", "C", "A"]);
  assert.deepEqual(titles({ sort: "relevance" }), ["A", "C", "B"]);           // no query: by seeders
  assert.deepEqual(titles({ res: "1080p", sort: "seeders" }), ["A"]);
  assert.deepEqual(titles({ lang: "DE", sort: "seeders" }), ["A", "B"]);      // MULTI counts for every language
  assert.deepEqual(titles({ codec: "x264", lang: "IT", sort: "seeders" }), ["C", "B"]);
  const audio = FILTERS.find((f) => f.key === "lang").options(rows, "");
  assert.deepEqual(audio.map(([v]) => v), ["", "DE", "IT"]);
});
