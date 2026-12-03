import { rememberJournalLanguage } from "./language.js";
import { installTheme } from "../../shared/theme.js";
import { bindArchive } from "./archive-view.js";
import { bindEditionLogos } from "./edition-list.js";
import { installReadingMotion } from "./reading-motion.js";
import { installTooltips } from "../../shared/tooltips.js";
import { installEditionTimeline } from "./timeline.js";

if (
  !document.body.classList.contains("journal-preview") &&
  !document.body.hasAttribute("data-preserve-journal-language") &&
  document.querySelector(
    ".journal-reading-tools, .journal-library, .journal-guide",
  )
)
  rememberJournalLanguage(document.documentElement.lang);
installTheme();
bindEditionLogos(document);
installReadingMotion();
installTooltips();

bindArchive(document);
installEditionTimeline(document);
