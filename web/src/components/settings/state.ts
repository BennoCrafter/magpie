// The Settings draft, shared by the dialog and the page. Most settings save themselves shortly after a change; cards
// that talk to another service (connections) keep their edits until you press Save, and register here so Cmd/Ctrl+S
// and leaving the page know about them.
import { createSignal, createStore, snapshot } from "solid-js";
import { api } from "../../lib/api";
import type { Settings } from "../../lib/types";
import type { Draft } from "../../lib/types";
import type { PluginInfo } from "../../lib/types";
import { loadFilters } from "../../state/search";
import { setSettings, settings } from "../../state/settings";

export type Status = "saved" | "saving" | { error: string } | null;

export const [draft, setDraft] = createStore<Settings>({} as Settings);
export const [status, setStatus] = createSignal<Status>(null);
export const [catalog, setCatalog] = createSignal<PluginInfo[]>([]);
/** What the settings search box holds; "" shows the chosen section. */
export const [query, setQuery] = createSignal("");

export function loadDraft(s = settings()) {
  if (!s) return;
  setDraft(() => ({ ...structuredClone(snapshot(s)), password: "", public_url: s.public_url || location.origin }));
  setStatus(null);
  if (!catalog().length) api.plugins().then(setCatalog, () => {});
}

export async function save(body: Partial<Settings>): Promise<Settings | null> {
  setStatus("saving");
  try {
    const saved = await api.saveSettings(body);
    setSettings(saved);
    loadFilters(saved).catch(() => {});
    setStatus("saved");
    return saved;
  } catch (e) {
    setStatus({ error: (e as Error).message });
    return null;
  }
}

let timer: ReturnType<typeof setTimeout>;
let pending: ((s: Settings) => Partial<Settings>)[] = []; // the parts changed since the last save

/** Change the draft and save just that part a moment later; several quick changes go out together. */
export function change(apply: (s: Settings) => unknown, part: (s: Settings) => Partial<Settings>) {
  setDraft((s) => {
    apply(s); // a draft setter that returns a value would replace the whole store
  });
  pending.push(part);
  clearTimeout(timer);
  timer = setTimeout(() => {
    const now = snapshot(draft);
    const bodies = pending.map((p) => p(now));
    pending = [];
    save(Object.assign({}, ...bodies, { plugins: Object.assign({}, ...bodies.map((b) => b.plugins)) }));
  }, 500);
}

/** How a connection is doing, for its badge. off: nobody set it up yet; label: other words than the usual ones. */
export type Check = { state: "checking" | "ok" | "bad" | "off"; text: string; label?: string };
export const [checks, setChecks] = createSignal<Record<string, Check>>({});
const asked: Record<string, number> = {}; // the latest question per connection: a slower, older answer is dropped

/** Ask a connection how it is, with its saved values. byHand: the Test button, which also retries a refused login. */
export async function check(id: string, target: Draft, untouched: boolean, byHand = false): Promise<Check> {
  const n = (asked[id] = (asked[id] ?? 0) + 1);
  const set = (c: Check) => {
    if (asked[id] === n) setChecks((all) => ({ ...all, [id]: c }));
    return c;
  };
  set({ state: "checking", text: "" });
  try {
    return set({ state: "ok", text: (await api.test(target, !byHand)).text });
  } catch (e) {
    return set(untouched && !byHand ? { state: "off", text: "" } : { state: "bad", text: (e as Error).message });
  }
}

/** Still as it came: no secret stored and every option at its default. */
export const untouched = (info: PluginInfo | undefined, values: Record<string, unknown>, secretsSet?: string[]) =>
  !!info && !secretsSet?.length && info.options.every((o) => same(values[o.key] ?? o.default, o.default));

// connection cards with unsaved edits: id -> their save
const [unsaved, setUnsaved] = createSignal<Record<string, () => Promise<unknown>>>({});
export const hasUnsaved = () => Object.keys(unsaved()).length > 0;

export function markUnsaved(id: string, saveCard: (() => Promise<unknown>) | null) {
  setUnsaved((u) => {
    const { [id]: _, ...rest } = u;
    return saveCard ? { ...rest, [id]: saveCard } : rest;
  });
}

export const saveAll = () => Promise.all(Object.values(unsaved()).map((f) => f()));

/** A plain copy that reads (and so tracks) every field; snapshot() doesn't track. */
export const tracked = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Same data, whatever the key order (a store keeps the order of what it held before). */
export function same(a: unknown, b: unknown) {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)).map(([k, w]) => [k, sorted(w)])) : v;
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

/** Does this text match the settings search? Every word must appear somewhere in it. */
export function matches(text: string, q = query()) {
  const hay = text.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}
