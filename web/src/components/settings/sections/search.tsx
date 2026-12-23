// Search: which results show, and in what order.
import { For } from "solid-js";
import { CustomFilters } from "../cards/CustomFilters";
import { core, part, pluginsWhere, type SectionDef } from "./define";
import { change, draft } from "../state";
import { Card, Row } from "../ui/Card";
import { inputClass } from "../../ui/Field";
import { MultiSegmented } from "../../ui/Segmented";
import { filterDefs } from "../../../state/search";

export const searchSection: SectionDef = {
  id: "search",
  label: "Search",
  icon: "search",
  about: "Which results you see, and in what order.",
  plugins: ["search"],
  groups: [
    {
      id: "filters",
      title: "Filters",
      cards: () => [
        core("default-filters", `default filters ${filterDefs().map((f) => f.label).join(" ")} resolution language audio codec`, () => (
          <Card id="default-filters" icon="sliders" title="Default filters" description="What the filters start with when you open magpie. Pick several to see releases with any of them. You can still change them for each search.">
            <For each={filterDefs().filter((f) => !f.words)}>
              {(f) => (
                <Row label={f.label}>
                  <MultiSegmented
                    label={f.label}
                    options={f.choices}
                    values={draft.filters[f.key] ?? []}
                    onChange={(v) => change((s) => (s.filters[f.key] = v), part("filters"))}
                  />
                </Row>
              )}
            </For>
          </Card>
        )),
        core("custom-filters", `your own filters custom words hide only webrip web dl cam ${(draft.custom_filters ?? []).map((f) => `${f.name} ${f.words.join(" ")}`).join(" ")}`, () => <CustomFilters />),
      ],
    },
    { id: "filter-kinds", title: "Filter kinds", cards: pluginsWhere((p) => p.kind === "filter"), advanced: true },
    { id: "best-match", title: "Best match", cards: pluginsWhere((p) => p.kind === "scorer"), advanced: true },
    { id: "recognizing", title: "Recognizing releases", cards: pluginsWhere((p) => p.kind === "recognizer"), advanced: true },
    {
      id: "behaviour",
      title: "Search behaviour",
      advanced: true,
      cards: () => [
        ...pluginsWhere((p) => p.kind === "service" && p.section === "search" && !p.connection)(),
        core("indexer-list", "indexer list refresh reload minutes keep ask prowlarr again", () => (
          <Card id="indexer-list" title="List of indexers" description="How long magpie remembers which indexers you have. That way it doesn't ask before every search.">
            <Row label="Ask again after (minutes)" hint="0 asks before every search. After adding an indexer in Prowlarr, use “Reload indexers” next to the results.">
              <input class={inputClass} type="number" min="0" step="1" aria-label="Ask again after (minutes)" value={draft.indexer_minutes} onChange={(e) => change((s) => (s.indexer_minutes = Number(e.currentTarget.value)), part("indexer_minutes"))} />
            </Row>
          </Card>
        )),
      ],
    },
  ],
};
