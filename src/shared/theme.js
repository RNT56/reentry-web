import {
  themeStorageKey,
  themes,
  normalizeTheme,
  applyTheme,
  readTheme,
} from "./theme-preference.js";
export { themeStorageKey, themes, normalizeTheme };
let installed = false;

export function themePicker(
  theme = globalThis.document?.documentElement.dataset.theme,
  language = "en",
) {
  const current = normalizeTheme(theme);
  const label = language === "de" ? "Darstellung" : "Appearance";
  const names =
    language === "de"
      ? { dark: "Dunkel", light: "Hell", paper: "Papier" }
      : { dark: "Dark", light: "Light", paper: "Paper" };
  return `<label class="theme-picker"><span class="theme-picker-label">${label}</span><select data-theme-picker data-native aria-label="${label}">${themes.map((value) => `<option value="${value}"${value === current ? " selected" : ""}>${names[value]}</option>`).join("")}</select></label>`;
}

export function setTheme(value, { persist = true } = {}) {
  const previous = document.documentElement.dataset.theme;
  const theme = applyTheme(value);
  for (const picker of document.querySelectorAll("[data-theme-picker]"))
    picker.value = theme;
  if (persist) {
    try {
      localStorage.setItem(themeStorageKey, theme);
    } catch {
      // Keep the choice active in this page when storage is unavailable.
    }
  }
  if (previous !== theme)
    window.dispatchEvent(
      new CustomEvent("reentry:theme-change", { detail: { theme } }),
    );
  return theme;
}

export function installTheme() {
  if (installed) return;
  installed = true;
  setTheme(readTheme(), { persist: false });
  document.addEventListener("change", (event) => {
    if (event.target.matches("[data-theme-picker]"))
      setTheme(event.target.value);
  });
  window.addEventListener("reentry:theme-sync", (event) => {
    setTheme(event.detail.theme, { persist: false });
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== themeStorageKey && event.key !== null) return;
    // Another tab can write again before a queued change is delivered.
    setTheme(readTheme(event.newValue), { persist: false });
  });
}
