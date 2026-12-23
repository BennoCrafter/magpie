// The ⋯ menu of a job card: what else you can do with a download.
import { DropdownMenu } from "@kobalte/core/dropdown-menu";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { Icon, type IconName } from "../ui/Icon";
import type { Job, JobAction } from "../../lib/types";

export function ActionsMenu(props: { job: Job; onPick: () => void; onFiles: () => void; onAct: (a: JobAction) => void }) {
  const j = () => props.job;
  let trigger!: HTMLButtonElement;
  const is = (...statuses: Job["status"][]) => statuses.includes(j().status);
  // a downloading card has its own Cancel button; a failed job may have left its torrent behind
  const canStop = () => is("review") || (is("error") && !!j().hash && !j().cleaned);
  const canChange = () => is("downloading", "review", "linked") && !!j().match;
  const canEdit = () => j().match?.kind === "tv" && !!j().files?.length;
  const canClear = () => is("linked", "cancelled", "error");
  return (
    <Show when={canChange() || canEdit() || canStop() || j().linked?.length || canClear()}>
    <DropdownMenu gutter={4} placement="bottom-end">
      <DropdownMenu.Trigger ref={trigger} class="cursor-pointer rounded-lg p-1.5 text-muted hover:bg-hover hover:text-fg" aria-label="More actions">
        <Icon name="more" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          // the trigger toggles the menu itself; without this, the outside-press closes it and the click reopens it
          onPointerDownOutside={(e) => trigger.contains(e.target as Node) && e.preventDefault()}
          class="anim-pop z-50 min-w-[220px] rounded-xl border border-line bg-panel p-1 shadow-card outline-none">
          <Show when={canChange()}>
            <MenuItem icon="pencil" onSelect={props.onPick} hint="Pick the right movie or show">
              Change title…
            </MenuItem>
          </Show>
          <Show when={canEdit()}>
            <MenuItem icon="files" onSelect={props.onFiles} hint="Fix season and episode per file">
              Edit episode numbers
            </MenuItem>
          </Show>
          <Show when={(canChange() || canEdit()) && (canStop() || j().linked?.length || canClear())}>
            <DropdownMenu.Separator class="my-1 border-line" />
          </Show>
          <Show when={canStop()}>
            <MenuItem icon="stop" danger onSelect={() => props.onAct("cancel")} hint="Deletes the download, keeps library files">
              Stop & delete download
            </MenuItem>
          </Show>
          <Show when={j().linked?.length}>
            <MenuItem icon="library" danger onSelect={() => props.onAct("unlink")} hint="Deletes library files, keeps the download">
              Remove from library
            </MenuItem>
          </Show>
          <Show when={canClear()}>
            <MenuItem icon="eraser" onSelect={() => props.onAct("remove")} hint="Forget this job; touches no files">
              Clear from list
            </MenuItem>
          </Show>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu>
    </Show>
  );
}

function MenuItem(props: { icon: IconName; onSelect: () => void; hint: string; danger?: boolean; children: JSX.Element }) {
  return (
    <DropdownMenu.Item
      onSelect={props.onSelect}
      class={["flex cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-hover", { "text-danger": props.danger }]}
    >
      <Icon name={props.icon} class="mt-0.5 size-4 shrink-0" />
      <div>
        <div class="text-sm">{props.children}</div>
        <div class="text-xs text-muted">{props.hint}</div>
      </div>
    </DropdownMenu.Item>
  );
}
