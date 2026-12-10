// Result filters and sort orders as tables: the toolbar is drawn from them and view() applies them.
// A filter's value "" means "Any". `setting` names its default in Settings → Search.
import type { Release } from "./api";
import { rank } from "./rank";

export type Option = [value: string, label: string];
export type FilterState = Record<string, string>;

type Filter = {
  key: string;
  label: string;
  setting?: "resolution" | "language";
  options: (rows: Release[], selected: string) => Option[];
  test: (r: Release, value: string) => boolean;
};

const ANY: Option = ["", "Any"];

export const FILTERS: Filter[] = [
  {
    key: "res",
    label: "Quality",
    setting: "resolution",
    options: () => [ANY, ["2160p", "4K"], ["1080p", "1080p"], ["720p", "720p"]],
    test: (r, v) => r.d.res === v,
  },
  {
    key: "lang",
    label: "Audio",
    setting: "language",
    // languages found in the current results, plus the selected one so it never disappears
    options: (rows, v) => {
      const found = new Set([v, ...rows.flatMap((r) => r.d.audio)]);
      const shown = [...found].filter((l) => l && (l !== "MULTI" || l === v)).sort();
      return [ANY, ...shown.map((l): Option => [l, l])];
    },
    test: (r, v) => r.d.audio.includes(v) || r.d.audio.includes("MULTI"),
  },
  {
    key: "codec",
    label: "Codec",
    options: () => [ANY, ["x265", "x265"], ["x264", "x264"]],
    test: (r, v) => r.d.codec === v,
  },
];

type Sort = { key: string; label: string; sort?: (rows: Release[], query: string) => Release[]; by?: (r: Release) => number };

export const SORTS: Sort[] = [
  { key: "relevance", label: "Best match", sort: (rows, query) => rank(query, rows) },
  { key: "seeders", label: "Seeders", by: (r) => r.seeders },
  { key: "size", label: "Size", by: (r) => r.size },
  { key: "newest", label: "Newest", by: (r) => Date.parse(r.date || "") || 0 },
];

/** state: { [filter key]: value, sort: sort key } */
export function view(rows: Release[], state: FilterState, query: string) {
  const kept = rows.filter((r) => FILTERS.every((f) => !state[f.key] || f.test(r, state[f.key])));
  const s = SORTS.find((s) => s.key === state.sort) || SORTS[0];
  if (s.sort) return s.sort(kept, query);
  const by = s.by as (r: Release) => number;
  return kept.sort((a, b) => by(b) - by(a));
}
