// What settings cards are built from: a card, rows (label and explanation left, control right) and "More options".
import type { JSX } from "@solidjs/web";
import { createContext, Show, useContext } from "solid-js";
import { matches, query } from "../state";
import { Explain, Hl } from "./text";
import { Icon, type IconName } from "../../ui/Icon";

/** Inside a card whose title matched the search: all its rows show. */
export const CardMatched = createContext(false);

export const IconTile = (props: { icon: IconName }) => (
  <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
    <Icon name={props.icon} class="size-[18px]" />
  </span>
);

export function Card(props: {
  id: string;
  icon?: IconName;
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
        <div class="flex min-w-0 gap-3">
          <Show when={props.icon}>{(icon) => <IconTile icon={icon()} />}</Show>
          <div class="min-w-0">
            <h3 class="text-[15px] font-semibold">
              <Hl text={props.title} />
            </h3>
            <Show when={props.description}>
              {(text) => <Explain text={text()} about={props.title} class="max-w-[62ch] text-xs leading-relaxed text-muted" />}
            </Show>
          </div>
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
            <Explain text={props.hint as string} about={props.label} class="mt-0.5 text-xs leading-relaxed text-muted" />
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
