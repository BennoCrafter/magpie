// One indexer source in the list: on/off, status, its options, its own indexers and their title languages.
import { createSignal, For, Show, snapshot } from "solid-js";
import { OnOff, OptionRows } from "../../plugins/OptionRows";
import { type Check } from "../../state";
import { StatusBadge, TestResult } from "../../ui/status";
import { Hl } from "../../ui/text";
import { Button } from "../../../ui/Button";
import { inputClass } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { Switch } from "../../../ui/Switch";
import { api } from "../../../../lib/api";
import type { Indexer, PluginInfo, Source } from "../../../../lib/types";

export function SourceItem(props: {
  source: Source;
  type?: PluginInfo;
  check?: Check;
  onTestSaved?: () => Promise<Check>; // no unsaved edits: Test asks for the badge too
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
    if (props.onTestSaved) {
      const c = await props.onTestSaved();
      return setTest({ ok: c.state === "ok", text: c.text });
    }
    try {
      setTest({ ok: true, text: (await api.test({ source: snapshot(props.source) })).text });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    }
  };
  const answer = () => test() ?? (props.check?.text ? { ok: props.check.state === "ok", text: props.check.text } : null);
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
        <StatusBadge check={props.check} />
        <Button size="sm" onClick={runTest}>
          Test
        </Button>
      </div>
      <Show when={answer() && (test() || props.open || !answer()?.ok)}>
        <div class="px-3 pb-2">
          <TestResult result={answer()} />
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
