// The server's JSON API and the shapes it returns (see magpie/api/routes.py and magpie/models.py).
import { createSignal } from "solid-js";

/** True once the API answered 401: the app then shows the login page (components/Login.tsx). */
export const [loginNeeded, setLoginNeeded] = createSignal(false);

export type Kind = "tv" | "movie";
export type Confidence = "low" | "medium" | "high";
export type JobStatus = "downloading" | "review" | "linked" | "error" | "cancelled";
export type Event = "review" | "stalled" | "failed" | "added";
export type LinkPolicy = "confident" | "always" | "never";
export type FolderCheck = { found: boolean; writable: boolean; free: number | null };
/** Settings → Folders: each path checked on the server; same_disk is null until both are found. */
export type FolderStatus = { downloads: FolderCheck; library: FolderCheck; same_disk: boolean | null };

/** What the server's recognizers read from a release name; plugins may add more fields. */
export type Meta = {
  seasons?: number[];
  episodes?: number[];
  kind?: Kind;
  name?: string;
  year?: number | null;
  scope?: string;
  res?: string;
  codec?: string;
  hdr?: string;
  source?: string;
  audio?: string[];
  subs?: string[];
  group?: string;
  [field: string]: unknown;
};

export type Release = {
  key: string;
  title: string;
  size: number;
  seeders: number;
  leechers: number;
  indexer: string;
  date: string | null;
  url: string;
  hash: string;
  categories: string[]; // the indexer's: "TV/Anime"
  meta: Meta;
  score: number; // "Best match"
  fits: boolean; // covers the season/episode searched for
  via: string; // the "source:indexer" id it came from
};

export type FilterDef = {
  key: string;
  label: string;
  field: string;
  choices: [value: string, label: string][];
  always: string[]; // values that pass every choice ("MULTI" audio)
  from_results: boolean;
  words?: string[]; // a filter of your own: matches the release name
  hide?: boolean; // ...and hides those that match (else only those stay)
};

export type PluginOption = {
  key: string;
  label: string;
  default: unknown;
  hint: string;
  secret: boolean;
  min: number | null;
  max: number | null;
  suggest: boolean; // values to pick from: api.suggestions; a list option shows them as switches
  choices: [value: string, label: string][];
  more: boolean; // rarely needed: under "More options"
};

export type PluginInfo = {
  kind: string;
  name: string;
  label: string;
  description: string;
  switchable: boolean;
  section: string;
  connection: boolean; // edits wait for Save; has a Test button
  options: PluginOption[];
};

export type PluginConfig = { enabled: boolean; secrets_set?: string[]; [option: string]: unknown };

/** "source:indexer" ids; off and error only in the full list (Settings). languages: the title languages it is
 * searched in, set in Settings or else from the indexer's own language. */
export type Indexer = { id: string; name: string; source: string; index?: number; languages?: string[]; off?: boolean; error?: string };

export type Source = {
  id: string; // "" for a new one: the server picks one from the name
  type: string;
  name: string;
  enabled: boolean;
  options: Record<string, unknown>;
  disabled: number[];
  languages?: Record<string, string[]>; // indexer id -> title languages; missing: the indexer's own
  secrets_set?: string[];
};

export type Draft = { plugin: string; values: Record<string, unknown> } | { source: Source };

export type Title = {
  kind: Kind | "multi";
  id: number | null;
  title: string;
  original: string;
  year: number | null;
  popularity: number;
  poster: string | null;
};

export type Suggestion = { query: string; matches: Title[] };

export type Match = {
  kind: Kind;
  id: number | null;
  title: string | null;
  year: number | null;
  season: number | null;
  confidence: Confidence;
  score?: number; // 0–100; jobs from before the score existed lack it
  reasons: string[];
  poster?: string | null; // TMDB image path
};

export type JobFile = {
  name: string;
  size: number;
  dest: string | null;
  skip: string | null;
  confidence: Confidence;
  reason: string | null;
  season?: number;
  episodes?: number[];
  progress?: number; // 0–1, while the job downloads
};

