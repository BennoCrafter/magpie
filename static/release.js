// What a release is, from its name and the server's guessit fields: scope, quality, source, languages, group.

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

// describe(): badges parsed from the release name itself.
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
