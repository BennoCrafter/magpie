// Search → Indexers: the sources searched together, added from a menu of types and Torznab presets (Prowlarr, Jackett...), each with its own options, Test and
// on/off; Prowlarr's own indexers can be switched off one by one, and each indexer has the title languages it's searched
// in. The whole list saves together, like a connection.
import { DropdownMenu } from "@kobalte/core/dropdown-menu";
import { createEffect, createSignal, createStore, For, onSettled, Show, snapshot } from "solid-js";
import { api, type Indexer, type PluginInfo, type Source } from "../../lib/api";
import { settings } from "../../state/settings";
import { Button, buttonClass } from "../ui/Button";
import { confirm } from "../ui/confirm";
import { Icon } from "../ui/Icon";
import { inputClass } from "../ui/Field";
import { Switch } from "../ui/Switch";
import { OnOff, OptionRows } from "./PluginCard";
import { catalog, markUnsaved, matches, query, same, save, setDraft, tracked } from "./state";
import { Card, Hl, TestResult, UnsavedBar } from "./ui";

// Torznab feeds "Add indexer" offers in place of plain Torznab; Jackett and NZBHydra2 with their usual address filled in
const PRESETS: { type: string; label: string; hint: string; options?: Record<string, unknown> }[] = [
  { type: "torznab", label: "Jackett", hint: "All of Jackett's indexers in one feed", options: { url: "http://localhost:9117/api/v2.0/indexers/all/results/torznab/api" } },
  { type: "torznab", label: "NZBHydra2", hint: "NZBHydra2's Torznab feed", options: { url: "http://localhost:5076/torznab/api" } },
  { type: "torznab", label: "Other Torznab feed", hint: "Any tracker with a Torznab feed" },
];

const strip = (s: Source): Source => {
  const { secrets_set, ...rest } = s;
  return rest;
};

export function Indexers(props: { onGuide: () => void }) {
  const types = () => catalog().filter((p) => p.kind === "indexer");
  const saved = () => (settings()?.sources ?? []).map(strip);
  const [edit, setEdit] = createStore<{ list: Source[] }>({ list: [] });
  const [ready, setReady] = createSignal(false);
  const [open, setOpen] = createSignal<number | null>(null);
  let trigger!: HTMLButtonElement;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [found, setFound] = createSignal<Indexer[]>([]);
  const reset = () => {
    setEdit(() => ({ list: structuredClone(saved()) }));
    setOpen(null);
  };
  const loadIndexers = () => api.allIndexers().then(setFound, () => {});
  onSettled(() => {
    reset();
    setReady(true);
    loadIndexers();
  });
  const dirty = () => ready() && !same(tracked(edit.list), saved());

  const commit = async () => {
    setBusy(true);
    const result = await save({ sources: snapshot(edit).list });
    setBusy(false);
    if (!result) return setError("Not saved, see below");
    setError("");
    setDraft((s) => {
      s.sources = result.sources;
    });
    setEdit(() => ({ list: result.sources.map(strip) }));
    loadIndexers();
  };
  createEffect(dirty, (d) => markUnsaved("sources", d ? commit : null));

  // every indexer type (Prowlarr, your own...), with Torznab replaced by its presets
  const choices = () => [
    ...types()
      .filter((t) => !PRESETS.some((p) => p.type === t.name))
      .map((t) => ({ type: t.name, label: t.label, hint: t.description })),
    ...PRESETS.filter((p) => types().some((t) => t.name === p.type)),
  ];
  const add = (choice: (typeof PRESETS)[number]) => {
    const type = types().find((t) => t.name === choice.type)!;
    const options = { ...Object.fromEntries(type.options.map((o) => [o.key, o.default])), ...choice.options };
    setEdit((s) => {
      s.list.push({ id: "", type: type.name, name: choice.label, enabled: true, options, disabled: [] });
    });
    setOpen(edit.list.length - 1);
  };

  return (
    <Card
      id="indexers"
      title="Indexers"
      description="Where magpie searches. It asks every source that's on at the same time and merges the results. A source can be Prowlarr with many indexers, or a single Torznab feed."
      footer={
        <Show when={dirty()}>
          <UnsavedBar onSave={commit} onDiscard={reset} saving={busy()} error={error()} />
        </Show>
      }
    >
      <ul class="space-y-2 pt-1 pb-2">
        <For each={edit.list}>
          {(src, i) => (
            <Show when={!query() || matches(`${src.name} ${src.type} indexer source`) || matches("indexers")}>
              <SourceItem
                source={src}
                type={types().find((t) => t.name === src.type)}
                secretsSet={settings()?.sources.find((s) => s.id === src.id)?.secrets_set}
                indexers={found().filter((ix) => ix.source === src.id)}
                open={open() === i()}
                onToggleOpen={() => setOpen(open() === i() ? null : i())}
                onChange={(apply) => setEdit((s) => apply(s.list[i()]))}
                onRemove={async () => {
                  const ok = await confirm({
                    title: `Remove ${src.name}?`,
                    body: "magpie stops searching it once you save, and its settings are deleted.",
                    action: "Remove",
                    danger: true,
                  });
                  if (ok)
                    setEdit((s) => {
                      s.list.splice(i(), 1);
                    });
                }}
              />
            </Show>
          )}
        </For>
      </ul>
      <div class="pb-3">
        <DropdownMenu gutter={4} placement="bottom-start">
          <DropdownMenu.Trigger ref={trigger} class={buttonClass("default", "sm")}>
            <Icon name="plus" class="size-3.5" /> Add indexer
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              // the trigger toggles the menu itself; without this, the outside-press closes it and the click reopens it
              onPointerDownOutside={(e) => trigger.contains(e.target as Node) && e.preventDefault()}
              class="anim-pop z-50 min-w-[240px] rounded-xl border border-line bg-panel p-1 shadow-card outline-none"
            >
              <For each={choices()}>
                {(c) => (
                  <DropdownMenu.Item onSelect={() => add(c)} class="cursor-pointer rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-hover">
                    <div class="text-sm">{c.label}</div>
                    <div class="text-xs text-muted">{c.hint}</div>
                  </DropdownMenu.Item>
                )}
              </For>
              <DropdownMenu.Separator class="my-1 border-line" />
              <DropdownMenu.Item onSelect={props.onGuide} class="flex cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-hover">
                <Icon name="code" class="mt-0.5 size-4 shrink-0 text-muted" />
                <div>
                  <div class="text-sm">Not there? Add your own</div>
                  <div class="text-xs text-muted">An indexer is a small Python plugin</div>
                </div>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu>
      </div>
    </Card>
  );
}

