// The list of download jobs. Shown in the right column, a drawer, a tab or as a strip, depending on the layout.
import { For, Show } from "solid-js";
import { activeCount, jobs, reviewCount } from "../state/jobs";
import { JobCard } from "./JobCard";

export function downloadsSummary() {
  return [activeCount() && `${activeCount()} downloading`, reviewCount() && `${reviewCount()} to review`]
    .filter(Boolean)
    .join(" · ");
}

export function Downloads() {
  return (
    <Show
      when={jobs.length}
      fallback={<p class="px-2 py-10 text-center text-sm text-muted">Nothing downloading yet. Search, then hit Download on a result.</p>}
    >
      <div class="flex flex-col gap-3">
        <For each={jobs}>{(job) => <JobCard job={job} />}</For>
      </div>
    </Show>
  );
}
