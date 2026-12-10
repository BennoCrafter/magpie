// Settings: server-side ones (saved with the Save button) and Appearance (per browser, applied as you change it).
import { Tabs } from "@kobalte/core/tabs";
import { createEffect, createSignal, For, type JSX, Show } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import { api, type Event, type LinkPolicy, type Settings as ServerSettings } from "../lib/api";
import { FILTERS } from "../lib/filters";
import { LANGS } from "../lib/release";
import { applyDefaultFilters } from "../state/search";
import { setSettings, settings } from "../state/settings";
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
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [testResult, setTestResult] = createSignal<{ ok: boolean; text: string } | null>(null);

  // start from the saved settings every time the dialog opens
  createEffect(() => {
    const s = settings();
    if (props.open && s) {
      setDraft({ ...structuredClone(unwrap(s)), password: "", public_url: s.public_url || location.origin });
      setError("");
      setTestResult(null);
    }
  });

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      setSettings(await api.saveSettings(unwrap(draft)));
      applyDefaultFilters();
      toast("Settings saved", "ok");
      props.onOpenChange(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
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
        <div class="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5 sm:max-h-[min(560px,calc(100vh-10rem))]">
          <Show when={draft.notify}>
            <Tabs.Content value="library" class="space-y-4">
              <Section title="When a download finishes">
                <Select options={POLICIES} value={draft.link_policy} onChange={(v) => setDraft("link_policy", v as LinkPolicy)} />
              </Section>
              <Section title="Stalled downloads">
                <Field
                  label="Stalled after (hours without progress)"
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={draft.stalled_hours}
                  onInput={(e) => setDraft("stalled_hours", Number(e.currentTarget.value))}
                />
              </Section>
            </Tabs.Content>
            <Tabs.Content value="notifications" class="space-y-4">
              <Section title="Discord">
                <Field
                  label="Webhook URL"
                  placeholder="https://discord.com/api/webhooks/…"
                  value={draft.discord_webhook}
                  onInput={(e) => setDraft("discord_webhook", e.currentTarget.value)}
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
                    <Switch checked={draft.notify[e.key]} onChange={(v) => setDraft("notify", e.key, v)}>
                      {e.label}
                    </Switch>
                  )}
                </For>
              </Section>
              <Field
                label="Link to this site in notifications"
                placeholder="http://myserver:8014"
                value={draft.public_url}
                onInput={(e) => setDraft("public_url", e.currentTarget.value)}
              />
            </Tabs.Content>
            <Tabs.Content value="search" class="space-y-4">
              <Section title="Default filters" hint="Selected when the page opens; you can still change them per search.">
                <div class="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Resolution"
                    options={RESOLUTIONS}
                    value={draft.filters.resolution}
                    onChange={(v) => setDraft("filters", "resolution", v)}
                  />
                  <Select
                    label="Audio language"
                    options={LANGUAGES}
                    value={draft.filters.language}
                    onChange={(v) => setDraft("filters", "language", v)}
                  />
                </div>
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
                </div>
              </Section>
            </Tabs.Content>
          </Show>
          <Tabs.Content value="appearance">
            <AppearancePanel />
          </Tabs.Content>
        </div>
      </Tabs>
      <div class="flex items-center justify-end gap-3 border-t border-line px-5 py-3">
        <Show when={error()}>
          <p class="mr-auto text-xs text-danger">{error()}</p>
        </Show>
        <Show when={tab() === "appearance"}>
          <p class="mr-auto text-xs text-muted">Appearance applies right away and is kept in this browser.</p>
        </Show>
        <Button onClick={() => props.onOpenChange(false)}>Cancel</Button>
        <Button variant="primary" disabled={saving() || !draft.notify} onClick={save}>
          Save
        </Button>
      </div>
    </Modal>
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
