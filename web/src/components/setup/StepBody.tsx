// The middle of each wizard page: what to pick, the fields, or a summary.
import { For, Match, Show, Switch as SwitchCase } from "solid-js";
import { OptionControl } from "../settings/plugins/OptionControl";
import { Explain } from "../settings/ui/text";
import { PAGES, type StepId } from "./steps";
import type { Wizard } from "./wizard";
import { Field } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { settings } from "../../state/settings";

/** What you use, when there is more than one to pick from. */
function Choices(props: { wizard: Wizard }) {
  const { cards, choice, choose, step } = props.wizard;
  return (
    <div role="radiogroup" aria-label={step().title} class="mb-4 grid grid-cols-2 gap-2">
      <For each={cards()}>
        {(c) => (
          <label class="flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-sm hover:border-muted has-checked:border-primary has-checked:bg-primary-soft has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-primary">
            <input type="radio" name="choice" class="sr-only" checked={choice() === c.value} onChange={() => choose(c.value)} />
            <span class="min-w-0 flex-1">{c.label}</span>
            <Show when={choice() === c.value}>
              <Icon name="check" class="size-4 shrink-0 text-primary" />
            </Show>
          </label>
        )}
      </For>
    </div>
  );
}

/** What each page asks before anything is filled in. */
function Overview() {
  return (
    <ul class="surface divide-y divide-line rounded-2xl border border-line px-4 text-sm">
      <For each={PAGES}>
        {(p) => (
          <li class="flex items-center justify-between py-2.5">
            {p.name}
            <Show when={p.optional}>
              <span class="text-xs text-muted">optional</span>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** The username and password that will protect magpie. */
function LoginFields(props: { wizard: Wizard }) {
  const { values, set } = props.wizard;
  return (
    <div class="surface space-y-4 rounded-2xl border border-line p-5">
      <Field label="Username" autocomplete="username" value={String(values.now.username ?? "")} onInput={(e) => set("username", e.currentTarget.value.trim())} />
      <Field
        label="Password"
        type="password"
        autocomplete="new-password"
        placeholder={settings()?.auth ? "unchanged" : ""}
        value={String(values.now.password ?? "")}
        onInput={(e) => set("password", e.currentTarget.value)}
      />
    </div>
  );
}

/** How every page went. */
function Summary(props: { wizard: Wizard }) {
  const { results } = props.wizard;
  return (
    <ul class="surface divide-y divide-line rounded-2xl border border-line px-4 text-sm">
      <For each={PAGES}>
        {(p) => (
          <li class="flex items-center justify-between gap-3 py-2.5">
            {p.name}
            <span class={`inline-flex items-center gap-1.5 text-xs ${results()[p.id] === "ok" ? "text-ok" : results()[p.id] === "bad" ? "text-danger" : "text-muted"}`}>
              <Show when={results()[p.id]}>
                <Icon name={results()[p.id] === "ok" ? "check" : "alert"} class="size-3.5" />
              </Show>
              {results()[p.id] === "ok" ? "Ready" : results()[p.id] === "bad" ? "Not working yet" : "Not changed"}
            </span>
          </li>
        )}
      </For>
    </ul>
  );
}

/** The options of the service on this page, with a look at the folders as you type. */
function ServiceFields(props: { wizard: Wizard }) {
  const { fields, folders, set, step, stored, target, values } = props.wizard;
  return (
    <div class="surface space-y-4 rounded-2xl border border-line p-5">
      <For each={fields()}>
        {(o) => (
          <div>
            <div class="mb-1.5 text-sm font-medium">{o.label}</div>
            <OptionControl
              option={o}
              value={values.now[o.key] ?? o.default}
              onChange={(v) => v !== values.now[o.key] && set(o.key, v)}
              live
              stored={stored(o.key)}
              target={target}
            />
            <Show when={o.hint}>
              <Explain text={o.hint} about={o.label} class="mt-1 text-xs leading-relaxed text-muted" />
            </Show>
            <Show when={step().id === "folders" && folders()?.[o.key as "downloads" | "library"]}>
              {(f) => (
                <p class={`mt-1 flex items-center gap-1 text-xs ${f().found && f().writable ? "text-ok" : "text-danger"}`}>
                  <Icon name={f().found && f().writable ? "check" : "alert"} class="size-3.5 shrink-0" />
                  {!f().found ? "Not found" : f().writable ? "Found" : "Found, but I can't write here"}
                </p>
              )}
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}

/** The middle of a wizard page. */
export function StepBody(props: { wizard: Wizard; id: StepId }) {
  const { cards, fields } = props.wizard;
  return (
    <div class="animate-row mt-6">
      <Show when={cards().length}>
        <Choices wizard={props.wizard} />
      </Show>
      <SwitchCase>
        <Match when={props.id === "welcome"}>
          <Overview />
        </Match>
        <Match when={props.id === "login"}>
          <LoginFields wizard={props.wizard} />
        </Match>
        <Match when={props.id === "done"}>
          <Summary wizard={props.wizard} />
        </Match>
        <Match when={fields().length}>
          <ServiceFields wizard={props.wizard} />
        </Match>
      </SwitchCase>
    </div>
  );
}
