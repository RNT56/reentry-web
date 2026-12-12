import { installTooltips } from "../../shared/tooltips.js";
import "./appearance.js";
import { installPublicArchiveSearch } from "./public-search.js";
import { motionStudy } from "../../shared/motion-study.js";

installPublicArchiveSearch(document);
installTooltips();
const query = new URLSearchParams(location.search);
const topic = query.get("category");
const filtered = [
  "q",
  "page",
  "country",
  "region",
  "symbol",
  "portfolio",
  "sort",
].some((key) => query.get(key));
if (!filtered && (!topic || topic === "semiconductors")) {
  const chip = motionStudy("silicon");
  if (chip) {
    if (!topic) chip.setAttribute("show-archive", "");
    // Archive searches replace the results and remove the feature with them.
    document.querySelector("#journal-results")?.prepend(chip);
  }
}
