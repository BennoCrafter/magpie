import { render } from "solid-js/web";
import { App } from "./components/App";
import { applyAppearance } from "./lib/appearance";
import { loadJobs } from "./state/jobs";
import { applyDefaultFilters } from "./state/search";
import { loadSettings } from "./state/settings";
import "./styles.css";

render(() => {
  applyAppearance();
  return <App />;
}, document.getElementById("app") as HTMLElement);

loadSettings()
  .then(applyDefaultFilters)
  .catch(() => {});
loadJobs();
setInterval(loadJobs, 2000);
