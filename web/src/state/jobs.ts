// Download jobs, polled every 2 s. reconcile() keeps unchanged jobs and files as the same objects, so the UI only
// redraws what changed and inputs being edited keep their focus and value.
import { createSignal, createStore, reconcile } from "solid-js";
import { api } from "../lib/api";
import type { Job } from "../lib/types";

export const [jobs, setJobs] = createStore<Job[]>([]);
export const [downloadsOpen, setDownloadsOpen] = createSignal(false);
export const [highlighted, setHighlighted] = createSignal<number | null>(null);

/** Why the download client gets no more requests until its settings are fixed (a refused login), or "". */
export const [clientProblem, setClientProblem] = createSignal("");

const landedListeners: ((job: Job) => void)[] = [];
/** Called when a job reaches the library ("linked") while the page is open. */
export const onLanded = (fn: (job: Job) => void) => landedListeners.push(fn);

let seen: Map<number, Job["status"]> | null = null;

export async function loadJobs() {
  api.client().then((c) => setClientProblem(c.problem), () => {});
  try {
    const next = await api.jobs();
    if (seen) for (const j of next) if (j.status === "linked" && seen.get(j.id) !== "linked") landedListeners.forEach((fn) => fn(j));
    seen = new Map(next.map((j) => [j.id, j.status]));
    setJobs((s) => {
      reconcile(next, "id")(s);
    });
  } catch {
    // server restarting or offline: keep showing the last list
  }
}

export const activeCount = () => jobs.filter((j) => j.status === "downloading").length;
export const reviewCount = () => jobs.filter((j) => j.status === "review").length;
