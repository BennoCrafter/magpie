// Connections → Discord: where messages go.
import { createSignal } from "solid-js";
import { part } from "../sections/define";
import { change, draft } from "../state";
import { Row } from "../ui/Card";
import { Fold } from "../ui/Fold";
import { TestResult } from "../ui/status";
import { Button } from "../../ui/Button";
import { inputClass } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { api } from "../../../lib/api";

export function Discord() {
  const [open, setOpen] = createSignal(false);
  const [test, setTest] = createSignal<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    setTest({ ok: true, text: "Sending…" });
    try {
      await api.testWebhook(draft.discord_webhook);
      setTest({ ok: true, text: "Sent one message per event. Check your Discord channel." });
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <Fold
      id="discord"
      icon="send"
      title="Discord"
      check={draft.discord_webhook ? { state: "ok", text: "", label: "Set up" } : { state: "off", text: "" }}
      open={open()}
      onToggle={() => setOpen(!open())}
      description="Sends you messages about your downloads. They go through a webhook, or through a pigeon server, which gives magpie its own channel. To get a webhook, open the channel settings in Discord and go to Integrations → Webhooks → New webhook → Copy URL."
    >
      <Row label="Notification URL" hint="Leave empty to turn messages off. Enter a Discord webhook, or pigeon's address like http://pigeon-notify:8080.">
        <input class={inputClass} placeholder="https://discord.com/api/webhooks/… or http://pigeon-notify:8080" aria-label="Notification URL" value={draft.discord_webhook} onChange={(e) => change((s) => (s.discord_webhook = e.currentTarget.value), part("discord_webhook"))} />
        <div class="mt-2 flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={send}>
            <Icon name="send" class="size-3.5" /> Send test messages
          </Button>
          <TestResult result={test()} />
        </div>
      </Row>
      <Row label="Link to this site" hint="The address you open magpie at. For example http://myserver:8014. Messages then get buttons that open the download here or in Jellyfin.">
        <input class={inputClass} placeholder="http://myserver:8014" aria-label="Link to this site" value={draft.public_url} onChange={(e) => change((s) => (s.public_url = e.currentTarget.value), part("public_url"))} />
      </Row>
    </Fold>
  );
}
