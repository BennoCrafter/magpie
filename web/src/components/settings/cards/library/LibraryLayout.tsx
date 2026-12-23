// Library → Library layout: the shows and movies folders and the name templates, with an example of where a show and a
// movie land, worked out by the server from the values as you type.
import { createEffect, createSignal, For, Show } from "solid-js";
import { catalog, change, draft } from "../../state";
import { Card, Row } from "../../ui/Card";
import { Button } from "../../../ui/Button";
import { inputClass } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { api } from "../../../../lib/api";
import type { LayoutPreview } from "../../../../lib/types";

export const REF = "service.layout";

const KEYS = ["shows", "movies", "episode_template", "movie_template"] as const;

type Key = (typeof KEYS)[number];

const FIELDS: [field: string, means: string][] = [
  ["{title}", "Dexter - Resurrection"],
  ["{year}", "2025"],
  ["{tmdbid}", "259909, so Jellyfin finds the right title"],
  ["{season}", "2, or {season:02} for 02"],
  ["{episode}", "5, or {episode:02} for 05"],
  ["{tag}", "S02E05, or S02E05-E06 for a double episode"],
  ["{episode_name}", "the episode's name from TMDB"],
];

export function LibraryLayout() {
  const option = (key: Key) => catalog().find((p) => `${p.kind}.${p.name}` === REF)?.options.find((o) => o.key === key);
  const saved = (key: Key) => String(draft.plugins?.[REF]?.[key] ?? option(key)?.default ?? "");
  // what the fields hold while you type; saved when you leave a field
  const [typed, setTyped] = createSignal<Partial<Record<Key, string>>>({});
  const value = (key: Key) => typed()[key] ?? saved(key);
  const commit = (key: Key, v: string) => {
    setTyped(({ [key]: _, ...rest }) => rest);
    change(
      (s) => {
        s.plugins[REF][key] = v;
      },
      (s) => ({ plugins: { [REF]: s.plugins[REF] } }),
    );
  };
  const [preview, setPreview] = createSignal<LayoutPreview | null>(null);
  let timer: ReturnType<typeof setTimeout>;
  createEffect(
    () => KEYS.map(value).join("\n"),
    () => {
      clearTimeout(timer);
      timer = setTimeout(() => api.layout(Object.fromEntries(KEYS.map((k) => [k, value(k)]))).then(setPreview, () => {}), 250);
    },
  );
  const library = () => String(draft.plugins?.["service.library"]?.library ?? "");

  const field = (key: Key, label: string, hint: string) => (
    <Row label={label} hint={hint} text={value(key)} wide={key.endsWith("template")}>
      <div class="flex items-center gap-1.5">
        <Show when={!key.endsWith("template")}>
          <span class="max-w-[45%] shrink truncate font-mono text-xs text-muted" title={library()}>
            {library()}/
          </span>
        </Show>
        <input
          class={`${inputClass} min-w-0 flex-1 font-mono text-xs`}
          aria-label={label}
          autocomplete="off"
          spellcheck={false}
          placeholder={String(option(key)?.default ?? "")}
          value={value(key)}
          onInput={(e) => setTyped((t) => ({ ...t, [key]: e.currentTarget.value }))}
          onChange={(e) => commit(key, e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <Show when={key.endsWith("template") && saved(key) !== option(key)?.default}>
          <Button size="sm" variant="ghost" title="Back to Jellyfin's naming" onClick={() => commit(key, String(option(key)?.default))}>
            Reset
          </Button>
        </Show>
      </div>
    </Row>
  );

  return (
    <Card
      id={REF}
      icon="files"
      title="Library layout"
      description="The folders and file names magpie uses in your library. The defaults match what Jellyfin expects. Changes only affect new downloads."
    >
      {field("shows", "Shows folder", "Your Jellyfin Shows library points here.")}
      {field("movies", "Movies folder", "Your Jellyfin Movies library points here.")}
      {field("episode_template", "Episode names", "Show folder / season folder / file name. Each / starts a new folder.")}
      {field("movie_template", "Movie names", "Movie folder / file name.")}
      <div class="mb-2 rounded-lg bg-hover/60 px-3 py-2 text-xs" aria-live="polite">
        <Show
          when={!preview()?.error}
          fallback={
            <p class="flex gap-1.5 text-danger">
              <Icon name="alert" class="mt-px size-3.5 shrink-0" />
              {preview()?.error}
            </p>
          }
        >
          <div class="mb-1 font-medium text-muted">Example</div>
          <For each={[preview()?.examples?.episode, preview()?.examples?.movie]}>
            {(path) => <p class="font-mono [overflow-wrap:anywhere]">{path ?? "…"}</p>}
          </For>
          <p class="mt-1 text-muted">Subtitles get the same name plus their language, like .deu.srt.</p>
        </Show>
      </div>
      <div class="pb-3 text-xs">
        <p class="pb-1 text-muted">Placeholders:</p>
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
          <For each={FIELDS}>
            {([f, means]) => (
              <>
                <dt class="font-mono">{f}</dt>
                <dd class="text-muted">{means}</dd>
              </>
            )}
          </For>
        </dl>
        <p class="pt-1 text-muted">Empty brackets are dropped: without a year, “Dune ()” becomes “Dune”.</p>
      </div>
    </Card>
  );
}
