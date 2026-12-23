// The files of a job: where each one goes in the library, and (for shows) its season and episode numbers,
// which you can correct when the name didn't say.
import { createSignal, For, Show } from "solid-js";
import type { FileFix } from "../../lib/types";
import type { Job } from "../../lib/types";
import type { JobFile } from "../../lib/types";
import { plural } from "../../lib/format";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Marquee } from "../ui/Marquee";

const numberInput =
  "h-7 rounded-md border border-line bg-panel px-1.5 text-center text-xs tabular-nums outline-none focus:border-primary";

/** "S" or "E" in front of its number field, as one aligned unit. */
function NumberField(props: { label: string; name: string; value: string; class: string; onInput: (v: string) => void }) {
  return (
    <label class="flex items-center gap-1 text-[11px] font-medium text-muted">
      {props.label}
      <input
        class={`${numberInput} ${props.class}`}
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        aria-label={props.name}
        inputmode="numeric"
      />
    </label>
  );
}

function FileProgress(props: { value: number }) {
  return (
    <div class="mt-1 flex items-center gap-2">
      <div class="h-1 flex-1 overflow-hidden rounded-full bg-hover">
        <div
          class={["h-full rounded-full transition-[width] duration-500", { "bg-primary": props.value < 1, "bg-ok": props.value >= 1 }]}
          style={{ width: `${Math.round(props.value * 100)}%` }}
        />
      </div>
      <span class="w-8 text-right text-[10px] text-muted tabular-nums">
        {props.value >= 1 ? "done" : `${Math.round(props.value * 100)}%`}
      </span>
    </div>
  );
}

export function FilesTable(props: {
  job: Job;
  open: boolean | null;
  onOpenChange: (open: boolean) => void;
  onSave: (files: FileFix[]) => Promise<void>;
}) {
  const rows = () => (props.job.files ?? []).filter((f) => f.skip !== "not a video");
  const problems = () => rows().filter((f) => !f.skip && f.confidence === "low").length;
  const tv = () => props.job.match?.kind === "tv";
  const downloading = () => props.job.status === "downloading";
  const open = () => props.open ?? (problems() > 0 || (downloading() && rows().length > 1));
  // edits by file name; the server's numbers show until you change them
  const [edits, setEdits] = createSignal<Record<string, { season: string; episodes: string }>>({});
  const [saving, setSaving] = createSignal(false);

  const current = (f: JobFile) =>
    edits()[f.name] ?? { season: f.season != null ? String(f.season) : "", episodes: (f.episodes ?? []).join(",") };
  const edit = (f: JobFile, key: "season" | "episodes", value: string) =>
    setEdits((all) => ({ ...all, [f.name]: { ...current(f), [key]: value } }));

  const changed = (): FileFix[] =>
    rows().flatMap((f) => {
      const e = edits()[f.name];
      if (!e) return [];
      const season = Number(e.season);
      const episodes = e.episodes.split(/[ ,-]+/).filter(Boolean).map(Number);
      const same = season === f.season && episodes.join() === (f.episodes ?? []).join();
      return season && episodes.length && !same ? [{ name: f.name, season, episodes }] : [];
    });

  const save = async () => {
    setSaving(true);
    await props.onSave(changed());
    setSaving(false);
    setEdits({});
  };

  return (
    <div class="mt-3 border-t border-line pt-2.5">
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1.5 text-xs text-muted hover:text-fg"
        aria-expanded={open() ? "true" : "false"}
        onClick={() => props.onOpenChange(!open())}
      >
        <Icon name="chevron" class={`size-3.5 transition-transform ${open() ? "" : "-rotate-90"}`} />
        {plural(rows().length, "file")}
        <Show when={problems()}>
          <span class="text-danger">
            · {problems()} need{problems() === 1 ? "s" : ""} a fix
          </span>
        </Show>
      </button>
      <Show when={open()}>
        <ul class="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
          <For each={rows()}>
            {(f) => (
              <li
                class={[
                  "grid items-center gap-x-3 px-3 py-2.5 transition-colors hover:bg-hover",
                  tv() ? "grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-1",
                  { "bg-danger/5": !f.skip && f.confidence === "low" },
                ]}
              >
                <div class={["min-w-0 text-xs", { "text-muted": !!f.skip }]}>
                  <Marquee text={f.name.split("/").pop() ?? f.name} title={f.name} class="font-medium" />
                  <Show
                    when={!f.skip && f.dest}
                    fallback={<p class={`mt-0.5 text-[11px] ${f.skip ? "text-muted" : "text-danger"}`}>{f.skip || f.reason}</p>}
                  >
                    <Marquee text={`→ ${f.dest}`} class="mt-0.5 text-[11px] text-muted" />
                  </Show>
                  <Show when={downloading() && !f.skip}>
                    <FileProgress value={f.progress ?? 0} />
                  </Show>
                </div>
                <Show when={tv() && !f.skip}>
                  <div class="flex items-center gap-2">
                    <NumberField label="S" name="Season" class="w-10" value={current(f).season} onInput={(v) => edit(f, "season", v)} />
                    <NumberField label="E" name="Episodes" class="w-14" value={current(f).episodes} onInput={(v) => edit(f, "episodes", v)} />
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={changed().length}>
          <div class="mt-2.5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEdits({})}>
              Undo
            </Button>
            <Button size="sm" variant="primary" disabled={saving()} onClick={save}>
              Save {plural(changed().length, "change")}
            </Button>
          </div>
        </Show>
      </Show>
    </div>
  );
}
