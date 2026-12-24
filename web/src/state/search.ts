// The search runs on the server (magpie/plugins/search.py) and streams its events here: indexers, their status, result
// rows already recognized and scored, and log lines. The browser only filters and sorts.
import { createSignal, createStore } from "solid-js";
import { api } from "../lib/api";
import type { Indexer } from "../lib/types";
import type { FilterDef } from "../lib/types";
import type { Release } from "../lib/types";
import { type FilterState, SORTS, view } from "../lib/filters";
import { settings } from "./settings";

export type LogLine = { at: number; text: string; kind: "info" | "ok" | "error" };
export type IndexerStatus = { count: number; error: string | null; pending: number }; // pending: requests still out

export const [query, setQuery] = createSignal(""); // the search that ran, "" before the first one
export const [results, setResults] = createSignal<Release[]>([]);
export const [indexers, setIndexers] = createSignal<Indexer[]>([]);
export const [status, setStatus] = createStore<Record<string, IndexerStatus>>({});
export const [filterDefs, setFilterDefs] = createSignal<FilterDef[]>([]);
export const [filters, setFilters] = createStore<FilterState>({});
export const [sort, setSort] = createSignal(SORTS[0].key);
export const [showOther, setShowOther] = createSignal(false);
export const [wantLabel, setWantLabel] = createSignal(""); // "season 6" or "S06E03"
/** The fixed spelling the search also ran with, and who fixed it (TMDB, fuzzy match, LLM). */
export const [fixed, setFixed] = createSignal<{ query: string; title: string; by: string } | null>(null);
/** What the LLM answered when asked about the spelling, null when it wasn't. */
export const [llmSaid, setLlmSaid] = createSignal<{ text: string; error: boolean } | null>(null);
/** Who checks the spelling right now (TMDB, LLM), "" when nobody is. */
export const [checking, setChecking] = createSignal("");
const [busy, setBusy] = createSignal(false);
/** What the current search did, step by step (Settings → Appearance → Search log). */
export const [log, setLog] = createSignal<LogLine[]>([]);
export const searching = busy;
export const isOther = (r: Release) => !r.fits;
export const otherCount = () => results().filter(isOther).length;

/** What the results list shows: filtered, sorted, and without other seasons unless asked for. */
/** Indexers picked in the toolbar: only their results show; none picked shows all. */
export const [onlyFrom, setOnlyFrom] = createSignal<ReadonlySet<string>>(new Set());
export const toggleIndexer = (id: string) =>
  setOnlyFrom((s) => {
    const next = new Set(s);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

export const visible = () =>
  view(
    results().filter((r) => (showOther() || r.fits) && (!onlyFrom().size || onlyFrom().has(r.via))),
    filterDefs(),
    filters,
    sort(),
  );

/** The server's filters, set to the defaults from Settings; again after saving, as a filter may have been turned off. */
export async function loadFilters(saved = settings()) {
  const defs = await api.filters();
  setFilterDefs(defs);
  setFilters((s) => {
    for (const f of defs) s[f.key] = [...(saved?.filters[f.key] ?? [])];
  });
}

/** "Reload indexers": ask the backend now, for one just added there. */
export async function reloadIndexers() {
  setIndexers(await api.indexers(true));
}

let source: EventSource | null = null;

/** fresh: "Try again", which also asks TMDB and the LLM anew about the spelling. */
export function runSearch(text: string, fresh = false) {
  source?.close();
  setQuery(text);
  setResults([]);
  setShowOther(false);
  setWantLabel("");
  setFixed(null);
  setLlmSaid(null);
  setChecking("");
  setOnlyFrom(new Set<string>());
  setLog([]);
  setBusy(true);
  const es = (source = new EventSource(api.searchUrl(text, fresh)));
  const on = <T,>(event: string, fn: (data: T) => void) =>
    es.addEventListener(event, (e) => fn(JSON.parse((e as MessageEvent).data)));
  const end = () => {
    es.close();
    if (source !== es) return;
    setBusy(false);
    setChecking("");
  };
  on<{ wanted: string }>("start", (d) => setWantLabel(d.wanted));
  on<Indexer[]>("indexers", setIndexers);
  on<{ id: string } & IndexerStatus>("status", ({ id, ...s }) =>
    setStatus((st) => {
      st[id] = s;
    }),
  );
  on<Release[]>("rows", (rows) =>
    setResults((prev) => {
      const byKey = new Map(prev.map((r) => [r.key, r]));
      for (const r of rows) byKey.set(r.key, r);
      return [...byKey.values()];
    }),
  );
  on<Record<string, [number, boolean]>>("scores", (scores) =>
    setResults((prev) => prev.map((r) => (scores[r.key] ? { ...r, score: scores[r.key][0], fits: scores[r.key][1] } : r))),
  );
  on<{ query: string; title: string; by: string }>("fixed", setFixed);
  on<{ text: string; error: boolean }>("llm", setLlmSaid);
  on<{ by: string }>("checking", ({ by }) => setChecking(by));
  on<LogLine>("log", (line) => setLog((lines) => [...lines, line]));
  on("done", end);
  on<{ error: string }>("fail", ({ error }) => {
    setLog((lines) => [...lines, { at: 0, text: error, kind: "error" }]);
    end();
  });
  es.onerror = () => {
    if (source !== es || es.readyState === EventSource.CLOSED) return;
    end();
    api.jobs().catch(() => {}); // a 401 here shows the login page
  };
}
