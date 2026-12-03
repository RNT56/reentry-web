import { esc } from "../../shared/format.js";
import { journalTopics } from "../../domain/journal-topics.js";

export const journalLanguage = (value) => (value === "de" ? "de" : "en");

const german = {
  "Continue through the Journal": "Weiter durch das Journal",
  "Earlier in the Journal": "Zuvor im Journal",
  "Independent investment research": "Unabhängige Investmentanalysen",
  "Latest publication": "Zuletzt veröffentlicht",
  "Publication timeline": "Chronik",
  "Search results": "Suchergebnisse",
  "Edition index": "Ausgabenregister",
  "This edition's German translation is not available yet.":
    "Die deutsche Übersetzung dieser Ausgabe ist noch nicht verfügbar.",
  "Published edition not found.":
    "Die veröffentlichte Ausgabe wurde nicht gefunden.",
  "Published article not found.":
    "Der veröffentlichte Artikel wurde nicht gefunden.",
  "Edition unavailable": "Ausgabe nicht verfügbar",
  "The requested edition could not be found.":
    "Die angefragte Ausgabe wurde nicht gefunden.",
  "German translation unavailable": "Deutsche Übersetzung nicht verfügbar",
  "This edition is currently available in English.":
    "Diese Ausgabe ist derzeit auf Englisch verfügbar.",
  "Read this edition in English": "Diese Ausgabe auf Englisch lesen",
  Unspecified: "Nicht angegeben",
  Deadline: "Stichtag",
  "Latest evidence": "Neuester Beleg",
  "Awaiting qualifying evidence": "Bestätigende Belege stehen aus",
  "Original passage": "Ursprüngliche Passage",
  "Original condition": "Ursprüngliche Bedingung",
  "Original edition": "Ursprüngliche Ausgabe",
  "Edition sources": "Quellen dieser Ausgabe",
  "later invalidated": "später widerlegt",
  "Conditional range": "Bedingte Wertspanne",
  through: "bis",
  "Levels & evidence": "Kursniveaus und Belege",
  "Passage & evidence": "Passage und Belege",
  "Not specified": "Nicht angegeben",
  "No qualifying evidence yet.": "Noch keine bestätigenden Belege.",
  "Related asset": "Weiterer Vermögenswert",
  "Primary asset": "Hauptvermögenswert",
  Primary: "Hauptwert",
  Related: "Weitere",
  "No published editions yet.": "Noch keine veröffentlichten Ausgaben.",
  Edition: "Ausgabe",
  "min read": "Min. Lesezeit",
  Chart: "Chart",
  Analysis: "Analyse",
  chart: "Chart",
  "research and analysis": "Recherche und Analyse",
  "Asset charts and analysis": "Charts und Analysen",
  "Explore in Reentry": "In Reentry erkunden",
  "Related reading": "Weitere Artikel",
  "Best match": "Beste Treffer",
  "Newest first": "Neueste zuerst",
  "Oldest first": "Älteste zuerst",
  Region: "Region",
  "Region A–Z": "Region A–Z",
  "Region unspecified": "Region nicht angegeben",
  "Articles by region": "Artikel nach Region",
  "Article regions": "Artikelregionen",
  "All regions": "Alle Regionen",
  "Central & South America includes Mexico and the Caribbean.":
    "Mittel- & Südamerika umfasst Mexiko und die Karibik.",
  "Country or territory": "Land oder Gebiet",
  "All countries and territories": "Alle Länder und Gebiete",
  "Company, place or topic": "Firma, Ort, Thema",
  "Geographic coverage": "Geografischer Bezug",
  "Article geography": "Geografischer Bezug",
  "Read article": "Artikel lesen",
  "Economy & policy": "Wirtschaft & Politik",
  "Couldn’t update the results. Use the search button to retry.":
    "Die Ergebnisse konnten nicht aktualisiert werden. Mit der Suchen-Schaltfläche erneut versuchen.",
  "Search articles": "Artikel suchen",
  "Search the Journal": "Im Journal suchen",
  "Ticker or keyword": "Ticker oder Suchbegriff",
  Search: "Suchen",
  "Journal categories": "Journal-Kategorien",
  "All categories": "Alle Kategorien",
  "My holdings": "Meine Positionen",
  Sort: "Sortieren",
  Apply: "Anwenden",
  article: "Artikel",
  articles: "Artikel",
  "Sign in to browse your holdings":
    "Anmelden, um Ihre Positionen zu durchsuchen",
  "No matching articles": "Keine passenden Artikel",
  "Your portfolio filter is available in your workspace.":
    "Der Portfoliofilter steht in Ihrem Arbeitsbereich zur Verfügung.",
  "Try browsing all editions or removing a search term. Holdings match the primary and related assets on each edition by ticker or ISIN.":
    "Durchsuchen Sie alle Ausgaben oder entfernen Sie einen Suchbegriff. Positionen werden anhand von Ticker oder ISIN den Hauptwerten und weiteren Vermögenswerten jeder Ausgabe zugeordnet.",
  "Try another company, ticker or keyword, or clear the filters.":
    "Versuchen Sie ein anderes Unternehmen, einen anderen Ticker oder Suchbegriff oder setzen Sie die Filter zurück.",
  "Sign in to Reentry": "Bei Reentry anmelden",
  "Browse all articles": "Alle Artikel ansehen",
  "Journal pages": "Journal-Seiten",
  Previous: "Zurück",
  Next: "Weiter",
  Page: "Seite",
  of: "von",
  "Find Journal articles": "Journal-Artikel finden",
  Filters: "Filter",
  active: "aktiv",
  "Clear filters": "Filter zurücksetzen",
  "Public journal": "Öffentliches Journal",
  "Journal tools": "Journal-Werkzeuge",
  "Open Studio": "Studio öffnen",
  "Loading editions…": "Ausgaben werden geladen…",
  "This edition has no matching mapped condition.":
    "Diese Ausgabe enthält keine passende zugeordnete Bedingung.",
  "Mapped condition": "Zugeordnete Bedingung",
  days: "Tage",
  "Open in my scenarios": "In meinen Szenarien öffnen",
  "Creates a private copy of this edition’s map on your first visit here.":
    "Beim ersten Besuch wird eine private Kopie der Szenariokarte dieser Ausgabe erstellt.",
  Retry: "Erneut versuchen",
  "All editions": "Alle Ausgaben",
  Watching: "Beobachtung",
  "Condition verified": "Bedingung bestätigt",
  "Range observed": "Spanne beobachtet",
  Invalidated: "Widerlegt",
  "Horizon elapsed": "Zeithorizont abgelaufen",
  Evidence: "Belege",
  Invalidation: "Widerlegung",
  "Verified event": "Bestätigtes Ereignis",
  "0 observations": "0 Beobachtungen",
  "Create private copy": "Private Kopie erstellen",
  "Scenario map": "Szenariokarte",
  Sources: "Quellen",
  "Mapped claim provenance": "Herkunft der zugeordneten Aussage",
  "Private draft": "Privater Entwurf",
  "Edition source links": "Quellen dieser Ausgabe",
  "Article categories": "Artikelkategorien",
  "Reading progress": "Lesefortschritt",
  "Reading settings": "Leseoptionen",
  "Reading controls": "Lesewerkzeuge",
  "Enable focused reading": "Lesefokus aktivieren",
  Focus: "Lesefokus",
  "Exit focus": "Fokus beenden",
  "Exit focused reading": "Lesefokus beenden",
  "Share article": "Artikel teilen",
  Share: "Teilen",
  "Reduce reading animations": "Leseanimationen reduzieren",
  "Reduce motion": "Bewegung reduzieren",
  "Reduced motion": "Bewegung reduziert",
  "Reduced motion follows your device preference":
    "Reduzierte Bewegung folgt Ihrer Geräteeinstellung",
  "Toggle reading animations": "Leseanimationen umschalten",
  "Private draft preview": "Vorschau des privaten Entwurfs",
  scenario: "Szenario",
  scenarios: "Szenarien",
  "Article sections": "Artikelabschnitte",
  "On this page": "Auf dieser Seite",
  "Jump to a section": "Zu einem Abschnitt springen",
  "The scenario map": "Die Szenariokarte",
  "Published editions": "Veröffentlichte Ausgaben",
  Editions: "Ausgaben",
  "Back to the journal": "Zurück zum Journal",
  "Skip to article": "Zum Artikel springen",
  Workspace: "Arbeitsbereich",
  "Independent conviction.": "Unabhängige Überzeugung.",
  "About the research": "Über die Recherche",
  Top: "Nach oben",
  "Conditions mapped to this passage": "Dieser Passage zugeordnete Bedingungen",
  "Link copied": "Link kopiert",
  Copied: "Kopiert",
  "Sharing unavailable": "Teilen nicht verfügbar",
  Results: "Ergebnisse",
  "Back to Journal results": "Zurück zu den Journal-Ergebnissen",
  "Article language": "Artikelsprache",
  Passage: "Passage",
};
export const journalText = (language, value) =>
  journalLanguage(language) === "de" ? german[value] || value : value;
