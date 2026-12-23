// One release in the results: what it is, its size and health, and the Download button.
import { createSignal, For, Show } from "solid-js";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { api } from "../../lib/api";
import { ago, size } from "../../lib/format";
import { flyToDownloads } from "../../lib/fx";
import type { Release } from "../../lib/types";
import { loadJobs, setDownloadsOpen } from "../../state/jobs";
import { isOther } from "../../state/search";

const [added, setAdded] = createSignal<ReadonlySet<string>>(new Set());

export function ResultRow(props: { release: Release; index: number }) {
  const r = props.release;
  const d = r.meta;
  const scope = d.scope || "Movie";
  const episodes = d.episodes?.length || 0;
  const audio = d.audio ?? [];
  const subs = d.subs ?? [];
  const health = r.seeders >= 20 ? "bg-ok" : r.seeders >= 5 ? "bg-warn" : "bg-danger";
  const quality = [d.res, d.codec, d.hdr, d.source].filter(Boolean);
  return (
    <li
      class={["animate-row grid grid-cols-[minmax(0,1fr)_92px_96px_auto] items-center gap-4 border-line py-3 pr-3.5 pl-4 transition-colors hover:bg-hover max-[640px]:grid-cols-[auto_auto_minmax(0,1fr)] max-[640px]:gap-x-4 max-[640px]:gap-y-2.5 [&+&]:border-t", { "opacity-55 hover:opacity-100": !r.seeders }]}
      style={{ "animation-delay": `${Math.min(props.index, 12) * 30}ms` }}
    >
      <div class="min-w-0 max-[640px]:col-span-full">
        <div class="flex min-w-0 items-baseline gap-2.5 max-[640px]:flex-col max-[640px]:gap-0.5">
          <span
            class={["shrink-0 text-[13px] font-bold whitespace-nowrap tabular-nums", {
              "text-primary": scope !== "Movie" && !isOther(r),
              "font-semibold text-muted": scope === "Movie",
              "text-danger": isOther(r),
            }]}
          >
            {scope}
          </span>
          <span class="min-w-0 text-sm [overflow-wrap:anywhere]">{r.title}</span>
        </div>
        <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <Show when={quality.length}>
            <span class="inline-flex gap-1">
              <For each={quality}>
                {(t) => (
                  <span
                    class={["rounded-[5px] border px-1.5 text-[11px] leading-[17px] font-semibold", {
                      "border-line bg-hover text-fg": t !== "CAM",
                      "border-danger/40 text-danger": t === "CAM",
                    }]}
                    title={t === "CAM" ? "Filmed in a cinema: poor quality" : undefined}
                  >
                    {t}
                  </span>
                )}
              </For>
            </span>
          </Show>
          <Show when={audio.length}>
            <span>
              Audio <b class="font-semibold tracking-wide text-fg">{audio.join(" ")}</b>
            </span>
          </Show>
          <Show when={subs.length}>
            <span>
              Subs <b class="font-semibold tracking-wide text-fg">{subs.join(" ")}</b>
            </span>
          </Show>
          <Show when={d.group}>
            <span class="italic">{d.group}</span>
          </Show>
          <span>
            {r.indexer}
            {r.date ? ` · ${ago(r.date)}` : ""}
          </span>
        </div>
      </div>
      <span class="text-right text-[13px] whitespace-nowrap tabular-nums">
        {size(r.size)}
        <Show when={episodes > 1}>
          <small class="block text-[11px] text-muted max-[640px]:ml-1 max-[640px]:inline">{size(r.size / episodes)} / ep</small>
        </Show>
      </span>
      <span
        class="inline-flex items-center justify-end gap-1.5 text-[13px] whitespace-nowrap tabular-nums"
        title={`${r.seeders} seeders (have the whole file), ${r.leechers} leechers (still downloading)`}
      >
        <i class={`size-[7px] shrink-0 rounded-full ${health}`} />
        {r.seeders}
        <span class="text-muted">/ {r.leechers}</span>
      </span>
      <DownloadButton release={r} />
    </li>
  );
}

function DownloadButton(props: { release: Release }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const done = () => added().has(props.release.url);

  const add = async (e: MouseEvent) => {
    const button = e.currentTarget as HTMLElement;
    setBusy(true);
    setError("");
    try {
      await api.addJob(props.release);
      setAdded((s) => new Set(s).add(props.release.url));
      flyToDownloads(button);
      loadJobs();
      toast(props.release.title, "ok", {
        title: "Downloading",
        action: { label: "Show downloads", onClick: () => setDownloadsOpen(true) },
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="flex flex-col items-end gap-1 max-[640px]:justify-self-end">
      <button
        type="button"
        disabled={busy() || done()}
        onClick={add}
        class={["inline-flex min-w-[112px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 py-[7px] text-[13px] font-semibold whitespace-nowrap transition-colors disabled:cursor-default max-[640px]:min-w-0", {
          "bg-primary-soft text-primary hover:bg-primary hover:text-on-primary": !done(),
          "text-ok": done(),
        }]}
      >
        <Show when={busy()} fallback={<Icon name={done() ? "check" : error() ? "undo" : "download"} class={done() ? "size-4 [animation:check-pop_.4s_ease-out]" : "size-4"} />}>
          <span class="spinner" />
        </Show>
        {busy() ? "Adding" : done() ? "Added" : error() ? "Retry" : "Download"}
      </button>
      <Show when={error()}>
        <span class="max-w-[200px] text-right text-[11px] text-danger">{error()}</span>
      </Show>
    </div>
  );
}
