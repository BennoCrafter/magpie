// The search box with title suggestions from TMDB (typo-tolerant via the server) while typing.
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import { api } from "../../lib/api";
import type { Title } from "../../lib/types";
import { Icon } from "../ui/Icon";

type Suggestion = Title & { fill: string };

export const titleMeta = (t: Pick<Title, "year" | "kind">) => [t.year, t.kind === "tv" ? "show" : "movie"].filter(Boolean).join(" · ");

export function SearchBar(props: { value: string; onSubmit: (text: string) => void }) {
  let input!: HTMLInputElement;
  let form!: HTMLFormElement;
  let timer: ReturnType<typeof setTimeout>;
  const [suggestions, setSuggestions] = createSignal<Suggestion[]>([]);
  const [selected, setSelected] = createSignal(-1);
  const [open, setOpen] = createSignal(false);

  let asked = 0; // suggestions only show for the latest keystroke, never after the search was submitted
  const close = () => {
    clearTimeout(timer);
    asked++;
    setOpen(false);
    setSelected(-1);
  };

  const submit = (text = input.value) => {
    input.value = text.trim();
    close();
    input.blur(); // on a phone or iPad this also puts the keyboard away
    if (input.value) props.onSubmit(input.value);
  };

  const onInput = () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (text.length < 3) return close();
    const ask = ++asked;
    timer = setTimeout(async () => {
      const s = await api.suggest(text).catch(() => null);
      if (!s || ask !== asked) return;
      // keep the season/episode the user typed: "dexter resu s02" -> "Dexter: Resurrection S02"
      const tag = (text.match(/\b(s\d{1,2}(e\d{1,3})?)\b/i)?.[0] ?? "").toUpperCase();
      setSuggestions(s.matches.filter((m) => m.id).map((m) => ({ ...m, fill: `${m.title} ${tag}`.trim() })));
      setSelected(-1);
      setOpen(suggestions().length > 0);
    }, 250);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      close();
      input.blur();
      return;
    }
    const count = suggestions().length;
    if (!open() || !count) return;
    if (e.key === "Enter" && selected() >= 0) {
      e.preventDefault();
      return submit(suggestions()[selected()].fill);
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    setSelected((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + count) % count);
  };

  const outside = (e: MouseEvent) => !form.contains(e.target as Node) && close();
  // Cmd+F (Ctrl+F) jumps to the search box instead of the browser's find-in-page
  const shortcut = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  };
  onSettled(() => {
    input.value = props.value;
    document.addEventListener("click", outside);
    document.addEventListener("keydown", shortcut);
  });
  onCleanup(() => {
    document.removeEventListener("click", outside);
    document.removeEventListener("keydown", shortcut);
  });

  return (
    <form
      ref={form}
      class="relative"
      autocomplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Icon name="search" class="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted" />
      <input
        ref={input}
        type="search"
        placeholder="Search movies and shows…"
        aria-label="Search"
        autofocus
        role="combobox"
        aria-expanded={open() ? "true" : "false"}
        aria-controls="suggestions"
        onInput={onInput}
        onKeyDown={onKeyDown}
        class="w-full rounded-2xl border border-fg/10 focus-visible:outline-none bg-panel/45 py-3 pr-3.5 pl-11 text-base text-fg shadow-card backdrop-blur-xl backdrop-saturate-150 outline-none transition-[border-color,box-shadow,background-color] placeholder:text-muted focus:border-fg/25 focus:bg-panel/65 focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--fg)_6%,transparent),var(--shadow)]"
      />
      <Show when={open()}>
        <div
          id="suggestions"
          role="listbox"
          class="anim-pop absolute inset-x-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-2xl border border-fg/10 bg-panel/80 p-1 shadow-card backdrop-blur-xl backdrop-saturate-150"
          data-expanded
        >
          <For each={suggestions()}>
            {(s, i) => (
              <button
                type="button"
                role="option"
                aria-selected={i() === selected() ? "true" : "false"}
                onClick={() => submit(s.fill)}
                class="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-hover aria-selected:bg-hover"
              >
                <Poster path={s.poster} />
                <span class="min-w-0 flex-1 truncate">{s.fill}</span>
                <small class="text-muted">{titleMeta(s)}</small>
              </button>
            )}
          </For>
        </div>
      </Show>
    </form>
  );
}

/** A tiny TMDB poster, or an empty tile when there is none. */
export function Poster(props: { path: string | null; class?: string }) {
  return (
    <Show when={props.path} fallback={<span class={`block shrink-0 rounded bg-hover ${props.class ?? "h-9 w-6"}`} />}>
      <img
        src={`https://image.tmdb.org/t/p/w92${props.path}`}
        alt=""
        loading="lazy"
        class={`shrink-0 rounded object-cover ${props.class ?? "h-9 w-6"}`}
      />
    </Show>
  );
}
