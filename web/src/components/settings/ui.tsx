// The pieces every settings card is built from: a card, rows (label and explanation left, control right), the
// collapsed "More options", the unsaved-changes bar of connection cards, and search highlighting.
import { createContext, For, Show, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Button } from "../ui/Button";
import { matches, query } from "./state";

/** Inside a card whose title matched the search: all its rows show. */
const CardMatched = createContext(false);

/** Text with the words of the settings search marked. */
export function Hl(props: { text: string }) {
  const parts = () => {
    const words = query().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [props.text];
    const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
    return props.text.split(re);
  };
  return (
    <For each={parts()}>
      {(p, i) => (i() % 2 ? <mark class="rounded-[3px] bg-primary-soft px-px text-fg">{p}</mark> : p)}
    </For>
  );
}

export function Card(props: {
  id: string;
  title: string;
  description?: string;
  aside?: JSX.Element; // right of the title: a switch, a badge
  footer?: JSX.Element;
  children?: JSX.Element;
}) {
  const titleMatched = () => !!query() && matches(`${props.title} ${props.description ?? ""}`);
  return (
    <section id={`card-${props.id}`} class="scroll-mt-4 rounded-xl border border-line bg-panel/60 transition-shadow">
      <div class="flex items-start justify-between gap-4 px-4 pt-3.5 pb-1">
        <div class="min-w-0">
          <h3 class="text-[15px] font-semibold">
            <Hl text={props.title} />
          </h3>
          <Show when={props.description}>
            <p class="mt-0.5 max-w-[62ch] text-[13px] leading-snug text-muted">
              <Hl text={props.description as string} />
            </p>
          </Show>
        </div>
        {props.aside}
      </div>
      <CardMatched value={titleMatched()}>
        <div class="px-4 pb-2">{props.children}</div>
      </CardMatched>
      {props.footer}
    </section>
  );
}

/** One setting. text: more words the search should find it by (its current value, say). */
export function Row(props: { label: string; hint?: string; text?: string; wide?: boolean; children: JSX.Element }) {
  const cardMatched = useContext(CardMatched);
  const shown = () => !query() || cardMatched || matches(`${props.label} ${props.hint ?? ""} ${props.text ?? ""}`);
  return (
    <Show when={shown()}>
      <div
        class={`grid gap-x-6 gap-y-2 border-t border-line/70 py-3 first:border-t-0 ${
          props.wide ? "" : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:items-center"
        }`}
      >
        <div class="min-w-0">
          <div class="text-sm font-medium">
            <Hl text={props.label} />
          </div>
          <Show when={props.hint}>
            <p class="mt-0.5 text-xs leading-relaxed text-muted">
              <Hl text={props.hint as string} />
            </p>
          </Show>
        </div>
        <div class="min-w-0">{props.children}</div>
      </div>
    </Show>
  );
}

/** Rarely needed rows, folded away; open while searching so matches show. */
export function More(props: { children: JSX.Element }) {
  return (
    <details class="group border-t border-line/70" open={!!query()}>
      <summary class="cursor-pointer list-none py-2.5 text-xs font-medium text-muted select-none hover:text-fg">
        <span class="inline-block transition-transform group-open:rotate-90">›</span> More options
      </summary>
      <div class="pb-1">{props.children}</div>
    </details>
  );
}

/** Bottom of a connection card while it has edits nobody saved yet. */
export function UnsavedBar(props: { onSave: () => void; onDiscard: () => void; saving?: boolean; error?: string }) {
  return (
    <div class="flex flex-wrap items-center gap-2 rounded-b-xl border-t border-warn/40 bg-warn/10 px-4 py-2 text-xs">
      <span class="font-medium">Unsaved changes</span>
      <Show when={props.error}>
        <span class="text-danger">{props.error}</span>
      </Show>
      <span class="flex-1" />
      <Button size="sm" variant="ghost" onClick={props.onDiscard}>
        Discard
      </Button>
      <Button size="sm" variant="primary" onClick={props.onSave} disabled={props.saving}>
        {props.saving ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}

/** Answer of a Test button. */
export function TestResult(props: { result: { ok: boolean; text: string } | null }) {
  return (
    <Show when={props.result}>
      {(r) => <span class={`text-xs ${r().ok ? "text-ok" : "text-danger"}`}>{r().text}</span>}
    </Show>
  );
}
