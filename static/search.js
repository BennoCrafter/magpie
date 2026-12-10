// Ranked fuzzy search: every query word must match a name word exactly, as a prefix,
// as a substring, with one typo, or as scattered letters (e.g. "lotr"); better matches score higher.
// Names are normalized once (prepare) so a keystroke over ~20k items only does the scoring.

const norm = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function withinOneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else if (a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; } // swapped letters
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const isNumber = (t) => /^\d+$/.test(t); // years etc. must match exactly, no typo tolerance
const isSubsequence = (t, s) => { let i = 0; for (const c of s) if (c === t[i]) i++; return i === t.length; };

function wordScore(t, w) {
  if (w === t) return 10;
  if (w.startsWith(t)) return 6 + (2 * t.length) / w.length;
  if (w.includes(t)) return 3;
  if (t.length >= 4 && !isNumber(t) && (withinOneEdit(t, w) || withinOneEdit(t, w.slice(0, t.length)))) return 2;
  return 0;
}

export function prepare(items) {
  for (const item of items) {
    item._n = norm(item.name);
    item._w = item._n.split(" ");
    item._c = item._n.replaceAll(" ", "");
  }
  return items;
}

function scorePrepared(q, tokens, item) {
  let total = 0;
  for (const t of tokens) {
    let best = 0;
    for (const w of item._w) best = Math.max(best, wordScore(t, w));
    if (best) total += best;
    else if (!isNumber(t) && isSubsequence(t, item._c)) total += 1;
    else return 0;
  }
  if (item._n.includes(q)) total += 5;
  return total - item._n.length / 1000; // tie-break: shorter names first
}

export const score = (query, name) => (norm(query) ? scorePrepared(norm(query), norm(query).split(" "), prepare([{ name }])[0]) : 1);

export function search(query, items) {
  const q = norm(query);
  if (!q) return items;
  if (items.length && items[0]._n === undefined) prepare(items);
  const tokens = q.split(" ");
  const hits = [];
  for (const item of items) {
    const s = scorePrepared(q, tokens, item);
    if (s > 0) hits.push([s, item]);
  }
  return hits.sort((a, b) => b[0] - a[0]).map(([, item]) => item);
}

// "Best match": exact title first (guessit's title for the release equals the search), then text similarity,
// then health; dead torrents (0 seeders) always last. Text alone ties for one-word searches like "obsession".
export function rank(query, rows) {
  const q = norm(query.replace(/\b(s\d{1,2}(\s*e\d{1,3})?|season\s*\d{1,2})\b/gi, " "));
  if (!q) return [...rows].sort((a, b) => b.seeders - a.seeders);
  const scored = rows.map((r) => {
    const text = score(q, r.title);
    const name = norm(r.name || "");
    // same words as the search (allowing a typo) counts as the exact title; extra words ("Fatal Obsession") don't
    const sameWords = name && name.split(" ").length === q.split(" ").length && score(q, name) > 0;
    const title = name === q ? 20 : sameWords ? 15 : name.startsWith(q + " ") || name.endsWith(" " + q) ? 4 : 0;
    return [(r.seeders > 0 ? 1000 : 0) + title + Math.min(text, 25) + 3 * Math.log2(r.seeders + 1), r];
  });
  return scored.filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).map(([, r]) => r);
}

// Season/episode asked for in the search box: "mentalist s6", "s06e03", "season 6".
export function wanted(query) {
  const m = query.match(/\bs(\d{1,2})(?:\s*e(\d{1,3}))?\b|\bseason\s*(\d{1,2})\b/i);
  return m ? { season: +(m[1] || m[3]), episode: m[2] ? +m[2] : null } : null;
}

// Does a result (with guessit's seasons/episodes from the server) contain what was asked for?
// Results without a season (movies, oddly named) stay; season packs count for every episode of their season.
export function fits(r, want) {
  if (!want || !r.seasons?.length) return true;
  if (!r.seasons.includes(want.season)) return false;
  return want.episode == null || !r.episodes?.length || r.seasons.length > 1 || r.episodes.includes(want.episode);
}

// Short scope label from guessit's fields: "Season 6", "S06 · E03", "S04 · E1–24", "Seasons 1–5".
export function scopeLabel(r) {
  const s = r.seasons || [], e = r.episodes || [];
  const pad = (n) => String(n).padStart(2, "0");
  if (s.length > 1) return `Seasons ${Math.min(...s)}–${Math.max(...s)}`;
  if (s.length === 1 && e.length > 1) return `S${pad(s[0])} · E${Math.min(...e)}–${Math.max(...e)}`;
  if (s.length === 1 && e.length === 1) return `S${pad(s[0])} · E${pad(e[0])}`;
  if (s.length === 1) return `Season ${s[0]}`;
  if (e.length) return `E${pad(e[0])}`;
  return r.kind === "movie" ? "Movie" : "";
}