export const journalTopicsFor = (language) =>
  journalLanguage(language) === "de"
    ? {
        semiconductors: "Halbleiter",
        software: "KI & Software",
        capital: "Kapitalallokation",
        policy: "Unternehmensführung & Politik",
        digital: "Digitale Vermögenswerte",
        macro: "Märkte & Makroökonomie",
        companies: "Unternehmensanalyse",
      }
    : journalTopics;

export function languageSwitch(
  language,
  hrefFor,
  availableLanguages = ["en", "de"],
) {
  const languages = ["en", "de"].filter((lang) =>
    availableLanguages.includes(lang),
  );
  if (languages.length < 2) return "";
  const destination = (lang) => {
    const href = hrefFor(lang);
    const queryAt = href.indexOf("?");
    const path = queryAt < 0 ? href : href.slice(0, queryAt);
    const query = new URLSearchParams(
      queryAt < 0 ? "" : href.slice(queryAt + 1),
    );
    query.set("lang", lang);
    return path + "?" + query;
  };
  return `<nav class="journal-language" aria-label="${journalText(language, "Article language")}">${languages.map((lang) => `<a href="${esc(destination(lang))}" lang="${lang}" hreflang="${lang}"${lang === language ? ' aria-current="true"' : ""}>${lang === "de" ? "Deutsch" : "English"}</a>`).join("")}</nav>`;
}

export function preferredJournalLanguage() {
  try {
    const stored = globalThis.localStorage?.getItem("reentry:journal-language");
    if (stored === "de" || stored === "en") return stored;
  } catch {
    // Cookies also preserve the selection when browser storage is unavailable.
  }
  try {
    const cookie = globalThis.document?.cookie
      ?.split("; ")
      .find((value) => value.startsWith("reentry-journal-language="));
    return journalLanguage(cookie?.split("=")[1]);
  } catch {
    return "en";
  }
}

export function rememberJournalLanguage(value) {
  const language = journalLanguage(value);
  try {
    globalThis.localStorage?.setItem("reentry:journal-language", language);
  } catch {
    // The URL and cookie still carry the selection.
  }
  try {
    if (globalThis.document) {
      const secure =
        globalThis.location?.protocol === "https:" ? "; Secure" : "";
      document.cookie = `reentry-journal-language=${language}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    }
  } catch {
    // Explicit language URLs keep navigation usable when cookies are disabled.
  }
  return language;
}