function SourceItem(props: {
  source: Source;
  type?: PluginInfo;
  secretsSet?: string[];
  indexers: Indexer[];
  open: boolean;
  onToggleOpen: () => void;
  onChange: (apply: (s: Source) => void) => void;
  onRemove: () => void;
}) {
  const [test, setTest] = createSignal<{ ok: boolean; text: string } | null>(null);
  const runTest = async () => {
    setTest({ ok: true, text: "Asking…" });
    try {
      setTest({ ok: true, text: (await api.test({ source: snapshot(props.source) })).text });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    }
  };
  const many = () => props.indexers.length > 1 || props.type?.name === "prowlarr";
  return (
    <li class={`rounded-lg border border-line ${props.source.enabled ? "" : "opacity-70"}`}>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <OnOff
          checked={props.source.enabled}
          onChange={(v) =>
            props.onChange((s) => {
              s.enabled = v;
            })
          }
        />
        <button type="button" class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left" onClick={props.onToggleOpen} aria-expanded={props.open ? "true" : "false"}>
          <span class="truncate text-sm font-medium">
            <Hl text={props.source.name} />
          </span>
          <span class="rounded-[5px] border border-line px-1.5 text-[11px] text-muted">{props.type?.label ?? props.source.type}</span>
          <Show when={many() && props.indexers.length}>
            <span class="text-[11px] text-muted">
              {props.indexers.filter((ix) => !ix.off).length}/{props.indexers.length} indexers on
            </span>
          </Show>
          <Icon name="chevron" class={`ml-auto size-4 text-muted transition-transform ${props.open ? "rotate-180" : ""}`} />
        </button>
        <Button size="sm" onClick={runTest}>
          Test
        </Button>
      </div>
      <Show when={test()}>
        <div class="px-3 pb-2">
          <TestResult result={test()} />
        </div>
      </Show>
      <Show when={props.open}>
        <div class="border-t border-line px-3 pb-2">
          <div class="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:items-center">
            <div class="text-sm font-medium">Name</div>
            <input
              class={inputClass}
              value={props.source.name}
              aria-label="Name"
              onInput={(e) =>
                props.onChange((s) => {
                  s.name = e.currentTarget.value;
                })
              }
            />
          </div>
          <Show when={props.type}>
            {(t) => (
              <OptionRows
                options={t().options}
                values={props.source.options}
                live
                secretsSet={props.secretsSet}
                onChange={(key, value) =>
                  props.onChange((s) => {
                    s.options[key] = value;
                  })
                }
                target={() => ({ source: snapshot(props.source) })}
              />
            )}
          </Show>
          <Show when={many()}>
            <div class="border-t border-line/70 py-3">
              <div class="text-sm font-medium">Its indexers</div>
              <Show
                when={props.indexers.length}
                fallback={<p class="mt-1 text-xs text-muted">{props.source.id ? "No indexers found. Check the URL and key with Test." : "Save first to see its indexers."}</p>}
              >
                <p class="mt-0.5 mb-2 text-xs text-muted">
                  Indexers you switch off aren't searched. The letters on the right are the languages magpie searches titles in: turn on DE for a German
                  tracker, and typing “Shawshank” also searches “Die Verurteilten” there. New Prowlarr indexers show up after “Reload indexers” next to the
                  results.
                </p>
                <div class="divide-y divide-line/60">
                  <For each={props.indexers}>
                    {(ix) => (
                      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1">
                        <Switch
                          checked={!props.source.disabled.includes(ix.index as number)}
                          onChange={(on) =>
                            props.onChange((s) => {
                              s.disabled = on ? s.disabled.filter((d) => d !== ix.index) : [...s.disabled, ix.index as number];
                            })
                          }
                        >
                          {ix.name}
                        </Switch>
                        <Show when={ix.index != null}>
                          <Languages source={props.source} indexer={ix} onChange={props.onChange} />
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>
          <Show when={!many()}>
            <div class="grid gap-x-6 gap-y-2 border-t border-line/70 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] sm:items-center">
              <div>
                <div class="text-sm font-medium">Search titles in</div>
                <p class="mt-0.5 text-xs text-muted">For a German tracker, turn on DE: typing “Shawshank” then also searches “Die Verurteilten”.</p>
              </div>
              <Languages source={props.source} indexer={props.indexers[0] ?? { id: "", name: "", source: "", index: 0 }} onChange={props.onChange} />
            </div>
          </Show>
          <div class="flex justify-end border-t border-line/70 pt-2">
            <Button size="sm" variant="danger" onClick={props.onRemove}>
              <Icon name="trash" class="size-3.5" /> Remove
            </Button>
          </div>
        </div>
      </Show>
    </li>
  );
}

const LANGUAGES: [code: string, label: string][] = [
  ["en", "English"],
  ["de", "German"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["original", "Original title, e.g. Shingeki no Kyojin"],
];

/** The title languages an indexer is searched in, as toggles; at least one stays on. */
function Languages(props: { source: Source; indexer: Indexer; onChange: (apply: (s: Source) => void) => void }) {
  const key = () => String(props.indexer.index ?? 0);
  const on = () => props.source.languages?.[key()] ?? props.indexer.languages ?? ["en"];
  // a language set some other way (a backup, another code) still shows, so it can be switched off
  const shown = () => [...LANGUAGES, ...on().filter((c) => !LANGUAGES.some(([l]) => l === c)).map((c): [string, string] => [c, c])];
  const toggle = (code: string) => {
    const next = on().includes(code) ? on().filter((c) => c !== code) : [...on(), code];
    if (next.length)
      props.onChange((s) => {
        s.languages = { ...s.languages, [key()]: next };
      });
  };
  return (
    <div class="flex flex-wrap gap-1" role="group" aria-label={`Title languages for ${props.indexer.name || props.source.name}`}>
      <For each={shown()}>
        {([code, label]) => (
          <button
            type="button"
            title={label}
            aria-pressed={on().includes(code) ? "true" : "false"}
            onClick={() => toggle(code)}
            class="cursor-pointer rounded-[5px] border border-line px-1.5 py-0.5 text-[11px] text-muted uppercase hover:border-muted aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-fg"
          >
            {code === "original" ? "Orig" : code}
          </button>
        )}
      </For>
    </div>
  );
}
