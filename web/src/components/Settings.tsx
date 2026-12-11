// Settings as a dialog over the app; the same view is also a page of its own (#settings/<section>, SettingsPage).
import { createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { confirm } from "./ui/confirm";
import { Icon } from "./ui/Icon";
import { Modal } from "./ui/Modal";
import { SettingsView } from "./settings/SettingsView";
import { hasUnsaved } from "./settings/state";

/** Closing with unsaved connection edits asks first. */
async function mayLeave() {
  return !hasUnsaved() || confirm({ title: "Unsaved changes", body: "Some cards have changes you didn't save. Leave without saving them?", action: "Leave", danger: true });
}

export function SettingsDialog(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [section, setSection] = createSignal("general");
  const close = async (open: boolean) => {
    if (open || (await mayLeave())) props.onOpenChange(open);
  };
  return (
    <Modal open={props.open} onOpenChange={close} title="Settings" class="h-[min(820px,calc(100dvh-2rem))] w-[min(1120px,100%)]!">
      <SettingsView
        section={section()}
        onSection={setSection}
        onOpenPage={async () => {
          props.onOpenChange(false);
          location.hash = `settings/${section()}`;
        }}
      />
    </Modal>
  );
}

export function SettingsPage(props: { section: string }) {
  return (
    <main class="mx-auto flex h-dvh max-w-[1280px] flex-col px-2 pt-4 pb-4 sm:px-5 sm:pb-6">
      <div class="flex items-center gap-3 px-3 pb-4">
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 text-sm text-muted hover:text-fg"
          onClick={async () => {
            if (await mayLeave()) location.hash = "";
          }}
        >
          <Icon name="chevron" class="size-4 rotate-90" /> magpie
        </button>
        <h1 class="text-[22px] font-bold tracking-tight">Settings</h1>
      </div>
      <div class="surface flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line pt-4">
        <SettingsView page section={props.section} onSection={(id) => (location.hash = `settings/${id}`)} />
      </div>
    </main>
  );
}

export function Section(props: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <section>
      <h3 class="mb-2 text-[13px] font-semibold">{props.title}</h3>
      {props.hint && <p class="-mt-1.5 mb-2 text-xs text-muted">{props.hint}</p>}
      {props.children}
    </section>
  );
}
