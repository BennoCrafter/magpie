// Library → How long to seed: a ratio and days per indexer, and for all others; or as the download client is set.
import { createSignal, For, onSettled, Show } from "solid-js";
import { part } from "../../sections/define";
import { change, draft } from "../../state";
import { Card } from "../../ui/Card";
import { Button } from "../../../ui/Button";
import { inputClass } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { Modal } from "../../../ui/Modal";
import { Select } from "../../../ui/Select";
import { api } from "../../../../lib/api";
import type { ClientSeeding, SeedLimits, SeedRule } from "../../../../lib/types";

const UNTIL = [
  { value: "either", label: "Until one is reached" },
  { value: "both", label: "Until both are reached" },
  { value: "forever", label: "Forever" },
];

const START: SeedLimits = { until: "either", ratio: 1, days: 7 };

const limited = (l: SeedLimits) => l.until === "either" || l.until === "both";

/** The limits after another choice of "until": numbers to start from when there are none yet. */
const withUntil = (l: SeedLimits, until: string): SeedLimits => {
  const next = { ...l, until: until as SeedLimits["until"] };
  return limited(next) && l.ratio === null && l.days === null ? { ...next, ratio: START.ratio, days: START.days } : next;
};

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "stops at ratio 1 or after 7 days" */
function describe(c: ClientSeeding) {
  const limits = [
    c.ratio !== null && `at ratio ${c.ratio}`,
    c.days !== null && `after ${days(c.days)}`,
    c.idle_days !== null && `after ${days(c.idle_days)} without uploading`,
  ].filter(Boolean);
  if (!limits.length) return "seeds forever";
  return `${c.removes ? "removes the torrent" : "stops"} ${limits.join(c.until === "both" ? " and " : " or ")}`;
}

export function SeedRules() {
  const rules = () => draft.seed_rules ?? [];
  const others = (): SeedLimits => draft.seed_default ?? { until: "client", ratio: null, days: null };
  const client = () => draft.labels?.client ?? "the download client";
  const saveRules = (apply: (l: SeedRule[]) => unknown) =>
    change((s) => {
      apply(s.seed_rules);
    }, part("seed_rules"));
  // null: it has no limits to tell; undefined: not asked yet or can't be reached
  const [own, setOwn] = createSignal<ClientSeeding | null | undefined>(undefined);
  const [indexers, setIndexers] = createSignal<string[]>([]);
  onSettled(() => {
    api.clientSeeding().then((c) => setOwn(() => c), () => {});
    api.allIndexers().then((l) => setIndexers([...new Set(l.filter((ix) => !ix.error).map((ix) => ix.name))]), () => {});
  });
  const free = () => indexers().filter((name) => !rules().some((r) => r.indexer.toLowerCase() === name.toLowerCase()));
  const [adding, setAdding] = createSignal(false);
  const row = "grid items-center gap-2 border-t border-line/70 py-3 first:border-t-0 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.8fr)_2.25rem]";
  return (
    <Card
      id="seed-rules"
      icon="refresh"
      title="How long to seed"
      description="A ratio and a number of days for each indexer. Some trackers want you to keep seeding, so look up their rules. A change counts for new downloads; torrents already in the client keep their limits."
    >
      <For each={rules()}>
        {(r, i) => (
          <div class={row}>
            <span class="truncate text-sm font-medium" title={r.indexer}>
              {r.indexer}
            </span>
            <Limits about={r.indexer} value={r} onChange={(l) => saveRules((all) => Object.assign(all[i()], l))} />
            <Button size="sm" variant="ghost" aria-label={`Remove the rule for ${r.indexer}`} onClick={() => saveRules((l) => l.splice(i(), 1))}>
              <Icon name="trash" class="size-3.5" />
            </Button>
          </div>
        )}
      </For>
      <div class={row}>
        <span class="text-sm font-medium">{rules().length ? "All others" : "All indexers"}</span>
        <Limits
          about="all others"
          client={client()}
          value={others()}
          onChange={(l) =>
            change((s) => {
              Object.assign(s.seed_default, l); // in place: a new object would redraw the field being typed in
            }, part("seed_default"))
          }
        />
      </div>
      <Show when={own()}>
        {(c) => (
          <p class="border-t border-line/70 py-2 text-xs text-muted">
            {client()} itself {describe(c())}.{others().until === "client" ? "" : " That only counts for torrents you add there yourself."}
          </p>
        )}
      </Show>
      <Show when={own()?.both === false && [others(), ...rules()].some((l) => l.until === "both")}>
        <p class="pb-2 text-xs text-danger">This version of {client()} can't wait for both and stops at the first limit. Update it to use “Until both are reached”.</p>
      </Show>
      <div class="pb-3">
        <Button size="sm" onClick={() => setAdding(true)}>
          <Icon name="plus" class="size-3.5" /> Add rule
        </Button>
      </div>
      <Show when={adding()}>
        <NewRule
          indexers={free()}
          taken={rules().map((r) => r.indexer.toLowerCase())}
          onClose={() => setAdding(false)}
          onSave={(rule) => {
            saveRules((l) => l.push(rule));
            setAdding(false);
          }}
        />
      </Show>
    </Card>
  );
}

