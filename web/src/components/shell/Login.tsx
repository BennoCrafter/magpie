// Shown instead of the app when a login is set (Settings → System) and this browser isn't signed in.
import { createSignal, Show } from "solid-js";
import { api } from "../../lib/api";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";

export function Login() {
  const [username, setUsername] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.login(username(), password());
      location.reload(); // start fresh with the session cookie
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main class="flex min-h-dvh items-center justify-center px-4">
      <form onSubmit={submit} class="surface w-[min(360px,100%)] rounded-2xl border border-line p-6 shadow-card">
        <div class="mb-6 flex items-center gap-2.5">
          <img src="icon.svg" alt="" class="size-11" />
          <h1 class="text-2xl leading-none font-bold tracking-tight">magpie</h1>
        </div>
        <div class="space-y-3">
          <Field label="Username" autocomplete="username" autofocus value={username()} onInput={(e) => setUsername(e.currentTarget.value)} />
          <Field
            label="Password"
            type="password"
            autocomplete="current-password"
            value={password()}
            onInput={(e) => setPassword(e.currentTarget.value)}
          />
        </div>
        <Show when={error()}>
          <p class="mt-3 text-sm text-danger">{error()}</p>
        </Show>
        <Button type="submit" variant="primary" class="mt-5 w-full py-2!" disabled={busy() || !username() || !password()}>
          {busy() ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </main>
  );
}
