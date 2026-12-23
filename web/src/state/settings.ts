import { createSignal } from "solid-js";
import { api } from "../lib/api";
import type { Settings } from "../lib/types";

/** Server-side settings (magpie/store/settings.py). Appearance is per browser, see lib/appearance.ts. */
export const [settings, setSettings] = createSignal<Settings | null>(null);
/** The first answer came back, so we know whether this browser must sign in first. */
export const [ready, setReady] = createSignal(false);

export async function loadSettings() {
  try {
    setSettings(await api.settings());
  } finally {
    setReady(true);
  }
}
