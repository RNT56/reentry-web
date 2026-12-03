import { installTheme } from "../../shared/theme.js";
import { bindArchive } from "./archive-view.js";
import { bindEditionLogos } from "./edition-list.js";
import { installReadingMotion } from "./reading-motion.js";
import { installTooltips } from "../../shared/tooltips.js";

installTheme();
bindEditionLogos(document);
installReadingMotion();
installTooltips();

bindArchive(document);
