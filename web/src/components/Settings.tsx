// Settings: server-side ones save themselves a moment after each change (login only with its button, so a
// half-typed username can't lock you out). Appearance and the search log are per browser and apply right away.
import { Tabs } from "@kobalte/core/tabs";
import { createEffect, createSignal, For, type JSX, Show } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import { api, type Event, type LinkPolicy, type Settings as ServerSettings } from "../lib/api";
import { FILTERS } from "../lib/filters";
import { LANGS } from "../lib/release";
import { applyDefaultFilters } from "../state/search";
import { setSettings, settings } from "../state/settings";
import { appearance, setAppearance } from "../lib/appearance";
import { AppearancePanel } from "./AppearancePanel";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { Icon } from "./ui/Icon";
import { Modal } from "./ui/Modal";
import { Select } from "./ui/Select";
import { Switch } from "./ui/Switch";
import { toast } from "./ui/toast";

const POLICIES: { value: LinkPolicy; label: string }[] = [
  { value: "confident", label: "Add if the match is confident, else wait for review" },
  { value: "always", label: "Always add the best guess" },
  { value: "never", label: "Always wait until I approve" },
];

const EVENTS: { key: Event; label: string }[] = [
  { key: "review", label: "A download needs review" },
  { key: "stalled", label: "A download stalls" },
  { key: "failed", label: "Something fails" },
  { key: "added", label: "Something lands in Jellyfin" },
];

const resolutionFilter = FILTERS.find((f) => f.setting === "resolution");
const RESOLUTIONS = (resolutionFilter?.options([], "") ?? []).map(([value, label]) => ({ value, label }));
const LANGUAGES = [{ value: "", label: "Any" }, ...Object.keys(LANGS).map((l) => ({ value: l, label: l }))];

const TABS = [
  { value: "library", label: "Library" },
  { value: "notifications", label: "Notifications" },
  { value: "search", label: "Search" },
  { value: "login", label: "Login" },
  { value: "appearance", label: "Appearance" },
];

