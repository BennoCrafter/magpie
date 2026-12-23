// How settings name a plugin, and what its options hold.
import type { PluginInfo } from "../../../lib/types";

export type Values = Record<string, unknown>;

export const refOf = (p: PluginInfo) => `${p.kind}.${p.name}`;
