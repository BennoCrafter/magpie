// The page: a header, the search area, and downloads placed by the chosen layout (Settings → Appearance).
import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import { Downloads, downloadsSummary } from "./downloads/Downloads";
import { ResizeHandle } from "./downloads/ResizeHandle";
import { Strip } from "./downloads/Strip";
import { EmptyState } from "./search/EmptyState";
import { Results } from "./search/Results";
import { SearchBar } from "./search/SearchBar";
import { SearchLog } from "./search/SearchLog";
import { Toolbar } from "./search/Toolbar";
import { SettingsDialog, SettingsPage } from "./settings/Settings";
import { Setup } from "./setup/Setup";
import { Header } from "./shell/Header";
import { Login } from "./shell/Login";
import { Modal } from "./ui/Modal";
import { ConfirmHost } from "./ui/confirm";
import { toast, ToastHost } from "./ui/toast";
import { loginNeeded } from "../lib/api";
import { appearance, narrow } from "../lib/appearance";
import { confetti } from "../lib/fx";
import { downloadsOpen, onLanded, setDownloadsOpen, setHighlighted } from "../state/jobs";
import { query, runSearch } from "../state/search";
import { ready, settings } from "../state/settings";

export function App() {
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  // #settings/<section> shows Settings as a page of its own
  const [hash, setHash] = createSignal(location.hash);
  const settingsPage = () => hash().match(/^#settings(?:\/(\w+))?/)?.[1] ?? (hash().startsWith("#settings") ? "connections" : null);
  // #setup/<step>, and a new install until the wizard is finished or skipped
  const setupStep = () => hash().match(/^#setup(?:\/(\w+))?/);
  const inSetup = () => !!setupStep() || settings()?.setup_done === false;
  const [tab, setTab] = createSignal<"search" | "downloads">("search");
  const [searchKey, setSearchKey] = createSignal(0); // remounts the search box when a query is set from outside
  // the side column needs room; on narrow screens it becomes the drawer
  const layout = () => (appearance.layout === "column" && narrow() ? "drawer" : appearance.layout);
  const openDownloads = () => (layout() === "tabs" ? setTab("downloads") : setDownloadsOpen(true));

  const search = (text: string) => {
    history.replaceState(null, "", `?q=${encodeURIComponent(text)}`);
    setTab("search");
    runSearch(text);
  };

  onLanded((job) => {
    toast(`${job.match?.title || job.title} is in your library`, "ok");
    if (appearance.celebrate) confetti();
  });

  onSettled(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener("hashchange", onHash);
    // Discord notifications link to /#job-<id>
    const id = Number(location.hash.match(/^#job-(\d+)$/)?.[1]);
    if (id) {
      setHighlighted(id);
      openDownloads();
    }
    const initial = new URLSearchParams(location.search).get("q");
    if (initial) runSearch(initial);
  });

  const header = () => (
    <header class="top-0 z-20 border-b border-line/50 bg-surface/40 backdrop-blur-xl backdrop-saturate-150 sm:sticky">
      <div class="mx-auto max-w-[1200px] px-4 pt-4 pb-3 sm:px-7">
        <Header
          tabs={layout() === "tabs" ? { value: tab(), onChange: setTab } : undefined}
          onDownloads={layout() === "column" || layout() === "tabs" ? undefined : openDownloads}
          onSettings={() => setSettingsOpen(true)}
        />
        <Show when={layout() !== "tabs" || tab() === "search"}>
          <div class="mt-4">
            <Show keyed when={searchKey() + 1}>
              <SearchBar value={query()} onSubmit={search} />
            </Show>
            <Show when={query()}>
              <Toolbar />
              <SearchLog />
            </Show>
            <Show when={layout() === "strip"}>
              <Strip onOpen={() => setDownloadsOpen(true)} />
            </Show>
          </div>
        </Show>
      </div>
    </header>
  );

  const body = () => (
    <div class="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-4 sm:px-7">
      <Switch>
        <Match when={layout() === "tabs" && tab() === "downloads"}>
          <div class="mx-auto mt-4 mb-12 max-w-2xl">
            <p class="mb-3 text-xs text-muted">{downloadsSummary()}</p>
            <Downloads />
          </div>
        </Match>
        <Match when={query()}>
          <Results />
        </Match>
        <Match when={true}>
          <EmptyState
            onPick={(q) => {
              search(q);
              setSearchKey((k) => k + 1);
            }}
          />
        </Match>
      </Switch>
    </div>
  );

  return (
    // nothing until the first answer, so a signed-out browser never sees the app flash up before the login page
    <Show when={ready()}>
    <Show when={!loginNeeded()} fallback={<Login />}>
    <Show when={settingsPage() === null} fallback={<><SettingsPage section={settingsPage() as string} /><ConfirmHost /><ToastHost /></>}>
    <Show when={!inSetup()} fallback={<Setup step={setupStep()?.[1]} />}>
      <Show
        when={layout() === "column"}
        fallback={
          <main class="flex min-h-dvh flex-col">
            {header()}
            {body()}
          </main>
        }
      >
        <div class="mx-auto grid min-h-screen max-w-[1700px]" style={{ "grid-template-columns": `minmax(0,1fr) ${appearance.sideWidth}px` }}>
          <main class="flex min-h-dvh min-w-0 flex-col">
            {header()}
            {body()}
          </main>
          <aside class="surface sticky top-0 flex h-screen flex-col border-l border-line" aria-label="Downloads" data-downloads-target>
            <ResizeHandle />
            <div class="flex items-baseline gap-2.5 px-5 pt-5 pb-3">
              <h2 class="text-[17px] font-bold tracking-tight">Downloads</h2>
              <span class="text-xs text-muted">{downloadsSummary()}</span>
            </div>
            <div class="flex-1 overflow-y-auto px-4 pb-5">
              <Downloads />
            </div>
          </aside>
        </div>
      </Show>

      <Modal open={downloadsOpen()} onOpenChange={setDownloadsOpen} title="Downloads" side="right" width={appearance.sideWidth} class="relative">
        <ResizeHandle />
        <p class="-mt-2 px-5 pb-2 text-xs text-muted">{downloadsSummary()}</p>
        <div class="flex-1 overflow-y-auto px-4 pb-5">
          <Downloads />
        </div>
      </Modal>
      <SettingsDialog open={settingsOpen()} onOpenChange={setSettingsOpen} />
      <ConfirmHost />
      <ToastHost />
    </Show>
    </Show>
    </Show>
    </Show>
  );
}
