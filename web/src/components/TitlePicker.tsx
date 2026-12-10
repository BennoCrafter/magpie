// "Change title…": search TMDB and pick what a download really is.
import { createEffect, createSignal, For, Show } from "solid-js";
import { api, type Kind, type Title } from "../lib/api";
import { Poster, titleMeta } from "./SearchBar";
import { inputClass } from "./ui/Field";
import { Modal } from "./ui/Modal";

export function TitlePicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: string;
  onPick: (kind: Kind, id: number) => void;
}) {
  const [text, setText] = createSignal("");
  const [matches, setMatches] = createSignal<Title[]>([]);
  let timer: ReturnType<typeof setTimeout>;

  const search = (q: string) => {
    setText(q);
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const s = await api.suggest(q).catch(() => ({ matches: [] as Title[] }));
      setMatches(s.matches.filter((m) => m.id));
    }, 250);
  };

  createEffect(() => {
    if (props.open) search(props.initial);
  });

  return (
    <Modal open={props.open} onOpenChange={props.onOpenChange} title="Change title">
      <div class="px-5 pb-5">
        <input class={inputClass} placeholder="Search TMDB…" value={text()} onInput={(e) => search(e.currentTarget.value)} autofocus />
        <ul class="mt-3 max-h-[50vh] space-y-1 overflow-y-auto">
          <For each={matches()}>
            {(m) => (
              <li>
                <button
                  type="button"
                  class="flex w-full cursor-pointer items-center gap-3 rounded-lg p-2 text-left hover:bg-hover"
                  onClick={() => props.onPick(m.kind as Kind, m.id as number)}
                >
                  <Poster path={m.poster} class="h-14 w-10" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">{m.title}</span>
                    <small class="text-muted">{titleMeta(m)}</small>
                  </span>
                </button>
              </li>
            )}
          </For>
          <Show when={text() && !matches().length}>
            <li class="py-6 text-center text-sm text-muted">No titles found.</li>
          </Show>
        </ul>
      </div>
    </Modal>
  );
}
