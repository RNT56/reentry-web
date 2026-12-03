import { applyTheme, readTheme } from "./shared/theme-preference.js";

// Built as a classic script that runs before the first stylesheet.
applyTheme(readTheme());
