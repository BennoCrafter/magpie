// What the setup wizard does: fills each page from the settings, checks it, saves it and goes on.
import { createEffect, createSignal, createStore, onCleanup, onSettled, snapshot, untrack } from "solid-js";
import { type Reaction, REACTIONS } from "../magpie/Magpie";
import { PRESETS, strip } from "../settings/cards/indexers/presets";
import { refOf } from "../settings/plugins/ref";
import { catalog, loadDraft, save, status, untouched } from "../settings/state";
import { PAGES, type StepId, STEPS } from "./steps";
import { api } from "../../lib/api";
import { confetti } from "../../lib/fx";
import type { Draft, FolderStatus, PluginConfig, PluginInfo, Settings, Source } from "../../lib/types";
import { settings } from "../../state/settings";

type Values = Record<string, unknown>;

type Results = Partial<Record<StepId, "ok" | "bad">>;
const RESULTS = "magpie.setup";

type Outcome = { ok: boolean; text: string };

export const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** The wizard's state and what its buttons do. stepId: the step in the address. */
export function createWizard(stepId: () => string | undefined) {
  const step = () => STEPS.find((s) => s.id === stepId()) ?? STEPS[0];
  const index = () => STEPS.indexOf(step());
  const goTo = (i: number) => {
    location.hash = `setup/${STEPS[i].id}`;
  };

  const [values, setValues] = createStore<{ now: Values }>({ now: {} }); // the fields of this step
  const [choice, setChoice] = createSignal(""); // the indexer or client picked
  const [busy, setBusy] = createSignal(false);
  const [outcome, setOutcome] = createSignal<Outcome | null>(null);
  const [results, setResults] = createSignal<Results>(JSON.parse(sessionStorage.getItem(RESULTS) ?? "{}")); // kept over a reload
  const [reaction, setReaction] = createSignal<Reaction | null>(null);
  const [folders, setFolders] = createSignal<FolderStatus | null>(null);
  let next: ReturnType<typeof setTimeout>;
  onCleanup(() => clearTimeout(next));
  onSettled(() => loadDraft()); // loads the catalog of plugins

  // ---- what a step edits
  const plugins = (kind: string) => catalog().filter((p) => p.kind === kind);
  const sourceChoices = () => [
    ...plugins("indexer").filter((p) => !PRESETS.some((x) => x.type === p.name)).map((p) => ({ type: p.name, label: p.label, options: {} as Values })),
    ...PRESETS.map((p) => ({ type: p.type, label: p.label, options: (p.options ?? {}) as Values })),
  ];
  const isChoice = (s: Source, c: { type: string; label: string }) => s.type === c.type && (!PRESETS.some((p) => p.type === c.type) || s.name === c.label);
  const savedSource = (label = choice()) => {
    const c = sourceChoices().find((x) => x.label === label);
    return c && settings()?.sources.find((s) => isChoice(s, c));
  };
  const plugin = (): PluginInfo | undefined => {
    const s = settings();
    switch (step().id) {
      case "indexers":
        return plugins("indexer").find((p) => p.name === sourceChoices().find((c) => c.label === choice())?.type);
      case "client":
        return plugins("client").find((p) => p.name === choice());
      case "mediaserver":
        return plugins("mediaserver").find((p) => p.name === s?.use.mediaserver);
      case "tmdb":
      case "folders":
        return plugins("service").find((p) => p.name === (step().id === "tmdb" ? "tmdb" : "library"));
    }
  };
  const secretsSet = () => {
    const p = plugin();
    return step().id === "indexers" ? savedSource()?.secrets_set : p && settings()?.plugins[refOf(p)]?.secrets_set;
  };
  const load = () => {
    const p = plugin();
    let now: Values = {};
    if (step().id === "login") now = { username: settings()?.username ?? "", password: "" };
    else if (step().id === "indexers" && p)
      now = { ...Object.fromEntries(p.options.map((o) => [o.key, o.default])), ...(savedSource()?.options ?? sourceChoices().find((c) => c.label === choice())?.options) };
    else if (p) {
      const { secrets_set, ...rest } = settings()?.plugins[refOf(p)] ?? { enabled: true };
      now = rest;
    }
    setValues(() => ({ now: structuredClone(snapshot(now)) }));
    setOutcome(null);
  };
  const choose = (c: string) => {
    setChoice(c);
    queueMicrotask(load);
  };
  const set = (key: string, v: unknown) => {
    setValues((s) => {
      s.now[key] = v;
    });
    setOutcome(null);
  };

  createEffect(
    () => [step().id, catalog().length > 0] as const,
    ([id, ready]) => {
      clearTimeout(next);
      setBusy(false);
      if (id === "done") {
        // here and not on the button: closing the tab now is fine too
        if (!untrack(settings)?.setup_done) save({ setup_done: true });
        cheer();
        confetti(window.innerWidth / 2, 200);
      }
      if (!ready) return;
      const first = untrack(settings)?.sources[0];
      choose(
        id === "client"
          ? (untrack(settings)?.use.client ?? "")
          : id === "indexers"
            ? (untrack(sourceChoices).find((c) => first && isChoice(first, c))?.label ?? (first?.type === "torznab" ? "Other Torznab feed" : "Prowlarr"))
            : "",
      );
    },
  );

  // the folders are looked at while you type
  createEffect(
    () => (step().id === "folders" && values.now.downloads !== undefined ? ([String(values.now.downloads), String(values.now.library)] as const) : null),
    (paths) => {
      setFolders(null);
      if (!paths) return;
      const timer = setTimeout(() => api.folders(...paths).then(setFolders, () => {}), 250);
      return () => clearTimeout(timer);
    },
  );

  // ---- checking and saving a step
  const draftSource = (): Source => {
    const c = sourceChoices().find((x) => x.label === choice())!;
    const base = savedSource();
    return { ...(base ? strip(snapshot(base)) : { id: "", type: c.type, name: c.label, disabled: [] }), enabled: true, options: snapshot(values.now) };
  };
  const verify = async (): Promise<Outcome> => {
    const p = plugin();
    try {
      if (step().id === "login") return values.now.username && (values.now.password || settings()?.auth) ? { ok: true, text: "Guarded" } : { ok: false, text: "Enter a username and a password, or skip this step." };
      if (step().id === "folders") {
        const f = await api.folders(String(values.now.downloads), String(values.now.library));
        const bad = (["downloads", "library"] as const).find((k) => !f[k].found || !f[k].writable);
        if (bad) return { ok: false, text: `The ${bad} folder ${f[bad].found ? "isn't writable for me" : "doesn't exist"}.` };
        return f.same_disk ? { ok: true, text: "Both found, on the same disk" } : { ok: false, text: "The folders are on different disks, and hardlinks can't cross them." };
      }
      if (!p) return { ok: false, text: "Still loading, try again." };
      if (step().id === "indexers") return { ok: true, text: (await api.test({ source: draftSource() })).text };
      if (!p.connection) return { ok: true, text: "Ready" };
      return { ok: true, text: (await api.test({ plugin: refOf(p), values: snapshot(values.now) })).text };
    } catch (e) {
      return { ok: false, text: (e as Error).message };
    }
  };
  const store = async (): Promise<boolean> => {
    const p = plugin();
    const s = settings() as Settings;
    const now = snapshot(values.now);
    if (step().id === "login") {
      const { username, password } = now as { username: string; password: string };
      if (!(await save({ username, password }))) return false;
      // the login applies at once, so sign this browser in before its next request
      if (password) await api.login(username, password).catch(() => {});
      return true;
    }
    if (step().id === "indexers") {
      const mine = draftSource();
      // the Prowlarr every install starts with goes when you use something else and never set it up
      const others = s.sources.filter((x) => x.id !== mine.id && !untouched(plugins("indexer").find((t) => t.name === x.type), x.options, x.secrets_set));
      return !!(await save({ sources: [mine, ...others.map((x) => strip(snapshot(x)))] }));
    }
    if (!p) return false;
    const body: Partial<Settings> = { plugins: { [refOf(p)]: now as PluginConfig } };
    return !!(await save(step().id === "client" ? { ...body, use: { ...s.use, client: p.name } } : body));
  };

  const cheer = () => {
    setReaction(null);
    requestAnimationFrame(() => setReaction(pick(REACTIONS)));
  };
  const anyway = () => outcome()?.ok === false && step().id !== "login"; // the check failed; go on all the same
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (busy() || outcome()?.ok) return;
    const id = step().id;
    if (id === "welcome") {
      sessionStorage.removeItem(RESULTS);
      setResults({});
      return goTo(1);
    }
    if (id === "done") return void (location.hash = "");
    const force = anyway();
    setBusy(true);
    const answer: Outcome = force ? { ok: false, text: outcome()?.text ?? "" } : await verify();
    if (step().id !== id) return; // went elsewhere meanwhile
    if (answer.ok || force) {
      const saved = await store();
      if (step().id !== id) return;
      // the server refuses folders it can't use, so those stay as they were
      if (!saved && !(force && id === "folders")) {
        const s = status();
        setBusy(false);
        return void setOutcome({ ok: false, text: s && typeof s === "object" ? s.error : "Couldn't save" });
      }
      sessionStorage.setItem(RESULTS, JSON.stringify(setResults((r) => ({ ...r, [id]: answer.ok ? "ok" : "bad" }))));
    }
    setBusy(false);
    if (force) return goTo(index() + 1);
    setOutcome(answer);
    if (answer.ok) {
      cheer();
      next = setTimeout(() => goTo(index() + 1), 1100); // long enough to read the answer
    }
  };
  const skipAll = async () => {
    if (settings()?.setup_done || (await save({ setup_done: true }))) location.hash = "";
  };

  const fields = () => plugin()?.options.filter((o) => !o.more) ?? [];
  const cards = () =>
    step().id === "indexers"
      ? sourceChoices().map((c) => ({ value: c.label, label: c.label }))
      : step().id === "client"
        ? plugins("client").map((p) => ({ value: p.name, label: p.name === "demo" ? "Demo, just trying" : p.label }))
        : [];
  const isPage = () => PAGES.includes(step());
  const target = (): Draft => (step().id === "indexers" ? { source: draftSource() } : { plugin: refOf(plugin() as PluginInfo), values: snapshot(values.now) });
  const stored = (key: string) => !!secretsSet()?.includes(key);

  return { step, index, goTo, values, set, choice, choose, cards, fields, folders, stored, target, busy, outcome, results, reaction, cheer, anyway, submit, skipAll, isPage };
}

export type Wizard = ReturnType<typeof createWizard>;
