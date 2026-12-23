// Text in settings: search words marked, and long explanations cut to their first sentence.
import { createSignal, For, Show } from "solid-js";
import { query } from "../state";
import { Icon } from "../../ui/Icon";
import { firstSentence } from "../../../lib/format";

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

/** An explanation cut to its first sentence; the rest opens below from an info button, or when the search finds it. */
export function Explain(props: { text: string; about: string; class?: string }) {
  const [open, setOpen] = createSignal(false);
  const parts = () => firstSentence(props.text);
  const found = () => query().toLowerCase().split(/\s+/).some((w) => w && parts()[1].toLowerCase().includes(w));
  return (
    <div class={props.class}>
      <p>
        <Hl text={parts()[0]} />
        <Show when={parts()[1]}>
          <button
            type="button"
            aria-label={`More about ${props.about}`}
            aria-expanded={open() || found() ? "true" : "false"}
            onClick={() => setOpen(!open())}
            class="ml-1 inline-flex cursor-pointer rounded-full p-1 align-[-5px] text-muted hover:text-primary aria-expanded:text-primary"
          >
            <Icon name="info" class="size-3.5" />
          </button>
        </Show>
      </p>
      <Show when={parts()[1] && (open() || found())}>
        <p class="mt-1 rounded-lg bg-hover px-2.5 py-2">
          <Hl text={parts()[1]} />
        </p>
      </Show>
    </div>
  );
}
