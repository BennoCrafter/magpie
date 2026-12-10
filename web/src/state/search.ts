// The search: every indexer is asked on its own, so fast ones show results right away, and a second query with
// typos fixed (from /api/suggest) runs alongside. Results from both are merged and deduplicated.
import { createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { api, type Indexer, type Release } from "../lib/api";
import { FILTERS, type FilterState, SORTS, view } from "../lib/filters";
import { fits, type Wanted, wanted } from "../lib/rank";
import { describe } from "../lib/release";
import { settings } from "./settings";

export type LogLine = { at: number; text: string; kind: "info" | "ok" | "error" };
export type IndexerStatus = { count: number; error?: string; pending: number }; // pending: requests still out

export const [query, setQuery] = createSignal(""); // the search that ran, "" before the first one
export const [results, setResults] = createSignal<Release[]>([]);
export const [indexers, setIndexers] = createSignal<Indexer[]>([]);
export const [status, setStatus] = createStore<Record<number, IndexerStatus>>({});
export const [filters, setFilters] = createStore<FilterState>({ sort: SORTS[0].key });
export const [showOther, setShowOther] = createSignal(false);
const [rankQuery, setRankQuery] = createSignal("");
const [want, setWant] = createSignal<Wanted | null>(null);

let searchId = 0;

const [busy, setBusy] = createSignal(false);
/** What the current search did, step by step (Settings → Search → Search log). */
export const [log, setLog] = createSignal<LogLine[]>([]);
let started = 0;
const note = (text: string, kind: LogLine["kind"] = "info") =>
  setLog((lines) => [...lines, { at: Date.now() - started, text, kind }]);
export const searching = busy;
export const isOther = (r: Release) => !fits(r, want());
export const otherCount = () => (want() ? results().filter(isOther).length : 0);
export const wantLabel = () => {
  const w = want();
  if (!w) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return w.episode == null ? `season ${w.season}` : `S${pad(w.season)}E${pad(w.episode)}`;
};

/** What the results list shows: filtered, sorted, and without other seasons unless asked for. */
export const visible = () =>
  view(
    results().filter((r) => showOther() || !isOther(r)),
    filters,
    rankQuery(),
  );

function dedupe(rows: Release[]) {
  const seen = new Map<string, Release>();
  for (const r of rows) {
    const key = r.hash || r.title.toLowerCase() + r.size;
    const kept = seen.get(key);
    if (!kept || kept.seeders < r.seeders) seen.set(key, r);
  }
  return [...seen.values()];
}

export function applyDefaultFilters() {
  for (const f of FILTERS) if (f.setting) setFilters(f.key, settings()?.filters[f.setting] ?? "");
}

export async function runSearch(text: string) {
  const id = ++searchId;
  const current = () => id === searchId;
  setQuery(text);
  setResults([]);
  setRankQuery(text);
  setWant(wanted(text));
  setShowOther(false);
  setBusy(true);
  started = Date.now();
  setLog([]);
  note(`Searching for “${text}”`);
  if (!indexers().length) setIndexers(await api.indexers().catch(() => []));
  for (const ix of indexers()) setStatus(ix.id, { count: 0, error: undefined, pending: 0 });

  const fetchFrom = async (q: string, ix: Indexer) => {
    setStatus(ix.id, "pending", (n) => n + 1);
    try {
      const rows = (await api.search(q, ix.id)).map((r) => ({ ...r, d: describe(r.title) }));
      if (!current()) return;
      const before = results().length;
      setResults((prev) => dedupe(prev.concat(rows)));
      setStatus(ix.id, "count", (n) => n + rows.length);
      const fresh = results().length - before;
      note(`${ix.name} answered “${q}”: ${rows.length} results, ${fresh} new`, rows.length ? "ok" : "info");
    } catch (e) {
      if (!current()) return;
      if (!status[ix.id].count) setStatus(ix.id, "error", (e as Error).message);
      note(`${ix.name} failed: ${(e as Error).message}`, "error");
    }
    if (current()) setStatus(ix.id, "pending", (n) => n - 1);
  };

  note(`Asking ${indexers().map((ix) => ix.name).join(", ") || "no indexers"}`);
  const raw = indexers().map((ix) => fetchFrom(text, ix));
  // a typo finds nothing on the indexers, so also send the cleaned-up query
  const fixed = api
    .suggest(text)
    .then((s) => {
      if (!current()) return;
      const best = s.matches.find((m) => m.id);
      if (best) note(`Guessed the title: ${best.title}${best.year ? ` (${best.year})` : ""}`);
      if (!s.query || s.query === text.toLowerCase().trim()) {
        note("Spelling looks right, no second search");
        return;
      }
      note(`Fixed the spelling: also searching “${s.query}”`);
      setRankQuery(s.query);
      return Promise.all(indexers().map((ix) => fetchFrom(s.query, ix)));
    })
    .catch(() => {});
  await Promise.all(raw);
  await fixed;
  if (!current()) return;
  setBusy(false);
  const hidden = otherCount();
  note(`Done: ${results().length} releases${hidden ? `, ${hidden} from other seasons hidden` : ""}`, "ok");
}
