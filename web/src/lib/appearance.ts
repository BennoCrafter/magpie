// How magpie looks, chosen per browser in Settings → Appearance and kept in localStorage.
// applyAppearance() mirrors it onto <html> as CSS variables and data-* attributes that styles.css reads.
import { createEffect, createSignal } from "solid-js";
import { createStore } from "solid-js";

export type Mode = "system" | "light" | "dark";
export type Tone = "light" | "dark";
export type Palette = { bg: string; primary: string; secondary: string };
export type Layout = "column" | "drawer" | "tabs" | "strip";
export type Motion = "system" | "full" | "reduced" | "off";

export type Appearance = {
  mode: Mode;
  colors: Record<Tone, Partial<Palette>>; // overrides of DEFAULT_PALETTE, per mode
  background: "solid" | "linear" | "radial";
  angle: number; // linear gradient direction, degrees
  drift: boolean; // the gradient slowly moves
  noise: number; // film grain, 0–100
  glass: boolean; // translucent, blurred panels
  font: "system" | "rounded" | "mono";
  motion: Motion;
  magpie: boolean; // the idle magpie on the start screen
  celebrate: boolean; // confetti when something lands in the library
  posters: boolean; // TMDB posters on downloads
  sideWidth: number; // px of the downloads column or drawer, dragged by its edge
  searchLog: boolean; // a live log under the search of what each step fetched
  advanced: boolean; // Settings shows the fine-tuning groups too
  layout: Layout;
};

export const DEFAULT_PALETTE: Record<Tone, Palette> = {
  light: { bg: "#f4f4f1", primary: "#4255d4", secondary: "#e0a526" },
  dark: { bg: "#101112", primary: "#8b9cff", secondary: "#ffc94d" },
};

export const DEFAULTS: Appearance = {
  mode: "system",
  colors: { light: {}, dark: {} },
  background: "solid",
  angle: 160,
  drift: false,
  noise: 0,
  glass: true,
  font: "system",
  motion: "system",
  magpie: true,
  celebrate: true,
  posters: true,
  sideWidth: 420,
  searchLog: false,
  advanced: false,
  layout: "drawer",
};

const KEY = "magpie.appearance.v2"; // v2 keeps only what differs from DEFAULTS

function load(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    return structuredClone({ ...DEFAULTS, ...saved, colors: { ...DEFAULTS.colors, ...saved.colors } });
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export const [appearance, setAppearance] = createStore<Appearance>(load());

function mediaSignal(query: string) {
  const media = matchMedia(query);
  const [matches, setMatches] = createSignal(media.matches);
  media.addEventListener("change", (e) => setMatches(e.matches));
  return matches;
}
const systemDark = mediaSignal("(prefers-color-scheme: dark)");
const systemReduced = mediaSignal("(prefers-reduced-motion: reduce)");
export const narrow = mediaSignal("(max-width: 1100px)");

export const tone = (): Tone => (appearance.mode === "system" ? (systemDark() ? "dark" : "light") : appearance.mode);
export const palette = (): Palette => ({ ...DEFAULT_PALETTE[tone()], ...appearance.colors[tone()] });
export const motion = (): Exclude<Motion, "system"> =>
  appearance.motion === "system" ? (systemReduced() ? "reduced" : "full") : appearance.motion;

/** Relative luminance of a #rrggbb colour, 0 (black) to 1 (white). */
export function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyAppearance() {
  // the JSON round trip reads every field, so any change re-applies
  createEffect(() => ({ p: palette(), m: motion(), a: JSON.parse(JSON.stringify(appearance)) as Appearance }), ({ p, m, a }) => {
    const root = document.documentElement;
    // text follows the background actually chosen, so a custom colour can't make the page unreadable
    root.dataset.tone = luminance(p.bg) < 0.3 ? "dark" : "light";
    root.style.setProperty("--bg", p.bg);
    // Safari tints its toolbar from this; with a gradient background it would otherwise guess a light grey
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", p.bg);
    root.style.setProperty("--primary", p.primary);
    root.style.setProperty("--secondary", p.secondary);
    root.style.setProperty("--on-primary", luminance(p.primary) > 0.45 ? "#111113" : "#ffffff");
    root.style.setProperty("--angle", `${a.angle}deg`);
    root.style.setProperty("--noise", String(a.noise / 100));
    root.dataset.background = a.background;
    root.dataset.font = a.font;
    root.dataset.motion = m;
    root.toggleAttribute("data-drift", a.drift);
    root.toggleAttribute("data-glass", a.glass);
    try {
      const changed = Object.entries(a).filter(
        ([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULTS[k as keyof Appearance]),
      );
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
    } catch {
      // private mode or blocked storage: the look just isn't remembered
    }
  });
}
