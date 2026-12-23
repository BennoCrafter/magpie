// Appearance: how magpie looks in this browser.
import { AppearancePanel } from "../cards/AppearancePanel";
import { core, type SectionDef } from "./define";
import { Card, Row } from "../ui/Card";
import { Switch } from "../../ui/Switch";
import { appearance, setAppearance } from "../../../lib/appearance";

export const appearanceSection: SectionDef = {
  id: "appearance",
  label: "Appearance",
  icon: "palette",
  about: "How magpie looks, kept in this browser only.",
  groups: [
    {
      id: "look",
      title: "Look",
      cards: () => [
        core("look", "appearance mode dark light colours colors background angle grain glass font motion magpie confetti layout", () => <Card id="look" icon="palette" title="Look"><div class="py-2"><AppearancePanel /></div></Card>),
        core("log", "search log show what a search is doing indexer answered guessed title typo", () => (
          <Card id="log" icon="list" title="Search log">
            <Row label="Show what a search is doing" hint="A live log below the filters. It shows what each indexer answered, which title magpie guessed and which typos it fixed.">
              <Switch checked={appearance.searchLog} onChange={(v) => setAppearance((s) => { s.searchLog = v; })}>
                <span class="sr-only">Show the search log</span>
              </Switch>
            </Row>
          </Card>
        )),
      ],
    },
  ],
};
