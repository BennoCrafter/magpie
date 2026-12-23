import { For } from "solid-js";

const box = "inline-flex rounded-[9px] border border-line bg-hover p-0.5 [scrollbar-width:none]";
const segment =
  "cursor-pointer rounded-md px-2.5 py-1 text-xs whitespace-nowrap text-muted transition-all hover:text-fg aria-pressed:bg-panel aria-pressed:font-semibold aria-pressed:text-fg aria-pressed:shadow-sm";

/** A row of buttons to pick several from, e.g. Quality: Any | 4K | 1080p. "Any" is on when none is picked and clears the rest. */
export function MultiSegmented(props: {
  options: [value: string, label: string][];
  values: string[];
  onChange: (values: string[]) => void;
  label: string;
}) {
  const toggle = (v: string) => props.onChange(props.values.includes(v) ? props.values.filter((x) => x !== v) : [...props.values, v]);
  return (
    <div role="group" aria-label={props.label} class={`${box} max-w-full flex-wrap gap-0.5`}>
      <button type="button" aria-pressed={props.values.length ? "false" : "true"} onClick={() => props.onChange([])} class={segment}>
        Any
      </button>
      <For each={props.options}>
        {([value, label]) => (
          <button type="button" aria-pressed={props.values.includes(value) ? "true" : "false"} onClick={() => toggle(value)} class={segment}>
            {label}
          </button>
        )}
      </For>
    </div>
  );
}

/** A row of mutually exclusive buttons, e.g. Quality: Any | 4K | 1080p. */
export function Segmented(props: {
  options: [value: string, label: string][];
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) {
  return (
    <div
      role="group"
      aria-label={props.label}
      class={`${box} overflow-x-auto`}
    >
      <For each={props.options}>
        {([value, label]) => (
          <button
            type="button"
            aria-pressed={props.value === value ? "true" : "false"}
            onClick={() => props.onChange(value)}
            class={segment}
          >
            {label}
          </button>
        )}
      </For>
    </div>
  );
}