export type Job = {
  id: number;
  title: string;
  status: JobStatus;
  progress: number;
  speed: number | null;
  eta: number | null;
  state: string | null;
  match: Match | null;
  files: JobFile[] | null;
  confidence: Confidence | null;
  confirmed: number;
  linked: string[] | null;
  error: string | null;
  stalled_since: number | null;
  created: number; // unix seconds
  finished: number | null;
  target: string | null; // the library folder it goes to
};

export type PathRule = { field: "category" | "indexer"; value: string; path: string };
/** Settings → Library layout: where the unsaved values put a show and a movie, or what's wrong with them. */
export type LayoutPreview = { examples?: { episode: string; movie: string }; error?: string; folders: string[] };

export type Settings = {
  link_policy: LinkPolicy;
  discord_webhook: string;
  notify: Record<Event, boolean>;
  stalled_hours: number;
  indexer_minutes: number;
  public_url: string;
  filters: Record<string, string>;
  username: string;
  password: string;
  auth?: boolean;
  use: { client: string; mediaserver: string };
  sources: Source[];
  cleanup: boolean;
  custom_filters: { name: string; words: string[]; hide: boolean }[];
  path_rules: PathRule[];
  labels: { client: string; mediaserver: string };
  plugins: Record<string, PluginConfig>; // "kind.name"
};

/** A torrent in the download client that magpie doesn't follow, for "Import from <client>". */
export type ClientTorrent = { hash: string; name: string; size: number | null; progress: number };

export type JobAction = "confirm" | "cancel" | "remove" | "unlink";
export type FileFix = { name: string; season: number; episodes: number[] };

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
  searchUrl: (query: string) => `api/search?q=${q(query)}`, // an event stream, see state/search.ts
  filters: () => call<FilterDef[]>("api/filters"),
  plugins: () => call<PluginInfo[]>("api/plugins"),
  allIndexers: () => call<Indexer[]>("api/indexers?all=1"),
  // target: a plugin "kind.name" with its unsaved option values, or an unsaved indexer source
  suggestions: (target: Draft, option: string) =>
    call<(string | [value: string, label: string])[]>("api/settings/suggestions", { ...target, option }),
  folders: (downloads: string, library: string) =>
    call<FolderStatus>(`api/settings/folders?${new URLSearchParams({ downloads, library })}`),
  test: (target: Draft) => call<{ text: string }>("api/settings/test", target),
  suggest: (query: string) => call<Suggestion>(`api/suggest?q=${q(query)}`),
  jobs: () => call<Job[]>("api/jobs"),
  addJob: (r: Release) => call<{ id: number }>("api/jobs", { title: r.title, url: r.url, size: r.size, indexer: r.indexer, categories: r.categories }),
  openInLibrary: (id: number) => call<{ url: string }>(`api/jobs/open?id=${id}`),
  untracked: () => call<ClientTorrent[]>("api/torrents"),
  importTorrent: (hash: string) => call<{ id: number }>("api/torrents/import", { hash }),
  jobAction: (id: number, action: JobAction) => call<object>(`api/jobs/${id}/${action}`, {}),
  pickTitle: (id: number, kind: Kind, tmdbId: number) => call<object>(`api/jobs/${id}/match`, { kind, id: tmdbId }),
  fixFiles: (id: number, files: FileFix[]) => call<object>(`api/jobs/${id}/match`, { files }),
  moveTo: (id: number, target: string) => call<object>(`api/jobs/${id}/match`, { target }),
  layout: (values: Record<string, unknown>) => call<LayoutPreview>("api/settings/layout", { values }),
  settings: () => call<Settings>("api/settings"),
  saveSettings: (s: Partial<Settings>) => call<Settings>("api/settings", s),
  testWebhook: (url: string) => call<object>("api/settings/test-webhook", { url }),
};
