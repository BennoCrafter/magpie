// The search results, and what shows while they're on their way or missing.
import { createEffect, createSignal, For, Show } from "solid-js";
import { GifState, WAITING } from "./GifState";
import { ResultRow } from "./ResultRow";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { checking, fixed, indexers, llmSaid, query, results, runSearch, searching, status, visible } from "../../state/search";

/** Long searches (slow trackers) get the GIF; short ones only ever see the skeleton. */
const SLOW_MS = 3000;
/** From here on the last one or two indexers don't hold up "Nothing found". */
const STUCK_MS = 6000;

const CHECK_SHOW_MS = 600; // a spelling check that answers quickly shows no banner, so it doesn't flash

export function Results() {
  const [slow, setSlow] = createSignal(false);
  const [stuck, setStuck] = createSignal(false);
  createEffect(searching, (on) => {
    setSlow(false);
    setStuck(false);
    if (!on) return;
    const timers = [setTimeout(() => setSlow(true), SLOW_MS), setTimeout(() => setStuck(true), STUCK_MS)];
    return () => timers.forEach(clearTimeout);
  });
  const nothing = () => !results().length && (!searching() || (stuck() && !checking() && !!waitingFor()));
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
      <Show when={searching() && !results().length && !nothing()}>
        <Show when={slow()} fallback={<Skeleton />}>
          <GifState title={waitingFor() ? `Nothing yet, still waiting for ${waitingFor()}…` : "Still searching…"} lines={WAITING} />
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
      <Show when={nothing()}>
        <GifState title={`Nothing found for “${query()}”`}>
          <p class="mt-1 max-w-sm text-sm text-muted">
            {fixed() ? `Not under “${fixed()?.title}” either. ` : ""}Try fewer words, the show's full name, or check the
            spelling. Settings → Connections shows which indexers are on.
          </p>
          <Show when={searching() && waitingFor()}>
            <p class="mt-2 flex items-center gap-1.5 text-sm text-muted">
              <Icon name="refresh" class="size-3.5 shrink-0 animate-spin" />
              {waitingFor()} hasn't answered yet. Anything it finds shows up here.
            </p>
          </Show>
          <Show keyed when={llmSaid()}>
            {(said) => (
              <p class="mt-4 flex max-w-sm gap-1.5 text-left text-sm text-muted">
                <Icon name="sparkle" class="mt-0.5 size-3.5 shrink-0 text-primary" />
                <span class="min-w-0 [overflow-wrap:anywhere]">
                  {said.error ? "The LLM gave no usable answer: " : "The LLM answered: "}
                  <span class={said.error ? "text-danger" : "font-semibold text-fg"}>{said.text}</span>
                  {!said.error && fixed()?.by !== "LLM" ? " (not used)" : ""}
                </span>
              </p>
            )}
          </Show>
          <Button size="sm" class="mt-4" onClick={() => runSearch(query(), true)}>
            <Icon name="refresh" class="size-3.5" /> Try again
          </Button>
        </GifState>
      </Show>
    </>
  );
}

/** The last slow indexers by name, once at least one other has answered. */
function waitingFor() {
  const out = indexers().filter((ix) => status[ix.id]?.pending);
  return out.length && out.length <= 2 && out.length < indexers().length ? out.map((ix) => ix.name).join(" and ") : "";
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
