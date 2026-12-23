// Version and author, at the bottom of the settings sidebar.
import { createSignal, onSettled } from "solid-js";
import { REPO } from "./links";
import { api } from "../../lib/api";

export function About() {
  const [version, setVersion] = createSignal("");
  onSettled(() => {
    api.version().then((v) => setVersion(v.version), () => {});
  });
  const link = "underline-offset-2 hover:text-fg hover:underline";
  return (
    <p class="border-t border-line pt-2 text-muted">
      <a class={link} href={version() && version() !== "dev" ? `${REPO}/releases/tag/${version()}` : REPO} target="_blank" rel="noopener">
        magpie {version()}
      </a>{" "}
      · by{" "}
      <a class={link} href="https://github.com/BennoCrafter" target="_blank" rel="noopener">
        BennoCrafter
      </a>
    </p>
  );
}
