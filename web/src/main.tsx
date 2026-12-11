import { render } from "@solidjs/web";
import { App } from "./components/App";
import { applyAppearance } from "./lib/appearance";
import { loadJobs } from "./state/jobs";
import { loadFilters } from "./state/search";
import { loadSettings } from "./state/settings";
import "./styles.css";

render(() => {
  applyAppearance();
  return <App />;
}, document.getElementById("app") as HTMLElement);

loadSettings()
  .then(() => loadFilters())
  .catch(() => {});
loadJobs();
setInterval(loadJobs, 2000);
