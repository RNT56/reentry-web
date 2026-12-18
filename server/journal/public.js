import { pageAssets } from "../public/page-assets.js";
import { earlierReading, chronologicalContext } from "./continuation.js";
import {
  journalLanguage,
  journalText,
  journalTopicsFor,
  languageSwitch,
} from "../../src/features/journal/language.js";
import { editionPath } from "../../src/features/journal/edition-list.js";
import { themePicker } from "../../src/shared/theme.js";
import {
  archiveView,
  archiveURL,
  journalReturnURL,
  assetReadingLinks,
  relatedReading,
} from "../../src/features/journal/archive-view.js";
import { journalMetadata, journalDescription } from "./discovery.js";
import {
  formatArticle,
  articlePassageAnchor,
} from "../../src/domain/article-format.js";
import { workspaceURL } from "../../src/app/router.js";
import { brandMark } from "../../src/shared/brand.js";
import { icon } from "../../src/shared/icons.js";
import { esc } from "../../src/shared/format.js";
import { legalLinks } from "../../src/shared/legal-links.js";
import {
  journalCountryName,
  journalRegionsFor,
} from "../../src/domain/journal-geography.js";
import { globeTagEntries } from "../../src/domain/journal-globe.js";
import { getWorldCountriesGeo } from "../globe/world-geo.js";
import {
  assetMarks,
  editionDate,
} from "../../src/features/journal/edition-list.js";
const external = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password
      ? esc(u.href)
      : "#";
  } catch {
    return "#";
  }
};
export const stateLabels = {
  watching: "Watching",
  triggered: "Condition verified",
  observed: "Range observed",
  invalidated: "Invalidated",
  review: "Horizon elapsed",
};

function articleDescription(formatted, language) {
  if (!formatted.excerpt.endsWith("…")) return formatted.excerpt;
  const beginning = formatted.excerpt.slice(0, -1);
  const paragraph = formatted.blocks
    .filter((block) => !block.heading)
    .map((block) => block.text.replace(/\s+/gu, " ").trim())
    .find((text) => text.startsWith(beginning));
  if (!paragraph) return formatted.excerpt;
  const sentences = new Intl.Segmenter(language, { granularity: "sentence" });
  let description = "";
  for (const { segment } of sentences.segment(paragraph)) {
    const candidate = description + segment;
    // Keep a brief lead with the next sentence's context and qualifications.
    const limit = description.trim().length < 80 ? 240 : 180;
    if (description && candidate.trim().length > limit) break;
    description = candidate;
  }
  return description.trim();
}

function archivePageDescription(articles, page, language, category) {
  const dates = articles
    .map((article) => article.publishedAt)
    .filter(
      (value) => value != null && Number.isFinite(new Date(value).getTime()),
    )
    .map((value) => new Date(value).getTime());
  const symbols = [
    ...new Set(articles.map((article) => article.symbol).filter(Boolean)),
  ];
  const earliest = dates.length
    ? editionDate(Math.min(...dates), language)
    : "";
  const latest = dates.length ? editionDate(Math.max(...dates), language) : "";
  const period = earliest === latest ? earliest : `${earliest} – ${latest}`;
  const topics = symbols.slice(0, 3).join(", ");
  const more = symbols.length > 3;
  if (language === "de")
    return `Seite ${page} im Reentry Journal${category ? ` zum Thema ${category}` : ""}.${dates.length ? ` Analysen vom ${period}.` : ""}${topics ? ` Mit ${topics}${more ? " und weiteren Werten" : ""}.` : ""}`;
  return `Page ${page} of Reentry Journal${category ? ` on ${category}` : ""}.${dates.length ? ` Research editions dated ${period}.` : ""}${topics ? ` Covering ${topics}${more ? " and more" : ""}.` : ""}`;
}

