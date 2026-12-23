// Search → Your own filters: switches that hide or keep releases by words in their name.
import { For } from "solid-js";
import { part } from "../sections/define";
import { change, draft } from "../state";
import { Card } from "../ui/Card";
import { Button } from "../../ui/Button";
import { inputClass } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Select } from "../../ui/Select";
import { confirm } from "../../ui/confirm";
import type { Settings } from "../../../lib/types";

export function CustomFilters() {
  const list = () => draft.custom_filters ?? [];
  const saveList = (apply: (l: Settings["custom_filters"]) => void) =>
    change(
      (s) => {
        apply(s.custom_filters);
      },
      part("custom_filters"),
    );
  const remove = async (i: number) => {
    const f = list()[i];
    if (await confirm({ title: `Remove “${f.name}”?`, body: "Its switch disappears from above the results.", action: "Remove", danger: true }))
      saveList((l) => l.splice(i, 1));
  };
  return (
    <Card
      id="custom-filters"
      icon="plus"
      title="Your own filters"
      description="Switches that hide or keep releases by words in their name. For example every WEBRip or CAM. Dots and dashes don't matter, so “web rip” also finds WEB.Rip."
    >
      <For each={list()}>
        {(f, i) => (
          <div class="grid gap-2 border-t border-line/70 py-3 first:border-t-0 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)_auto_auto] sm:items-center">
            <input
              class={inputClass}
              aria-label="Name"
              placeholder="Name"
              value={f.name}
              onChange={(e) => saveList((l) => (l[i()].name = e.currentTarget.value))}
            />
            <input
              class={inputClass}
              aria-label="Words"
              placeholder="webrip, web rip"
              value={f.words.join(", ")}
              onChange={(e) => saveList((l) => (l[i()].words = e.currentTarget.value.split(",").map((w) => w.trim()).filter(Boolean)))}
            />
            <Select
              options={[
                { value: "hide", label: "Hide these" },
                { value: "only", label: "Only these" },
              ]}
              value={f.hide ? "hide" : "only"}
              onChange={(v) => saveList((l) => (l[i()].hide = v === "hide"))}
            />
            <Button size="sm" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => remove(i())}>
              <Icon name="trash" class="size-3.5" />
            </Button>
          </div>
        )}
      </For>
      <div class="py-3">
        <Button size="sm" onClick={() => saveList((l) => l.push({ name: "No WEBRip", words: ["webrip", "web rip"], hide: true }))}>
          <Icon name="plus" class="size-3.5" /> Add filter
        </Button>
      </div>
    </Card>
  );
}
