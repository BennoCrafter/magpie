// What a job is called, where its files go and how far it is, as the job card shows it.
import { size } from "../../lib/format";
import type { Job } from "../../lib/types";
import { settings } from "../../state/settings";

export function matchTitle(j: Job) {
  const m = j.match;
  if (!m) return "Identifying…";
  if (!m.id) return "No match";
  const year = m.year ? ` (${m.year})` : "";
  const season = m.kind === "tv" && m.season != null ? ` · Season ${m.season}` : "";
  return `${m.title}${year}${season}`;
}

export function libraryFolder(j: Job) {
  const dest = j.files?.find((f) => f.dest)?.dest;
  return dest ? `${dest.split("/").slice(0, 2).join("/")}/` : undefined;
}

/** The library folders a download can go to, as the server lists them: shows, movies, then the folder rules'. */
export function libraryFolders() {
  const s = settings();
  const layout = s?.plugins["service.layout"];
  const all = [String(layout?.shows ?? "shows"), String(layout?.movies ?? "movies"), ...(s?.path_rules ?? []).map((r) => r.path)];
  return [...new Set(all.map((f) => f.replace(/^\/+|\/+$/g, "")))];
}

export function progressInfo(j: Job) {
  const parts = [`${Math.round(j.progress * 100)}%`];
  if (j.speed) parts.push(`${size(j.speed)}/s`);
  if (j.eta && j.eta < 8640000) parts.push(`${Math.round(j.eta / 60)} min left`);
  if (j.stalled_since) parts.push("stalled");
  else if (j.state === "metadata") parts.push("finding peers");
  if (j.linked?.length) parts.push(`${j.linked.length} in library`);
  return parts.join(" · ");
}
