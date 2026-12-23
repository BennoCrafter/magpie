// One download job: what it was matched to and how sure magpie is, progress, and what you can do with it.
import { createEffect, createSignal, Show } from "solid-js";
import { FilesTable } from "./FilesTable";
import { ActionsMenu } from "./JobMenu";
import { MatchCertainty, openInLibrary, Poster } from "./JobParts";
import { TitlePicker } from "./TitlePicker";
import { libraryFolder, libraryFolders, matchTitle, progressInfo } from "./job";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Marquee } from "../ui/Marquee";
import { Select } from "../ui/Select";
import { confirm } from "../ui/confirm";
import { toast } from "../ui/toast";
import { api } from "../../lib/api";
import type { Job, JobAction } from "../../lib/types";
import { highlighted, loadJobs, setHighlighted } from "../../state/jobs";
import { settings } from "../../state/settings";

const STATUS: Record<Job["status"], { label: string; color: string }> = {
  downloading: { label: "Downloading", color: "text-muted" },
  review: { label: "Needs review", color: "text-warn" },
  linked: { label: "In library", color: "text-ok" },
  error: { label: "Failed", color: "text-danger" },
  cancelled: { label: "Cancelled", color: "text-muted" },
};

export function JobCard(props: { job: Job; collapsed?: boolean }) {
  const j = () => props.job;
  const [expanded, setExpanded] = createSignal(!props.collapsed);
  const [error, setError] = createSignal("");
  const [picking, setPicking] = createSignal<"change" | "review" | false>(false);
  const [filesOpen, setFilesOpen] = createSignal<boolean | null>(null); // null: open only when a file needs a fix
  let card!: HTMLElement;

  createEffect(
    () => highlighted() === j().id,
    (on) => {
      if (on) card.scrollIntoView({ block: "center", behavior: "smooth" });
    },
  );

  const is = (...statuses: Job["status"][]) => statuses.includes(j().status);
  const canApprove = () => !!j().match?.id && !j().confirmed && is("downloading", "review");
  const pct = () => Math.round((is("downloading") ? j().progress : is("cancelled") ? 0 : 1) * 100);
  const confidence = () => j().confidence || j().match?.confidence || "low";
  const showReasons = () => !j().confirmed && is("downloading", "review") && !!j().match?.reasons?.length;

  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
      loadJobs();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const act = async (action: JobAction) => {
    const name = j().match?.title || j().title;
    if (action === "cancel") {
      const ok = await confirm({
        title: "Stop and delete this download?",
        body: `The download client stops “${name}” and deletes what it downloaded. Files already in your library stay.`,
        action: "Stop & delete",
        danger: true,
      });
      if (!ok) return;
    }
    if (action === "unlink") {
      const count = j().linked?.length ?? 0;
      const ok = await confirm({
        title: "Remove from the library?",
        body: `Deletes the ${count} file${count === 1 ? "" : "s"} this download put into your library. The download itself is not touched.`,
        action: "Remove from library",
        danger: true,
      });
      if (!ok) return;
    }
    if (action === "remove") {
      const ok = await confirm({
        title: "Remove it from the list?",
        body: `“${name}” disappears from your downloads. No files are touched, neither the download nor the library.`,
        action: "Remove",
        danger: true,
      });
      if (!ok) return;
    }
    run(async () => {
      const { warning } = await api.jobAction(j().id, action);
      if (warning) toast(warning, "error", { title: "Cancelled in magpie only" });
    });
  };

  return (
    <Show
      when={expanded() || highlighted() === j().id}
      fallback={
        <button
          type="button"
          onClick={() => setExpanded(true)}
          class="surface flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-left hover:border-muted"
        >
          <Poster job={j()} class="w-6" />
          <Marquee text={matchTitle(j())} class="flex-1 text-[13px] font-medium" />
          <span class={`shrink-0 text-xs font-semibold ${STATUS[j().status].color}`}>{STATUS[j().status].label}</span>
          <Icon name="chevron" class="size-3.5 shrink-0 -rotate-90 text-muted" />
        </button>
      }
    >
    <article
      ref={card}
      id={`job-${j().id}`}
      class={["animate-row surface rounded-2xl border border-line p-4 shadow-card transition-shadow", { "ring-2 ring-primary": highlighted() === j().id }]}
    >
      <div class="flex items-start gap-3">
        <Poster job={j()} class="w-11" />
        {/* in a collapsed list, the header folds the card up again */}
        <button
          type="button"
          disabled={!props.collapsed}
          aria-expanded={props.collapsed ? "true" : undefined}
          onClick={() => {
            setExpanded(false);
            if (highlighted() === j().id) setHighlighted(null);
          }}
          class="min-w-0 flex-1 text-left enabled:cursor-pointer"
        >
          <h3 class="text-[15px] leading-snug font-semibold">{matchTitle(j())}</h3>
          <Marquee text={j().title} class="mt-0.5 text-xs text-muted" />
        </button>
        <ActionsMenu job={j()} onPick={() => setPicking("change")} onFiles={() => setFilesOpen(true)} onAct={act} />
      </div>

      <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-hover">
        <div
          class={["h-full rounded-full transition-[width] duration-500", {
            "bg-primary progress-stripes fx": is("downloading"),
            "bg-ok": is("linked", "review"),
            "bg-muted": is("error", "cancelled"),
          }]}
          style={{ width: `${pct()}%` }}
        />
      </div>
      <div class="mt-1.5 flex items-center justify-between gap-2 text-xs tabular-nums">
        <span>
          <span class={is("downloading") ? "text-muted" : `font-semibold ${STATUS[j().status].color}`}>
            {is("downloading") ? progressInfo(j()) : STATUS[j().status].label}
          </span>
          <Show when={j().match?.id}>
            <span class="text-muted"> · </span>
            <MatchCertainty score={j().match?.score} label={confidence()} confirmed={!!j().confirmed} />
          </Show>
        </span>
        <span class="flex shrink-0 gap-1.5">
          <Show when={is("downloading")}>
            <Button variant="danger" size="sm" onClick={() => act("cancel")} title="Stops the download and deletes it">
              <Icon name="x" class="size-3.5" />
              Cancel
            </Button>
          </Show>
          <Show when={canApprove()}>
            <Button variant="primary" size="sm" onClick={() => setPicking("review")}>
              Review…
            </Button>
          </Show>
        </span>
        <Show when={!canApprove() && j().linked?.length}>
          <Button variant="ghost" size="sm" onClick={() => openInLibrary(j().id)} title="Its page in your media server">
            <Icon name="external" class="size-3.5" />
            Open in {settings()?.labels.mediaserver ?? "the media server"}
          </Button>
        </Show>
      </div>

      <Show when={showReasons()}>
        <ul class="mt-2.5 space-y-1 rounded-lg bg-secondary-soft px-3 py-2 text-xs">
          {j().match?.reasons.map((r) => (
            <li class="flex gap-1.5">
              <Icon name="alert" class="mt-px size-3.5 shrink-0 text-warn" />
              {r}
            </li>
          ))}
        </ul>
      </Show>
      <Show when={j().error || error()}>
        <p class="mt-2 text-xs [overflow-wrap:anywhere] text-danger">{error() || j().error}</p>
      </Show>
      <Show when={j().match?.id && j().files && is("downloading", "review")}>
        <div class="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>Library folder</span>
          <Select
            class="min-w-32"
            options={[...new Set([j().target ?? "", ...libraryFolders()])].filter(Boolean).map((f) => ({ value: f, label: `${f}/` }))}
            value={j().target ?? libraryFolder(j())?.split("/")[0] ?? ""}
            onChange={(f) => f !== j().target && run(() => api.moveTo(j().id, f))}
          />
        </div>
      </Show>
      <Show when={j().files}>
        <FilesTable job={j()} open={filesOpen()} onOpenChange={setFilesOpen} onSave={(files) => run(() => api.fixFiles(j().id, files))} />
      </Show>
      <TitlePicker
        open={!!picking()}
        onOpenChange={(open) => setPicking(open && "change")}
        initial={j().match?.title || ""}
        onPick={(kind, id) => run(() => api.pickTitle(j().id, kind, id)).then(() => setPicking(false))}
        current={j().match?.id ? { kind: j().match!.kind, id: j().match!.id!, dest: libraryFolder(j()) } : undefined}
        reasons={picking() === "review" ? j().match?.reasons : undefined}
        onConfirm={
          picking() === "review" ? () => run(() => api.jobAction(j().id, "confirm")).then(() => setPicking(false)) : undefined
        }
      />
      <Show when={props.collapsed}>
        <button type="button" class="mt-2 cursor-pointer text-xs text-muted hover:text-fg" onClick={() => setExpanded(false)}>
          Collapse
        </button>
      </Show>
    </article>
    </Show>
  );
}
