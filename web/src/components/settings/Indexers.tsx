// Search → Indexers: the sources searched together (Prowlarr, Torznab feeds...), each with its own options, Test and
// on/off; Prowlarr's own indexers can be switched off one by one. The whole list saves together, like a connection.
import { createEffect, createSignal, createStore, For, onSettled, Show, snapshot } from "solid-js";
import { api, type Indexer, type PluginInfo, type Source } from "../../lib/api";
import { settings } from "../../state/settings";
import { Button } from "../ui/Button";
import { confirm } from "../ui/confirm";
import { Icon } from "../ui/Icon";
import { inputClass } from "../ui/Field";
import { Switch } from "../ui/Switch";
import { OnOff, OptionRows } from "./PluginCard";
import { catalog, markUnsaved, matches, query, same, save, setDraft, tracked } from "./state";
import { Card, Hl, TestResult, UnsavedBar } from "./ui";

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
  const [adding, setAdding] = createSignal(false);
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

  const add = (type: PluginInfo) => {
    const options = Object.fromEntries(type.options.map((o) => [o.key, o.default]));
    setEdit((s) => {
      s.list.push({ id: "", type: type.name, name: type.label, enabled: true, options, disabled: [] });
    });
    setOpen(edit.list.length);
    setAdding(false);
  };

  return (
    <Card
      id="indexers"
      title="Indexers"
      description="Where magpie searches. All sources that are on are asked at once and their results merged; each source can hold many indexers (Prowlarr) or be a single feed (Torznab)."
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
                    body: "magpie stops searching it once you save. Its settings go with it.",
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
      <div class="flex flex-wrap items-center gap-2 pb-3">
        <Show
          when={adding()}
          fallback={
            <Button size="sm" onClick={() => setAdding(true)}>
              <Icon name="plus" class="size-3.5" /> Add indexer
            </Button>
          }
        >
          <span class="text-xs text-muted">Kind:</span>
          <For each={types()}>
            {(t) => (
              <Button size="sm" variant="soft" onClick={() => add(t)} title={t.description}>
                {t.label}
              </Button>
            )}
          </For>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </Show>
      </div>
      <div class="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line px-3 py-2.5 text-xs text-muted">
        <Icon name="code" class="size-4 shrink-0" />
        <span class="min-w-0 flex-1">
          A site with its own API, not Torznab? An indexer is a small Python plugin, and Settings draws its options for you.
        </span>
        <Button size="sm" variant="ghost" onClick={props.onGuide}>
          How to write one
        </Button>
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
                fallback={<p class="mt-1 text-xs text-muted">{props.source.id ? "None found: check the URL and key with Test." : "Save to see its indexers."}</p>}
              >
                <p class="mt-0.5 mb-2 text-xs text-muted">Switched-off ones aren't searched. Indexers added in Prowlarr appear here after "Reload indexers" next to the results.</p>
                <div class="grid gap-x-4 sm:grid-cols-2">
                  <For each={props.indexers}>
                    {(ix) => (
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
                    )}
                  </For>
                </div>
              </Show>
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
