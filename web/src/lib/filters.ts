// Sort orders, and the server's filters (GET /api/filters) applied to the rows the search streamed.
// A filter holds the values picked, any of which a release may have; [] means "Any".
import type { FilterDef } from "./types";
import type { Release } from "./types";

export type Option = [value: string, label: string];
export type FilterState = Record<string, string[]>;

export const SORTS: { key: string; label: string; by: (r: Release) => number }[] = [
  { key: "relevance", label: "Best match", by: (r) => r.score },
  { key: "seeders", label: "Seeders", by: (r) => r.seeders },
  { key: "size", label: "Size", by: (r) => r.size },
  { key: "newest", label: "Newest", by: (r) => Date.parse(r.date || "") || 0 },
];

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function passes(r: Release, f: FilterDef, picked: string[]) {
  if (f.words) {
    // "web rip" matches "WEB.Rip" and "web-rip" too
    const name = ` ${plain(r.title)} `;
    const hit = f.words.some((w) => name.includes(` ${plain(w)} `));
    return f.hide ? !hit : hit;
  }
  const has = [r.meta[f.field]].flat() as string[];
  return has.some((v) => picked.includes(v) || f.always.includes(v));
}

/** A filter's choices; from_results ones only offer what the results have, plus the selected ones so they never disappear. */
export function options(f: FilterDef, rows: Release[], selected: string[]): Option[] {
  if (!f.from_results) return f.choices;
  const found = new Set([...selected, ...rows.flatMap((r) => [r.meta[f.field]].flat() as string[])]);
  return [...found].filter((v) => v && !f.always.includes(v)).sort().map((v): Option => [v, v]);
}

export function view(rows: Release[], defs: FilterDef[], state: FilterState, sort: string) {
  const kept = rows.filter((r) => defs.every((f) => !state[f.key]?.length || passes(r, f, state[f.key])));
  const by = (SORTS.find((s) => s.key === sort) || SORTS[0]).by;
  return kept.sort((a, b) => by(b) - by(a));
}
