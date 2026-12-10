// The start screen before the first search: the magpie idles, a line changes every few seconds, and a click on
// the bird makes it hop and say something.
import { createSignal, onCleanup, Show } from "solid-js";
import { appearance } from "../lib/appearance";
import { Magpie } from "./Magpie";

const LINES = [
  "Magpies collect shiny things. So do you.",
  "Try “dexter s02” or “dune 2021 2160p”.",
  "Typos are fine. “inceptoin” still finds Inception.",
  "Add s06e03 to a search to get one episode.",
  "Downloads land in Jellyfin under their proper name.",
  "Not sure about a match? It waits for you in Downloads.",
  "Magpies recognise themselves in a mirror. Few birds can.",
];

const CAWS = ["Shiny!", "Kraa!", "Ooh, 4K?", "Mine!", "*pecks*", "Search something!"];

export function EmptyState(props: { onPick: (query: string) => void }) {
  const [line, setLine] = createSignal(0);
  const [caw, setCaw] = createSignal<string | null>(null);
  const [hopping, setHopping] = createSignal(false);
  const timer = setInterval(() => setLine((i) => (i + 1) % LINES.length), 6000);
  onCleanup(() => clearInterval(timer));

  const poke = () => {
    setHopping(false);
    requestAnimationFrame(() => setHopping(true));
    setCaw(CAWS[Math.floor(Math.random() * CAWS.length)]);
    setTimeout(() => setCaw(null), 1600);
  };

  return (
    <div class="flex flex-col items-center px-4 pt-[8vh] pb-16 text-center">
      <Show when={appearance.magpie}>
        <div class="relative">
          <Magpie class="size-44" hopping={hopping()} onClick={poke} />
          <Show when={caw()}>
            <div class="anim-row absolute -top-2 left-[70%] rounded-xl rounded-bl-sm border border-line bg-panel px-3 py-1 text-sm font-semibold whitespace-nowrap shadow-card">
              {caw()}
            </div>
          </Show>
        </div>
      </Show>
      <p class="mt-6 text-lg font-semibold tracking-tight">What are we looking for?</p>
      <Show keyed when={LINES[line()]}>
        {(text) => <p class="animate-row mt-1 text-sm text-muted">{text}</p>}
      </Show>
      <div class="mt-6 flex flex-wrap justify-center gap-2">
        {["severance s02", "dune part two", "the bear s03e01"].map((q) => (
          <button
            type="button"
            class="cursor-pointer rounded-full border border-line bg-panel px-3 py-1 text-xs text-muted transition-colors hover:border-primary hover:text-primary"
            onClick={() => props.onPick(q)}
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
