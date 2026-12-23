// Library → Folders: the downloads and library paths, each checked on the server (found, free space), and whether
// they share a disk, which hardlinks need.
import { createEffect, createSignal, For, Show } from "solid-js";
import { catalog, change, draft } from "../../state";
import { Card, Row } from "../../ui/Card";
import { inputClass } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { api } from "../../../../lib/api";
import { size } from "../../../../lib/format";
import type { FolderCheck, FolderStatus } from "../../../../lib/types";
import { settings } from "../../../../state/settings";

const REF = "service.library";

export function Folders() {
  const option = (key: string) => catalog().find((p) => `${p.kind}.${p.name}` === REF)?.options.find((o) => o.key === key);
  const value = (key: "downloads" | "library") => String(draft.plugins?.[REF]?.[key] ?? option(key)?.default ?? "");
  const set = (key: string, v: string) =>
    change(
      (s) => {
        s.plugins[REF][key] = v;
      },
      (s) => ({ plugins: { [REF]: s.plugins[REF] } }),
    );
  const [status, setStatus] = createSignal<FolderStatus | null>(null);
  createEffect(
    () => [value("downloads"), value("library")] as const,
    ([downloads, library]) => {
      api.folders(downloads, library).then(setStatus, () => setStatus(null));
    },
  );
  const client = () => settings()?.labels.client ?? "the download client";
  const server = () => settings()?.labels.mediaserver ?? "the media server";
  const fields = () => [
    { key: "downloads" as const, label: "Downloads folder", hint: `Where ${client()} puts finished files.` },
    { key: "library" as const, label: "Library folder", hint: `The folder ${server()} shows. magpie puts the shows and movies in here.` },
  ];

  return (
    <Card
      id={REF}
      icon="folder"
      title="Folders"
      description="Where downloads arrive and where your library is. Enter both paths as magpie sees them inside its container. Finished files are hardlinked from downloads into the library, so they take no extra space and stay when the download is deleted."
    >
      <div class="my-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-hover/60 px-3 py-2 text-xs text-muted">
        <span class="font-medium text-fg">{client()}</span>
        <span aria-hidden="true">→</span>
        <span>Downloads</span>
        <span class="px-1 text-primary">⇢ hardlink ⇢</span>
        <span>Library</span>
        <span aria-hidden="true">→</span>
        <span class="font-medium text-fg">{server()}</span>
      </div>
      <For each={fields()}>
        {(f) => (
          <Row label={f.label} hint={f.hint} text={value(f.key)}>
            <input
              class={`${inputClass} font-mono text-xs`}
              aria-label={f.label}
              autocomplete="off"
              spellcheck={false}
              placeholder={String(option(f.key)?.default ?? "")}
              value={value(f.key)}
              onChange={(e) => set(f.key, e.currentTarget.value.trim())}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <Check check={status()?.[f.key]} />
          </Row>
        )}
      </For>
      <Show when={status()?.same_disk != null}>
        <p class={`mt-1 mb-2 flex items-start gap-1.5 rounded-lg px-3 py-2 text-xs ${status()?.same_disk ? "bg-ok/10 text-ok" : "bg-warn/10 text-warn"}`}>
          <Icon name={status()?.same_disk ? "check" : "alert"} class="mt-px size-3.5 shrink-0" />
          {status()?.same_disk
            ? "Both folders are on the same disk, so hardlinks work."
            : "The folders are on different disks, and hardlinks only work within one disk. Move them onto the same disk."}
        </p>
      </Show>
    </Card>
  );
}

function Check(props: { check?: FolderCheck }) {
  return (
    <Show when={props.check}>
      {(c) => (
        <p class={`mt-1 flex items-center gap-1 text-[11px] ${!c().found ? "text-danger" : c().writable ? "text-muted" : "text-warn"}`}>
          <Icon name={c().found ? "check" : "alert"} class="size-3 shrink-0" />
          {!c().found ? "Not found" : `Found${c().writable ? "" : ", but magpie can't write here"} · ${size(c().free)} free`}
        </p>
      )}
    </Show>
  );
}
