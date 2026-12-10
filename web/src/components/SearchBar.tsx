// The search box with title suggestions from TMDB (typo-tolerant via the server) while typing.
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { api, type Title } from "../lib/api";
import { Icon } from "./ui/Icon";

type Suggestion = Title & { fill: string };

export const titleMeta = (t: Pick<Title, "year" | "kind">) => `${t.year ?? ""} · ${t.kind === "tv" ? "show" : "movie"}`;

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
    const count = suggestions().length;
    if (!open() || !count) return;
    if (e.key === "Escape") return close();
    if (e.key === "Enter" && selected() >= 0) {
      e.preventDefault();
      return submit(suggestions()[selected()].fill);
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    setSelected((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + count) % count);
  };

  const outside = (e: MouseEvent) => !form.contains(e.target as Node) && close();
  onMount(() => {
    input.value = props.value;
    document.addEventListener("click", outside);
  });
  onCleanup(() => document.removeEventListener("click", outside));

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
        aria-expanded={open()}
        aria-controls="suggestions"
        onInput={onInput}
        onKeyDown={onKeyDown}
        class="surface w-full rounded-xl border border-line py-3 pr-3.5 pl-11 text-base text-fg shadow-card outline-none placeholder:text-muted focus:border-primary focus:ring-3 focus:ring-primary-soft"
      />
      <Show when={open()}>
        <div
          id="suggestions"
          role="listbox"
          class="anim-pop absolute inset-x-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-xl border border-line bg-panel p-1 shadow-card"
          data-expanded
        >
          <For each={suggestions()}>
            {(s, i) => (
              <button
                type="button"
                role="option"
                aria-selected={i() === selected()}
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
