// System → Login: the username and password that protect magpie.
import { Show } from "solid-js";
import { draft, save, setDraft } from "../state";
import { Card, Row } from "../ui/Card";
import { Button } from "../../ui/Button";
import { inputClass } from "../../ui/Field";
import { toast } from "../../ui/toast";
import { api } from "../../../lib/api";
import { settings } from "../../../state/settings";

export function Login() {
  const saveLogin = async () => {
    const { username, password } = draft;
    if (!(await save({ username, password }))) return;
    // the new login applies at once, so sign this browser in with it before the next request
    if (username && password) await api.login(username, password).catch(() => {});
    setDraft((s) => {
      s.password = "";
    });
    toast(username ? `Login set for ${username}` : "Login turned off", "ok");
  };
  const signOut = async () => {
    await api.logout().catch(() => {});
    location.reload();
  };
  return (
    <Card id="login" icon="user" title="Login" description="Protects magpie with a username and password. Leave the username empty to turn the login off. Nothing is saved until you press the button, so a half-typed name can't lock you out.">
      <Row label="Username">
        <input class={inputClass} autocomplete="username" aria-label="Username" value={draft.username} onInput={(e) => setDraft((s) => { s.username = e.currentTarget.value; })} />
      </Row>
      <Row label="New password" hint="Changing it signs out every other browser.">
        <input class={inputClass} type="password" autocomplete="new-password" placeholder="unchanged" aria-label="New password" value={draft.password} onInput={(e) => setDraft((s) => { s.password = e.currentTarget.value; })} />
      </Row>
      <div class="flex gap-2 pb-2">
        <Button variant="primary" onClick={saveLogin}>
          Save login
        </Button>
        <Show when={settings()?.auth}>
          <Button onClick={signOut}>Sign out</Button>
        </Show>
      </div>
    </Card>
  );
}
