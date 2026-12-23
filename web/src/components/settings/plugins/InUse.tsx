// The plugin in use of a kind where one is (download client, media server), with the choice between them.
import { createSignal, Show } from "solid-js";
import { GUIDE } from "../links";
import { ConnectionCard } from "./ConnectionCard";
import { type CardDef, part, plugin } from "../sections/define";
import { catalog, change, draft } from "../state";
import { Row } from "../ui/Card";
import { Select } from "../../ui/Select";

const OWN = "\0own"; // the "add your own" entry of a plugin choice: opens the guide instead of choosing

/** The plugin in use of a kind with one in use (download client, media server), with the choice between them on top. */
function Chosen(props: { kind: "client" | "mediaserver"; label: string }) {
  const [changed, setChanged] = createSignal(false);
  const all = () => catalog().filter((p) => p.kind === props.kind);
  const options = () => [...all().map((p) => ({ value: p.name, label: p.label })), ...(props.kind === "client" ? [{ value: OWN, label: "Not there? Add your own…" }] : [])];
  const pick = (v: string) => {
    if (v === OWN) return void window.open(GUIDE, "_blank", "noopener");
    if (v === draft.use[props.kind]) return;
    setChanged(true);
    change((s) => (s.use[props.kind] = v), part("use"));
  };
  return (
    <Show keyed when={all().find((p) => p.name === draft.use?.[props.kind])}>
      {(p) => (
        <ConnectionCard
          plugin={p}
          startOpen={changed()}
          above={
            <Show when={all().length > 1}>
              <Row label={props.label}>
                <Select options={options()} value={p.name} onChange={pick} />
              </Row>
            </Show>
          }
        />
      )}
    </Show>
  );
}

export const chosen = (kind: "client" | "mediaserver", label: string): CardDef => ({
  id: kind,
  text: () => [label, ...catalog().filter((p) => p.kind === kind).map((p) => (p.name === draft.use?.[kind] ? plugin(p).text() : p.label))].join(" "),
  render: () => <Chosen kind={kind} label={label} />,
});
