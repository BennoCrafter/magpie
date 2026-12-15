// Text that doesn't fit scrolls, like a long song title in Apple Music: it waits, slides through once, and repeats.
// Text that fits stays still; with reduced motion it is cut with "…" instead.
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { motion } from "../../lib/appearance";

const GAP = 40; // px between the end of the text and its repeat
const SPEED = 32; // px per second

export function Marquee(props: { text: string; class?: string; title?: string }) {
  let box!: HTMLSpanElement;
  let first!: HTMLSpanElement;
  const [width, setWidth] = createSignal(0); // of the text, when it is wider than the box
  // an inline span's scrollWidth is always 0: measure what it renders
  const measure = () => {
    const w = Math.ceil(first.getBoundingClientRect().width);
    setWidth(w > box.clientWidth + 1 ? w : 0);
  };
  onSettled(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    measure();
    return () => observer.disconnect();
  });
  createEffect(
    () => props.text,
    () => queueMicrotask(measure),
  );
  const moving = () => width() > 0 && motion() !== "reduced";
  return (
    <span
      ref={box}
      title={props.title ?? props.text}
      class={`block min-w-0 overflow-hidden whitespace-nowrap ${moving() ? "marquee-mask" : "text-ellipsis"} ${props.class ?? ""}`}
    >
      <span
        class={moving() ? "marquee inline-flex" : ""}
        style={moving() ? { "--shift": `-${width() + GAP}px`, "--duration": `${(width() + GAP) / SPEED + 3}s`, gap: `${GAP}px` } : undefined}
      >
        <span ref={first}>{props.text}</span>
        <Show when={moving()}>
          <span aria-hidden="true">{props.text}</span>
        </Show>
      </span>
    </span>
  );
}