function readerToolbar(t, title, backTo, preview) {
  return `<div class="journal-reading-tools" role="group" aria-label="${t("Reading controls")}">
    <a class="journal-back" data-back-to-journal href="${esc(backTo)}">${icon("arrowLeft")} Journal</a>
    <span class="journal-reading-title" data-reading-title aria-hidden="true">${esc(title)}</span>
    <div data-reading-actions hidden>
      <details class="journal-reading-options" data-reading-options>
        <summary>${icon("sliders")} <span>${t("Reading settings")}</span></summary>
        <div class="journal-reading-options-panel">
          <button type="button" data-reading-focus aria-pressed="false" title="${t("Enable focused reading")}">${t("Focus")}</button>
          <button type="button" data-reading-motion aria-pressed="false" title="${t("Reduce reading animations")}">${t("Reduce motion")}</button>
        </div>
      </details>
      ${preview ? "" : `<button type="button" data-reading-share aria-label="${t("Share article")}">${t("Share")} ${icon("arrow")}</button>`}
    </div>
  </div>`;
}

function articleGeography(article, language) {
  const { regions = [], countries = [] } = article.geography || {};
  const names = journalRegionsFor(language);
  const links = [
    ...regions
      .filter((region) => names[region])
      .map((region) => ({
        href: archiveURL({ region, lang: language }),
        label: names[region],
      })),
    ...countries.map((country) => ({
      href: archiveURL({ country, lang: language }),
      label: journalCountryName(country, language),
    })),
    ...globeTagEntries(article.globe).map((tag) => ({
      href: tag.href,
      label: tag.label,
      globe: true,
    })),
  ];
  if (!links.length) return "";
  return `<nav class="journal-story-topics journal-story-geography" aria-label="${journalText(language, "Article geography")}">${links.map(({ href, label, globe }) => `<a${globe ? ' class="is-globe-tag"' : ""} href="${esc(href)}">${esc(label)}</a>`).join("")}</nav>`;
}

