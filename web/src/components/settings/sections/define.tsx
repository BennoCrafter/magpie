// What a settings section is made of, and helpers to fill one with cards.
import type { JSX } from "@solidjs/web";
import { PluginCard } from "../plugins/PluginCard";
import { refOf } from "../plugins/ref";
import { catalog, draft } from "../state";
import type { IconName } from "../../ui/Icon";
import type { PluginInfo, Settings } from "../../../lib/types";

export type CardDef = { id: string; text: () => string; render: () => JSX.Element };

export type Group = { id: string; title: string; cards: () => CardDef[]; advanced?: boolean };

/** plugins: the plugin sections (Plugin.section) whose cards nobody placed end up here. */
export type SectionDef = { id: string; label: string; icon: IconName; about: string; groups: Group[]; plugins?: string[] };

export const plugin = (p: PluginInfo): CardDef => ({
  id: refOf(p),
  text: () => [p.label, p.description, ...p.options.flatMap((o) => [o.label, o.hint, String(draft.plugins?.[refOf(p)]?.[o.key] ?? "")])].join(" "),
  render: () => <PluginCard plugin={p} />,
});

export const pluginsWhere = (test: (p: PluginInfo) => boolean) => () => catalog().filter(test).map(plugin);

export const core = (id: string, words: string, render: () => JSX.Element): CardDef => ({ id, text: () => words, render });

/** Saves just these keys of the draft. */
export const part =
  (...keys: (keyof Settings)[]) =>
  (s: Settings) =>
    Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<Settings>;
