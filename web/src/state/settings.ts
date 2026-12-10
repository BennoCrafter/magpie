import { createSignal } from "solid-js";
import { api, type Settings } from "../lib/api";

/** Server-side settings (store.py). Appearance is per browser, see lib/appearance.ts. */
export const [settings, setSettings] = createSignal<Settings | null>(null);

export async function loadSettings() {
  setSettings(await api.settings());
}
