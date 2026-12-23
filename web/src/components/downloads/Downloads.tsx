// The list of download jobs. Shown in the right column, a drawer, a tab or as a strip, depending on the layout.
import { For, Show } from "solid-js";
import { ImportTorrents } from "./ImportTorrents";
import { JobCard } from "./JobCard";
import { Icon } from "../ui/Icon";
import type { Job } from "../../lib/types";
import { activeCount, clientProblem, jobs, reviewCount, setDownloadsOpen } from "../../state/jobs";

const RECENT_SECONDS = 3600; // finished jobs stay open this long, then collapse

/** Finished (in the library, cancelled, failed) more than an hour ago. */
const isOld = (j: Job) =>
  ["linked", "cancelled", "error"].includes(j.status) && Date.now() / 1000 - (j.finished ?? j.created) > RECENT_SECONDS;

export function downloadsSummary() {
  return [activeCount() && `${activeCount()} downloading`, reviewCount() && `${reviewCount()} to review`]
    .filter(Boolean)
    .join(" · ");
}

export function Downloads() {
  return (
    <>
    <Show when={clientProblem()}>
      <div role="alert" class="mb-3 flex gap-2.5 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-3 text-[13px]">
        <Icon name="alert" class="mt-0.5 size-4 shrink-0 text-danger" />
        <div class="min-w-0">
          <p class="font-medium">{clientProblem()}.</p>
          <p class="mt-0.5 text-xs text-muted">magpie stopped trying, so downloads don't update.</p>
          <a href="#settings/connections" class="mt-1.5 inline-block text-xs font-medium text-primary underline underline-offset-2" onClick={() => setDownloadsOpen(false)}>
            Open its settings
          </a>
        </div>
      </div>
    </Show>
    <Show
      when={jobs.length}
      fallback={<p class="px-2 py-10 text-center text-sm text-muted">Nothing downloading yet. Search, then hit Download on a result.</p>}
    >
      <div class="flex flex-col gap-3">
        <For each={jobs.filter((j) => !isOld(j))}>{(job) => <JobCard job={job} />}</For>
      </div>
      <Show when={jobs.some(isOld)}>
        <h3 class="mt-6 mb-2 px-1 text-xs font-semibold text-muted">Earlier</h3>
        <div class="flex flex-col gap-1.5">
          <For each={jobs.filter(isOld)}>{(job) => <JobCard job={job} collapsed />}</For>
        </div>
      </Show>
    </Show>
    <ImportTorrents />
    </>
  );
}
