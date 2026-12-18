import { applyTheme, readTheme } from "./shared/theme-preference.js";
import { motionEnabled } from "./shared/motion-study.js";

// Built as a classic script that runs before the first stylesheet.
applyTheme(readTheme());

// Reserve the optional illustration before the first layout. The application
// still owns loading the renderer and controls.
if (typeof location !== "undefined") {
  const page = document.documentElement.dataset;
  if (motionEnabled(location.search, navigator.connection?.saveData))
    page.motionStudies = "";
  if (/^#\/?globe(?:$|\?)/.test(location.hash)) page.globeEntry = "";
}
