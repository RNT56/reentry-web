import {
  languageSwitch,
  journalText,
} from "../../src/features/journal/language.js";
import { journalLanguage } from "./translations.js";
import { themePicker } from "../../src/shared/theme.js";
import { archiveURL } from "../../src/features/journal/archive-view.js";
import { journalTopics } from "../../src/domain/journal-topics.js";
import { articleMarkdown as markdownBody } from "../../src/domain/article-format.js";
import { esc } from "../../src/shared/format.js";
import { editionPath } from "../../src/features/journal/edition-list.js";

export const journalDescription =
  "Independent equity research with valuation assumptions, scenario ranges and links to the evidence behind each investment thesis.";
const iso = (value) => new Date(value).toISOString();
const xml = (value) =>
  esc(value).replace(
    /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
    "",
  );

export function pageMetadata({
  origin,
  path,
  title,
  description,
  graph,
  article,
  markdown,
  noindex = false,
}) {
  const canonical = origin + path;
  const logo = origin + "/reentry-512.png";
  const tags = [
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<link rel="alternate" type="application/rss+xml" title="Reentry Journal" href="${esc(origin)}/journal/feed.xml">`,
    `<meta name="robots" content="${noindex ? "noindex,follow" : "index,follow,max-image-preview:large"}">`,
    `<meta property="og:type" content="${article ? "article" : "website"}">`,
    `<meta property="og:site_name" content="Reentry"><meta property="og:url" content="${esc(canonical)}">`,
    `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:image" content="${esc(logo)}"><meta property="og:image:alt" content="Reentry">`,
    '<meta name="twitter:card" content="summary">',
  ];
  if (article) {
    tags.push(
      `<meta name="author" content="${esc(article.author)}"><meta property="article:published_time" content="${graph.datePublished}"><meta property="article:modified_time" content="${graph.dateModified}">`,
    );
  }
  if (markdown)
    tags.push(
      `<link rel="alternate" type="text/markdown" href="${esc(markdown)}">`,
    );
  const json = JSON.stringify({
    "@context": "https://schema.org",
    ...graph,
  }).replaceAll("<", "\\u003c");
  tags.push(`<script type="application/ld+json">${json}</script>`);
  return tags.join("\n");
}

export function journalMetadata({
  origin,
  article,
  articles,
  authorName,
  title,
  description,
  archived,
  filtered,
  category,
  page = 1,
  language = article?.language || "en",
}) {
  let path = article
    ? editionPath(article.slug, archived ? article.revision : null)
    : archiveURL(
        filtered ? { lang: language } : { category, page, lang: language },
      );
  if (article?.language === "de")
    path += (path.includes("?") ? "&" : "?") + "lang=de";
  const url = origin + path;
  const person = (name) => ({
    "@type": "Person",
    name,
    ...(name === authorName ? { url: origin + "/journal/about" } : {}),
  });
  const journal = {
    "@type": "Periodical",
    name: "Reentry Journal",
    url: origin + "/journal",
  };
  const graph = article
    ? {
        "@type": "BlogPosting",
        "@id": url + "#article",
        url,
        mainEntityOfPage: url,
        headline: article.title,
        articleSection: article.categories?.map((id) => journalTopics[id]),
        description,
        inLanguage: article.language || "en",
        author: person(article.author),
        isPartOf: journal,
        datePublished: iso(
          article.editions?.[0]?.published_at ?? article.publishedAt,
        ),
        dateModified: iso(article.publishedAt),
        about: (article.assets || [{ symbol: article.symbol }]).map((a) => ({
          "@type": "Thing",
          name: a.name || a.symbol,
          identifier: a.symbol,
        })),
        citation: article.sources
          .map((s) => s.url)
          .filter((u) => /^https:\/\//.test(u)),
      }
    : {
        "@type": "CollectionPage",
        url,
        name: title,
        description,
        inLanguage: language,
        author: person(authorName),
        mainEntity: {
          "@type": "ItemList",
          itemListElement: articles.map((a, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: a.title,
            url: origin + editionPath(a.slug),
          })),
        },
      };
  const markdown = article
    ? origin +
      editionPath(article.slug) +
      "/markdown" +
      (archived ? "?v=" + article.revision : "") +
      (article.language === "de" ? (archived ? "&" : "?") + "lang=de" : "")
    : undefined;
  const metadata = pageMetadata({
    origin,
    path,
    title,
    description,
    graph,
    article,
    markdown,
    noindex: archived || filtered,
  });
  const alternates =
    article?.availableLanguages
      ?.map((lang) => {
        const path = editionPath(
          article.slug,
          archived ? article.revision : null,
        );
        const href =
          origin +
          path +
          (lang === "de" ? (path.includes("?") ? "&" : "?") + "lang=de" : "");
        return `<link rel="alternate" hreflang="${lang}" href="${esc(href)}">`;
      })
      .join("") || "";
  return metadata + alternates;
}

