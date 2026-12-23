// A live log of what the current search is doing, for the curious (Settings → Appearance → Search log).
import { createEffect, For, Show } from "solid-js";
import { appearance } from "../../lib/appearance";
import { log } from "../../state/search";

const COLOR = { info: "text-muted", ok: "text-ok", error: "text-danger" };

export function SearchLog() {
  let box: HTMLOListElement | undefined;
  // keep the newest line in view
  createEffect(log, () => {
    queueMicrotask(() => box?.scrollTo({ top: box.scrollHeight, behavior: "smooth" }));
  });
  return (
    <Show when={appearance.searchLog && log().length}>
      <ol ref={box} class="mt-3 max-h-28 overflow-y-auto rounded-lg border border-line bg-surface/50 px-3 py-2 font-mono text-[11px] leading-5">
        <For each={log()}>
          {(line) => (
            <li class="animate-row flex gap-3">
              <span class="w-12 shrink-0 text-right text-muted tabular-nums">{(line.at / 1000).toFixed(1)}s</span>
              <span class={COLOR[line.kind]}>{line.text}</span>
            </li>
          )}
        </For>
      </ol>
    </Show>
  );
}
