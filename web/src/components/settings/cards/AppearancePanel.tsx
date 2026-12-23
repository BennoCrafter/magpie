// Settings → Appearance: colours, background, font, motion, the fun bits, and the layout.
import { For, Show } from "solid-js";
import {
  appearance,

  type Layout,
  type Palette,
  palette,
  setAppearance,
  tone,
} from "../../../lib/appearance";
import type { JSX } from "@solidjs/web";
import { Button } from "../../ui/Button";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { Switch } from "../../ui/Switch";

const SWATCHES: Record<keyof Palette, string[]> = {
  bg: ["#f4f4f1", "#fbf7ef", "#eef3f7", "#101112", "#14161f", "#1a1512"],
  primary: ["#4255d4", "#8b9cff", "#0f9d8a", "#d9480f", "#c2255c", "#7048e8"],
  secondary: ["#e0a526", "#ffc94d", "#2f9e44", "#e64980", "#1c7ed6", "#868e96"],
};

const COLOR_LABELS: Record<keyof Palette, string> = { bg: "Background", primary: "Primary", secondary: "Secondary" };

export function AppearancePanel() {
  const setColor = (key: keyof Palette, value: string) => setAppearance((s) => { s.colors[tone()][key] = value; });
  const customised = () => Object.keys(appearance.colors[tone()]).length > 0;

  return (
    <div class="space-y-6">
      <Section title="Mode">
        <Segmented
          options={[
            ["system", "System"],
            ["light", "Light"],
            ["dark", "Dark"],
          ]}
          value={appearance.mode}
          onChange={(v) => setAppearance((s) => { s.mode = v as typeof appearance.mode; })}
        />
      </Section>

      <Section title={`Colours for ${tone()} mode`} hint="Light and dark mode each keep their own colours. Text adjusts on its own.">
        <div class="space-y-3">
          <For each={Object.keys(COLOR_LABELS) as (keyof Palette)[]}>
            {(key) => (
              <div class="flex flex-wrap items-center gap-2">
                <span class="w-24 text-sm">{COLOR_LABELS[key]}</span>
                <For each={SWATCHES[key]}>
                  {(c) => (
                    <button
                      type="button"
                      aria-label={c}
                      aria-pressed={palette()[key] === c ? "true" : "false"}
                      onClick={() => setColor(key, c)}
                      class="size-6 cursor-pointer rounded-full border border-line transition-transform hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2 aria-pressed:ring-offset-panel"
                      style={{ background: c }}
                    />
                  )}
                </For>
                <label class="relative size-6 cursor-pointer overflow-hidden rounded-full border border-dashed border-muted" title="Any colour">
                  <input
                    type="color"
                    class="absolute inset-0 cursor-pointer opacity-0"
                    value={palette()[key]}
                    onInput={(e) => setColor(key, e.currentTarget.value)}
                  />
                  <span class="block size-full" style={{ background: palette()[key] }} />
                </label>
              </div>
            )}
          </For>
          <Show when={customised()}>
            <Button size="sm" variant="ghost" onClick={() => setAppearance((s) => { s.colors[tone()] = {}; })}>
              Reset {tone()} colours
            </Button>
          </Show>
        </div>
      </Section>

      <Section title="Background">
        <Segmented
          options={[
            ["solid", "Solid"],
            ["linear", "Gradient"],
            ["radial", "Glow"],
          ]}
          value={appearance.background}
          onChange={(v) => setAppearance((s) => { s.background = v as typeof appearance.background; })}
        />
        <div class="mt-3 space-y-1">
          <Show when={appearance.background === "linear"}>
            <Slider label="Angle" min={0} max={360} step={5} value={appearance.angle} onChange={(v) => setAppearance((s) => { s.angle = v; })} format={(v) => `${v}°`} />
          </Show>
          <Slider label="Grain" min={0} max={100} value={appearance.noise} onChange={(v) => setAppearance((s) => { s.noise = v; })} format={(v) => (v ? `${v}%` : "off")} />
          <Show when={appearance.background !== "solid"}>
            <Switch checked={appearance.drift} onChange={(v) => setAppearance((s) => { s.drift = v; })} hint="Very slow. Stops if your system is set to reduce motion.">
              Drifting gradient
            </Switch>
          </Show>
          <Switch checked={appearance.glass} onChange={(v) => setAppearance((s) => { s.glass = v; })} hint="Panels let the background shine through.">
            Glass panels
          </Switch>
        </div>
      </Section>

      <Section title="Font">
        <Segmented
          options={[
            ["system", "System"],
            ["rounded", "Rounded"],
            ["mono", "Mono"],
          ]}
          value={appearance.font}
          onChange={(v) => setAppearance((s) => { s.font = v as typeof appearance.font; })}
        />
      </Section>

      <Section title="Motion">
        <Segmented
          options={[
            ["system", "System"],
            ["full", "Full"],
            ["reduced", "Reduced"],
            ["off", "Off"],
          ]}
          value={appearance.motion}
          onChange={(v) => setAppearance((s) => { s.motion = v as typeof appearance.motion; })}
        />
        <div class="mt-2">
          <Switch checked={appearance.magpie} onChange={(v) => setAppearance((s) => { s.magpie = v; })} hint="On the start screen. Try clicking it.">
            Idle magpie
          </Switch>
          <Switch checked={appearance.celebrate} onChange={(v) => setAppearance((s) => { s.celebrate = v; })} hint="Confetti when something lands in the library.">
            Celebrations
          </Switch>
          <Switch checked={appearance.posters} onChange={(v) => setAppearance((s) => { s.posters = v; })} hint="The movie or show poster from TMDB next to each download.">
            Posters on downloads
          </Switch>
        </div>
      </Section>

      <Section title="Layout" hint="Where the downloads list goes.">
        <div class="grid grid-cols-2 gap-3">
          <For each={LAYOUTS}>
            {(l) => (
              <button
                type="button"
                aria-pressed={appearance.layout === l.value ? "true" : "false"}
                onClick={() => setAppearance((s) => { s.layout = l.value; })}
                class="cursor-pointer rounded-xl border border-line p-2 text-left transition-colors hover:border-muted aria-pressed:border-primary aria-pressed:bg-primary-soft"
              >
                <LayoutPreview layout={l.value} />
                <div class="mt-2 text-sm font-semibold">{l.label}</div>
                <div class="text-xs text-muted">{l.hint}</div>
              </button>
            )}
          </For>
        </div>
      </Section>
    </div>
  );
}

