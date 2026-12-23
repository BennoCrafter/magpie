// A plugin's card, drawn from what the plugin declares (magpie/plugins/). Plain cards save each change on their own;
// ones that connect to a service are a ConnectionCard.
import { Show } from "solid-js";
import { ConnectionCard } from "./ConnectionCard";
import { OnOff, OptionRows } from "./OptionRows";
import { refOf } from "./ref";
import { change, draft } from "../state";
import { Card } from "../ui/Card";
import type { PluginInfo } from "../../../lib/types";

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
