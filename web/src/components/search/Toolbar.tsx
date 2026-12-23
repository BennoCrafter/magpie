// Filters, per-indexer status and sort order above the results.
import { createSignal, For, Show } from "solid-js";
import { options, SORTS } from "../../lib/filters";
import {
  filterDefs,
  filters,
  indexers,
  onlyFrom,
  otherCount,
  setOnlyFrom,
  toggleIndexer,
  reloadIndexers,
  results,
  setFilters,
  setShowOther,
  setSort,
  showOther,
  sort,
  status,
  wantLabel,
} from "../../state/search";
import { Icon } from "../ui/Icon";
import { MultiSegmented, Segmented } from "../ui/Segmented";
import { toast } from "../ui/toast";

export function Toolbar() {
  const [reloading, setReloading] = createSignal(false);
  const reload = async () => {
    setReloading(true);
    const before = indexers().length;
    try {
      await reloadIndexers();
      const added = indexers().length - before;
      toast(added > 0 ? `${added} new indexer${added === 1 ? "" : "s"}: search again to use them` : `${indexers().length} indexers, nothing new`, "ok");
    } catch (e) {
      toast((e as Error).message, "error", { title: "Couldn't reach the indexer backend" });
    }
    setReloading(false);
  };

  return (
    <div class="mt-3">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <For each={filterDefs()}>
          {(f) => (
            <Show
              when={!f.words}
              fallback={
                <button
                  type="button"
                  aria-pressed={filters[f.key]?.length ? "true" : "false"}
                  title={`${f.hide ? "Hides" : "Shows only"} releases named with ${f.words?.join(", ")}`}
                  onClick={() => setFilters((s) => { s[f.key] = s[f.key]?.length ? [] : ["on"]; })}
                  class="cursor-pointer rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-fg aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:font-semibold aria-pressed:text-primary"
                >
                  {f.label}
                </button>
              }
            >
              <div class="flex min-w-0 items-center gap-2">
                <span class="text-xs text-muted">{f.label}</span>
                <MultiSegmented
                  label={f.label}
                  options={options(f, results(), filters[f.key] ?? [])}
                  values={filters[f.key] ?? []}
                  onChange={(v) => setFilters((s) => { s[f.key] = v; })}
                />
              </div>
            </Show>
          )}
        </For>
      </div>
      <div class="mt-2.5 flex min-h-[30px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted">
          <For each={indexers()}>
            {(ix) => {
              const s = () => status[ix.id];
              return (
                <button
                  type="button"
                  aria-pressed={onlyFrom().has(ix.id) ? "true" : "false"}
                  title={onlyFrom().has(ix.id) ? "Showing its results: click to show all again" : "Show only its results (pick several with more clicks)"}
                  onClick={() => toggleIndexer(ix.id)}
                  class="-mx-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-hover hover:text-fg aria-pressed:bg-primary-soft aria-pressed:text-primary"
                >
                  {ix.name}
                  <Show
                    when={!s()?.error}
                    fallback={<span class="text-danger" title={s()?.error ?? undefined}>failed</span>}
                  >
                    <Show when={s()?.pending && !s()?.count} fallback={<b class="font-semibold text-fg tabular-nums">{s()?.count ?? 0}</b>}>
                      <span class="spinner size-2.5! border-[1.5px]" aria-label="searching" />
                    </Show>
                  </Show>
                </button>
              );
            }}
          </For>
          <Show when={onlyFrom().size}>
            <button type="button" class="cursor-pointer text-primary underline underline-offset-2" onClick={() => setOnlyFrom(new Set<string>())}>
              all indexers
            </button>
          </Show>
          <button
            type="button"
            class="inline-flex cursor-pointer items-center hover:text-fg disabled:cursor-default"
            onClick={reload}
            disabled={reloading()}
            title="Reload indexers"
            aria-label="Reload indexers"
          >
            <Icon name="refresh" class={`size-3.5 ${reloading() ? "animate-spin" : ""}`} />
          </button>
          <Show when={otherCount()}>
            <span>
              {otherCount()} not {wantLabel()} ·{" "}
              <button
                type="button"
                class="cursor-pointer text-primary underline underline-offset-2"
                onClick={() => setShowOther(!showOther())}
              >
                {showOther() ? "hide them" : "show them"}
              </button>
            </span>
          </Show>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-muted">Sort</span>
          <Segmented
            label="Sort"
            options={SORTS.map((s) => [s.key, s.label])}
            value={sort()}
            onChange={setSort}
          />
        </div>
      </div>
    </div>
  );
}