const LAYOUTS: { value: Layout; label: string; hint: string }[] = [
  { value: "drawer", label: "Drawer", hint: "Slides in from the right when you want it" },
  { value: "column", label: "Side column", hint: "Always visible next to the results" },
  { value: "tabs", label: "Tabs", hint: "Search and Downloads, each full width" },
  { value: "strip", label: "Strip", hint: "Active downloads as cards above results" },
];

/** A tiny wireframe of a layout. */
function LayoutPreview(props: { layout: Layout }) {
  const bar = "rounded-sm bg-line";
  const job = "rounded-sm bg-primary/40";
  return (
    <div class="relative flex aspect-[16/10] flex-col gap-1 overflow-hidden rounded-lg border border-line bg-bg p-1.5">
      <div class="flex items-center gap-1">
        <div class="size-2 rounded-full bg-fg" />
        <Show when={props.layout === "tabs"}>
          <div class="h-1.5 w-5 rounded-sm bg-primary" />
          <div class={`h-1.5 w-5 ${bar}`} />
        </Show>
        <div class="flex-1" />
        <Show when={props.layout === "drawer"}>
          <div class="size-2 rounded-full border border-primary" />
        </Show>
      </div>
      <div class="flex min-h-0 flex-1 gap-1">
        <div class="flex flex-1 flex-col gap-1">
          <div class={`h-2 ${bar}`} />
          <Show when={props.layout === "strip"}>
            <div class="flex gap-1">
              <div class={`h-3 flex-1 ${job}`} />
              <div class={`h-3 flex-1 ${job}`} />
              <div class={`h-3 flex-1 ${job}`} />
            </div>
          </Show>
          <For each={[0, 1, 2, 3]}>{() => <div class={`h-1.5 ${bar} opacity-70`} />}</For>
        </div>
        <Show when={props.layout === "column" || props.layout === "drawer"}>
          <div
            class={["flex w-[34%] flex-col gap-1 rounded-sm border-l border-line bg-panel p-1", { "absolute top-0 right-0 bottom-0 shadow-card": props.layout === "drawer" }]}
          >
            <div class={`h-2.5 ${job}`} />
            <div class={`h-2.5 ${job}`} />
            <div class={`h-2.5 ${bar}`} />
          </div>
        </Show>
      </div>
    </div>
  );
}

function Section(props: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <section>
      <h3 class="mb-2 text-[13px] font-semibold">{props.title}</h3>
      {props.hint && <p class="-mt-1.5 mb-2 text-xs text-muted">{props.hint}</p>}
      {props.children}
    </section>
  );
}
