import { rememberJournalLanguage } from "./language.js";
import { installTheme } from "../../shared/theme.js";
import { bindEditionLogos } from "./edition-list.js";
import { installReadingMotion } from "./reading-motion.js";
import { installTooltips } from "../../shared/tooltips.js";
import { installPublicArchiveSearch } from "./public-search.js";

if (
  !document.body.classList.contains("journal-preview") &&
  !document.body.hasAttribute("data-preserve-journal-language") &&
  document.querySelector(
    ".journal-reading-tools, .journal-library, .journal-guide",
  )
)
  rememberJournalLanguage(document.documentElement.lang);
installTheme();
if (document.querySelector(".journal-library"))
  installPublicArchiveSearch(document);
else bindEditionLogos(document);
installReadingMotion();
installTooltips();
