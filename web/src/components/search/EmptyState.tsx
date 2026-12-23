// The start screen before the first search: the magpie idles and reacts when clicked.
import { createSignal, For, onCleanup, Show } from "solid-js";
import { appearance } from "../../lib/appearance";
import { Magpie, REACTIONS, type Reaction } from "../magpie/Magpie";

/** What the start screen says and offers; change freely. */
const START = {
  title: "What are we looking for?",
  lines: ["Magpies collect shiny things. So do you."], // rotates every 6 s when there is more than one
  examples: ["severance s02", "dune part two", "the bear s03e01"], // one-click searches; [] hides them
  caws: ["Shiny!", "Kraa!", "Ooh, 4K?", "Mine!", "*pecks*", "Search something!"],
};

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

export function EmptyState(props: { onPick: (query: string) => void }) {
  const [line, setLine] = createSignal(0);
  const [caw, setCaw] = createSignal<string | null>(null);
  const [reaction, setReaction] = createSignal<Reaction | null>(null);
  let reset: ReturnType<typeof setTimeout>;
  const timer = setInterval(() => setLine((i) => (i + 1) % START.lines.length), 6000);
  onCleanup(() => clearInterval(timer));

  const poke = () => {
    clearTimeout(reset);
    setReaction(null);
    requestAnimationFrame(() => setReaction(pick(REACTIONS)));
    setCaw(pick(START.caws));
    reset = setTimeout(() => {
      setReaction(null);
      setCaw(null);
    }, 1600);
  };

  return (
    <div class="flex flex-1 flex-col items-center justify-center px-4 pb-[6vh] text-center">
      <Show when={appearance.magpie}>
        <div class="relative">
          <Magpie class="size-44" reaction={reaction()} onClick={poke} />
          <Show when={caw()}>
            <div class="animate-row absolute -top-2 left-[70%] rounded-xl rounded-bl-sm border border-line bg-panel px-3 py-1 text-sm font-semibold whitespace-nowrap shadow-card">
              {caw()}
            </div>
          </Show>
        </div>
      </Show>
      <p class="mt-6 text-lg font-semibold tracking-tight">{START.title}</p>
      <Show keyed when={START.lines[line()]}>
        {(text) => <p class="animate-row mt-1 text-sm text-muted">{text}</p>}
      </Show>
      <Show when={START.examples.length}>
        <div class="mt-6 flex flex-wrap justify-center gap-2">
          <For each={START.examples}>
            {(q) => (
              <button
                type="button"
                class="cursor-pointer rounded-full border border-line bg-panel/60 px-3 py-1 text-xs text-muted backdrop-blur transition-all hover:-translate-y-0.5 hover:border-fg/30 hover:text-fg"
                onClick={() => props.onPick(q)}
              >
                {q}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
