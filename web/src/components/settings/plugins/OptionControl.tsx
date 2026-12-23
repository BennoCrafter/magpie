// The input for one plugin option, picked by the type of its default: switch, choice, number, text, list...
import { createSignal, For, onSettled, Show } from "solid-js";
import { inputClass } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Switch } from "../../ui/Switch";
import { api } from "../../../lib/api";
import type { Draft, PluginOption } from "../../../lib/types";

export function OptionControl(props: {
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
