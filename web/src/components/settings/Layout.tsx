// Downloads → Library layout: the shows and movies folders and the name templates, with an example of where a show and
// a movie land, worked out by the server from the values as you type; and the folder rules that send releases
// elsewhere by their indexer category or indexer (anime → anime/), each picking a library folder or creating one.
import { createEffect, createSignal, For, Show } from "solid-js";
import { api, type LayoutPreview, type PathRule, type Settings } from "../../lib/api";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { Select } from "../ui/Select";
import { confirm } from "../ui/confirm";
import { Modal } from "../ui/Modal";
import { catalog, change, draft } from "./state";
import { Card, Row } from "./ui";

const REF = "service.layout";
const KEYS = ["shows", "movies", "episode_template", "movie_template"] as const;
type Key = (typeof KEYS)[number];

const FIELDS: [field: string, means: string][] = [
  ["{title}", "Dexter - Resurrection"],
  ["{year}", "2025"],
  ["{tmdbid}", "259909, so Jellyfin finds the right title"],
  ["{season}", "2, or {season:02} for 02"],
  ["{episode}", "5, or {episode:02} for 05"],
  ["{tag}", "S02E05, or S02E05-E06 for a double episode"],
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

const RULE_FIELDS = [
  { value: "category", label: "category contains" },
  { value: "indexer", label: "indexer name contains" },
];
const NEW = "\0new"; // the "New folder…" entry of a folder choice

export function FolderRules() {
  const list = () => draft.path_rules ?? [];
  const saveList = (apply: (l: PathRule[]) => void) =>
    change(
      (s) => {
        apply(s.path_rules);
      },
      (s): Partial<Settings> => ({ path_rules: s.path_rules }),
    );
  const move = (i: number, by: number) => saveList((l) => l.splice(i + by, 0, ...l.splice(i, 1)));
  const remove = async (i: number) => {
    const r = list()[i];
    if (await confirm({ title: `Remove the rule for “${r.value}”?`, body: "Matching downloads go to the shows or movies folder again. Files already in the library stay where they are.", action: "Remove", danger: true }))
      saveList((l) => l.splice(i, 1));
  };
  // the library's folders to pick from, asked again when the rules change
  const [folders, setFolders] = createSignal<string[]>([]);
  createEffect(
    () => JSON.stringify(draft.path_rules ?? []),
    () => {
      api.layout({}).then((p) => setFolders(p.folders), () => {});
    },
  );
  // the rule open in the dialog: its index, or -1 for a new one; folder: start with "New folder…" chosen
  const [editing, setEditing] = createSignal<{ index: number; newFolder?: boolean } | null>(null);
  const shows = () => String(draft.plugins?.[REF]?.shows ?? "shows");
  const movies = () => String(draft.plugins?.[REF]?.movies ?? "movies");
  return (
    <Card
      id="path-rules"
      title="Folder rules"
      description="Send some downloads to their own folder, for example anime into a separate Jellyfin library. The first rule that matches wins, and you can still change the folder when you review a download."
    >
      <For each={list()}>
        {(r, i) => (
          <div class="grid items-center gap-2 border-t border-line/70 py-3 first:border-t-0 sm:grid-cols-[auto_minmax(0,0.9fr)_minmax(0,0.8fr)_auto_minmax(0,0.8fr)_auto]">
            <span class="w-11 text-xs font-medium text-muted">{i() === 0 ? "If" : "Else if"}</span>
            <Select options={RULE_FIELDS} value={r.field} onChange={(v) => saveList((l) => (l[i()].field = v as PathRule["field"]))} />
            <input
              class={inputClass}
              aria-label="Contains"
              placeholder={r.field === "category" ? "anime" : "nyaa"}
              value={r.value}
              onChange={(e) => saveList((l) => (l[i()].value = e.currentTarget.value))}
            />
            <span class="text-xs text-muted" aria-hidden="true">
              → into
            </span>
            <FolderSelect
              folders={folders()}
              value={r.path}
              onChange={(f) => (f === NEW ? setEditing({ index: i(), newFolder: true }) : saveList((l) => (l[i()].path = f)))}
            />
            <div class="flex">
              <Button size="sm" variant="ghost" aria-label="Move up" disabled={i() === 0} onClick={() => move(i(), -1)}>
                <Icon name="chevron" class="size-3.5 rotate-180" />
              </Button>
              <Button size="sm" variant="ghost" aria-label="Move down" disabled={i() === list().length - 1} onClick={() => move(i(), 1)}>
                <Icon name="chevron" class="size-3.5" />
              </Button>
              <Button size="sm" variant="ghost" aria-label={`Remove the rule for ${r.value}`} onClick={() => remove(i())}>
                <Icon name="trash" class="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </For>
      <p class={`py-2 text-xs text-muted ${list().length ? "border-t border-line/70" : ""}`}>
        {list().length ? "Everything else" : "No rules yet, so everything"} goes to the usual place: shows into <span class="font-mono">{shows()}/</span>, movies into{" "}
        <span class="font-mono">{movies()}/</span>.
      </p>
      <div class="pb-3">
        <Button size="sm" onClick={() => setEditing({ index: -1 })}>
          <Icon name="plus" class="size-3.5" /> Add rule
        </Button>
      </div>
      <Show when={editing()} keyed>
        {(e) => (
          <RuleDialog
            rule={list()[e.index]}
            newFolder={e.newFolder}
            folders={folders()}
            onClose={() => setEditing(null)}
            onSave={(rule) => {
              saveList((l) => (e.index < 0 ? l.push(rule) : (l[e.index] = rule)));
              setEditing(null);
            }}
          />
        )}
      </Show>
    </Card>
  );
}

/** A library folder to pick, or "New folder…"; a folder not in the list (typed before) still shows. */
function FolderSelect(props: { folders: string[]; value: string; onChange: (folder: string) => void }) {
  const options = () => [
    ...[...new Set([...(props.value ? [props.value] : []), ...props.folders])].map((f) => ({ value: f, label: `${f}/` })),
    { value: NEW, label: "New folder…" },
  ];
  // the options are rebuilt when the folders arrive, and Kobalte then reports the same value again
  return <Select options={options()} value={props.value || NEW} onChange={(f) => f !== (props.value || NEW) && props.onChange(f)} />;
}

/** Make a rule or change one: what it checks, and the folder it sends to, an existing one or a new one. */
function RuleDialog(props: { rule?: PathRule; newFolder?: boolean; folders: string[]; onClose: () => void; onSave: (rule: PathRule) => void }) {
  const [field, setField] = createSignal<PathRule["field"]>(props.rule?.field ?? "category");
  const [value, setValue] = createSignal(props.rule?.value ?? "");
  const [folder, setFolder] = createSignal(props.newFolder ? NEW : (props.rule?.path ?? props.folders.find((f) => f === "anime") ?? NEW));
  const [created, setCreated] = createSignal("");
  const path = () => (folder() === NEW ? created().trim().replace(/^\/+|\/+$/g, "") : folder());
  const problem = () =>
    !value().trim() ? "Enter what to look for." : !path() ? "Choose a folder or name a new one." : path().split("/").includes("..") ? "The folder has to be inside the library." : "";
  const anime = () => {
    setField("category");
    setValue("anime");
    if (props.folders.includes("anime")) setFolder("anime");
    else (setFolder(NEW), setCreated("anime"));
  };
  const library = () => String(draft.plugins?.["service.library"]?.library ?? "the library");
  return (
    <Modal open onOpenChange={(open) => !open && props.onClose()} title={props.rule ? "Edit rule" : "New rule"}>
      <form
        class="space-y-4 px-5 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem()) props.onSave({ field: field(), value: value().trim(), path: path() });
        }}
      >
        <Show when={!props.rule}>
          <p class="text-xs text-muted">
            For example:{" "}
            <button type="button" class="cursor-pointer rounded-[5px] border border-line px-1.5 py-0.5 hover:border-muted" onClick={anime}>
              Anime → anime/
            </button>
          </p>
        </Show>
        <div>
          <div class="mb-1.5 text-sm font-medium">If the release's</div>
          <div class="grid gap-2 sm:grid-cols-2">
            <Select options={RULE_FIELDS} value={field()} onChange={(v) => setField(v as PathRule["field"])} />
            <input class={inputClass} aria-label="Contains" placeholder={field() === "category" ? "anime" : "nyaa"} value={value()} onInput={(e) => setValue(e.currentTarget.value)} autofocus={!props.newFolder} />
          </div>
          <p class="mt-1 text-xs text-muted">
            {field() === "category"
              ? "The category the indexer files it under, like TV/Anime. Downloads you add in the client yourself have none."
              : "Part of the indexer's name is enough, like nyaa."}
          </p>
        </div>
        <div>
          <div class="mb-1.5 text-sm font-medium">Put it in</div>
          <FolderSelect folders={props.folders} value={folder() === NEW ? "" : folder()} onChange={setFolder} />
          <Show when={folder() === NEW}>
            <div class="mt-2 flex items-center gap-1.5">
              <span class="max-w-[45%] shrink truncate font-mono text-xs text-muted" title={library()}>
                {library()}/
              </span>
              <input
                class={`${inputClass} min-w-0 flex-1 font-mono text-xs`}
                aria-label="New folder"
                placeholder="anime"
                spellcheck={false}
                value={created()}
                onInput={(e) => setCreated(e.currentTarget.value)}
                autofocus={props.newFolder}
              />
            </div>
            <p class="mt-1 text-xs text-muted">magpie creates it with the first download. Add it to Jellyfin as a library so it shows up there.</p>
          </Show>
        </div>
        <div class="flex items-center justify-end gap-3 border-t border-line pt-4">
          <Show when={problem() && (value() || created())}>
            <span class="mr-auto text-xs text-danger">{problem()}</span>
          </Show>
          <Button variant="ghost" onClick={props.onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!!problem()}>
            {props.rule ? "Save rule" : "Add rule"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
