// A service magpie talks to (qBittorrent, TMDB...): folds under its status, keeps edits until Save and can test them first.
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, createStore, onSettled, Show, snapshot } from "solid-js";
import { OptionRows } from "./OptionRows";
import { refOf, type Values } from "./ref";
import { type Check, check, checks, markUnsaved, query, same, save, setDraft, tracked, untouched } from "../state";
import { Fold } from "../ui/Fold";
import { TestResult, UnsavedBar } from "../ui/status";
import { Button } from "../../ui/Button";
import type { IconName } from "../../ui/Icon";
import { api } from "../../../lib/api";
import type { PluginConfig, PluginInfo } from "../../../lib/types";
import { settings } from "../../../state/settings";

const ICONS: Record<string, IconName> = { client: "download", mediaserver: "play", indexer: "search", "service.tmdb": "target", "service.llm": "sparkle" };

/** A service as one line with its status, opening to its settings. above: rows before its options (which client to use). */
export function ConnectionCard(props: { plugin: PluginInfo; above?: JSX.Element; startOpen?: boolean }) {
  const ref = () => refOf(props.plugin);
  const secretsSet = () => settings()?.plugins[ref()]?.secrets_set;
  const saved = () => {
    const { secrets_set, ...rest } = settings()?.plugins[ref()] ?? { enabled: true };
    return rest as Values;
  };
  const [edit, setEdit] = createStore<Values>({});
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [test, setTest] = createSignal<{ ok: boolean; text: string } | null>(null);
  const [ready, setReady] = createSignal(false);
  const [picked, setPicked] = createSignal<boolean | null>(props.startOpen ? true : null); // null: open only when broken
  // the demo client talks to nobody, so there is nothing to ask
  const status = (): Check | undefined => (props.plugin.connection ? checks()[ref()] : { state: "ok", text: "", label: "Ready" });
  const open = () => picked() ?? status()?.state === "bad";
  const checkSaved = (byHand = false) => check(ref(), { plugin: ref(), values: {} }, untouched(props.plugin, saved(), secretsSet()), byHand);
  const reset = () => setEdit(() => structuredClone(saved()));
  onSettled(() => {
    reset();
    setReady(true);
    if (props.plugin.connection && (!query() || !status())) checkSaved();
  });
  const dirty = () => ready() && !same(tracked(edit), saved());

  const commit = async () => {
    setBusy(true);
    const result = await save({ plugins: { [ref()]: snapshot(edit) as PluginConfig } });
    setBusy(false);
    if (!result) return setError("Not saved, see above");
    setError("");
    setTest(null);
    setDraft((s) => {
      s.plugins[ref()] = result.plugins[ref()];
    });
    setEdit(() => structuredClone((({ secrets_set, ...rest }) => rest)(result.plugins[ref()])));
    if (props.plugin.connection) checkSaved();
  };
  createEffect(dirty, (d) => markUnsaved(ref(), d ? commit : null));

  const runTest = async () => {
    setPicked(true);
    setTest({ ok: true, text: "Asking…" });
    if (!dirty()) {
      await checkSaved(true); // the saved values: the badge shows the answer too
      return setTest(null);
    }
    try {
      setTest({ ok: true, text: (await api.test({ plugin: ref(), values: snapshot(edit) })).text });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    }
  };
  const answer = () => test() ?? (status()?.text ? { ok: status()?.state === "ok", text: status()?.text as string } : null);

  return (
    <Fold
      id={ref()}
      icon={ICONS[ref()] ?? ICONS[props.plugin.kind] ?? "plug"}
      title={props.plugin.label}
      description={props.plugin.description}
      check={status()}
      open={open()}
      onToggle={() => setPicked(!open())}
      footer={
        <Show when={dirty()}>
          <UnsavedBar onSave={commit} onDiscard={reset} saving={busy()} error={error()} />
        </Show>
      }
    >
      <Show when={props.plugin.connection}>
        <div class="flex flex-wrap items-center gap-3 py-3">
          <Button size="sm" onClick={runTest}>
            Test
          </Button>
          <TestResult result={answer()} />
        </div>
      </Show>
      {props.above}
      <OptionRows
        options={props.plugin.options}
        values={edit}
        live
        secretsSet={secretsSet()}
        onChange={(key, value) => {
          setPicked(true); // stays open once saving fixes it
          setEdit((s) => {
            s[key] = value;
          });
        }}
        target={() => ({ plugin: ref(), values: snapshot(edit) })}
      />
    </Fold>
  );
}
