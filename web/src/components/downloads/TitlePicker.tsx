import { createEffect, createSignal, For, Show } from "solid-js";
import { api } from "../../lib/api";
import type { Title } from "../../lib/types";
import type { Kind } from "../../lib/types";
import { Poster, titleMeta } from "../search/SearchBar";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";

export function TitlePicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: string;
  onPick: (kind: Kind, id: number) => void;
  current?: { kind: Kind; id: number; dest?: string }; // magpie's guess
  reasons?: string[]; // why magpie isn't sure about it
  onConfirm?: () => void; // approve the guess as it is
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

  createEffect(
    () => props.open && props.initial,
    (initial) => {
      if (initial !== false) search(initial);
    },
  );

  const isCurrent = (m: Title) => m.id === props.current?.id && m.kind === props.current?.kind;
  const pick = (m: Title) => {
    if (!isCurrent(m)) props.onPick(m.kind as Kind, m.id as number);
    else if (props.onConfirm) props.onConfirm();
    else props.onOpenChange(false);
  };

  return (
    <Modal open={props.open} onOpenChange={props.onOpenChange} title={props.onConfirm ? "Which one is it?" : "Change title"}>
      <div class="px-5 pb-5">
        <Show when={props.reasons?.length}>
          <ul class="mb-3 space-y-1 rounded-lg bg-secondary-soft px-3 py-2 text-xs">
            <For each={props.reasons}>
              {(r) => (
                <li class="flex gap-1.5">
                  <Icon name="alert" class="mt-px size-3.5 shrink-0 text-warn" />
                  {r}
                </li>
              )}
            </For>
          </ul>
        </Show>
        <input class={inputClass} placeholder="Search TMDB…" value={text()} onInput={(e) => search(e.currentTarget.value)} autofocus />
        <ul class="mt-3 max-h-[50vh] space-y-1 overflow-y-auto">
          <For each={matches()}>
            {(m) => (
              <li>
                <button
                  type="button"
                  class={["flex w-full cursor-pointer items-center gap-3 rounded-lg p-2 text-left hover:bg-hover", { "bg-primary-soft": isCurrent(m) }]}
                  onClick={() => pick(m)}
                >
                  <Poster path={m.poster} class="h-14 w-10" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">{m.title}</span>
                    <small class="block text-muted">{titleMeta(m)}</small>
                    <Show when={isCurrent(m) && props.current?.dest}>
                      <small class="block truncate text-muted">→ {props.current?.dest}</small>
                    </Show>
                  </span>
                  <Show when={isCurrent(m)}>
                    <span class="shrink-0 text-xs font-semibold text-primary">{props.onConfirm ? "magpie's guess" : "Current"}</span>
                  </Show>
                </button>
              </li>
            )}
          </For>
          <Show when={text() && !matches().length}>
            <li class="py-6 text-center text-sm text-muted">No titles found.</li>
          </Show>
        </ul>
        <Show when={props.onConfirm}>
          <div class="mt-4 flex items-center justify-end gap-3 border-t border-line pt-4">
            <span class="text-xs text-muted">Or click the right title above</span>
            <Button variant="primary" onClick={() => props.onConfirm?.()}>
              <Icon name="check" class="size-4" />
              Approve magpie's guess
            </Button>
          </div>
        </Show>
      </div>
    </Modal>
  );
}
