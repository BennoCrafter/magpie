// The "strip" layout: running downloads and ones waiting for review as small cards above the results.
import { For, Show } from "solid-js";
import { Marquee } from "../ui/Marquee";
import { jobs, setHighlighted } from "../../state/jobs";

export function Strip(props: { onOpen: () => void }) {
  const current = () => jobs.filter((j) => j.status === "downloading" || j.status === "review");
  return (
    <Show when={current().length}>
      <div class="mt-3 flex gap-2 overflow-x-auto pb-1" data-downloads-target>
        <For each={current()}>
          {(j) => (
            <button
              type="button"
              onClick={() => {
                setHighlighted(j.id);
                props.onOpen();
              }}
              class="animate-row surface w-52 shrink-0 cursor-pointer rounded-xl border border-line p-2.5 text-left shadow-card hover:border-muted"
            >
              <Marquee text={j.match?.title || j.title} class="text-[13px] font-semibold" />
              <div class="mt-2 h-1 overflow-hidden rounded-full bg-hover">
                <div
                  class={["h-full rounded-full", { "bg-primary progress-stripes fx": j.status === "downloading", "bg-warn": j.status === "review" }]}
                  style={{ width: `${j.status === "review" ? 100 : Math.round(j.progress * 100)}%` }}
                />
              </div>
              <div class="mt-1 text-[11px] text-muted tabular-nums">
                {j.status === "review" ? "Needs review" : `${Math.round(j.progress * 100)}%`}
              </div>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}
