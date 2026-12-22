// Settings, as the dialog and as its own page (#settings/<section>): a sidebar of sections grouped into areas, with
// links to the groups of the open section, and a search over every setting that shows the matching rows in place.
// Fine-tuning groups (advanced) hide until "Show advanced settings" is on; the search still finds them.
// Plugin cards land in a section by what the plugin declares, so a new plugin shows up without UI code here.
import { createSignal, For, Match, onSettled, Show, Switch as SwitchCase, snapshot } from "solid-js";
import type { JSX } from "@solidjs/web";
import { api, type Event, type LinkPolicy, type PluginInfo, type Settings } from "../../lib/api";
import { appearance, setAppearance } from "../../lib/appearance";
import { filterDefs } from "../../state/search";
import { settings } from "../../state/settings";
import { AppearancePanel } from "../AppearancePanel";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { Icon, type IconName } from "../ui/Icon";
import { Select } from "../ui/Select";
import { Switch } from "../ui/Switch";
import { confirm } from "../ui/confirm";
import { toast } from "../ui/toast";
import { Folders } from "./Folders";
import { Indexers } from "./Indexers";
import { FolderRules, LibraryLayout } from "./Layout";
import { PluginCard, refOf } from "./PluginCard";
import { catalog, change, draft, hasUnsaved, loadDraft, matches, query, save, saveAll, setDraft, setQuery, status } from "./state";
import { Card, Row, TestResult } from "./ui";

type CardDef = { id: string; text: () => string; render: () => JSX.Element };
type Group = { id: string; title: string; cards: () => CardDef[]; advanced?: boolean };
type SectionDef = { id: string; label: string; icon: IconName; area: string; groups: Group[] };

const POLICIES: { value: LinkPolicy; label: string }[] = [
  { value: "confident", label: "When magpie is sure, otherwise ask me" },
  { value: "always", label: "Always, with the best guess" },
  { value: "never", label: "Never, always ask me first" },
];
const REPO = "https://github.com/BennoCrafter/magpie";
const GUIDE = `${REPO}/blob/main/docs/extending.md`;
const OWN = "\0own"; // the "add your own" entry of a plugin choice: opens the guide instead of choosing
const EVENTS: { key: Event; label: string }[] = [
  { key: "review", label: "A download needs review" },
  { key: "stalled", label: "A download stalls" },
  { key: "failed", label: "Something fails" },
  { key: "added", label: "Something lands in the library" },
];

const plugin = (p: PluginInfo): CardDef => ({
  id: refOf(p),
  text: () => [p.label, p.description, ...p.options.flatMap((o) => [o.label, o.hint, String(draft.plugins?.[refOf(p)]?.[o.key] ?? "")])].join(" "),
  render: () => <PluginCard plugin={p} />,
});
const pluginsWhere = (test: (p: PluginInfo) => boolean) => () => catalog().filter(test).map(plugin);
const core = (id: string, words: string, render: () => JSX.Element): CardDef => ({ id, text: () => words, render });
/** A choice between the plugins of a kind where one is in use, then the card of the chosen one. */
const chosen = (kind: "client" | "mediaserver", title: string, description: string): CardDef[] => {
  const all = catalog().filter((p) => p.kind === kind);
  const choice = core(`${kind}-choice`, `${title} ${description} ${all.map((p) => p.label).join(" ")}`, () => (
    <Card id={`${kind}-choice`} title={title} description={description}>
      <Row label="Use">
        <Select
          options={[...all.map((p) => ({ value: p.name, label: p.label })), ...(kind === "client" ? [{ value: OWN, label: "Not there? Add your own…" }] : [])]}
          value={draft.use[kind]}
          onChange={(v) => (v === OWN ? window.open(GUIDE, "_blank", "noopener") : change((s) => (s.use[kind] = v), part("use")))}
        />
      </Row>
    </Card>
  ));
  return [...(all.length > 1 ? [choice] : []), ...all.filter((p) => p.name === draft.use?.[kind]).map(plugin)];
};

/** Saves just these keys of the draft. */
const part =
  (...keys: (keyof Settings)[]) =>
  (s: Settings) =>
    Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<Settings>;

