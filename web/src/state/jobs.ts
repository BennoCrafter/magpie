// Download jobs, polled every 2 s. reconcile() keeps unchanged jobs and files as the same objects, so the UI only
// redraws what changed and inputs being edited keep their focus and value.
import { createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { api, type Job } from "../lib/api";

export const [jobs, setJobs] = createStore<Job[]>([]);
export const [downloadsOpen, setDownloadsOpen] = createSignal(false);
export const [highlighted, setHighlighted] = createSignal<number | null>(null);

const landedListeners: ((job: Job) => void)[] = [];
/** Called when a job reaches the library ("linked") while the page is open. */
export const onLanded = (fn: (job: Job) => void) => landedListeners.push(fn);

let seen: Map<number, Job["status"]> | null = null;

export async function loadJobs() {
  try {
    const next = await api.jobs();
    if (seen) for (const j of next) if (j.status === "linked" && seen.get(j.id) !== "linked") landedListeners.forEach((fn) => fn(j));
    seen = new Map(next.map((j) => [j.id, j.status]));
    setJobs(reconcile(next, { key: "id" }));
  } catch {
    // server restarting or offline: keep showing the last list
  }
}

export const activeCount = () => jobs.filter((j) => j.status === "downloading").length;
export const reviewCount = () => jobs.filter((j) => j.status === "review").length;
/** Average progress of running downloads, 0–1, for the header ring. */
export const overallProgress = () => {
  const running = jobs.filter((j) => j.status === "downloading");
  return running.length ? running.reduce((sum, j) => sum + j.progress, 0) / running.length : 0;
};
