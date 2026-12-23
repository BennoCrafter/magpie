// System → Backup: settings as a JSON file, saved and loaded.
import { snapshot } from "solid-js";
import { draft, loadDraft, save } from "../state";
import { Card } from "../ui/Card";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/toast";

export function Backup() {
  const exportJson = () => {
    const { use, plugins, filters, sources } = snapshot(draft);
    const strip = (o: object) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== "secrets_set"));
    const body = { use, filters, plugins: Object.fromEntries(Object.entries(plugins).map(([r, c]) => [r, strip(c)])), sources: sources.map(strip) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
    a.download = "magpie-settings.json";
    a.click();
  };
  const importJson = async (file: File) => {
    try {
      const body = JSON.parse(await file.text());
      const saved = await save({ use: body.use, plugins: body.plugins, filters: body.filters, sources: body.sources });
      if (saved) {
        loadDraft(saved);
        toast("Settings imported", "ok");
      }
    } catch (e) {
      toast((e as Error).message, "error", { title: "Not a magpie settings file" });
    }
  };
  return (
    <Card id="backup" icon="box" title="Backup" description="Save your settings as a JSON file. Keep it or load it into another magpie. API keys and passwords are left out, and importing keeps the ones you already have.">
      <div class="flex flex-wrap gap-2 py-3">
        <Button onClick={exportJson}>Export JSON</Button>
        <label class="cursor-pointer">
          <input type="file" accept="application/json" class="sr-only" onChange={(e) => e.currentTarget.files?.[0] && importJson(e.currentTarget.files[0])} />
          <span class="inline-flex items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-[13px] hover:border-muted">Import JSON</span>
        </label>
      </div>
    </Card>
  );
}
