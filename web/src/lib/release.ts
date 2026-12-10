// What a release is, from its name and the server's guessit fields: scope, quality, source, languages, group.
import type { Release } from "./api";

export type Description = {
  scope: string;
  res: string;
  codec: string;
  hdr: string;
  source: string;
  audio: string[];
  subs: string[];
  group: string;
};

const pad = (n: number | string) => String(n).padStart(2, "0");

/** Short scope label from guessit's fields: "Season 6", "S06 · E03", "S04 · E1–24", "Seasons 1–5". */
export function scopeLabel(r: Pick<Release, "seasons" | "episodes" | "kind">) {
  const s = r.seasons || [];
  const e = r.episodes || [];
  if (s.length > 1) return `Seasons ${Math.min(...s)}–${Math.max(...s)}`;
  if (s.length === 1 && e.length > 1) return `S${pad(s[0])} · E${Math.min(...e)}–${Math.max(...e)}`;
  if (s.length === 1 && e.length === 1) return `S${pad(s[0])} · E${pad(e[0])}`;
  if (s.length === 1) return `Season ${s[0]}`;
  if (e.length) return `E${pad(e[0])}`;
  return r.kind === "movie" ? "Movie" : "";
}

// describe(): badges parsed from the release name itself.
export const LANGS: Record<string, RegExp> = {
  DE: /^(german|deu|ger|deutsch)$/,
  EN: /^(eng|english)$/,
  IT: /^(ita|italian)$/,
  FR: /^(fre|fra|french|vff|truefrench)$/,
  ES: /^(spa|spanish|esp|latino|castellano)$/,
  RU: /^(rus|russian)$/,
  JA: /^(jpn|jap|japanese)$/,
  KO: /^(kor|korean)$/,
  HI: /^(hin|hindi)$/,
  PT: /^(por|portuguese)$/,
  NL: /^(dut|dutch|nld)$/,
  PL: /^(pol|polish)$/,
  MULTI: /^(multi|dual)$/,
};
const SHORT: Record<string, string> = {
  de: "DE",
  en: "EN",
  it: "IT",
  fr: "FR",
  es: "ES",
  nl: "NL",
  pt: "PT",
  pl: "PL",
  ru: "RU",
};
const SUB_MARK = /^(sub|subs|subbed|subtitles?|softsub|hardsub|vostfr)$/;
const SOURCES: [string, RegExp][] = [
  ["Remux", /^remux$/],
  ["BluRay", /^(bluray|blu ray|bdrip|brrip|bdremux)$/],
  ["WEB-DL", /^web ?dl$/],
  ["WEBRip", /^webrip$/],
  ["HDTV", /^hdtv$/],
  ["DVD", /^(dvdrip|dvd)$/],
  ["CAM", /^(cam|hdcam|ts|telesync|hdts)$/],
];
const KNOWN =
  /^(\d{3,4}p|4k|uhd|x26[45]|h26[45]|hevc|avc|av1|hdr\d*|dv|web|dl|rip|webrip|bluray|aac\d*|ac3|eac3|ddp?\d*|dts|flac|atmos|10bit|8bit|amzn|nf|dsnp|hmax|atvp|proper|repack|complete|sub|subs|season|s\d+.*|e\d+.*|\d+)$/;

const lang = (w: string) => Object.keys(LANGS).find((k) => LANGS[k].test(w));

function describeScope(t: string) {
  let m: RegExpMatchArray | null;
  if ((m = t.match(/\bs(\d{1,2}) ?(?:-|to) ?s?(\d{1,2})\b/))) return `Seasons ${+m[1]}–${+m[2]}`;
  if ((m = t.match(/\bs(\d{1,2}) ?e(\d{1,3})(?: ?- ?e?(\d{1,3}))?\b/)))
    return `S${pad(m[1])} · ${m[3] ? `E${+m[2]}–${+m[3]}` : `E${pad(m[2])}`}`;
  if ((m = t.match(/\b(?:s|season )(\d{1,2})\b/))) return `Season ${+m[1]}`;
  if (/\bcomplete\b/.test(t)) return "Complete";
  return "";
}

/** "ITA ENG SUB ENG ITA": languages after a SUB marker are subtitles; "Korean ENG SUB" puts one just before it. */
function languages(words: string[]) {
  const audio: string[] = [];
  const subs: string[] = [];
  let afterSub = false;
  words.forEach((w, i) => {
    if (SUB_MARK.test(w)) {
      afterSub = true;
      return;
    }
    if (/^(esubs?|engsubs?)$/.test(w)) return subs.push("EN");
    if (/^msubs?$/.test(w)) return subs.push("MULTI");
    // two-letter codes ("NL Subs") only count next to a SUB marker; alone they collide with words like "it"
    const nextIsSub = SUB_MARK.test(words[i + 1] || "");
    const l = lang(w) || (nextIsSub || afterSub ? SHORT[w] : undefined);
    if (!l) return;
    const subNext = nextIsSub && !words.slice(i + 2).some(lang);
    (afterSub || subNext ? subs : audio).push(l);
  });
  return { audio: [...new Set(audio)], subs: [...new Set(subs)] };
}

/** Release group: "...x265-NeoNoir" or a trailing unknown word ("... Lullozzo"). */
function releaseGroup(title: string) {
  const dash = title.match(/-([A-Za-z0-9]{2,20})(?:\.[a-z0-9]{2,4})?$/);
  if (dash) return dash[1];
  const last = title.trim().split(/[\s.]+/).pop() || "";
  const plausible = /^[A-Za-z][A-Za-z0-9]{2,19}$/.test(last);
  return plausible && !KNOWN.test(last.toLowerCase()) && !lang(last.toLowerCase()) ? last : "";
}

export function describe(title: string): Description {
  const t = title
    .toLowerCase()
    .replace(/[._[\]()+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = t.replace(/-/g, " ").split(" ");

  const res = /\b(2160p|4k|uhd)\b/.test(t) ? "2160p" : t.match(/\b(1080p|720p|576p|480p)\b/)?.[1] || "";
  const codec = /\b(x265|h 265|h265|hevc)\b/.test(t)
    ? "x265"
    : /\b(x264|h 264|h264|avc)\b/.test(t)
      ? "x264"
      : /\bav1\b/.test(t)
        ? "AV1"
        : "";
  const hdr = /\b(dv|dovi|dolby vision)\b/.test(t) ? "DV" : /\bhdr(10)?\b/.test(t) ? "HDR" : "";
  const isSource = (re: RegExp) => words.some((w, i) => re.test(w) || re.test(`${w} ${words[i + 1] || ""}`));
  const source = SOURCES.find(([, re]) => isSource(re))?.[0] || "";

  return { scope: describeScope(t), res, codec, hdr, source, ...languages(words), group: releaseGroup(title) };
}