/** How long, and the ratio and days when they count. client: its name, to offer following its own limits. */
function Limits(props: { about: string; client?: string; value: SeedLimits; onChange: (l: SeedLimits) => void }) {
  const plain = (): SeedLimits => ({ until: props.value.until, ratio: props.value.ratio, days: props.value.days });
  const options = () => (props.client ? [{ value: "client", label: `As set in ${props.client}` }, ...UNTIL] : UNTIL);
  const number = (key: "ratio" | "days", label: string, step: string) => (
    <label class="flex items-center gap-1.5 text-xs text-muted">
      {label}
      <input
        class={`${inputClass} min-w-0`}
        type="number"
        min="0"
        step={step}
        placeholder="any"
        aria-label={`${label} for ${props.about}`}
        value={props.value[key] ?? ""}
        onChange={(e) => props.onChange({ ...plain(), [key]: e.currentTarget.value === "" ? null : Number(e.currentTarget.value) })}
      />
    </label>
  );
  return (
    <div class="grid gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <Select options={options()} value={props.value.until} onChange={(v) => v !== props.value.until && props.onChange(withUntil(plain(), v))} />
      <Show when={limited(props.value)}>
        {number("ratio", "Ratio", "any")}
        {number("days", "Days", "any")}
      </Show>
    </div>
  );
}

function NewRule(props: { indexers: string[]; taken: string[]; onClose: () => void; onSave: (rule: SeedRule) => void }) {
  const [indexer, setIndexer] = createSignal("");
  const [limits, setLimits] = createSignal<SeedLimits>(START);
  const bad = (n: number | null) => n !== null && !(n > 0 && n < 10_000);
  const problem = () => {
    const l = limits();
    if (!indexer().trim()) return "Choose an indexer.";
    if (props.taken.includes(indexer().trim().toLowerCase())) return "This indexer has a rule already.";
    if (!limited(l)) return "";
    if (l.ratio === null && l.days === null) return "Set a ratio or days, or choose Forever.";
    return bad(l.ratio) || bad(l.days) ? "Ratio and days must be above 0." : "";
  };
  return (
    <Modal open onOpenChange={(open) => !open && props.onClose()} title="New seed rule">
      <form
        class="space-y-4 px-5 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem()) props.onSave({ ...limits(), indexer: indexer().trim() });
        }}
      >
        <div>
          <div class="mb-1.5 text-sm font-medium">Downloads from</div>
          <input class={inputClass} aria-label="Indexer" list="seed-indexers" placeholder="Indexer" value={indexer()} onInput={(e) => setIndexer(e.currentTarget.value)} autofocus />
          <datalist id="seed-indexers">
            <For each={props.indexers}>{(name) => <option value={name} />}</For>
          </datalist>
          <p class="mt-1 text-xs text-muted">The full name, as the search results show it.</p>
        </div>
        <div>
          <div class="mb-1.5 text-sm font-medium">Seed</div>
          <Limits about="the new rule" value={limits()} onChange={(l) => setLimits(() => l)} />
          <Show when={limited(limits())}>
            <p class="mt-1 text-xs text-muted">Leave one empty if it shouldn't count.</p>
          </Show>
        </div>
        <div class="flex items-center justify-end gap-3 border-t border-line pt-4">
          <Show when={problem() && indexer()}>
            <span class="mr-auto text-xs text-danger">{problem()}</span>
          </Show>
          <Button variant="ghost" onClick={props.onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!!problem()}>
            Add rule
          </Button>
        </div>
      </form>
    </Modal>
  );
}
