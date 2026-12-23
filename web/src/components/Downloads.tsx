// The list of download jobs. Shown in the right column, a drawer, a tab or as a strip, depending on the layout.
import { createSignal, For, Show } from "solid-js";
import { api, type ClientTorrent, type Job } from "../lib/api";
import { size } from "../lib/format";
import { activeCount, jobs, loadJobs, reviewCount } from "../state/jobs";
import { settings } from "../state/settings";
import { JobCard } from "./JobCard";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { Modal } from "./ui/Modal";
import { toast } from "./ui/toast";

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

/** "Import from qBittorrent": a torrent added there by hand, followed like magpie's own from then on. */
function ImportTorrents() {
  const client = () => settings()?.labels.client ?? "the download client";
  const tag = () => String(settings()?.plugins[`client.${settings()?.use.client}`]?.tag ?? "magpie");
  const [open, setOpen] = createSignal(false);
  const [list, setList] = createSignal<ClientTorrent[] | null>(null);
  const [error, setError] = createSignal("");

  const show = async () => {
    setOpen(true);
    setList(null);
    setError("");
    try {
      setList(await api.untracked());
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const pick = async (t: ClientTorrent) => {
    try {
      await api.importTorrent(t.hash);
      setOpen(false);
      loadJobs();
      toast(t.name, "ok", { title: "Imported" });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <div class="mt-4 text-center">
        <Button variant="ghost" size="sm" onClick={show}>
          <Icon name="plus" class="size-3.5" />
          Import from {client()}
        </Button>
      </div>
      <Modal open={open()} onOpenChange={setOpen} title={`Import from ${client()}`}>
        <div class="overflow-y-auto px-5 pb-5">
          <p class="mb-3 text-xs text-muted">
            Torrents you added in {client()} yourself. Pick one and magpie names it and puts it in the library like its own
            downloads, but never deletes it. Tagging a torrent "{tag()}" there imports it by itself.
          </p>
          <Show when={error()}>
            <p class="mb-3 text-sm text-danger">{error()}</p>
          </Show>
          <Show when={list()} fallback={<Show when={!error()}><p class="py-6 text-center text-sm text-muted">Asking {client()}…</p></Show>}>
            <Show when={list()!.length} fallback={<p class="py-6 text-center text-sm text-muted">magpie already follows every torrent in {client()}.</p>}>
              <ul class="flex flex-col gap-1">
                <For each={list()!}>
                  {(t) => (
                    <li>
                      <button
                        type="button"
                        class="flex w-full cursor-pointer items-baseline gap-3 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-hover"
                        onClick={() => pick(t)}
                      >
                        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.name}</span>
                        <span class="shrink-0 text-xs text-muted">
                          {size(t.size)} · {Math.round(t.progress * 100)}%
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </div>
      </Modal>
    </>
  );
}
