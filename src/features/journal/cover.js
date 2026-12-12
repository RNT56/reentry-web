import { installTooltips } from "../../shared/tooltips.js";
import "./appearance.js";
import { installPublicArchiveSearch } from "./public-search.js";
import { motionStudy } from "../../shared/motion-study.js";

function illustrateEdition() {
  const story = document.querySelector("#journal-results [data-chip-story]");
  if (!story) return;
  const chip = motionStudy("silicon");
  if (chip) {
    chip.setAttribute("aria-hidden", "true");
    story.append(chip);
  }
}

illustrateEdition();
installPublicArchiveSearch(document, illustrateEdition);
installTooltips();
