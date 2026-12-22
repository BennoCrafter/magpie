// A plugin's card, drawn from what the plugin declares (magpie/plugins/): a row per option, rarely needed ones under
// "More options". Plain cards save each change on their own; connection cards (Prowlarr, qBittorrent, TMDB...) keep
// their edits until Save and can test them first.
import { createEffect, createSignal, createStore, For, onSettled, Show, snapshot } from "solid-js";
import { api, type Draft, type PluginConfig, type PluginInfo, type PluginOption } from "../../lib/api";
import { settings } from "../../state/settings";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { Select } from "../ui/Select";
import { Switch } from "../ui/Switch";
import { change, draft, markUnsaved, same, save, setDraft, tracked } from "./state";
import { Card, More, Row, TestResult, UnsavedBar } from "./ui";

type Values = Record<string, unknown>;

export const refOf = (p: PluginInfo) => `${p.kind}.${p.name}`;

export function PluginCard(props: { plugin: PluginInfo }) {
  return (
    <Show when={props.plugin.connection} fallback={<PlainCard plugin={props.plugin} />}>
      <ConnectionCard plugin={props.plugin} />
    </Show>
  );
}

function PlainCard(props: { plugin: PluginInfo }) {
  const ref = () => refOf(props.plugin);
  const values = () => draft.plugins?.[ref()] ?? { enabled: true };
  const set = (key: string, value: unknown) =>
    change(
      (s) => {
        s.plugins[ref()][key] = value;
      },
      (s) => ({ plugins: { [ref()]: s.plugins[ref()] } }),
    );
  return (
    <Card
      id={ref()}
      title={props.plugin.label}
      description={props.plugin.description}
      aside={
        <Show when={props.plugin.switchable}>
          <OnOff checked={values().enabled !== false} onChange={(v) => set("enabled", v)} />
        </Show>
      }
    >
      <Show when={values().enabled !== false}>
        <OptionRows options={props.plugin.options} values={values()} onChange={set} target={() => ({ plugin: ref(), values: values() })} />
      </Show>
    </Card>
  );
}

function ConnectionCard(props: { plugin: PluginInfo }) {
  const ref = () => refOf(props.plugin);
  const saved = () => {
    const { secrets_set, ...rest } = settings()?.plugins[ref()] ?? { enabled: true };
    return rest as Values;
  };
  const [edit, setEdit] = createStore<Values>({});
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [test, setTest] = createSignal<{ ok: boolean; text: string } | null>(null);
  const [ready, setReady] = createSignal(false);
  const reset = () => setEdit(() => structuredClone(saved()));
  onSettled(() => {
    reset();
    setReady(true);
  });
  const dirty = () => ready() && !same(tracked(edit), saved());

  const commit = async () => {
    setBusy(true);
    const result = await save({ plugins: { [ref()]: snapshot(edit) as PluginConfig } });
    setBusy(false);
    if (!result) return setError("Not saved, see below");
    setError("");
    setDraft((s) => {
      s.plugins[ref()] = result.plugins[ref()];
    });
    setEdit(() => structuredClone((({ secrets_set, ...rest }) => rest)(result.plugins[ref()])));
  };
  createEffect(dirty, (d) => markUnsaved(ref(), d ? commit : null));

  const runTest = async () => {
    setTest({ ok: true, text: "Asking…" });
    try {
      setTest({ ok: true, text: (await api.test({ plugin: ref(), values: snapshot(edit) })).text });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <Card
      id={ref()}
      title={props.plugin.label}
      description={props.plugin.description}
      aside={
        <Button size="sm" onClick={runTest}>
          Test
        </Button>
      }
      footer={
        <Show when={dirty()}>
          <UnsavedBar onSave={commit} onDiscard={reset} saving={busy()} error={error()} />
        </Show>
      }
    >
      <Show when={test()}>
        <div class="pb-1">
          <TestResult result={test()} />
        </div>
      </Show>
      <OptionRows
        options={props.plugin.options}
        values={edit}
        live
        secretsSet={settings()?.plugins[ref()]?.secrets_set}
        onChange={(key, value) =>
          setEdit((s) => {
            s[key] = value;
          })
        }
        target={() => ({ plugin: ref(), values: snapshot(edit) })}
      />
    </Card>
  );
}

export function OnOff(props: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div class="shrink-0 pt-0.5">
      <Switch checked={props.checked} onChange={props.onChange}>
        <span class="sr-only">On</span>
      </Switch>
    </div>
  );
}

/** Rows for a plugin's options. live: report every keystroke (connection drafts); else text commits on leaving the
 * field, so nothing half-typed is saved. */
export function OptionRows(props: {
  options: PluginOption[];
  values: Values;
  onChange: (key: string, value: unknown) => void;
  target: () => Draft;
  live?: boolean;
  secretsSet?: string[];
}) {
  const row = (o: PluginOption) => (
    <Row label={o.label} hint={o.hint || undefined} text={searchText(props.values[o.key])} wide={isText(o.default)}>
      <OptionControl
        option={o}
        value={props.values[o.key] ?? o.default}
        onChange={(v) => props.onChange(o.key, v)}
        live={props.live}
        stored={!!props.secretsSet?.includes(o.key)}
        target={props.target}
      />
    </Row>
  );
  const main = () => props.options.filter((o) => !o.more);
  const more = () => props.options.filter((o) => o.more);
  return (
    <>
      <For each={main()}>{row}</For>
      <Show when={more().length}>
        <More>
          <For each={more()}>{row}</For>
        </More>
      </Show>
    </>
  );
}