// What a release is, from its name: scope (season/episodes), quality, source, audio vs subtitle languages, group.
const LANGS = {
  DE: /^(german|deu|ger|deutsch)$/, EN: /^(eng|english)$/, IT: /^(ita|italian)$/, FR: /^(fre|fra|french|vff|truefrench)$/,
  ES: /^(spa|spanish|esp|latino|castellano)$/, RU: /^(rus|russian)$/, JA: /^(jpn|jap|japanese)$/, KO: /^(kor|korean)$/,
  HI: /^(hin|hindi)$/, PT: /^(por|portuguese)$/, NL: /^(dut|dutch|nld)$/, PL: /^(pol|polish)$/, MULTI: /^(multi|dual)$/,
};
const SHORT = { de: "DE", en: "EN", it: "IT", fr: "FR", es: "ES", nl: "NL", pt: "PT", pl: "PL", ru: "RU" };
const SUB_MARK = /^(sub|subs|subbed|subtitles?|softsub|hardsub|vostfr)$/;
const SOURCES = [["Remux", /^remux$/], ["BluRay", /^(bluray|blu ray|bdrip|brrip|bdremux)$/], ["WEB-DL", /^web ?dl$/],
  ["WEBRip", /^webrip$/], ["HDTV", /^hdtv$/], ["DVD", /^(dvdrip|dvd)$/], ["CAM", /^(cam|hdcam|ts|telesync|hdts)$/]];
const KNOWN = /^(\d{3,4}p|4k|uhd|x26[45]|h26[45]|hevc|avc|av1|hdr\d*|dv|web|dl|rip|webrip|bluray|aac\d*|ac3|eac3|ddp?\d*|dts|flac|atmos|10bit|8bit|amzn|nf|dsnp|hmax|atvp|proper|repack|complete|sub|subs|season|s\d+.*|e\d+.*|\d+)$/;

const lang = (w) => Object.keys(LANGS).find((k) => LANGS[k].test(w));

export function describe(title) {
  const t = title.toLowerCase().replace(/[._\[\]()+]+/g, " ").replace(/\s+/g, " ").trim();
  const words = t.replace(/-/g, " ").split(" ");

  let scope = "";
  let m;
  if ((m = t.match(/\bs(\d{1,2}) ?(?:-|to) ?s?(\d{1,2})\b/))) scope = `Seasons ${+m[1]}–${+m[2]}`;
  else if ((m = t.match(/\bs(\d{1,2}) ?e(\d{1,3})(?: ?- ?e?(\d{1,3}))?\b/)))
    scope = `S${m[1].padStart(2, "0")} · ` + (m[3] ? `E${+m[2]}–${+m[3]}` : `E${m[2].padStart(2, "0")}`);
  else if ((m = t.match(/\b(?:s|season )(\d{1,2})\b/))) scope = `Season ${+m[1]}`;
  else if (/\bcomplete\b/.test(t)) scope = "Complete";

  const res = /\b(2160p|4k|uhd)\b/.test(t) ? "2160p" : (t.match(/\b(1080p|720p|576p|480p)\b/) || [])[1] || "";
  const codec = /\b(x265|h 265|h265|hevc)\b/.test(t) ? "x265" : /\b(x264|h 264|h264|avc)\b/.test(t) ? "x264" : /\bav1\b/.test(t) ? "AV1" : "";
  const hdr = /\b(dv|dovi|dolby vision)\b/.test(t) ? "DV" : /\bhdr(10)?\b/.test(t) ? "HDR" : "";
  const joined = words.join(" ");
  const source = (SOURCES.find(([, re]) => joined.split(" ").some((w, i, a) => re.test(w) || re.test(`${w} ${a[i + 1] || ""}`))) || [""])[0];

  // "ITA ENG SUB ENG ITA": languages after a SUB marker are subtitles; "Korean ENG SUB" puts one language just before it
  const audio = [], subs = [];
  let afterSub = false;
  words.forEach((w, i) => {
    if (SUB_MARK.test(w)) { afterSub = true; return; }
    if (/^(esubs?|engsubs?)$/.test(w)) { subs.push("EN"); return; }
    if (/^msubs?$/.test(w)) { subs.push("MULTI"); return; }
    // two-letter codes ("NL Subs") only count next to a SUB marker; alone they collide with words like "it"
    const l = lang(w) || (SUB_MARK.test(words[i + 1] || "") || afterSub ? SHORT[w] : undefined);
    if (!l) return;
    const subNext = SUB_MARK.test(words[i + 1] || "") && !words.slice(i + 2).some(lang);
    (afterSub || subNext ? subs : audio).push(l);
  });

  // release group: "...x265-NeoNoir" or a trailing unknown word ("... Lullozzo")
  const dash = title.match(/-([A-Za-z0-9]{2,20})(?:\.[a-z0-9]{2,4})?$/);
  const last = title.trim().split(/[\s.]+/).pop();
  const group = dash ? dash[1] : last && /^[A-Za-z][A-Za-z0-9]{2,19}$/.test(last) && !KNOWN.test(last.toLowerCase()) && !lang(last.toLowerCase()) ? last : "";

  return { scope, res, codec, hdr, source, audio: [...new Set(audio)], subs: [...new Set(subs)], group };
}
