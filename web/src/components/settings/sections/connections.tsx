// Connections: everything magpie talks to, with its status.
import { Discord } from "../cards/Discord";
import { Indexers } from "../cards/indexers/Indexers";
import { GUIDE } from "../links";
import { chosen } from "../plugins/InUse";
import { core, pluginsWhere, type SectionDef } from "./define";
import { draft } from "../state";

export const connectionsSection: SectionDef = {
  id: "connections",
  label: "Connections",
  icon: "plug",
  about: "The services magpie works with, and whether they answer.",
  groups: [
    { id: "indexers", title: "Where it searches", cards: () => [core("sources", `indexers sources prowlarr torznab jackett add indexer custom plugin ${(draft.sources ?? []).map((s) => s.name).join(" ")}`, () => <Indexers onGuide={() => window.open(GUIDE, "_blank", "noopener")} />)] },
    {
      id: "services",
      title: "Services",
      cards: () => [
        chosen("client", "Download client"),
        chosen("mediaserver", "Media server"),
        ...pluginsWhere((p) => p.connection && p.kind === "service")(),
        core("discord", "discord webhook pigeon notification url notifications message link to this site public url", () => <Discord />),
      ],
    },
  ],
};
