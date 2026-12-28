// The server's JSON API, see magpie/api/routes.py.
import { createSignal } from "solid-js";
import type { ClientSeeding, ClientTorrent, Draft, FileFix, FilterDef, FolderStatus, Indexer, Job, JobAction, Kind, LayoutPreview, PluginInfo, Release, Settings, Suggestion } from "./types";

/** True once the API answered 401: the app then shows the login page (components/shell/Login.tsx). */
export const [loginNeeded, setLoginNeeded] = createSignal(false);

async function call<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, init);
  if (r.status === 401 && path !== "api/login") setLoginNeeded(true);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data as T;
}

const q = encodeURIComponent;

export const api = {
  login: (username: string, password: string) => call<object>("api/login", { username, password }),
  logout: () => call<object>("api/logout", {}),
  version: () => call<{ version: string }>("api/version"),
  indexers: (refresh = false) => call<Indexer[]>(`api/indexers${refresh ? "?refresh=1" : ""}`),
  searchUrl: (query: string, fresh = false) => `api/search?q=${q(query)}${fresh ? "&fresh=1" : ""}`, // an event stream, see state/search.ts
  filters: () => call<FilterDef[]>("api/filters"),
  plugins: () => call<PluginInfo[]>("api/plugins"),
  allIndexers: () => call<Indexer[]>("api/indexers?all=1"),
  // target: a plugin "kind.name" with its unsaved option values, or an unsaved indexer source
  suggestions: (target: Draft, option: string) =>
    call<(string | [value: string, label: string])[]>("api/settings/suggestions", { ...target, option }),
  folders: (downloads: string, library: string) =>
    call<FolderStatus>(`api/settings/folders?${new URLSearchParams({ downloads, library })}`),
  // auto: a badge asks, not a person: a login the service refused before isn't tried again
  test: (target: Draft, auto = false) => call<{ text: string }>("api/settings/test", { ...target, auto }),
  suggest: (query: string) => call<Suggestion>(`api/suggest?q=${q(query)}`),
  jobs: () => call<Job[]>("api/jobs"),
  addJob: (r: Release) => call<{ id: number }>("api/jobs", { title: r.title, url: r.url, size: r.size, indexer: r.indexer, categories: r.categories }),
  openInLibrary: (id: number) => call<{ url: string }>(`api/jobs/open?id=${id}`),
  untracked: () => call<ClientTorrent[]>("api/torrents"),
  importTorrent: (hash: string) => call<{ id: number }>("api/torrents/import", { hash }),
  client: () => call<{ problem: string }>("api/client"),
  clientSeeding: () => call<ClientSeeding | null>("api/client/seeding"),
  jobAction: (id: number, action: JobAction) => call<{ warning?: string | null }>(`api/jobs/${id}/${action}`, {}),
  pickTitle: (id: number, kind: Kind, tmdbId: number) => call<object>(`api/jobs/${id}/match`, { kind, id: tmdbId }),
  fixFiles: (id: number, files: FileFix[]) => call<object>(`api/jobs/${id}/match`, { files }),
  moveTo: (id: number, target: string) => call<object>(`api/jobs/${id}/match`, { target }),
  layout: (values: Record<string, unknown>) => call<LayoutPreview>("api/settings/layout", { values }),
  settings: () => call<Settings>("api/settings"),
  saveSettings: (s: Partial<Settings>) => call<Settings>("api/settings", s),
  testWebhook: (url: string) => call<object>("api/settings/test-webhook", { url }),
};
