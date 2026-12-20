// The search results: one row per release with what it is, size, health and a Download button.
import { createEffect, createSignal, For, Show } from "solid-js";
import { api, type Release } from "../lib/api";
import { ago, size } from "../lib/format";
import { flyToDownloads } from "../lib/fx";
import { loadJobs, setDownloadsOpen } from "../state/jobs";
import { checking, fixed, isOther, query, results, searching, visible } from "../state/search";
import { GifState, WAITING } from "./GifState";
import { Icon } from "./ui/Icon";
import { toast } from "./ui/toast";

const [added, setAdded] = createSignal<ReadonlySet<string>>(new Set());

/** Long searches (slow trackers) get the GIF; short ones only ever see the skeleton. */
const SLOW_MS = 3000;
const CHECK_SHOW_MS = 600; // a spelling check that answers quickly shows no banner, so it doesn't flash

export function Results() {
  const [slow, setSlow] = createSignal(false);
  createEffect(searching, (on) => {
    setSlow(false);
    if (!on) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  });
  const [shown, setShown] = createSignal("");
  createEffect(checking, (by) => {
    setShown("");
    if (!by) return;
    const timer = setTimeout(() => setShown(by), CHECK_SHOW_MS);
    return () => clearTimeout(timer);
  });
  return (
    <>
      <Show when={shown() || (!checking() && fixed())}>
        <p class="mt-3 flex items-center gap-1.5 text-sm text-muted">
          <Icon name="sparkle" class={`size-3.5 shrink-0 text-primary ${shown() ? "animate-pulse" : ""}`} />
          <Show
            when={!checking() && fixed()}
            fallback={<span>{shown() === "LLM" ? "Asking the LLM…" : `Checking the spelling with ${shown()}…`}</span>}
          >
            {(f) => (
              <span>
                Searched for <b class="font-semibold text-fg">{f().title}</b> instead of “{query()}” · fixed by {f().by}
              </span>
            )}
          </Show>
        </p>
      </Show>
      <Show when={searching() && !results().length}>
        <Show when={slow()} fallback={<Skeleton />}>
          <GifState title="Still searching…" lines={WAITING} />
        </Show>
      </Show>
      <Show when={visible().length}>
        <ul class="surface mt-4 mb-12 overflow-hidden rounded-2xl border border-line shadow-card">
          <For each={visible().slice(0, 200)}>{(r, i) => <ResultRow release={r} index={i()} />}</For>
        </ul>
      </Show>
      <Show when={results().length && !visible().length}>
        <p class="px-2 py-8 text-center text-sm text-muted">Nothing matches these filters.</p>
      </Show>
      <Show when={!searching() && !results().length}>
        <GifState title={`Nothing found for “${query()}”`}>
          <p class="mt-1 max-w-sm text-sm text-muted">
            {fixed() ? `Not under “${fixed()?.title}” either. ` : ""}Try fewer words, the show's full name, or check the
            spelling. Settings → Search → Indexers shows which indexers are on.
          </p>
        </GifState>
      </Show>
    </>
  );
}

function Skeleton() {
  return (
    <ul class="surface mt-4 overflow-hidden rounded-2xl border border-line">
      <For each={Array(6)}>
        {() => (
          <li class="flex items-center gap-4 border-line px-4 py-4 [&+&]:border-t">
            <div class="flex-1 space-y-2">
              <div class="skeleton h-3.5 w-3/4 rounded" />
              <div class="skeleton h-2.5 w-1/3 rounded" />
            </div>
            <div class="skeleton h-8 w-24 rounded-full" />
          </li>
        )}
      </For>
    </ul>
  );
}

function ResultRow(props: { release: Release; index: number }) {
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
