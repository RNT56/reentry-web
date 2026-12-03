export function legalLinks(language = "en") {
  const german = language === "de";
  const query = german ? "" : "?lang=en";
  return `<nav class="legal-links" aria-label="${german ? "Rechtliches" : "Legal"}"><a href="/impressum${query}">${german ? "Impressum" : "Legal notice"}</a><a href="/datenschutz${query}">${german ? "Datenschutz" : "Privacy policy"}</a></nav>`;
}
