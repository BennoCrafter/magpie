// "Saving…", "Saved" or what went wrong, above the settings.
import { Match, Switch as SwitchCase } from "solid-js";
import { status } from "./state";
import { Icon } from "../ui/Icon";

export function SaveStatus() {
  return (
    <SwitchCase>
      <Match when={status() === "saving"}>
        <span class="inline-flex items-center gap-1.5 text-muted">
          <span class="spinner size-3!" /> Saving…
        </span>
      </Match>
      <Match when={status() === "saved"}>
        <span class="inline-flex items-center gap-1 text-ok">
          <Icon name="check" class="size-3.5 [animation:check-pop_.4s_ease-out]" /> Saved
        </span>
      </Match>
      <Match when={typeof status() === "object" && status()}>{(e) => <span class="text-danger">{(e() as { error: string }).error}</span>}</Match>
    </SwitchCase>
  );
}