export function registerDiscovery(
  app,
  { db, origin, authorName, published, categories },
) {
  // Read only the edition currently selected for publication, never working-copy fields.
  const editions =
    db.prepare(`SELECT a.slug, r.title, r.published_at, r.symbol, r.revision
    FROM articles a JOIN article_revisions r ON r.article_id=a.id AND r.revision=a.published_revision
    ORDER BY r.published_at DESC,a.slug LIMIT ?`);
  const url = (a) => origin + editionPath(a.slug);
  app.get("/robots.txt", (_req, reply) =>
    reply
      .type("text/plain; charset=utf-8")
      .send(
        `User-agent: *\nAllow: /\nDisallow: /api/\nAllow: /api/public/journal\nDisallow: /healthz\nSitemap: ${origin}/sitemap.xml\n`,
      ),
  );
  app.get("/sitemap.xml", (_req, reply) => {
    const entries = [
      { loc: origin + "/" },
      { loc: origin + "/journal" },
      { loc: origin + "/journal/about" },
      ...categories().map((category) => ({
        loc: origin + archiveURL({ category }),
      })),
      ...editions
        .all(-1)
        .map((a) => ({ loc: url(a), date: iso(a.published_at) })),
    ];
    return reply
      .type("application/xml; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.map((e) => `<url><loc>${xml(e.loc)}</loc>${e.date ? `<lastmod>${e.date}</lastmod>` : ""}</url>`).join("")}</urlset>`,
      );
  });
  app.get("/journal/feed.xml", (_req, reply) => {
    const items = editions
      .all(50)
      .map(
        (a) =>
          `<item><title>${xml(a.title)}</title><link>${xml(url(a))}</link><guid isPermaLink="true">${xml(origin + editionPath(a.slug, a.revision))}</guid><category>${xml(a.symbol)}</category><pubDate>${new Date(a.published_at).toUTCString()}</pubDate></item>`,
      )
      .join("");
    return reply
      .type("application/rss+xml; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Reentry Journal</title><link>${xml(origin)}/journal</link><description>${xml(journalDescription)}</description><language>en</language>${items}</channel></rss>`,
      );
  });
  app.get("/journal/about", (req, reply) => {
    const language = journalLanguage(
      req.query.lang ?? req.cookies?.["reentry-journal-language"],
    );
    const t = (value) => journalText(language, value);
    const german = language === "de";
    const path = "/journal/about" + (german ? "?lang=de" : "");
    const archive = "/journal?lang=" + language;
    const title = german
      ? "Das Reentry Journal lesen"
      : "How to read Reentry Journal";
    const description = german
      ? "Ein Leitfaden zu den Analysen, Bewertungsszenarien, Quellen und datierten Ausgaben von " +
        authorName +
        "."
      : "A guide to the research, valuation scenarios, sources and dated editions published by " +
        authorName +
        ".";
    const sections = german
      ? [
          [
            "Analysen von " + authorName,
            authorName +
              " schreibt über operative Ergebnisse und finanzielle Annahmen hinter Aktienbewertungen. Jede Ausgabe nennt den Autor und das Veröffentlichungsdatum. Der Recherchestichtag kennzeichnet die Informationen, die dem Autor zu diesem Zeitpunkt vorlagen.",
          ],
          [
            "Ein Szenario lesen",
            "Beginnen Sie mit den Modellannahmen. Eine Wertspanne beschreibt, was eine Aktie wert sein könnte, wenn diese Annahmen zutreffen. Die Szenariokarte verknüpft eine Bedingung mit der Passage, die sie definiert. Öffnen Sie die Belege, um zu sehen, was das Szenario widerlegen würde und welche Beobachtungen erfasst wurden.",
          ],
          [
            "Eine Ausgabe prüfen und zitieren",
            "Prüfen Sie berichtete Zahlen anhand der verlinkten Berichte oder Mitteilungen. Verwenden Sie zum Zitieren der gelesenen Fassung den Link zur nummerierten Ausgabe. Die Hauptadresse eines Artikels öffnet die aktuell veröffentlichte Ausgabe.",
          ],
        ]
      : [
          [
            "Research by " + authorName,
            authorName +
              " writes about the operating results and financial assumptions behind equity valuations. Each edition carries a byline and publication date. Its research cutoff identifies the evidence available to the author at the time.",
          ],
          [
            "Reading a scenario",
            "Start with the model inputs. A range describes what a share could be worth if those assumptions hold. The scenario map links a condition to the passage that defines it. Open Evidence to see what would invalidate the case and which observations have been recorded.",
          ],
          [
            "Checking and citing an edition",
            "Follow the sources to check a reported figure against its filing or release. To cite the version you read, use its numbered edition link. The main article address opens the current published edition.",
          ],
        ];
    const meta = pageMetadata({
      origin,
      path,
      title,
      description,
      graph: {
        "@type": "AboutPage",
        name: title,
        url: origin + path,
        description,
        inLanguage: language,
        about: {
          "@type": "Periodical",
          name: "Reentry Journal",
          url: origin + archive,
          author: { "@type": "Person", name: authorName },
        },
      },
    });
    if (req.query.lang !== undefined)
      reply.setCookie?.("reentry-journal-language", language, {
        path: "/",
        sameSite: "lax",
        maxAge: 31536000,
        secure: origin.startsWith("https:"),
      });
    return reply
      .type("text/html; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .header("Vary", "Cookie")
      .header("Content-Language", language)
      .send(
        `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${meta}<link rel="alternate" hreflang="en" href="${esc(origin)}/journal/about?lang=en"><link rel="alternate" hreflang="de" href="${esc(origin)}/journal/about?lang=de"><link rel="icon" href="/favicon.svg"><meta name="theme-color" content="#101212"><script src="/theme-init.js"></script><link rel="stylesheet" href="/style.css"><script type="module" src="/journal-cover.js"></script></head><body class="journal-experience"><div class="shell journal-shell"><header class="journal-masthead"><a href="${archive}">Reentry Journal</a><div class="journal-masthead-tools">${languageSwitch(language, () => "/journal/about")}${themePicker(undefined, language)}<a href="/">${t("Workspace")}</a></div></header><main><article class="journal-story journal-guide"><header class="journal-story-head"><h1>${esc(title)}</h1></header><div class="journal-prose">${sections.map(([heading, paragraph]) => `<h2>${esc(heading)}</h2><p>${esc(paragraph)}</p>`).join("")}<p><a href="${archive}">${german ? "Journal durchsuchen" : "Browse the journal"}</a> · <a href="/journal/feed.xml">${german ? "Per RSS abonnieren" : "Subscribe via RSS"}</a></p></div></article></main></div></body></html>`,
      );
  });
  app.get("/llms.txt", (_req, reply) => {
    const lines = [
      "# Reentry Journal",
      "",
      "> " + journalDescription,
      "",
      "## Reading the journal",
      "",
      `- [Journal](${origin}/journal): Published research by ${authorName}.`,
      `- [Research and editions](${origin}/journal/about): How to read scenarios and cite a version.`,
      `- [RSS](${origin}/journal/feed.xml): Recent public editions.`,
      `- [Sitemap](${origin}/sitemap.xml): Canonical reading URLs.`,
      `- [Journal JSON](${origin}/api/public/journal): Publication dates, tickers and revision numbers.`,
      "",
      "## Categories",
      "",
      ...categories().map(
        (category) =>
          `- [${journalTopics[category]}](${origin}${archiveURL({ category })})`,
      ),
      "",
      "## Recent research",
      "",
      ...editions
        .all(50)
        .map(
          (a) =>
            `- [${a.title.replace(/[\r\n[\]]/g, " ")}](${url(a)}/markdown): ${a.symbol}, edition ${a.revision}, ${iso(a.published_at).slice(0, 10)}.`,
        ),
    ];
    return reply
      .type("text/plain; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .send(lines.join("\n") + "\n");
  });
  app.get("/journal/:slug/markdown", (req, reply) => {
    const a = published(
      req.params.slug,
      req.query.v,
      journalLanguage(
        req.query.lang ?? req.cookies?.["reentry-journal-language"],
      ),
    );
    let canonical =
      origin +
      editionPath(a.slug, a.revision !== a.currentRevision ? a.revision : null);
    if (a.language === "de")
      canonical += (canonical.includes("?") ? "&" : "?") + "lang=de";
    const lines = [
      "# " + a.title,
      "",
      `${a.author} · ${a.symbol} · Edition ${a.revision} · ${iso(a.publishedAt).slice(0, 10)}`,
      "",
      `${a.language === "de" ? "Quelle" : "Source"}: ${canonical}`,
      "",
      markdownBody(a.body, origin),
    ];
    if (a.scenario.branches.length) {
      lines.push("", a.language === "de" ? "## Szenarien" : "## Scenario map");
      for (const b of a.scenario.branches)
        lines.push(
          "",
          "### " + b.title,
          "",
          `${b.low}–${b.high} ${b.currency} · ${b.horizonDays} ${a.language === "de" ? "Tage" : "days"} · ${b.status.status}`,
          "",
          b.condition,
          "",
          (a.language === "de" ? "Ungültig wenn: " : "Invalidation: ") +
            b.invalidation,
          "",
          "> " + b.passage,
        );
    }
    if (a.sources.length)
      lines.push(
        "",
        a.language === "de" ? "## Quellen" : "## Sources",
        "",
        ...a.sources.map((s) => `- ${s.title}: ${s.url}`),
      );
    return reply
      .type("text/markdown; charset=utf-8")
      .header("Vary", "Cookie")
      .header("Content-Language", a.language)
      .header("X-Robots-Tag", "noindex, follow")
      .header("Cache-Control", "no-cache")
      .header("Link", `<${canonical}>; rel="canonical"`)
      .send(lines.join("\n") + "\n");
  });
}
