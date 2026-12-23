// Notifications: which events send a message.
import { For, Show } from "solid-js";
import { core, part, type SectionDef } from "./define";
import { change, draft } from "../state";
import { Card, Row } from "../ui/Card";
import { inputClass } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Switch } from "../../ui/Switch";
import type { Event } from "../../../lib/types";

const EVENTS: { key: Event; label: string }[] = [
  { key: "review", label: "A download needs review" },
  { key: "stalled", label: "A download stalls" },
  { key: "failed", label: "Something fails" },
  { key: "added", label: "Something lands in the library" },
];

export const notificationsSection = (go: (section: string) => void): SectionDef => ({
  id: "notifications",
  label: "Notifications",
  icon: "bell",
  about: "When magpie sends you a message.",
  plugins: ["notifications"],
  groups: [
    {
      id: "events",
      title: "Tell me when",
      cards: () => [
        core("events", `tell me when notify stalled hours without progress ${EVENTS.map((e) => e.label).join(" ")}`, () => (
          <Card id="events" icon="bell" title="Tell me when" description="Which events send you a message.">
            <Show when={!draft.discord_webhook}>
              <p class="my-2 flex items-start gap-1.5 rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn">
                <Icon name="alert" class="mt-px size-3.5 shrink-0" />
                <span>
                  Nothing is sent yet.{" "}
                  <button type="button" class="cursor-pointer font-medium underline underline-offset-2" onClick={() => go("connections")}>
                    Connect Discord
                  </button>{" "}
                  first.
                </span>
              </p>
            </Show>
            <For each={EVENTS}>
              {(e) => (
                <Row label={e.label}>
                  <Switch checked={draft.notify[e.key]} onChange={(v) => change((s) => (s.notify[e.key] = v), part("notify"))}>
                    <span class="sr-only">{e.label}</span>
                  </Switch>
                </Row>
              )}
            </For>
            <Row label="Stalled after (hours)" hint="How long a download may make no progress. Rare releases can take a day to find peers, so 6 hours is a good start.">
              <input class={inputClass} type="number" min="0.5" step="0.5" aria-label="Stalled after (hours)" value={draft.stalled_hours} onChange={(e) => change((s) => (s.stalled_hours = Number(e.currentTarget.value)), part("stalled_hours"))} />
            </Row>
          </Card>
        )),
      ],
    },
  ],
});
