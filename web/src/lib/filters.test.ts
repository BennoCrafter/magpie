// The browser's half of the search: applying the server's filters and sorting. pnpm test

import { expect, test } from "vitest";
import type { FilterDef } from "./types";
import type { Release } from "./types";
import { options, view } from "./filters";

const def = (key: string, field: string, from_results = false, always: string[] = []): FilterDef => ({
  key,
  label: key,
  field,
  choices: [],
  always,
  from_results,
});
const defs = [def("resolution", "res"), def("language", "audio", true, ["MULTI"]), def("codec", "codec")];
const row = (title: string, seeders: number, size: number, score: number, meta: Release["meta"]) =>
  ({ title, seeders, size, score, meta }) as Release;
const rows = [
  row("A", 9, 1, 1, { res: "1080p", codec: "x265", audio: ["DE"] }),
  row("B", 3, 5, 3, { res: "2160p", codec: "x264", audio: ["MULTI"] }),
  row("C", 6, 3, 2, { res: "720p", codec: "x264", audio: ["IT"] }),
];

test("filters and sorts", () => {
  const titles = (sort: string, state: Record<string, string[]> = {}) => view([...rows], defs, state, sort).map((r) => r.title);
  expect(titles("size")).toEqual(["B", "C", "A"]);
  expect(titles("relevance")).toEqual(["B", "C", "A"]); // the server's score
  expect(titles("seeders", { resolution: ["1080p"] })).toEqual(["A"]);
  expect(titles("seeders", { language: ["DE"] })).toEqual(["A", "B"]); // MULTI counts for every language
  expect(titles("seeders", { codec: ["x264"], language: ["IT"] })).toEqual(["C", "B"]);
  expect(titles("size", { resolution: ["2160p", "720p"] })).toEqual(["B", "C"]); // any of the picked ones
  expect(titles("size", { resolution: [] })).toEqual(["B", "C", "A"]); // none picked: any
  expect(options(defs[1], rows, []).map(([v]) => v)).toEqual(["DE", "IT"]);
  expect(options(defs[1], rows, ["FR"]).map(([v]) => v)).toEqual(["DE", "FR", "IT"]); // the selected one stays
});

test("filters of your own match words of the release name", () => {
  const hideRips: FilterDef = { ...def("custom-0", "title"), words: ["webrip", "web rip"], hide: true };
  const names = ["Show.S01.1080p.WEB.Rip.x264", "Show S01 1080p WEBRip", "Show S01 1080p WEB-DL", "Show S01 BluRay"].map((t) => row(t, 1, 1, 1, {}));
  expect(view([...names], [hideRips], { "custom-0": ["on"] }, "size").map((r) => r.title)).toEqual(["Show S01 1080p WEB-DL", "Show S01 BluRay"]);
  expect(view([...names], [{ ...hideRips, hide: false }], { "custom-0": ["on"] }, "size").length).toBe(2);
  expect(view([...names], [hideRips], {}, "size").length).toBe(4); // off
});
