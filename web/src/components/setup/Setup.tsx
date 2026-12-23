// The setup wizard (#setup/<step>): one connection per page, checked before it goes on. Opens by itself on a new install
// (settings.setup_done is false) and from Settings → System. Every step saves on its own and the step is in the address,
// so a reload goes on where you were; skipping a step changes nothing.
import { createEffect, For, Show } from "solid-js";
import { Magpie } from "../magpie/Magpie";
import { StepBody } from "./StepBody";
import { PAGES } from "./steps";
import { createWizard } from "./wizard";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { appearance } from "../../lib/appearance";
import { settings } from "../../state/settings";

export function Setup(props: { step?: string }) {
  const wizard = createWizard(() => props.step);
  const { step, index, goTo, busy, outcome, reaction, cheer, anyway, submit, skipAll, isPage } = wizard;
  let heading!: HTMLHeadingElement;
  createEffect(
    () => step().id,
    () => heading?.focus(),
  );

  return (
    <main class="flex min-h-dvh flex-col items-center px-4 pt-[6vh] pb-8">
      <form onSubmit={submit} class="flex w-full max-w-[460px] flex-1 flex-col">
        <Show when={appearance.magpie}>
          <div class="relative mx-auto">
            <Magpie class={isPage() ? "size-28" : "size-44"} reaction={reaction()} onClick={cheer} />
            <Show when={outcome()?.ok || !isPage()}>
              <div class="animate-row absolute top-0 left-[78%] rounded-xl rounded-bl-sm border border-line bg-panel px-3 py-1 text-sm font-semibold whitespace-nowrap shadow-card">
                {step().caw}
              </div>
            </Show>
          </div>
        </Show>
        <h1 ref={heading} tabindex="-1" class="mt-5 text-center text-2xl font-bold tracking-tight outline-none">
          {step().title}
        </h1>
        <p class="mx-auto mt-1.5 max-w-[42ch] text-center text-sm text-muted">{step().about}</p>

        <Show keyed when={step().id}>{(id) => <StepBody id={id} wizard={wizard} />}</Show>

        <div aria-live="polite" class="mt-3 min-h-10 text-sm">
          <Show when={outcome()}>
            {(o) => (
              <p class={`animate-row flex items-start gap-2 rounded-xl px-3.5 py-2.5 [overflow-wrap:anywhere] ${o().ok ? "bg-ok/10 text-ok" : "bg-danger/10 text-danger"}`}>
                <Icon name={o().ok ? "check" : "alert"} class="mt-0.5 size-4 shrink-0" />
                {o().text}
              </p>
            )}
          </Show>
        </div>

        <div class="mt-auto pt-6">
          <Show
            when={isPage()}
            fallback={
              <Button type="submit" variant="primary" class="w-full py-2.5! text-sm!">
                {step().id === "welcome" ? "Let's go" : "Start searching"}
              </Button>
            }
          >
            <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <Button variant="ghost" class="justify-self-start" onClick={() => goTo(index() - 1)}>
                Back
              </Button>
              <div class="flex gap-1.5" role="img" aria-label={`Step ${index()} of ${PAGES.length}`}>
                <For each={PAGES}>{(p) => <i class={`h-1.5 rounded-full transition-all ${p === step() ? "w-5 bg-primary" : PAGES.indexOf(p) < index() - 1 ? "w-1.5 bg-primary/50" : "w-1.5 bg-line"}`} />}</For>
              </div>
              <Button type="submit" variant="primary" class="justify-self-end px-4! py-2!" disabled={busy() || !!outcome()?.ok}>
                {busy() ? "Checking…" : anyway() ? (step().id === "folders" ? "Continue without saving" : "Continue anyway") : "Continue"}
              </Button>
            </div>
          </Show>
          <Show when={step().id !== "done"}>
            <div class="mt-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => (isPage() ? goTo(index() + 1) : skipAll())}>
                {isPage() ? "Skip for now" : settings()?.setup_done ? "Back to magpie" : "Skip the setup"}
              </Button>
            </div>
          </Show>
        </div>
      </form>
    </main>
  );
}
