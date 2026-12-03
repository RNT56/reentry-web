import { rememberJournalLanguage } from "./language.js";
import { installTheme } from "../../shared/theme.js";
import { installReadingMotion } from "./reading-motion.js";

if (
  !document.body.classList.contains("journal-preview") &&
  !document.body.hasAttribute("data-preserve-journal-language") &&
  document.querySelector(
    ".journal-reading-tools, .journal-library, .journal-guide",
  )
)
  rememberJournalLanguage(document.documentElement.lang);
installTheme();
installReadingMotion();
