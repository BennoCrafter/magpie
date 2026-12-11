import { For } from "solid-js";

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
      class="inline-flex overflow-x-auto rounded-[9px] border border-line bg-hover p-0.5 [scrollbar-width:none]"
    >
      <For each={props.options}>
        {([value, label]) => (
          <button
            type="button"
            aria-pressed={props.value === value ? "true" : "false"}
            onClick={() => props.onChange(value)}
            class="cursor-pointer rounded-md px-2.5 py-1 text-xs whitespace-nowrap text-muted transition-all hover:text-fg aria-pressed:bg-panel aria-pressed:font-semibold aria-pressed:text-fg aria-pressed:shadow-sm"
          >
            {label}
          </button>
        )}
      </For>
    </div>
  );
}
