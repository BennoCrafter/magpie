import { type JSX, splitProps } from "solid-js";

export const inputClass =
  "w-full rounded-lg border border-line bg-panel px-3 py-2 text-[15px] text-fg outline-none placeholder:text-muted focus:border-primary focus:ring-3 focus:ring-primary-soft";

/** A labelled text input. */
export function Field(props: JSX.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const [own, rest] = splitProps(props, ["label", "hint", "class"]);
  return (
    <label class={`block ${own.class ?? ""}`}>
      <span class="mb-1.5 block text-[13px] text-muted">{own.label}</span>
      <input class={inputClass} {...rest} />
      {own.hint && <span class="mt-1 block text-xs text-muted">{own.hint}</span>}
    </label>
  );
}
