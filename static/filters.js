// Result filters and sort orders as tables: the toolbar is drawn from them and view() applies them.
// A filter's value "" means "Any". `setting` names its default in Settings → Default filters.
import { rank } from "./rank.js";

const ANY = ["", "Any"];

export const FILTERS = [
  {
    key: "res", label: "Quality", setting: "resolution",
    options: () => [ANY, ["2160p", "4K"], ["1080p", "1080p"], ["720p", "720p"]],
    test: (r, v) => r.d.res === v,
  },
  {
    key: "lang", label: "Audio", setting: "language",
    // languages found in the current results, plus the selected one so it never disappears
    options: (rows, v) => [ANY, ...[...new Set([v, ...rows.flatMap((r) => r.d.audio)])].filter((l) => l && (l !== "MULTI" || l === v)).sort().map((l) => [l, l])],
    test: (r, v) => r.d.audio.includes(v) || r.d.audio.includes("MULTI"),
  },
  {
    key: "codec", label: "Codec",
    options: () => [ANY, ["x265", "x265"], ["x264", "x264"]],
    test: (r, v) => r.d.codec === v,
  },
];

export const SORTS = [
  { key: "relevance", label: "Best match", sort: (rows, query) => rank(query, rows) },
  { key: "seeders", label: "Seeders", by: (r) => r.seeders },
  { key: "size", label: "Size", by: (r) => r.size },
  { key: "newest", label: "Newest", by: (r) => Date.parse(r.date) || 0 },
];

// state: { [filter key]: value, sort: sort key }
export function view(rows, state, query) {
  const kept = rows.filter((r) => FILTERS.every((f) => !state[f.key] || f.test(r, state[f.key])));
  const s = SORTS.find((s) => s.key === state.sort) || SORTS[0];
  return s.sort ? s.sort(kept, query) : kept.sort((a, b) => s.by(b) - s.by(a));
}
