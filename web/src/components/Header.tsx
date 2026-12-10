// Logo and version, the Search/Downloads tabs (tabs layout), the Downloads button with its progress ring, Settings.
import { createResource, Show } from "solid-js";
import { api } from "../lib/api";
import { activeCount, overallProgress, reviewCount } from "../state/jobs";
import { Icon } from "./ui/Icon";

const RELEASES = "https://github.com/BennoCrafter/magpie/releases";

export function Header(props: {
  tabs?: { value: "search" | "downloads"; onChange: (tab: "search" | "downloads") => void };
  onDownloads?: () => void;
  onSettings: () => void;
}) {
  const [version] = createResource(() => api.version().then((v) => v.version).catch(() => ""));
  return (
    <div class="flex items-center gap-3">
      <a href="/" class="flex items-center gap-2.5 text-fg no-underline">
        <img src="/icon.svg" alt="" class="size-8 rounded-lg" />
        <span class="text-[22px] leading-none font-bold tracking-tight">magpie</span>
      </a>
      <Show when={version()}>
        <a
          href={version() === "dev" ? RELEASES : `${RELEASES}/tag/${encodeURIComponent(version() ?? "")}`}
          target="_blank"
          rel="noopener"
          class="rounded-full border border-line px-2 py-0.5 text-[11px] leading-none text-muted tabular-nums no-underline hover:border-primary hover:text-primary"
        >
          {version()}
        </a>
      </Show>
      <Show when={props.tabs}>
        {(tabs) => (
          <nav class="ml-3 flex gap-1 rounded-xl bg-hover p-1" aria-label="Views">
            <TabButton active={tabs().value === "search"} onClick={() => tabs().onChange("search")}>
              Search
            </TabButton>
            <TabButton active={tabs().value === "downloads"} onClick={() => tabs().onChange("downloads")} target>
              Downloads
              <Badges />
            </TabButton>
          </nav>
        )}
      </Show>
      <span class="flex-1" />
      <Show when={props.onDownloads}>
        <button
          type="button"
          data-downloads-target
          onClick={props.onDownloads}
          class="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] hover:border-muted"
        >
          <ProgressRing value={overallProgress()} active={activeCount() > 0} />
          Downloads
          <Badges />
        </button>
      </Show>
      <button
        type="button"
        onClick={props.onSettings}
        aria-label="Settings"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] hover:border-muted"
      >
        <Icon name="settings" class="size-[15px]" />
        <span class="max-sm:hidden">Settings</span>
      </button>
    </div>
  );
}

function TabButton(props: { active: boolean; onClick: () => void; target?: boolean; children: unknown }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      data-downloads-target={props.target ? "" : undefined}
      onClick={props.onClick}
      class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-[13px] text-muted transition-colors hover:text-fg aria-pressed:bg-panel aria-pressed:font-semibold aria-pressed:text-fg aria-pressed:shadow-sm"
    >
      {props.children as never}
    </button>
  );
}

/** Counts of running downloads and of ones waiting for review. */
export function Badges() {
  return (
    <>
      <Show when={activeCount()}>
        <span class="rounded-full bg-primary px-1.5 text-[11px] font-bold text-on-primary">{activeCount()}</span>
      </Show>
      <Show when={reviewCount()}>
        <span class="rounded-full bg-warn px-1.5 text-[11px] font-bold text-bg" title="waiting for review">
          {reviewCount()}
        </span>
      </Show>
    </>
  );
}

function ProgressRing(props: { value: number; active: boolean }) {
  return (
    <svg viewBox="0 0 20 20" class="size-4 -rotate-90" aria-hidden="true">
      <circle cx="10" cy="10" r="8" fill="none" stroke="var(--line)" stroke-width="2.5" />
      <Show when={props.active} fallback={<circle cx="10" cy="10" r="3" fill="var(--muted)" />}>
        <circle
          cx="10"
          cy="10"
          r="8"
          fill="none"
          stroke="var(--primary)"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-dasharray={`${props.value * 50.3} 50.3`}
          class="transition-[stroke-dasharray] duration-500"
        />
      </Show>
    </svg>
  );
}
