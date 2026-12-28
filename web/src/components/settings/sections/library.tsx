// Library: what happens to a finished download, and where its files go.
import { FolderRules } from "../cards/library/FolderRules";
import { Folders } from "../cards/library/Folders";
import { LibraryLayout } from "../cards/library/LibraryLayout";
import { SeedRules } from "../cards/library/SeedRules";
import { core, part, pluginsWhere, type SectionDef } from "./define";
import { change, draft } from "../state";
import { Card, Row } from "../ui/Card";
import { Select } from "../../ui/Select";
import { Switch } from "../../ui/Switch";
import type { LinkPolicy } from "../../../lib/types";

const POLICIES: { value: LinkPolicy; label: string }[] = [
  { value: "confident", label: "When magpie is sure, otherwise ask me" },
  { value: "always", label: "Always, with the best guess" },
  { value: "never", label: "Never, always ask me first" },
];

export const librarySection: SectionDef = {
  id: "library",
  label: "Library",
  icon: "library",
  about: "What happens to a finished download, and where its files go.",
  plugins: ["downloads", "matching"],
  groups: [
    {
      id: "finish",
      title: "Finished downloads",
      cards: () => [
        core("policy", "when a download finishes link policy confident review approve add library automatically", () => (
          <Card id="policy" icon="check" title="When a download finishes" description="Whether magpie may add it to your library without asking. It matches every download to a TMDB title first.">
            <Row label="Add to the library" hint="Unsure ones wait in the downloads list. You see the reason there, and approve or fix them.">
              <Select options={POLICIES} value={draft.link_policy} onChange={(v) => change((s) => (s.link_policy = v as LinkPolicy), part("link_policy"))} />
            </Row>
          </Card>
        )),
        core("seed-rules", `how long to seed seeding rules ratio days time share limit forever tracker indexer ${(draft.seed_rules ?? []).map((r) => r.indexer).join(" ")}`, () => <SeedRules />),
        core("seeding", "after seeding seed ratio share limit delete download cleanup keep torrent", () => (
          <Card
            id="seeding"
            icon="eraser"
            title="When seeding ends"
            description="Whether magpie cleans up the download. Files in the library are hardlinks, so they take no extra space while the torrent keeps seeding. How long it seeds is set above."
          >
            <Row label="Delete the download" hint="The library copy stays. When the client stops seeding, magpie deletes the torrent and its downloaded files. Turn this off to keep everything in the client.">
              <Switch checked={draft.cleanup} onChange={(v) => change((s) => (s.cleanup = v), part("cleanup"))}>
                <span class="sr-only">Delete the download when seeding ends</span>
              </Switch>
            </Row>
          </Card>
        )),
      ],
    },
    {
      id: "folders",
      title: "Folders and names",
      cards: () => [
        core("service.library", "folders downloads library path disk free space hardlink same disk", () => <Folders />),
        core("service.layout", "library layout shows movies folder file names template naming jellyfin season episode tmdbid", () => <LibraryLayout />),
        core("path-rules", `folder rules anime category indexer own folder library ${(draft.path_rules ?? []).map((r) => `${r.value} ${r.path}`).join(" ")}`, () => <FolderRules />),
      ],
    },
    { id: "video", title: "What counts as a video", cards: pluginsWhere((p) => p.kind === "service" && p.name === "video"), advanced: true },
    { id: "confidence", title: "Confidence", cards: pluginsWhere((p) => p.name === "confidence"), advanced: true },
  ],
};
