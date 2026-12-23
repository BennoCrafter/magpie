// How a connection is doing: its badge, the answer of a Test, and the bar for unsaved edits.
import { Show } from "solid-js";
import type { Check } from "../state";
import { Button } from "../../ui/Button";

const BADGES: Record<Check["state"], { label: string; text: string; dot: string }> = {
  checking: { label: "Checking…", text: "text-muted", dot: "bg-muted animate-pulse" },
  ok: { label: "Connected", text: "text-ok", dot: "bg-ok" },
  bad: { label: "Not working", text: "text-danger", dot: "bg-danger" },
  off: { label: "Not set up", text: "text-muted", dot: "border border-muted" },
};

export function StatusBadge(props: { check?: Check }) {
  return (
    <Show when={props.check}>
      {(c) => (
        <span role="status" class={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap ${BADGES[c().state].text}`}>
          <i class={`size-2 rounded-full ${BADGES[c().state].dot}`} />
          {c().label ?? BADGES[c().state].label}
        </span>
      )}
    </Show>
  );
}

/** Bottom of a connection card while it has edits nobody saved yet. */
export function UnsavedBar(props: { onSave: () => void; onDiscard: () => void; saving?: boolean; error?: string }) {
  return (
    <div class="flex flex-wrap items-center gap-2 rounded-b-xl border-t border-warn/40 bg-warn/10 px-4 py-2 text-xs">
      <span class="font-medium">Unsaved changes</span>
      <Show when={props.error}>
        <span class="text-danger">{props.error}</span>
      </Show>
      <span class="flex-1" />
      <Button size="sm" variant="ghost" onClick={props.onDiscard}>
        Discard
      </Button>
      <Button size="sm" variant="primary" onClick={props.onSave} disabled={props.saving}>
        {props.saving ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}

/** Answer of a Test button. */
export function TestResult(props: { result: { ok: boolean; text: string } | null }) {
  return (
    <Show when={props.result}>
      {(r) => <span class={`text-xs ${r().ok ? "text-ok" : "text-danger"}`}>{r().text}</span>}
    </Show>
  );
}
