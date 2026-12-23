// A row per option of a plugin, the rarely needed ones under "More options".
import { For, Show } from "solid-js";
import { OptionControl } from "./OptionControl";
import type { Values } from "./ref";
import { More, Row } from "../ui/Card";
import { Switch } from "../../ui/Switch";
import type { Draft, PluginOption } from "../../../lib/types";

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
