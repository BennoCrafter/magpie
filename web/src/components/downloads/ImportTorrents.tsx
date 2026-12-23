// "Import from qBittorrent" below the downloads: pick a torrent magpie didn't add.
import { createSignal, For, Show } from "solid-js";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { toast } from "../ui/toast";
import { api } from "../../lib/api";
import { size } from "../../lib/format";
import type { ClientTorrent } from "../../lib/types";
import { loadJobs } from "../../state/jobs";
import { settings } from "../../state/settings";

/** "Import from qBittorrent": a torrent added there by hand, followed like magpie's own from then on. */
export function ImportTorrents() {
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
