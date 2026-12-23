// Connections → Indexers: the sources searched together, added from a menu of types and Torznab presets (Prowlarr, Jackett...), each with its own options, Test and
// on/off; Prowlarr's own indexers can be switched off one by one, and each indexer has the title languages it's searched
// in. The whole list saves together, like a connection.
import { DropdownMenu } from "@kobalte/core/dropdown-menu";
import { createEffect, createSignal, createStore, For, onSettled, Show, snapshot } from "solid-js";
import { SourceItem } from "./SourceItem";
import { PRESETS, strip } from "./presets";
import { catalog, check, checks, markUnsaved, matches, query, same, save, setDraft, tracked, untouched } from "../../state";
import { Card } from "../../ui/Card";
import { UnsavedBar } from "../../ui/status";
import { buttonClass } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { confirm } from "../../../ui/confirm";
import { api } from "../../../../lib/api";
import type { Indexer, Source } from "../../../../lib/types";
import { settings } from "../../../../state/settings";

export function Indexers(props: { onGuide: () => void }) {
  const types = () => catalog().filter((p) => p.kind === "indexer");
  const saved = () => (settings()?.sources ?? []).map(strip);
  const [edit, setEdit] = createStore<{ list: Source[] }>({ list: [] });
  const [ready, setReady] = createSignal(false);
  const [open, setOpen] = createSignal<number | null>(); // undefined: the ones that don't work are open
  let trigger!: HTMLButtonElement;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [found, setFound] = createSignal<Indexer[]>([]);
  const reset = () => {
    setEdit(() => ({ list: structuredClone(saved()) }));
    setOpen(undefined);
  };
  const typeOf = (src: Source) => types().find((t) => t.name === src.type);
  const checkSource = (src: Source, byHand = false) => check(`source:${src.id}`, { source: strip(src) }, untouched(typeOf(src), src.options, src.secrets_set), byHand);
  const checkAll = () => (settings()?.sources ?? []).filter((s) => s.enabled).forEach((s) => checkSource(s));
  const loadIndexers = () => api.allIndexers().then(setFound, () => {});
  onSettled(() => {
    reset();
    setReady(true);
    loadIndexers();
    if (!query()) checkAll();
  });
  const dirty = () => ready() && !same(tracked(edit.list), saved());

  const commit = async () => {
    setBusy(true);
    const result = await save({ sources: snapshot(edit).list });
    setBusy(false);
    if (!result) return setError("Not saved, see above");
    setError("");
    setDraft((s) => {
      s.sources = result.sources;
    });
    setEdit(() => ({ list: result.sources.map(strip) }));
    loadIndexers();
    checkAll();
  };
  createEffect(dirty, (d) => markUnsaved("sources", d ? commit : null));

  // every indexer type (Prowlarr, your own...), with Torznab replaced by its presets
  const choices = () => [
    ...types()
      .filter((t) => !PRESETS.some((p) => p.type === t.name))
      .map((t) => ({ type: t.name, label: t.label, hint: t.description })),
    ...PRESETS.filter((p) => types().some((t) => t.name === p.type)),
  ];
  const add = (choice: (typeof PRESETS)[number]) => {
    const type = types().find((t) => t.name === choice.type)!;
    const options = { ...Object.fromEntries(type.options.map((o) => [o.key, o.default])), ...choice.options };
    setEdit((s) => {
      s.list.push({ id: "", type: type.name, name: choice.label, enabled: true, options, disabled: [] });
    });
    setOpen(edit.list.length - 1);
  };

  const isOpen = (src: Source, i: number) => (open() === undefined ? src.enabled && !!src.id && checks()[`source:${src.id}`]?.state === "bad" : open() === i);

  return (
    <Card
      id="indexers"
      icon="search"
      title="Indexers"
      description="Where magpie searches. It asks every source that's on at the same time and merges the results. A source can be Prowlarr with many indexers, or a single Torznab feed."
      footer={
        <Show when={dirty()}>
          <UnsavedBar onSave={commit} onDiscard={reset} saving={busy()} error={error()} />
        </Show>
      }
    >
      <ul class="space-y-2 pt-1 pb-2">
        <For each={edit.list}>
          {(src, i) => (
            <Show when={!query() || matches(`${src.name} ${src.type} indexer source`) || matches("indexers")}>
              <SourceItem
                source={src}
                type={typeOf(src)}
                check={src.enabled && src.id ? checks()[`source:${src.id}`] : undefined}
                onTestSaved={same(tracked(src), saved().find((s) => s.id === src.id)) ? () => checkSource(settings()!.sources.find((s) => s.id === src.id)!, true) : undefined}
                secretsSet={settings()?.sources.find((s) => s.id === src.id)?.secrets_set}
                indexers={found().filter((ix) => ix.source === src.id)}
                open={isOpen(src, i())}
                onToggleOpen={() => setOpen(isOpen(src, i()) ? null : i())}
                onChange={(apply) => {
                  if (isOpen(src, i())) setOpen(i()); // stays open once saving fixes it
                  setEdit((s) => apply(s.list[i()]));
                }}
                onRemove={async () => {
                  const ok = await confirm({
                    title: `Remove ${src.name}?`,
                    body: "magpie stops searching it once you save, and its settings are deleted.",
                    action: "Remove",
                    danger: true,
                  });
                  if (ok)
                    setEdit((s) => {
                      s.list.splice(i(), 1);
                    });
                }}
              />
            </Show>
          )}
        </For>
      </ul>
      <div class="pb-3">
        <DropdownMenu gutter={4} placement="bottom-start">
          <DropdownMenu.Trigger ref={trigger} class={buttonClass("default", "sm")}>
            <Icon name="plus" class="size-3.5" /> Add indexer
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              // the trigger toggles the menu itself; without this, the outside-press closes it and the click reopens it
              onPointerDownOutside={(e) => trigger.contains(e.target as Node) && e.preventDefault()}
              class="anim-pop z-50 min-w-[240px] rounded-xl border border-line bg-panel p-1 shadow-card outline-none"
            >
              <For each={choices()}>
                {(c) => (
                  <DropdownMenu.Item onSelect={() => add(c)} class="cursor-pointer rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-hover">
                    <div class="text-sm">{c.label}</div>
                    <div class="text-xs text-muted">{c.hint}</div>
                  </DropdownMenu.Item>
                )}
              </For>
              <DropdownMenu.Separator class="my-1 border-line" />
              <DropdownMenu.Item onSelect={props.onGuide} class="flex cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-hover">
                <Icon name="code" class="mt-0.5 size-4 shrink-0 text-muted" />
                <div>
                  <div class="text-sm">Not there? Add your own</div>
                  <div class="text-xs text-muted">An indexer is a small Python plugin</div>
                </div>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu>
      </div>
    </Card>
  );
}
