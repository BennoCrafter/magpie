// The page: a header, the search area, and downloads placed by the chosen layout (Settings → Appearance).
import { createSignal, Match, onMount, Show, Switch } from "solid-js";
import { appearance, narrow } from "../lib/appearance";
import { confetti } from "../lib/fx";
import { onLanded, setDownloadsOpen, downloadsOpen, setHighlighted } from "../state/jobs";
import { query, runSearch } from "../state/search";
import { Downloads, downloadsSummary } from "./Downloads";
import { EmptyState } from "./EmptyState";
import { Header } from "./Header";
import { Results } from "./Results";
import { SearchBar } from "./SearchBar";
import { SettingsDialog } from "./Settings";
import { Strip } from "./Strip";
import { Toolbar } from "./Toolbar";
import { ConfirmHost } from "./ui/confirm";
import { Modal } from "./ui/Modal";
import { ToastHost, toast } from "./ui/toast";

export function App() {
  const [settingsOpen, setSettingsOpen] = createSignal(false);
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
    toast(`${job.match?.title || job.title} is in Jellyfin`, "ok");
    if (appearance.celebrate) confetti();
  });

  onMount(() => {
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
    <header class="top-0 z-20 border-b sm:sticky border-line/60 bg-bg/70 backdrop-blur-md">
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
    <div class="mx-auto max-w-[1200px] px-4 sm:px-7">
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
    <>
      <Show
        when={layout() === "column"}
        fallback={
          <main>
            {header()}
            {body()}
          </main>
        }
      >
        <div class="mx-auto grid min-h-screen max-w-[1500px] grid-cols-[minmax(0,1fr)_420px]">
          <main class="min-w-0">
            {header()}
            {body()}
          </main>
          <aside class="surface sticky top-0 flex h-screen flex-col border-l border-line" aria-label="Downloads" data-downloads-target>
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

      <Modal open={downloadsOpen()} onOpenChange={setDownloadsOpen} title="Downloads" side="right">
        <p class="-mt-2 px-5 pb-2 text-xs text-muted">{downloadsSummary()}</p>
        <div class="flex-1 overflow-y-auto px-4 pb-5">
          <Downloads />
        </div>
      </Modal>
      <SettingsDialog open={settingsOpen()} onOpenChange={setSettingsOpen} />
      <ConfirmHost />
      <ToastHost />
    </>
  );
}
