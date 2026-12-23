// Logo and version, the Search/Downloads tabs (tabs layout), the Downloads button with its progress ring, Settings.
import { createSignal, onSettled, Show } from "solid-js";
import { api } from "../../lib/api";
import { activeCount, reviewCount } from "../../state/jobs";
import { Icon } from "../ui/Icon";

const RELEASES = "https://github.com/BennoCrafter/magpie/releases";

export function Header(props: {
  tabs?: { value: "search" | "downloads"; onChange: (tab: "search" | "downloads") => void };
  onDownloads?: () => void;
  onSettings: () => void;
}) {
  const [version, setVersion] = createSignal("");
  onSettled(() => {
    api.version().then((v) => setVersion(v.version), () => {});
  });
  return (
    <div class="flex items-center gap-3">
      <a href="./" class="flex items-center gap-2.5 text-fg no-underline">
        <img src="icon.svg" alt="" class="size-8" />
        <span class="text-[22px] leading-none font-bold tracking-tight">magpie</span>
      </a>
      <Show when={version()}>
        <a
          href={version() === "dev" ? RELEASES : `${RELEASES}/tag/${encodeURIComponent(version() ?? "")}`}
          target="_blank"
          rel="noopener"
          class="text-xs text-muted tabular-nums no-underline hover:text-primary"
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
      <button
        type="button"
        onClick={props.onSettings}
        aria-label="Settings"
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] hover:border-muted"
      >
        <Icon name="settings" class="size-[15px]" />
        <span class="max-sm:hidden">Settings</span>
      </button>
      <Show when={props.onDownloads}>
        <button
          type="button"
          data-downloads-target
          onClick={() => props.onDownloads?.()}
          class="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] hover:border-muted"
        >
          <Icon name="download" class="size-[15px]" />
          Downloads
          <Badges />
        </button>
      </Show>
    </div>
  );
}

function TabButton(props: { active: boolean; onClick: () => void; target?: boolean; children: unknown }) {
  return (
    <button
      type="button"
      aria-pressed={props.active ? "true" : "false"}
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
