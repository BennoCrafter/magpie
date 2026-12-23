// Settings, as the dialog and as its own page (#settings/<section>): a sidebar of sections, with
// links to the groups of the open section, and a search over every setting that shows the matching rows in place.
// Fine-tuning groups (advanced) hide until "Show advanced settings" is on; the search still finds them.
// Everything magpie talks to sits in Connections with its status. Plugin cards land in a section by what the plugin
// declares, so a new plugin shows up without UI code here.
import { createSignal, For, onSettled, Show } from "solid-js";
import { About } from "./About";
import { SaveStatus } from "./SaveStatus";
import { GUIDE } from "./links";
import { refOf } from "./plugins/ref";
import { appearanceSection } from "./sections/appearance";
import { connectionsSection } from "./sections/connections";
import { type CardDef, type Group, plugin, type SectionDef } from "./sections/define";
import { librarySection } from "./sections/library";
import { notificationsSection } from "./sections/notifications";
import { searchSection } from "./sections/search";
import { systemSection } from "./sections/system";
import { catalog, draft, hasUnsaved, loadDraft, matches, query, saveAll, setQuery } from "./state";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { Switch } from "../ui/Switch";
import { appearance, setAppearance } from "../../lib/appearance";

// the sections before Connections existed, for old #settings/... links
const MOVED: Record<string, string> = { general: "library", downloads: "library", matching: "connections", searchlog: "appearance", login: "system", backup: "system" };

export function SettingsView(props: { section: string; onSection: (id: string) => void; page?: boolean; onOpenPage?: () => void; onSetup: () => void }) {
  let search!: HTMLInputElement;
  let scroller!: HTMLDivElement;
  const [flash, setFlash] = createSignal("");
  const go = (id: string) => {
    setQuery("");
    props.onSection(id);
    scroller?.scrollTo({ top: 0 });
  };

  const sections = [connectionsSection, searchSection, librarySection, notificationsSection(go), appearanceSection, systemSection(() => props.onSetup())];

  // plugins of a section nobody placed (a new kind) still show, at the end of their section
  const placed = (s: SectionDef) => new Set(s.groups.flatMap((g) => g.cards().map((c) => c.id)));
  const groupsOf = (s: SectionDef): Group[] => {
    // indexer types are offered by "Add indexer", clients and media servers by their choice, services that connect sit in Connections
    const rest = () =>
      catalog()
        .filter((p) => s.plugins?.includes(p.section) && !placed(s).has(refOf(p)) && !["client", "mediaserver", "indexer"].includes(p.kind) && !(p.connection && p.kind === "service"))
        .map(plugin);
    return [...s.groups, { id: "other", title: "More", cards: rest }];
  };
  const shownGroups = (s: SectionDef) => groupsOf(s).filter((g) => appearance.advanced || !g.advanced);
  const hiddenGroups = (s: SectionDef) => (appearance.advanced ? [] : groupsOf(s).filter((g) => g.advanced && g.cards().length));
  const current = () => sections.find((s) => s.id === (MOVED[props.section] ?? props.section)) ?? sections[0];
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
  const groupBlock = (g: Group, cards: () => CardDef[], heading = false) => (
    <Show when={cards().length}>
      <div id={`group-${g.id}`} class={`scroll-mt-3 space-y-3 rounded-xl transition-shadow duration-500 ${flash() === g.id ? "ring-2 ring-primary/60" : ""}`}>
        <Show when={heading}>
          <h3 class="flex items-center gap-2 px-1 text-[13px] font-semibold text-muted">
            {g.title}
            <Show when={g.advanced}>
              <span class="rounded-full bg-hover px-2 py-0.5 text-[11px] font-medium">Advanced</span>
            </Show>
          </h3>
        </Show>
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
          <For each={sections}>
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
              <div class="space-y-7">
                <div class="px-1">
                  <h2 class="text-xl font-bold tracking-tight">{current().label}</h2>
                  <p class="mt-0.5 text-[13px] text-muted">{current().about}</p>
                </div>
                <For each={shownGroups(current())}>{(g) => groupBlock(g, g.cards, shownGroups(current()).filter((x) => x.cards().length).length > 1)}</For>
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
