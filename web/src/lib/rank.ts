// Fuzzy matching and "Best match" ranking of search results, plus season/episode scoping of a search.
// Every query word must match a name word exactly, as a prefix, as a substring, with one typo,
// or as scattered letters (e.g. "lotr"); better matches score higher.
import type { Release } from "./api";

export type Wanted = { season: number; episode: number | null };

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function withinOneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else if (a[i] === b[j + 1] && a[i + 1] === b[j]) {
      // swapped letters
      i += 2;
      j += 2;
    } else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const isNumber = (t: string) => /^\d+$/.test(t); // years etc. must match exactly, no typo tolerance

function isSubsequence(t: string, s: string) {
  let i = 0;
  for (const c of s) if (c === t[i]) i++;
  return i === t.length;
}

function wordScore(t: string, w: string) {
  if (w === t) return 10;
  if (w.startsWith(t)) return 6 + (2 * t.length) / w.length;
  if (w.includes(t)) return 3;
  const typo = t.length >= 4 && !isNumber(t) && (withinOneEdit(t, w) || withinOneEdit(t, w.slice(0, t.length)));
  return typo ? 2 : 0;
}

/** 0 = no match; otherwise higher is better. */
export function score(query: string, name: string) {
  const q = norm(query);
  if (!q) return 1;
  const n = norm(name);
  const words = n.split(" ");
  const compact = n.replaceAll(" ", "");
  let total = 0;
  for (const t of q.split(" ")) {
    const best = Math.max(...words.map((w) => wordScore(t, w)));
    if (best) total += best;
    else if (!isNumber(t) && isSubsequence(t, compact)) total += 1;
    else return 0;
  }
  if (n.includes(q)) total += 5;
  return total - n.length / 1000; // tie-break: shorter names first
}

/**
 * "Best match": exact title first (guessit's title for the release equals the search), then text similarity,
 * then health; dead torrents (0 seeders) always last. Text alone ties for one-word searches like "obsession".
 */
export function rank<T extends Pick<Release, "title" | "name" | "seeders"> & Partial<Pick<Release, "seasons" | "episodes">>>(
  query: string,
  rows: T[],
): T[] {
  const want = wanted(query);
  const q = norm(query.replace(/\b(s\d{1,2}(\s*e\d{1,3})?|season\s*\d{1,2})\b/gi, " "));
  if (!q) return [...rows].sort((a, b) => b.seeders - a.seeders);
  const scored = rows.map((r): [number, T] => {
    const text = score(q, r.title);
    const name = norm(r.name || "");
    // same words as the search (allowing a typo) counts as the exact title; extra words ("Fatal Obsession") don't
    const sameWords = name && name.split(" ").length === q.split(" ").length && score(q, name) > 0;
    const edge = name.startsWith(`${q} `) || name.endsWith(` ${q}`);
    const title = name === q ? 20 : sameWords ? 15 : edge ? 4 : 0;
    const health = (r.seeders > 0 ? 1000 : 0) + 3 * Math.log2(r.seeders + 1);
    return [health + title + scope(r, want) + Math.min(text, 25), r];
  });
  return scored
    .filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, r]) => r);
}

/** Bonus for releases that cover what was asked: "show s9" prefers the season pack over single episodes. */
function scope(r: Partial<Pick<Release, "seasons" | "episodes">>, want: Wanted | null): number {
  const seasons = r.seasons ?? [];
  if (!want || !seasons.includes(want.season)) return 0;
  const eps = r.episodes ?? [];
  if (want.episode != null) return eps.includes(want.episode) ? 60 : 0;
  if (seasons.length === 1) return eps.length ? 0 : 60; // the season pack itself
  return eps.length ? 0 : 20; // multi-season pack
}

/** Season/episode asked for in the search box: "mentalist s6", "s06e03", "season 6". */
export function wanted(query: string): Wanted | null {
  const m = query.match(/\bs(\d{1,2})(?:\s*e(\d{1,3}))?\b|\bseason\s*(\d{1,2})\b/i);
  return m ? { season: +(m[1] || m[3]), episode: m[2] ? +m[2] : null } : null;
}

/**
 * Does a result (with guessit's seasons/episodes from the server) contain what was asked for?
 * Results without a season (movies, oddly named) stay; season packs count for every episode of their season.
 */
export function fits(r: Pick<Release, "seasons" | "episodes">, want: Wanted | null) {
  if (!want || !r.seasons?.length) return true;
  if (!r.seasons.includes(want.season)) return false;
  return want.episode == null || !r.episodes?.length || r.seasons.length > 1 || r.episodes.includes(want.episode);
}
