// Filters, per-indexer status and sort order above the results.
import { For, Show } from "solid-js";
import { FILTERS, SORTS } from "../lib/filters";
import {
  filters,
  indexers,
  otherCount,
  results,
  setFilters,
  setShowOther,
  showOther,
  status,
  wantLabel,
} from "../state/search";
import { Segmented } from "./ui/Segmented";

export function Toolbar() {
  return (
    <div class="mt-3">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <For each={FILTERS}>
          {(f) => (
            <div class="flex min-w-0 items-center gap-2">
              <span class="text-xs text-muted">{f.label}</span>
              <Segmented
                label={f.label}
                options={f.options(results(), filters[f.key] ?? "")}
                value={filters[f.key] ?? ""}
                onChange={(v) => setFilters(f.key, v)}
              />
            </div>
          )}
        </For>
      </div>
      <div class="mt-2.5 flex min-h-[30px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted">
          <For each={indexers()}>
            {(ix) => {
              const s = () => status[ix.id];
              return (
                <span class="inline-flex items-center gap-1.5">
                  {ix.name}
                  <Show
                    when={!s()?.error}
                    fallback={<span class="text-danger" title={s()?.error}>failed</span>}
                  >
                    <Show when={s()?.pending && !s()?.count} fallback={<b class="font-semibold text-fg tabular-nums">{s()?.count ?? 0}</b>}>
                      <span class="spinner size-2.5! border-[1.5px]" aria-label="searching" />
                    </Show>
                  </Show>
                </span>
              );
            }}
          </For>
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
            value={filters.sort}
            onChange={(v) => setFilters("sort", v)}
          />
        </div>
      </div>
    </div>
  );
}