export function publicDocument({
  assets = pageAssets(),
  articles = [],
  article,
  authorName,
  preview = false,
  origin,
  filtered = false,
  page = 1,
  archive,
  signedIn = false,
  related = [],
  earlier,
  archivePage = 1,
  returnTo,
  language: selectedLanguage,
  readingError,
  preserveLanguagePreference = false,
  imageDimensions,
}) {
  const language = journalLanguage(
    article?.language || selectedLanguage || archive?.filters?.lang,
  );
  const t = (value) => journalText(language, value);
  const journalTopics = journalTopicsFor(language);
  const date = (value) => editionDate(value, language);
  const backTo = returnTo
    ? journalReturnURL(returnTo, language)
    : archiveURL({ lang: language, page: archivePage }) +
      (article ? "#" + encodeURIComponent("edition-" + article.slug) : "");
  const category = archive?.filters?.category;
  const title = readingError
    ? `${t(readingError.title)} · Reentry Journal`
    : article
      ? article.title
      : `${category ? journalTopics[category] + " · Reentry Journal" : "Reentry Journal · " + (language === "de" ? "Investmentanalysen von " : "Investment research by ") + authorName}${page > 1 ? " · " + t("Page") + " " + page : ""}`;
  let content;
  let formatted;
  let description = category
    ? language === "de"
      ? `Analysen zum Thema ${journalTopics[category]} im Reentry Journal mit Unternehmen, Bewertungsannahmen und Quellen zu jeder Ausgabe.`
      : `Explore ${journalTopics[category].toLowerCase()} research in Reentry Journal, including the companies, valuation assumptions and sources behind each edition.`
    : language === "de"
      ? "Unabhängige Investmentanalysen mit nachvollziehbaren Szenarien, Bewertungsannahmen und Quellen."
      : journalDescription;
  if (!article && page > 1)
    description = archivePageDescription(
      archive?.articles || articles,
      page,
      language,
      journalTopics[category],
    );
  if (readingError) {
    description = t(readingError.message);
    content = `<section class="journal-no-matches" role="alert"><h1>${t(readingError.title)}</h1><p>${t(readingError.message)}</p>${readingError.englishURL ? `<p><a href="${esc(readingError.englishURL)}">${t("Read this edition in English")} ${icon("arrowRight")}</a></p>` : ""}<a href="${esc(archiveURL({ lang: language }))}">${t("Back to the journal")} ${icon("arrowRight")}</a></section>`;
  } else if (article) {
    const continuation =
      !preview && chronologicalContext(returnTo) ? earlier : undefined;
    const otherReading = continuation
      ? related.filter((item) => item.slug !== continuation.slug)
      : related;
    formatted = formatArticle(article.body, {
      language,
      imageDimensions,
      countriesGeo: getWorldCountriesGeo(),
    });
    description = articleDescription(formatted, language) || description;
    const sections = formatted.sections.map((s) => ({ ...s, label: s.text }));
    const passageAnchors = new Map(
      article.scenario.branches.map((branch) => [
        branch.passage,
        articlePassageAnchor(article.body, branch.passage, formatted),
      ]),
    );
    const passageId = (passage) => passageAnchors.get(passage);
    const minutes = formatted.minutes;
    const privateLink = (b) =>
      esc(
        "/" +
          workspaceURL("journal", {
            article: article.slug,
            edition: article.revision,
            branch: b.eventKey,
            lang: language === "de" ? language : undefined,
          }),
      );
    const branch = (b, i) =>
      `<section class="journal-scenario" data-state="${esc(b.status.status)}" id="scenario-${i + 1}"><div class="journal-scenario-top"><span>${String(i + 1).padStart(2, "0")}</span><span class="state-${esc(b.status.status)}">${esc(t(stateLabels[b.status.status]))}</span></div><h3>${esc(b.title)}</h3><div class="journal-scenario-range">${Number(b.low).toLocaleString(language === "de" ? "de-DE" : "en-GB")}<span>–</span>${Number(b.high).toLocaleString(language === "de" ? "de-DE" : "en-GB")}<small>${esc(b.currency)}</small></div><p>${esc(b.condition)}</p><div class="journal-scenario-horizon">${b.horizonDays}d</div>${b.passage && passageId(b.passage) ? `<a class="journal-passage-link" href="#${passageId(b.passage)}"><blockquote>${esc(b.passage)}</blockquote><span>${icon("arrowUpLeft")} ${t("Passage")}</span></a>` : ""}<details><summary>${t("Evidence")}</summary><div class="journal-invalidation"><span>${t("Invalidation")}</span><p>${esc(b.invalidation)}</p></div>${
        article.scenario.observations
          .filter((o) => b.status.evidence.includes(o.id))
          .map(
            (o) =>
              `<a class="journal-evidence" href="${external(o.url)}" rel="noopener noreferrer" target="_blank"><span>${esc(o.source)}</span><time>${date(o.occurredAt)}</time><b>${o.kind === "price" ? esc(o.value) + " " + esc(o.currency) : t("Verified event")} ${icon("arrow")}</b></a>`,
          )
          .join("") ||
        `<span class="journal-evidence-empty">${t("0 observations")}</span>`
      }</details>${preview ? "" : `<a class="journal-private-link" href="${privateLink(b)}">${t("Create private copy")} ${icon("arrowRight")}</a>`}</section>`;
    const contents =
      sections.map((s) => `<a href="#${s.id}">${esc(s.label)}</a>`).join("") +
      (article.scenario.branches.length
        ? `<a href="#scenario-map">${t("Scenario map")}</a>`
        : "") +
      (article.sources.length
        ? `<a href="#article-sources">${t("Sources")}</a>`
        : "");
    const blockStarts = formatted.blocks.map((block) =>
      formatted.html.lastIndexOf(
        "<",
        formatted.html.indexOf(`id="${block.id}"`),
      ),
    );
    const prose = formatted.blocks
      .map((block, index) => {
        const claims = article.scenario.branches
          .map((item, branchIndex) => ({ item, branchIndex }))
          .filter(
            ({ item }) => item.passage && passageId(item.passage) === block.id,
          );
        const content = formatted.html.slice(
          blockStarts[index],
          blockStarts[index + 1],
        );
        if (!claims.length) return content;
        return (
          content +
          `<nav class="passage-conditions" aria-label="${t("Mapped claim provenance")}"><span class="claim-byline">${esc(article.author)} · ${preview ? t("Private draft") : t("Edition") + " " + article.revision} · ${date(article.publishedAt)}</span>${claims.map(({ item, branchIndex }) => `<div class="claim-condition"><a href="#scenario-${branchIndex + 1}"><span>${t("Mapped condition")}</span>${esc(item.title)}</a>${preview ? "" : `<a class="claim-private" href="${privateLink(item)}">${t("Create private copy")} ${icon("arrowRight")}</a>`}</div>`).join("")}${article.sources.length ? `<details class="claim-sources"><summary>${t("Edition source links")} · ${article.sources.length}</summary>${article.sources.map((source) => `<a href="${external(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)} ${icon("arrowUpRight")}</a>`).join("")}</details>` : ""}</nav>`
        );
      })
      .join("");
    const categoryLinks = article.categories?.length
      ? `<nav aria-label="${t("Article categories")}" class="journal-story-topics">${article.categories.map((k) => `<a href="${esc(archiveURL({ category: k, lang: language }))}">${esc(journalTopics[k])}</a>`).join("")}</nav>`
      : "";

    const editionLinks = article.editions
      .map((edition) => {
        const available = edition.availableLanguages || ["en", "de"];
        const selected = available.includes(language) ? language : "en";
        let href = editionPath(
          article.slug,
          edition.revision,
          returnTo ? backTo.replace(/^\/#/, "#") : undefined,
          selected,
        );
        if (selected !== language)
          href += (href.includes("?") ? "&" : "?") + "lang=" + selected;
        return `<a href="${esc(href)}" hreflang="${selected}" ${edition.revision === article.revision ? 'aria-current="page"' : ""}>${String(edition.revision).padStart(2, "0")}<time>${date(edition.published_at)}</time>${selected !== language ? '<small lang="en">English</small>' : ""}</a>`;
      })
      .join("");
    const articleContext = `${categoryLinks}${articleGeography(article, language)}${signedIn && !preview ? assetReadingLinks(article) : ""}${!preview && (article.globe?.nodes?.length || article.globe?.theaters?.length || article.symbol) ? `<section class="journal-live-globe" data-journal-live-globe="${esc(article.slug)}" hidden></section>` : ""}`;
    content = `${readerToolbar(t, article.title, backTo, preview)}<article class="journal-story"><header class="journal-story-head">
      ${assetMarks(article, language)}
      <div class="journal-story-meta"><span>${!preview && article.author === authorName ? `<a href="/journal/about${language === "de" ? "?lang=de" : ""}#author">${esc(article.author)}</a>` : esc(article.author)}</span><time datetime="${new Date(article.publishedAt).toISOString()}">${date(article.publishedAt)}</time><span>${minutes} min</span></div><h1>${esc(article.title)}</h1><div class="journal-story-rule"><span>${preview ? t("Private draft preview") : t("Edition") + " " + article.revision}</span><span>${article.scenario.branches.length ? `${article.scenario.branches.length} ${t(article.scenario.branches.length === 1 ? "scenario" : "scenarios")}` : ""}</span></div>${articleContext ? `<details class="journal-story-context"><summary>${language === "de" ? "Themen und Kontext" : "Topics and context"} ${icon("chevron")}</summary>${articleContext}</details>` : ""}</header><div class="journal-reading-layout"><nav class="journal-reading-rail" aria-label="${t("Article sections")}">${contents}</nav>${contents ? `<details class="journal-mobile-contents"><summary>${t("On this page")} ${icon("chevron")}</summary><nav aria-label="${t("Jump to a section")}">${contents}</nav></details>` : ""}<div class="journal-prose" data-motion-static id="article-prose" tabindex="-1">${prose}</div></div>${article.scenario.branches.length ? `<section class="journal-map" id="scenario-map"><div class="journal-section-heading"><h2>${t("The scenario map")}</h2><span>${article.scenario.branches.length.toString().padStart(2, "0")}</span></div><div class="journal-scenarios">${article.scenario.branches.map(branch).join("")}</div></section>` : ""}${article.sources.length ? `<section class="journal-source-list" id="article-sources"><div class="journal-section-heading"><h2>${t("Sources")}</h2><span>${article.sources.length.toString().padStart(2, "0")}</span></div>${article.sources.map((s, i) => `<a href="${external(s.url)}" target="_blank" rel="noopener noreferrer"><span>${String(i + 1).padStart(2, "0")}</span><b>${esc(s.title)}</b><span>${icon("arrow")}</span></a>`).join("")}</section>` : ""}${preview ? "" : `<nav class="journal-editions" aria-label="${t("Published editions")}"><span>${t("Editions")}</span>${editionLinks}</nav>`}${preview ? "" : earlierReading(continuation, language)}${preview ? "" : relatedReading(otherReading, { language, returnTo: !returnTo ? undefined : backTo.replace(/^\/#/, "#") })}<a class="journal-return" href="${esc(backTo)}"><span>${language === "de" ? "Mehr von" : "More from"} ${esc(authorName)}</span><b>${t("Back to the journal")} ${icon("arrow")}</b></a></article>`;
  } else {
    content = archiveView(
      archive || { articles, authorName, total: articles.length },
      { signedIn },
    );
  }
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="Reentry"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="format-detection" content="telephone=no"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark light"><meta name="theme-color" content="#101212">${assets.theme}${assets.head("journal.css", article ? "journal.js" : "journal-cover.js")}${preview ? '<meta name="robots" content="noindex,nofollow,noarchive">' : ""}<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${origin && !preview ? journalMetadata({ origin, language, article, articles, authorName, title, description, filtered, category, page, formatted, imageDimensions, availableLanguages: archive?.availableLanguages, archived: article?.currentRevision != null && article.currentRevision !== article.revision }) : ""}<link rel="icon" href="/favicon.svg?v=wave"><link rel="apple-touch-icon" href="/apple-touch-icon.png"></head><body class="journal-experience${preview ? " journal-preview" : ""}"${preserveLanguagePreference ? " data-preserve-journal-language" : ""}>${article ? `<a class="journal-skip" href="#article-prose">${t("Skip to article")}</a>` : ""}${article ? '<div class="journal-progress" aria-hidden="true"></div>' : ""}<div class="shell journal-shell"><header class="journal-masthead"><a class="brand" href="${esc(archiveURL({ lang: language }))}">${brandMark()}reentry<span> / ${esc(authorName)}</span></a><div class="journal-masthead-tools">${preview ? "" : languageSwitch(language, (lang) => (article ? editionPath(article.slug, article.revision, returnTo, lang) : archiveURL({ ...archive?.filters, lang })), article?.availableLanguages || archive?.availableLanguages)}${themePicker(undefined, language)}<a href="/">${t("Workspace")} ${icon("arrow")}</a></div></header><main>${content}<footer class="journal-footer"><a href="${esc(archiveURL({ lang: language }))}">${article ? esc(authorName) + " · Reentry" : t("Independent conviction.")}</a>${preview ? "" : `<a href="/journal/about${language === "de" ? "?lang=de" : ""}">${t("About the research")}</a><a href="/journal/feed.xml${language === "de" ? "?lang=de" : ""}">RSS</a><a href="/buyback-calculator${language === "de" ? "?lang=de" : ""}">${language === "de" ? "Wiedereinstiegsrechner" : "Stock re-entry calculator"}</a>`}${legalLinks(language)}<a href="#">${icon("arrowUp")} ${t("Top")}</a></footer></main></div>${article ? '<span class="sr-only" role="status" id="journal-announcement"></span>' : ""}</body></html>`;
}
