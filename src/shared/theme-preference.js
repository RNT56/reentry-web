export const themeStorageKey = "reentry:theme";
const colors = { dark: "#101212", light: "#f4f7f6", paper: "#f3eddf" };
export const themes = Object.keys(colors);

export function normalizeTheme(value) {
  return themes.includes(value) ? value : "dark";
}

export function readTheme(fallback = document.documentElement.dataset.theme) {
  try {
    return normalizeTheme(localStorage.getItem(themeStorageKey));
  } catch {
    return normalizeTheme(fallback);
  }
}

export function applyTheme(value) {
  const theme = normalizeTheme(value);
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme =
    theme === "dark" ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", colors[theme]);
  return theme;
}
