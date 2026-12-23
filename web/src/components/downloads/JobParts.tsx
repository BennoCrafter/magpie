// Small pieces of the job card: the poster, how sure the match is, and the link to the media server.
import { Show } from "solid-js";
import { toast } from "../ui/toast";
import { api } from "../../lib/api";
import { appearance } from "../../lib/appearance";
import type { Confidence, Job } from "../../lib/types";

const CONFIDENCE_COLOR: Record<Confidence, string> = { high: "text-ok", medium: "text-warn", low: "text-danger" };

/** How sure the match is: "98% match", coloured by the label the linking policy uses. */
export function MatchCertainty(props: { score?: number; label: Confidence; confirmed: boolean }) {
  return (
    <Show when={!props.confirmed} fallback={<span class="text-ok">approved</span>}>
      <span class={CONFIDENCE_COLOR[props.label]} title="How sure magpie is about the title it picked">
        {props.score != null ? `${props.score}%` : props.label} match
      </span>
    </Show>
  );
}

/** Opens the window right away: a popup blocker would stop one opened after waiting for the server. */
export async function openInLibrary(id: number) {
  const win = window.open("", "_blank");
  try {
    const { url } = await api.openInLibrary(id);
    if (win) win.location.href = url;
    else window.open(url, "_blank", "noopener");
  } catch (e) {
    win?.close();
    toast((e as Error).message, "error");
  }
}

export function Poster(props: { job: Job; class: string }) {
  return (
    <Show when={appearance.posters && props.job.match?.poster}>
      <img
        src={`https://image.tmdb.org/t/p/w154${props.job.match?.poster}`}
        alt=""
        loading="lazy"
        class={`aspect-[2/3] shrink-0 rounded-md bg-hover object-cover ${props.class}`}
      />
    </Show>
  );
}
