// The feeds "Add indexer" and the setup wizard offer.
import type { Source } from "../../../../lib/types";

// Torznab feeds "Add indexer" offers in place of plain Torznab; Jackett and NZBHydra2 with their usual address filled in
export const PRESETS: { type: string; label: string; hint: string; options?: Record<string, unknown> }[] = [
  { type: "torznab", label: "Jackett", hint: "All of Jackett's indexers in one feed", options: { url: "http://localhost:9117/api/v2.0/indexers/all/results/torznab/api" } },
  { type: "torznab", label: "NZBHydra2", hint: "NZBHydra2's Torznab feed", options: { url: "http://localhost:5076/torznab/api" } },
  { type: "torznab", label: "Other Torznab feed", hint: "Any tracker with a Torznab feed" },
];

export const strip = (s: Source): Source => {
  const { secrets_set, ...rest } = s;
  return rest;
};