export function SettingsDialog(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [draft, setDraft] = createStore<ServerSettings>({} as ServerSettings);
  const [tab, setTab] = createSignal("library");
  const [status, setStatus] = createSignal<"saved" | "saving" | { error: string } | null>(null);
  let timer: ReturnType<typeof setTimeout>;
  const [testResult, setTestResult] = createSignal<{ ok: boolean; text: string } | null>(null);

  // start from the saved settings every time the dialog opens
  createEffect(() => {
    const s = settings();
    if (props.open && s) {
      setDraft({ ...structuredClone(unwrap(s)), password: "", public_url: s.public_url || location.origin });
      setStatus(null);
      setTestResult(null);
    }
  });

  const save = async (body: Partial<ServerSettings>) => {
    setStatus("saving");
    try {
      setSettings(await api.saveSettings(body));
      applyDefaultFilters();
      setStatus("saved");
      return true;
    } catch (e) {
      setStatus({ error: (e as Error).message });
      return false;
    }
  };

  /** Apply a change to the draft and save everything but the login shortly after. */
  const change = (apply: () => void) => {
    apply();
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { username, password, ...rest } = unwrap(draft);
      save(rest);
    }, 600);
  };

  const saveLogin = async () => {
    const { username, password } = draft;
    if (!(await save({ username, password }))) return;
    // the new login applies at once, so sign this browser in with it before the next request
    if (username && password) await api.login(username, password).catch(() => {});
    setDraft("password", "");
    toast(username ? `Login set for ${username}` : "Login turned off", "ok");
  };

  const signOut = async () => {
    await api.logout().catch(() => {});
    location.reload();
  };

  const testWebhook = async () => {
    setTestResult({ ok: true, text: "Sending…" });
    try {
      await api.testWebhook(draft.discord_webhook);
      setTestResult({ ok: true, text: "Sent. Check your Discord channel." });
    } catch (e) {
      setTestResult({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <Modal open={props.open} onOpenChange={props.onOpenChange} title="Settings" class="w-[min(760px,100%)]!">
      <Tabs value={tab()} onChange={setTab} orientation="vertical" class="flex min-h-0 flex-1 max-sm:flex-col">
        <Tabs.List class="relative flex shrink-0 gap-0.5 px-3 sm:w-44 sm:flex-col max-sm:overflow-x-auto max-sm:border-b max-sm:border-line">
          <For each={TABS}>
            {(t) => (
              <Tabs.Trigger
                value={t.value}
                class="cursor-pointer rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap text-muted hover:text-fg data-[selected]:bg-hover data-[selected]:font-semibold data-[selected]:text-fg"
              >
                {t.label}
              </Tabs.Trigger>
            )}
          </For>
        </Tabs.List>
        {/* fixed height, so switching tabs never resizes the dialog */}
        <div class="h-[min(560px,calc(100dvh-12rem))] min-w-0 flex-1 overflow-y-auto px-5 pt-1 pb-5">
          <Show when={draft.notify}>
            <Tabs.Content value="library" class="space-y-4">
              <Section title="When a download finishes">
                <Select options={POLICIES} value={draft.link_policy} onChange={(v) => change(() => setDraft("link_policy", v as LinkPolicy))} />
              </Section>
              <Section title="Stalled downloads">
                <Field
                  label="Stalled after (hours without progress)"
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={draft.stalled_hours}
                  onInput={(e) => change(() => setDraft("stalled_hours", Number(e.currentTarget.value)))}
                />
              </Section>
            </Tabs.Content>
            <Tabs.Content value="notifications" class="space-y-4">
              <Section title="Discord">
                <Field
                  label="Webhook URL"
                  placeholder="https://discord.com/api/webhooks/…"
                  value={draft.discord_webhook}
                  onInput={(e) => change(() => setDraft("discord_webhook", e.currentTarget.value))}
                />
                <div class="mt-2 flex items-center gap-3 text-xs">
                  <Button size="sm" onClick={testWebhook}>
                    <Icon name="send" class="size-3.5" />
                    Send test message
                  </Button>
                  <Show when={testResult()}>
                    {(r) => <span class={r().ok ? "text-ok" : "text-danger"}>{r().text}</span>}
                  </Show>
                </div>
              </Section>
              <Section title="Tell me when">
                <For each={EVENTS}>
                  {(e) => (
                    <Switch checked={draft.notify[e.key]} onChange={(v) => change(() => setDraft("notify", e.key, v))}>
                      {e.label}
                    </Switch>
                  )}
                </For>
              </Section>
              <Field
                label="Link to this site in notifications"
                placeholder="http://myserver:8014"
                value={draft.public_url}
                onInput={(e) => change(() => setDraft("public_url", e.currentTarget.value))}
              />
            </Tabs.Content>
            <Tabs.Content value="search" class="space-y-4">
              <Section title="Default filters" hint="Selected when the page opens; you can still change them per search.">
                <div class="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Resolution"
                    options={RESOLUTIONS}
                    value={draft.filters.resolution}
                    onChange={(v) => change(() => setDraft("filters", "resolution", v))}
                  />
                  <Select
                    label="Audio language"
                    options={LANGUAGES}
                    value={draft.filters.language}
                    onChange={(v) => change(() => setDraft("filters", "language", v))}
                  />
                </div>
              </Section>
              <Section title="Search log" hint="Kept in this browser.">
                <Switch checked={appearance.searchLog} onChange={(v) => setAppearance("searchLog", v)} hint="Shows under the filters what each indexer answered, the guessed title and typo fixes.">
                  Show what a search is doing
                </Switch>
              </Section>
            </Tabs.Content>
            <Tabs.Content value="login" class="space-y-4">
              <Section title="Login" hint="Leave the username empty to turn the login off.">
                <div class="space-y-3">
                  <Field
                    label="Username"
                    autocomplete="username"
                    value={draft.username}
                    onInput={(e) => setDraft("username", e.currentTarget.value)}
                  />
                  <Field
                    label="New password"
                    type="password"
                    autocomplete="new-password"
                    placeholder="unchanged"
                    value={draft.password}
                    onInput={(e) => setDraft("password", e.currentTarget.value)}
                  />
                  <div class="flex gap-2">
                    <Button variant="primary" onClick={saveLogin}>
                      Save login
                    </Button>
                    <Show when={settings()?.auth}>
                      <Button onClick={signOut}>Sign out</Button>
                    </Show>
                  </div>
                </div>
              </Section>
            </Tabs.Content>
          </Show>
          <Tabs.Content value="appearance">
            <AppearancePanel />
          </Tabs.Content>
        </div>
      </Tabs>
      <div class="flex items-center gap-3 border-t border-line px-5 py-3 text-xs">
        <SaveStatus status={status()} tab={tab()} />
        <span class="flex-1" />
        <Button onClick={() => props.onOpenChange(false)}>Done</Button>
      </div>
    </Modal>
  );
}

function SaveStatus(props: { status: "saved" | "saving" | { error: string } | null; tab: string }) {
  return (
    <Show
      when={props.tab !== "appearance"}
      fallback={<span class="text-muted">Appearance applies right away and is kept in this browser.</span>}
    >
      <Show when={props.status}>
        {(st) => {
          const s = st();
          if (s === "saving") return <span class="inline-flex items-center gap-1.5 text-muted"><span class="spinner size-3!" /> Saving…</span>;
          if (s === "saved") return <span class="inline-flex items-center gap-1 text-ok"><Icon name="check" class="size-3.5 [animation:check-pop_.4s_ease-out]" /> Saved</span>;
          return <span class="text-danger">{s.error}</span>;
        }}
      </Show>
    </Show>
  );
}

export function Section(props: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <section>
      <h3 class="mb-2 text-[13px] font-semibold">{props.title}</h3>
      {props.hint && <p class="-mt-1.5 mb-2 text-xs text-muted">{props.hint}</p>}
      {props.children}
    </section>
  );
}
