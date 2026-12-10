// The server's JSON API and the shapes it returns (see server.py, jobs.py, naming.py, store.py).
import { createSignal } from "solid-js";
import type { Description } from "./release";

/** True once the API answered 401: the app then shows the login page (components/Login.tsx). */
export const [loginNeeded, setLoginNeeded] = createSignal(false);

export type Kind = "tv" | "movie";
export type Confidence = "low" | "medium" | "high";
export type JobStatus = "downloading" | "review" | "linked" | "error" | "cancelled";
export type Event = "review" | "stalled" | "failed" | "added";
export type LinkPolicy = "confident" | "always" | "never";

export type Release = {
  title: string;
  size: number;
  seeders: number;
  leechers: number;
  indexer: string;
  date: string | null;
  url: string;
  hash: string;
  // guessit, from the server
  seasons: number[];
  episodes: number[];
  kind: Kind;
  name: string;
  year: number | null;
  // parsed in the browser (release.ts)
  d: Description;
};

export type Indexer = { id: number; name: string };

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
};

export type Settings = {
  link_policy: LinkPolicy;
  discord_webhook: string;
  notify: Record<Event, boolean>;
  stalled_hours: number;
  public_url: string;
  filters: { resolution: string; language: string };
  username: string;
  password: string;
  auth?: boolean;
};

export type JobAction = "confirm" | "cancel" | "remove" | "unlink";
export type FileFix = { name: string; season: number; episodes: number[] };

async function call<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, init);
  if (r.status === 401 && path !== "/api/login") setLoginNeeded(true);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data as T;
}

const q = encodeURIComponent;

export const api = {
  login: (username: string, password: string) => call<object>("/api/login", { username, password }),
  logout: () => call<object>("/api/logout", {}),
  version: () => call<{ version: string }>("/api/version"),
  indexers: () => call<Indexer[]>("/api/indexers"),
  search: (query: string, indexer: number) => call<Omit<Release, "d">[]>(`/api/search?q=${q(query)}&indexer=${indexer}`),
  suggest: (query: string) => call<Suggestion>(`/api/suggest?q=${q(query)}`),
  jobs: () => call<Job[]>("/api/jobs"),
  addJob: (r: Release) => call<{ id: number }>("/api/jobs", { title: r.title, url: r.url, size: r.size, indexer: r.indexer }),
  jobAction: (id: number, action: JobAction) => call<object>(`/api/jobs/${id}/${action}`, {}),
  pickTitle: (id: number, kind: Kind, tmdbId: number) => call<object>(`/api/jobs/${id}/match`, { kind, id: tmdbId }),
  fixFiles: (id: number, files: FileFix[]) => call<object>(`/api/jobs/${id}/match`, { files }),
  settings: () => call<Settings>("/api/settings"),
  saveSettings: (s: Partial<Settings>) => call<Settings>("/api/settings", s),
  testWebhook: (url: string) => call<object>("/api/settings/test-webhook", { url }),
};
