// A connection that folds open under its status badge.
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { type Check, matches, query } from "../state";
import { CardMatched, IconTile } from "./Card";
import { StatusBadge } from "./status";
import { Hl } from "./text";
import { Icon, type IconName } from "../../ui/Icon";
import { firstSentence } from "../../../lib/format";

/** A connection: one line with its status, opening to its settings. The search opens the ones it finds. */
export function Fold(props: {
  id: string;
  icon: IconName;
  title: string;
  description: string;
  check?: Check;
  open: boolean;
  onToggle: () => void;
  footer?: JSX.Element;
  children: JSX.Element;
}) {
  const open = () => props.open || !!query();
  return (
    <section id={`card-${props.id}`} class="scroll-mt-4 rounded-xl border border-line bg-panel/60">
      <button type="button" aria-expanded={open() ? "true" : "false"} onClick={props.onToggle} class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-left hover:bg-hover/60">
        <IconTile icon={props.icon} />
        <span class="min-w-0 flex-1">
          <span class="block text-[15px] font-semibold">
            <Hl text={props.title} />
          </span>
          <span class="block text-xs text-muted">
            <Hl text={firstSentence(props.description)[0]} />
          </span>
        </span>
        <StatusBadge check={props.check} />
        <Icon name="chevron" class={`size-4 shrink-0 text-muted transition-transform ${open() ? "rotate-180" : ""}`} />
      </button>
      <Show when={open()}>
        <CardMatched value={!!query() && matches(`${props.title} ${props.description}`)}>
          <div class="border-t border-line px-4 pb-3">
            <Show when={firstSentence(props.description)[1]}>
              <p class="pt-3 text-xs leading-relaxed text-muted">
                <Hl text={firstSentence(props.description)[1]} />
              </p>
            </Show>
            {props.children}
          </div>
        </CardMatched>
      </Show>
      {props.footer}
    </section>
  );
}