export function SettingsView(props: { section: string; onSection: (id: string) => void; page?: boolean; onOpenPage?: () => void; onClose?: () => void }) {
  let search!: HTMLInputElement;
  let scroller!: HTMLDivElement;
  const [flash, setFlash] = createSignal("");
  const go = (id: string) => {
    setQuery("");
    props.onSection(id);
    scroller?.scrollTo({ top: 0 });
  };

  const sections: SectionDef[] = [
    {
      id: "general",
      label: "General",
      icon: "settings",
      area: "magpie",
      groups: [
        {
          id: "finish",
          title: "When a download finishes",
          cards: () => [
            core("policy", "when a download finishes link policy confident review approve add library automatically", () => (
              <Card id="policy" title="When a download finishes" description="magpie matches every download to a TMDB title. Choose when it may add the files to your library without asking.">
                <Row label="Add to the library" hint="Downloads magpie isn't sure about wait in the downloads list, with the reason, until you approve or fix them.">
                  <Select options={POLICIES} value={draft.link_policy} onChange={(v) => change((s) => (s.link_policy = v as LinkPolicy), part("link_policy"))} />
                </Row>
              </Card>
            )),
            core("seeding", "after seeding seed ratio share limit delete download cleanup keep torrent", () => (
              <Card
                id="seeding"
                title="After the download"
                description="Files in the library are hardlinks, so they take no extra space while the torrent keeps seeding. How long it seeds is up to your download client's share limits (in qBittorrent under Settings → BitTorrent). magpie never changes them."
              >
                <Row label="Delete the download when seeding ends" hint="When the client stops seeding, magpie deletes the torrent and its downloaded files. The library copy stays. Turn this off to keep everything in the client.">
                  <Switch checked={draft.cleanup} onChange={(v) => change((s) => (s.cleanup = v), part("cleanup"))}>
                    <span class="sr-only">Delete the download when seeding ends</span>
                  </Switch>
                </Row>
              </Card>
            )),
            core("stalled", "stalled downloads hours without progress no progress notification", () => (
              <Card id="stalled" title="Stalled downloads" description="magpie lets you know when a download makes no progress for a while (see Notifications).">
                <Row label="Stalled after (hours)" hint="Rare releases can take a day to find peers. 6 hours is a good start.">
                  <input class={inputClass} type="number" min="0.5" step="0.5" aria-label="Stalled after (hours)" value={draft.stalled_hours} onChange={(e) => change((s) => (s.stalled_hours = Number(e.currentTarget.value)), part("stalled_hours"))} />
                </Row>
              </Card>
            )),
          ],
        },
      ],
    },
    {
      id: "search",
      label: "Search",
      icon: "search",
      area: "magpie",
      groups: [
        { id: "indexers", title: "Indexers", cards: () => [core("sources", `indexers sources prowlarr torznab jackett add indexer custom plugin ${(draft.sources ?? []).map((s) => s.name).join(" ")}`, () => <Indexers onGuide={() => window.open(GUIDE, "_blank", "noopener")} />)] },
        {
          id: "filters",
          title: "Filters",
          cards: () => [
            core("default-filters", `default filters ${filterDefs().map((f) => f.label).join(" ")} resolution language audio codec`, () => (
              <Card id="default-filters" title="Default filters" description="What the filters are set to when you open magpie. You can still change them for each search.">
                <For each={filterDefs()}>
                  {(f) => (
                    <Row label={f.label}>
                      <Select
                        options={[{ value: "", label: "Any" }, ...f.choices.map(([value, label]) => ({ value, label }))]}
                        value={draft.filters[f.key] ?? ""}
                        onChange={(v) => change((s) => (s.filters[f.key] = v), part("filters"))}
                      />
                    </Row>
                  )}
                </For>
              </Card>
            )),
            core("custom-filters", `your own filters custom words hide only webrip web dl cam ${(draft.custom_filters ?? []).map((f) => `${f.name} ${f.words.join(" ")}`).join(" ")}`, () => <CustomFilters />),
          ],
        },
        { id: "filter-kinds", title: "Filter kinds", cards: pluginsWhere((p) => p.kind === "filter"), advanced: true },
        { id: "best-match", title: "Best match", cards: pluginsWhere((p) => p.kind === "scorer"), advanced: true },
        { id: "recognizing", title: "Recognizing releases", cards: pluginsWhere((p) => p.kind === "recognizer"), advanced: true },
        {
          id: "behaviour",
          title: "Search behaviour",
          advanced: true,
          cards: () => [
            ...pluginsWhere((p) => p.kind === "service" && p.section === "search")(),
            core("indexer-list", "indexer list refresh reload minutes keep ask prowlarr again", () => (
              <Card id="indexer-list" title="List of indexers" description="magpie remembers which indexers your sources have, so it doesn't have to ask before every search.">
                <Row label="Ask again after (minutes)" hint="0 asks before every search. After adding an indexer in Prowlarr, use “Reload indexers” next to the results.">
                  <input class={inputClass} type="number" min="0" step="1" aria-label="Ask again after (minutes)" value={draft.indexer_minutes} onChange={(e) => change((s) => (s.indexer_minutes = Number(e.currentTarget.value)), part("indexer_minutes"))} />
                </Row>
              </Card>
            )),
          ],
        },
      ],
    },
    {
      id: "downloads",
      label: "Downloads",
      icon: "download",
      area: "magpie",
      groups: [
        { id: "client", title: "Download client", cards: () => chosen("client", "Download client", "The app that downloads the torrents you pick. Demo downloads nothing and is only for trying magpie.") },
        { id: "mediaserver", title: "Media server", cards: () => chosen("mediaserver", "Media server", "The app you watch your library in. magpie tells it about new files so they show up right away.") },
        { id: "folders", title: "Folders", cards: () => [core("service.library", "folders downloads library path disk free space hardlink same disk", () => <Folders />)] },
        {
          id: "layout",
          title: "Library layout",
          cards: () => [
            core("service.layout", "library layout shows movies folder file names template naming jellyfin season episode tmdbid", () => <LibraryLayout />),
            core("path-rules", `folder rules anime category indexer own folder library ${(draft.path_rules ?? []).map((r) => `${r.value} ${r.path}`).join(" ")}`, () => <FolderRules />),
          ],
        },
        { id: "video", title: "What counts as a video", cards: pluginsWhere((p) => p.kind === "service" && p.name === "video"), advanced: true },
      ],
    },
    {
      id: "matching",
      label: "Matching",
      icon: "target",
      area: "magpie",
      groups: [
        { id: "tmdb", title: "TMDB", cards: pluginsWhere((p) => p.name === "tmdb") },
        { id: "llm", title: "LLM", cards: pluginsWhere((p) => p.name === "llm") },
        { id: "confidence", title: "Confidence", cards: pluginsWhere((p) => p.name === "confidence"), advanced: true },
      ],
    },
    {
      id: "notifications",
      label: "Notifications",
      icon: "bell",
      area: "magpie",
      groups: [
        { id: "discord", title: "Discord", cards: () => [core("discord", "discord webhook pigeon notification url notifications message link to this site public url", () => <Discord />)] },
        {
          id: "events",
          title: "Tell me when",
          cards: () => [
            core("events", `tell me when notify ${EVENTS.map((e) => e.label).join(" ")}`, () => (
              <Card id="events" title="Tell me when" description="Which events send you a message.">
                <For each={EVENTS}>
                  {(e) => (
                    <Row label={e.label}>
                      <Switch checked={draft.notify[e.key]} onChange={(v) => change((s) => (s.notify[e.key] = v), part("notify"))}>
                        <span class="sr-only">{e.label}</span>
                      </Switch>
                    </Row>
                  )}
                </For>
              </Card>
            )),
          ],
        },
      ],
    },
    {
      id: "appearance",
      label: "Appearance",
      icon: "palette",
      area: "This browser",
      groups: [{ id: "look", title: "Look", cards: () => [core("look", "appearance mode dark light colours colors background angle grain glass font motion magpie confetti layout", () => <Card id="look" title="Appearance" description="Kept in this browser only."><div class="py-2"><AppearancePanel /></div></Card>)] }],
    },
    {
      id: "searchlog",
      label: "Search log",
      icon: "list",
      area: "This browser",
      groups: [
        {
          id: "log",
          title: "Search log",
          cards: () => [
            core("log", "search log show what a search is doing indexer answered guessed title typo", () => (
              <Card id="log" title="Search log" description="Kept in this browser only.">
                <Row label="Show what a search is doing" hint="Shows below the filters what each indexer answered, which title magpie guessed and which typos it fixed.">
                  <Switch checked={appearance.searchLog} onChange={(v) => setAppearance((s) => { s.searchLog = v; })}>
                    <span class="sr-only">Show the search log</span>
                  </Switch>
                </Row>
              </Card>
            )),
          ],
        },
      ],
    },
    { id: "login", label: "Login", icon: "user", area: "System", groups: [{ id: "login", title: "Login", cards: () => [core("login", "login username password sign out", () => <Login />)] }] },
    { id: "backup", label: "Backup", icon: "box", area: "System", groups: [{ id: "backup", title: "Backup", cards: () => [core("backup", "backup export import json settings file", () => <Backup />)] }] },
  ];

  // plugins of a section nobody placed (a new kind) still show, at the end of their section
  const placed = (s: SectionDef) => new Set(s.groups.flatMap((g) => g.cards().map((c) => c.id)));
  const groupsOf = (s: SectionDef): Group[] => {
    // indexer types are offered by "Add indexer", download clients by the client choice
    const rest = () => catalog().filter((p) => p.section === s.id && !placed(s).has(refOf(p)) && p.kind !== "client" && p.kind !== "mediaserver" && p.kind !== "indexer").map(plugin);
    return [...s.groups, { id: "other", title: "More", cards: rest }];
  };
  const shownGroups = (s: SectionDef) => groupsOf(s).filter((g) => appearance.advanced || !g.advanced);
  const hiddenGroups = (s: SectionDef) => (appearance.advanced ? [] : groupsOf(s).filter((g) => g.advanced && g.cards().length));
  const current = () => sections.find((s) => s.id === props.section) ?? sections[0];
  const areas = [...new Set(sections.map((s) => s.area))];
  const results = () =>
    sections
      .map((s) => ({ s, groups: groupsOf(s).map((g) => ({ g, cards: g.cards().filter((c) => matches(c.text())) })).filter((x) => x.cards.length) }))
      .filter((x) => x.groups.length);

  const jump = (id: string) => {
    document.getElementById(`group-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setFlash(id);
    setTimeout(() => setFlash(""), 900);
  };

  onSettled(() => {
    loadDraft();
    const keys = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((mod && e.key === "f") || (e.key === "/" && !typing)) {
        e.preventDefault();
        search.focus();
        search.select();
      } else if (mod && e.key === "s") {
        e.preventDefault();
        if (hasUnsaved()) saveAll();
      }
    };
    const leave = (e: BeforeUnloadEvent) => {
      if (hasUnsaved()) e.preventDefault();
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("beforeunload", leave);
      setQuery("");
    };
  });

  // one object per card id, so <For> keeps a card mounted (and its unsaved edits) when the list is computed again
  const kept = new Map<string, CardDef>();
  const keep = (c: CardDef) => kept.get(c.id) ?? (kept.set(c.id, c), c);
  // cards as an accessor: a group's cards change with the draft (the chosen download client, say)
  const groupBlock = (g: Group, cards: () => CardDef[]) => (
    <Show when={cards().length}>
      <div id={`group-${g.id}`} class={`scroll-mt-3 space-y-3 rounded-xl transition-shadow duration-500 ${flash() === g.id ? "ring-2 ring-primary/60" : ""}`}>
        <For each={cards().map(keep)}>{(c) => c.render()}</For>
      </div>
    </Show>
  );

  return (
    <div class="flex min-h-0 flex-1 max-sm:flex-col">
      <aside class="flex shrink-0 flex-col gap-3 border-line px-3 pb-3 sm:w-56 sm:overflow-y-auto sm:border-r max-sm:border-b">
        <input
          ref={search}
          type="search"
          placeholder="Search settings  ⌘F"
          aria-label="Search settings"
          class={`${inputClass} py-1.5! text-sm`}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query()) {
              e.stopPropagation();
              setQuery("");
            }
          }}
        />
        <nav class="flex shrink-0 gap-0.5 sm:flex-col max-sm:overflow-x-auto" aria-label="Settings sections">
          <For each={areas}>
            {(area) => (
              <>
                <div class="mt-2 px-2 text-[10px] font-semibold tracking-wider text-muted uppercase first:mt-0 max-sm:hidden">{area}</div>
                <For each={sections.filter((s) => s.area === area)}>
                  {(s) => (
                    <>
                      <button
                        type="button"
                        onClick={() => go(s.id)}
                        aria-current={!query() && current().id === s.id ? "page" : undefined}
                        class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm whitespace-nowrap text-muted hover:text-fg aria-[current=page]:bg-hover aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                      >
                        <Icon name={s.icon} class="size-4 shrink-0" />
                        {s.label}
                      </button>
                      <Show when={!query() && current().id === s.id && shownGroups(s).filter((g) => g.cards().length).length > 1}>
                        <div class="ml-4 flex flex-col border-l border-line pl-2 max-sm:hidden">
                          <For each={shownGroups(s).filter((g) => g.cards().length)}>
                            {(g) => (
                              <button type="button" onClick={() => jump(g.id)} class="cursor-pointer rounded px-2 py-1 text-left text-xs text-muted hover:text-fg">
                                {g.title}
                              </button>
                            )}
                          </For>
                        </div>
                      </Show>
                    </>
                  )}
                </For>
              </>
            )}
          </For>
        </nav>
        <div class="px-2 max-sm:hidden">
          <Switch checked={appearance.advanced} onChange={(v) => setAppearance((s) => { s.advanced = v; })}>
            <span class="text-sm text-muted">Show advanced settings</span>
          </Switch>
        </div>
        <a
          href={GUIDE}
          target="_blank"
          rel="noopener"
          class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm whitespace-nowrap text-muted hover:text-fg max-sm:hidden"
        >
          <Icon name="code" class="size-4 shrink-0" /> Write a plugin <Icon name="external" class="size-3 opacity-60" />
        </a>
        <div class="mt-auto flex flex-col gap-2 text-xs max-sm:hidden">
          <Show when={props.onOpenPage}>
            <Button size="sm" variant="ghost" onClick={props.onOpenPage}>
              <Icon name="external" class="size-3.5" /> Open as page
            </Button>
          </Show>
          <About />
        </div>
      </aside>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <div class="flex h-6 shrink-0 items-center justify-end px-5 text-xs" aria-live="polite">
        <SaveStatus />
      </div>
      <div ref={scroller} class="relative min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pb-8">
        <Show when={draft.notify}>
          <Show
            when={query()}
            fallback={
              <div class="space-y-6">
                <For each={shownGroups(current())}>{(g) => groupBlock(g, g.cards)}</For>
                <Show when={hiddenGroups(current()).length}>
                  <button
                    type="button"
                    onClick={() => setAppearance((s) => { s.advanced = true; })}
                    class="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line px-4 py-3 text-left text-xs text-muted hover:text-fg"
                  >
                    <Icon name="settings" class="size-4 shrink-0" />
                    <span class="min-w-0 flex-1">Advanced: {hiddenGroups(current()).map((g) => g.title).join(", ")}</span>
                    <span class="font-medium">Show</span>
                  </button>
                </Show>
              </div>
            }
          >
            <Show when={results().length} fallback={<p class="py-10 text-center text-sm text-muted">No setting matches “{query()}”.</p>}>
              <div class="space-y-8">
                <For each={results()}>
                  {(r) => (
                    <section>
                      <button type="button" class="mb-2 flex cursor-pointer items-center gap-2 text-xs font-semibold tracking-wider text-muted uppercase hover:text-fg" onClick={() => go(r.s.id)}>
                        <Icon name={r.s.icon} class="size-3.5" /> {r.s.label}
                      </button>
                      <div class="space-y-3">
                        <For each={r.groups}>{(x) => groupBlock(x.g, () => x.cards)}</For>
                      </div>
                    </section>
                  )}
                </For>
              </div>
            </Show>
          </Show>
        </Show>
      </div>
      </div>
    </div>
  );
}

function About() {
  const [version, setVersion] = createSignal("");
  onSettled(() => {
    api.version().then((v) => setVersion(v.version), () => {});
  });
  const link = "underline-offset-2 hover:text-fg hover:underline";
  return (
    <p class="border-t border-line pt-2 text-muted">
      <a class={link} href={version() && version() !== "dev" ? `${REPO}/releases/tag/${version()}` : REPO} target="_blank" rel="noopener">
        magpie {version()}
      </a>{" "}
      · by{" "}
      <a class={link} href="https://github.com/BennoCrafter" target="_blank" rel="noopener">
        BennoCrafter
      </a>
    </p>
  );
}

function SaveStatus() {
  return (
    <SwitchCase>
      <Match when={status() === "saving"}>
        <span class="inline-flex items-center gap-1.5 text-muted">
          <span class="spinner size-3!" /> Saving…
        </span>
      </Match>
      <Match when={status() === "saved"}>
        <span class="inline-flex items-center gap-1 text-ok">
          <Icon name="check" class="size-3.5 [animation:check-pop_.4s_ease-out]" /> Saved
        </span>
      </Match>
      <Match when={typeof status() === "object" && status()}>{(e) => <span class="text-danger">{(e() as { error: string }).error}</span>}</Match>
    </SwitchCase>
  );
}

function CustomFilters() {
  const list = () => draft.custom_filters ?? [];
  const saveList = (apply: (l: Settings["custom_filters"]) => void) =>
    change(
      (s) => {
        apply(s.custom_filters);
      },
      part("custom_filters"),
    );
  const remove = async (i: number) => {
    const f = list()[i];
    if (await confirm({ title: `Remove “${f.name}”?`, body: "Its switch disappears from above the results.", action: "Remove", danger: true }))
      saveList((l) => l.splice(i, 1));
  };
  return (
    <Card
      id="custom-filters"
      title="Your own filters"
      description="Switches above the results that hide or keep releases by words in their name, like every WEBRip or CAM. Dots and dashes don't matter, so “web rip” also finds WEB.Rip."
    >
      <For each={list()}>
        {(f, i) => (
          <div class="grid gap-2 border-t border-line/70 py-3 first:border-t-0 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)_auto_auto] sm:items-center">
            <input
              class={inputClass}
              aria-label="Name"
              placeholder="Name"
              value={f.name}
              onChange={(e) => saveList((l) => (l[i()].name = e.currentTarget.value))}
            />
            <input
              class={inputClass}
              aria-label="Words"
              placeholder="webrip, web rip"
              value={f.words.join(", ")}
              onChange={(e) => saveList((l) => (l[i()].words = e.currentTarget.value.split(",").map((w) => w.trim()).filter(Boolean)))}
            />
            <Select
              options={[
                { value: "hide", label: "Hide these" },
                { value: "only", label: "Only these" },
              ]}
              value={f.hide ? "hide" : "only"}
              onChange={(v) => saveList((l) => (l[i()].hide = v === "hide"))}
            />
            <Button size="sm" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => remove(i())}>
              <Icon name="trash" class="size-3.5" />
            </Button>
          </div>
        )}
      </For>
      <div class="py-3">
        <Button size="sm" onClick={() => saveList((l) => l.push({ name: "No WEBRip", words: ["webrip", "web rip"], hide: true }))}>
          <Icon name="plus" class="size-3.5" /> Add filter
        </Button>
      </div>
    </Card>
  );
}

function Discord() {
  const [test, setTest] = createSignal<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    setTest({ ok: true, text: "Sending…" });
    try {
      await api.testWebhook(draft.discord_webhook);
      setTest({ ok: true, text: "Sent one message per event. Check your Discord channel." });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <Card id="discord" title="Discord" description="magpie sends messages to Discord through a webhook, or through a pigeon server, which gives it its own channel. To get a webhook, open the channel settings in Discord and go to Integrations → Webhooks → New webhook → Copy URL.">
      <Row label="Notification URL" hint="A Discord webhook, or pigeon's address like http://pigeon-notify:8080. Leave empty to turn messages off.">
        <input class={inputClass} placeholder="https://discord.com/api/webhooks/… or http://pigeon-notify:8080" aria-label="Notification URL" value={draft.discord_webhook} onChange={(e) => change((s) => (s.discord_webhook = e.currentTarget.value), part("discord_webhook"))} />
        <div class="mt-2 flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={send}>
            <Icon name="send" class="size-3.5" /> Send test messages
          </Button>
          <TestResult result={test()} />
        </div>
      </Row>
      <Row label="Link to this site" hint="The address you open magpie at, like http://myserver:8014. Messages then get buttons that open the download here or in Jellyfin.">
        <input class={inputClass} placeholder="http://myserver:8014" aria-label="Link to this site" value={draft.public_url} onChange={(e) => change((s) => (s.public_url = e.currentTarget.value), part("public_url"))} />
      </Row>
    </Card>
  );
}

function Login() {
  const saveLogin = async () => {
    const { username, password } = draft;
    if (!(await save({ username, password }))) return;
    // the new login applies at once, so sign this browser in with it before the next request
    if (username && password) await api.login(username, password).catch(() => {});
    setDraft((s) => {
      s.password = "";
    });
    toast(username ? `Login set for ${username}` : "Login turned off", "ok");
  };
  const signOut = async () => {
    await api.logout().catch(() => {});
    location.reload();
  };
  return (
    <Card id="login" title="Login" description="Protects magpie with a username and password. Leave the username empty to turn the login off. Nothing is saved until you press the button, so a half-typed name can't lock you out.">
      <Row label="Username">
        <input class={inputClass} autocomplete="username" aria-label="Username" value={draft.username} onInput={(e) => setDraft((s) => { s.username = e.currentTarget.value; })} />
      </Row>
      <Row label="New password" hint="Changing it signs out every other browser.">
        <input class={inputClass} type="password" autocomplete="new-password" placeholder="unchanged" aria-label="New password" value={draft.password} onInput={(e) => setDraft((s) => { s.password = e.currentTarget.value; })} />
      </Row>
      <div class="flex gap-2 pb-2">
        <Button variant="primary" onClick={saveLogin}>
          Save login
        </Button>
        <Show when={settings()?.auth}>
          <Button onClick={signOut}>Sign out</Button>
        </Show>
      </div>
    </Card>
  );
}

function Backup() {
  const exportJson = () => {
    const { use, plugins, filters, sources } = snapshot(draft);
    const strip = (o: object) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== "secrets_set"));
    const body = { use, filters, plugins: Object.fromEntries(Object.entries(plugins).map(([r, c]) => [r, strip(c)])), sources: sources.map(strip) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
    a.download = "magpie-settings.json";
    a.click();
  };
  const importJson = async (file: File) => {
    try {
      const body = JSON.parse(await file.text());
      const saved = await save({ use: body.use, plugins: body.plugins, filters: body.filters, sources: body.sources });
      if (saved) {
        loadDraft(saved);
        toast("Settings imported", "ok");
      }
    } catch (e) {
      toast((e as Error).message, "error", { title: "Not a magpie settings file" });
    }
  };
  return (
    <Card id="backup" title="Backup" description="Save all settings as a JSON file, to keep or to move to another magpie. API keys and passwords are left out, and importing keeps the ones you already have.">
      <div class="flex flex-wrap gap-2 py-3">
        <Button onClick={exportJson}>Export JSON</Button>
        <label class="cursor-pointer">
          <input type="file" accept="application/json" class="sr-only" onChange={(e) => e.currentTarget.files?.[0] && importJson(e.currentTarget.files[0])} />
          <span class="inline-flex items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-[13px] hover:border-muted">Import JSON</span>
        </label>
      </div>
    </Card>
  );
}
