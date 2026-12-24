// The search's waiting and nothing-found screens: a random GIF, and while waiting other GIFs and
// lines every few seconds.
import { createSignal, onSettled, Show } from "solid-js";
import { motion } from "../../lib/appearance";

const GIFS = [
  "bored-kid", "frog-chilling", "homer-hedge", "luggage-wait", "michael-scott", "mj-popcorn", "mr-bean-waiting",
  "spongebob", "still-waiting", "popcorn-birds", "movie-time-popcorn", "muppets-theater", "film-reel",
  "fabelmans-film", "were-waiting", "lights-camera",
];
export const WAITING = [
  "Asking the indexers…", "Some trackers take their time…", "Finding a seat in the dark…", "Rewinding the VHS…", "Microwaving popcorn…", "Skipping the trailers…",
  "Adjusting the tracking…", "Untangling film reels…", "Blowing on the cartridge…", "Waiting for the slow tracker…",
];

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export function GifState(props: { title: string; lines?: string[]; children?: unknown }) {
  const [gif, setGif] = createSignal(pick(GIFS));
  const [line, setLine] = createSignal(props.lines ? pick(props.lines) : "");
  onSettled(() => {
    if (!props.lines) return;
    const lines = props.lines;
    const timer = setInterval(() => setLine(pick(lines)), 2600);
    const gifs = setInterval(() => setGif((now) => pick(GIFS.filter((g) => g !== now))), 6000);
    return () => {
      clearInterval(timer);
      clearInterval(gifs);
    };
  });
  return (
    <div class="anim-fade flex flex-col items-center px-4 py-10 text-center">
      <Show when={motion() !== "reduced"}>
        {/* a fixed height while they change, so the text below stays put */}
        <div class={`flex items-center justify-center ${props.lines ? "h-[220px]" : ""}`}>
          <img src={`gifs/${gif()}.gif`} alt="" class="h-auto max-h-[220px] w-auto max-w-[min(340px,100%)] rounded-xl" />
        </div>
      </Show>
      <p class="mt-4 text-[15px] font-semibold">{props.title}</p>
      <Show when={line()}>
        <p class="mt-1 text-sm text-muted">{line()}</p>
      </Show>
      {props.children as never}
    </div>
  );
}
