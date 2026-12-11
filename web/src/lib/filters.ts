// Sort orders, and the server's filters (GET /api/filters) applied to the rows the search streamed.
// A filter's value "" means "Any".
import type { FilterDef, Release } from "./api";

export type Option = [value: string, label: string];
export type FilterState = Record<string, string>;

const ANY: Option = ["", "Any"];

export const SORTS: { key: string; label: string; by: (r: Release) => number }[] = [
  { key: "relevance", label: "Best match", by: (r) => r.score },
  { key: "seeders", label: "Seeders", by: (r) => r.seeders },
  { key: "size", label: "Size", by: (r) => r.size },
  { key: "newest", label: "Newest", by: (r) => Date.parse(r.date || "") || 0 },
];

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function passes(r: Release, f: FilterDef, value: string) {
  if (f.words) {
    // "web rip" matches "WEB.Rip" and "web-rip" too
    const name = ` ${plain(r.title)} `;
    const hit = f.words.some((w) => name.includes(` ${plain(w)} `));
    return f.hide ? !hit : hit;
  }
  const v = r.meta[f.field];
  return Array.isArray(v) ? v.includes(value) || f.always.some((a) => v.includes(a)) : v === value || f.always.includes(v as string);
}

/** A filter's choices; from_results ones only offer what the results have, plus the selected one so it never disappears. */
export function options(f: FilterDef, rows: Release[], selected: string): Option[] {
  if (!f.from_results) return [ANY, ...f.choices];
  const found = new Set([selected, ...rows.flatMap((r) => [r.meta[f.field]].flat() as string[])]);
  return [ANY, ...[...found].filter((v) => v && !f.always.includes(v)).sort().map((v): Option => [v, v])];
}

export function view(rows: Release[], defs: FilterDef[], state: FilterState) {
  const kept = rows.filter((r) => defs.every((f) => !state[f.key] || passes(r, f, state[f.key])));
  const by = (SORTS.find((s) => s.key === state.sort) || SORTS[0]).by;
  return kept.sort((a, b) => by(b) - by(a));
}