const isText = (d: unknown) => Array.isArray(d) || (typeof d === "object" && d !== null);
const searchText = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.join(" ") : typeof v === "object" && v ? JSON.stringify(v) : "");

function OptionControl(props: {
  option: PluginOption;
  value: unknown;
  onChange: (value: unknown) => void;
  live?: boolean;
  stored: boolean;
  target: () => Draft;
}) {
  const o = () => props.option;
  const kind = () =>
    o().choices.length
      ? "choice"
      : Array.isArray(o().default)
        ? o().suggest
          ? "checks"
          : "list"
        : typeof o().default === "object"
          ? "map"
          : typeof o().default;
  // [value, label]; a plugin may suggest plain values
  const [suggestions, setSuggestions] = createSignal<[string, string][]>([]);
  // asked when the field gets focus, so opening Settings doesn't call every service
  const loadSuggestions = () => {
    if (o().suggest)
      api.suggestions(props.target(), o().key).then(
        (s) => setSuggestions(s.map((v) => (typeof v === "string" ? [v, v] : v))),
        () => setSuggestions([]),
      );
  };
  onSettled(() => {
    if (kind() === "checks") loadSuggestions(); // switches have nothing to focus first
  });
  const checked = () => props.value as string[];
  // ticked values the service doesn't list (it's offline, or the thing is gone) stay visible, so saving keeps them
  const checks = () => [...suggestions(), ...checked().filter((v) => !suggestions().some(([s]) => s === v)).map((v): [string, string] => [v, v])];
  const listId = () => `suggest-${o().key}-${Math.random().toString(36).slice(2, 7)}`;
  const id = listId();
  return (
    <>
      <Show when={kind() === "boolean"}>
        <Switch checked={!!props.value} onChange={props.onChange}>
          <span class="sr-only">{o().label}</span>
        </Switch>
      </Show>
      <Show when={kind() === "choice"}>
        <Select options={o().choices.map(([value, label]) => ({ value, label }))} value={String(props.value)} onChange={props.onChange} />
      </Show>
      <Show when={kind() === "number"}>
        <input
          class={inputClass}
          type="number"
          aria-label={o().label}
          min={o().min ?? undefined}
          max={o().max ?? undefined}
          value={props.value as number}
          onInput={(e) => props.live && props.onChange(Number(e.currentTarget.value))}
          onChange={(e) => props.onChange(Number(e.currentTarget.value))}
        />
      </Show>
      <Show when={kind() === "string"}>
        <input
          class={inputClass}
          type={o().secret ? "password" : "text"}
          aria-label={o().label}
          autocomplete="off"
          placeholder={o().secret && props.stored ? "stored · type to replace" : String(o().default || "")}
          list={o().suggest ? id : undefined}
          onFocus={loadSuggestions}
          value={props.value as string}
          onInput={(e) => props.live && props.onChange(e.currentTarget.value)}
          onChange={(e) => props.onChange(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <Show when={o().suggest}>
          <datalist id={id}>
            <For each={suggestions()}>{([value, label]) => <option value={value} label={label === value ? undefined : label} />}</For>
          </datalist>
        </Show>
      </Show>
      <Show when={kind() === "checks"}>
        <div class="max-h-64 overflow-y-auto">
          <For each={checks()}>
            {([value, label]) => (
              <Switch
                checked={checked().includes(value)}
                onChange={(on) => props.onChange(on ? [...checked(), value] : checked().filter((v) => v !== value))}
              >
                {label}
              </Switch>
            )}
          </For>
        </div>
      </Show>
      <Show when={kind() === "list" || kind() === "map"}>
        <textarea
          class={`${inputClass} font-mono text-xs`}
          aria-label={o().label}
          rows={kind() === "map" ? 7 : 2}
          value={kind() === "map" ? fromMap(props.value as Record<string, string[]>) : (props.value as string[]).join(", ")}
          onChange={(e) => props.onChange(kind() === "map" ? toMap(e.currentTarget.value) : e.currentTarget.value.split(",").map((w) => w.trim()).filter(Boolean))}
        />
        <p class="mt-1 text-[11px] text-muted">{kind() === "map" ? "One per line, like EN: english, eng" : "Separated by commas"}</p>
      </Show>
    </>
  );
}

const fromMap = (m: Record<string, string[]>) =>
  Object.entries(m ?? {})
    .map(([k, ws]) => `${k}: ${ws.join(", ")}`)
    .join("\n");

const toMap = (text: string) =>
  Object.fromEntries(
    text
      .split("\n")
      .filter((line) => line.includes(":"))
      .map((line) => {
        const [k, ...rest] = line.split(":");
        return [k.trim(), rest.join(":").split(",").map((w) => w.trim()).filter(Boolean)];
      }),
  );
