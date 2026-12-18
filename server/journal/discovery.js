import { brandMark } from "../../src/shared/brand.js";
import { pageAssets } from "../public/page-assets.js";
import {
  languageSwitch,
  journalText,
  journalTopicsFor,
} from "../../src/features/journal/language.js";
import { journalLanguage } from "./translations.js";
import { themePicker } from "../../src/shared/theme.js";
import { archiveURL } from "../../src/features/journal/archive-view.js";
import { journalTopics } from "../../src/domain/journal-topics.js";
import {
  journalCountryName,
  journalRegionsFor,
} from "../../src/domain/journal-geography.js";
import {
  articleMarkdown as markdownBody,
  articleMedia,
  formatArticle,
} from "../../src/domain/article-format.js";
import { esc } from "../../src/shared/format.js";
import { legalLinks } from "../../src/shared/legal-links.js";
import { editionPath } from "../../src/features/journal/edition-list.js";

export const journalDescription =
  "Independent research on companies, regional economies and economic policy, with links to the evidence behind each edition.";

function placesFor(article, language) {
  const regions = journalRegionsFor(language);
  return [
    ...(article.geography?.regions || []).map((id) => ({
      "@type": "Place",
      name: regions[id],
    })),
    ...(article.geography?.countries || []).map((code) => ({
      "@type": "Country",
      name: journalCountryName(code, language),
      identifier: code,
    })),
  ];
}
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
  language = graph?.inLanguage || article?.language || "en",
  image,
  citation,
}) {
  const canonical = origin + path;
  const picture = image || {
    url: origin + "/reentry-512.png",
    alt: "Reentry",
    width: 512,
    height: 512,
  };
  const tags = [
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<link rel="alternate" type="application/rss+xml" title="Reentry Journal" href="${esc(origin)}/journal/feed.xml${language === "de" ? "?lang=de" : ""}">`,
    `<meta name="robots" content="${noindex ? "noindex,follow" : "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1"}">`,
    `<meta property="og:type" content="${article ? "article" : "website"}">`,
    `<meta property="og:site_name" content="Reentry"><meta property="og:url" content="${esc(canonical)}">`,
    `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:locale" content="${language === "de" ? "de_DE" : "en_GB"}">`,
    `<meta property="og:image" content="${esc(picture.url)}"><meta property="og:image:alt" content="${esc(picture.alt)}">`,
    ...(picture.width && picture.height
      ? [
          `<meta property="og:image:width" content="${picture.width}"><meta property="og:image:height" content="${picture.height}">`,
        ]
      : []),
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(picture.url)}"><meta name="twitter:image:alt" content="${esc(picture.alt)}">`,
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
  if (citation) tags.push(`<link rel="cite-as" href="${esc(citation)}">`);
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
  formatted,
  imageDimensions,
  availableLanguages,
}) {
  let path = article
    ? editionPath(article.slug, archived ? article.revision : null)
    : archiveURL(
        filtered ? { lang: language } : { category, page, lang: language },
      );
  if (article?.language === "de")
    path += (path.includes("?") ? "&" : "?") + "lang=de";
  const url = origin + path;
  const citation = article
    ? origin + editionPath(article.slug, article.revision, null, language)
    : undefined;
  const person = (name) => ({
    "@type": "Person",
    name,
    ...(name === authorName
      ? {
          "@id": origin + "/journal/about#author",
          url: origin + "/journal/about#author",
        }
      : {}),
  });
  const journal = {
    "@type": "Periodical",
    "@id": origin + "/journal#publication",
    name: "Reentry Journal",
    url: origin + "/journal",
  };
  let image;
  if (article) {
    try {
      const media = articleMedia(article.body).find((m) => m.type === "image");
      if (media)
        image = {
          url: origin + "/journal-media/" + encodeURIComponent(media.fileId),
          alt: media.alt,
          width: imageDimensions?.[media.fileId]?.width || media.pixelWidth,
          height: imageDimensions?.[media.fileId]?.height || media.pixelHeight,
        };
    } catch {
      // Older editions can contain a media block the current parser cannot read.
    }
    formatted ||= formatArticle(article.body, { language });
  }
  const journalURL = origin + archiveURL({ lang: language });
  const graph = article
    ? {
        "@type": "BlogPosting",
        "@id": citation + "#article",
        url,
        version: article.revision,
        mainEntityOfPage: url,
        headline: article.title,
        ...(image ? { image: image.url } : {}),
        wordCount: formatted.wordCount,
        timeRequired: `PT${formatted.minutes}M`,
        articleSection: article.categories?.map(
          (id) => journalTopicsFor(language)[id],
        ),
        description,
        inLanguage: article.language || "en",
        author: person(article.author),
        publisher: {
          "@type": "Organization",
          "@id": origin + "/#organization",
          name: "Reentry",
          url: origin,
          logo: {
            "@type": "ImageObject",
            url: origin + "/reentry-512.png",
            width: 512,
            height: 512,
          },
        },
        isPartOf: journal,
        datePublished: iso(
          article.editions?.[0]?.published_at ?? article.publishedAt,
        ),
        dateModified: iso(article.publishedAt),
        about: (
          article.assets || (article.symbol ? [{ symbol: article.symbol }] : [])
        ).map((a) => ({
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
        "@id": url + "#collection",
        url,
        name: title,
        description,
        inLanguage: language,
        author: person(authorName),
        isPartOf: journal,
        mainEntity: {
          "@type": "ItemList",
          itemListElement: articles.map((a, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: a.title,
            url: origin + editionPath(a.slug, null, null, language),
          })),
        },
      };
  if (article?.geography) {
    const places = placesFor(article, language);
    if (places.length) graph.spatialCoverage = places;
  }
  if (article || category) {
    const breadcrumb = {
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Reentry Journal",
          item: journalURL,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: article ? article.title : title.split(" · ")[0],
          item: url,
        },
      ],
    };
    if (article)
      graph.mainEntityOfPage = { "@type": "WebPage", "@id": url, breadcrumb };
    else graph.breadcrumb = breadcrumb;
  }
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
    language,
    image,
    citation,
  });
  const alternateLanguages = article?.availableLanguages ||
    availableLanguages || [language];
  const alternates =
    alternateLanguages
      ?.map((lang) => {
        const path = article
          ? editionPath(
              article.slug,
              archived ? article.revision : null,
              null,
              lang,
            )
          : archiveURL(filtered ? { lang } : { category, page, lang });
        const href = origin + path;
        return `<link rel="alternate" hreflang="${lang}" href="${esc(href)}">`;
      })
      .join("") || "";
  const defaultPath = article
    ? editionPath(article.slug, archived ? article.revision : null)
    : archiveURL(filtered ? {} : { category, page });
  const defaultAlternate = alternateLanguages.includes("en")
    ? `<link rel="alternate" hreflang="x-default" href="${esc(origin + defaultPath)}">`
    : "";
  return metadata + alternates + defaultAlternate;
}

export function registerDiscovery(
  app,
  { origin, authorName, published, archive },
) {
  const assets = app.pageAssets || pageAssets();
  const url = (article, language = article.language || "en") =>
    origin + editionPath(article.slug, null, null, language);
  app.get("/robots.txt", (_req, reply) =>
    reply
      .type("text/plain; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .send(
        `User-agent: *\nAllow: /\nDisallow: /api/\nAllow: /api/public/journal\nDisallow: /healthz\nSitemap: ${origin}/sitemap.xml\n`,
      ),
  );
  app.get("/sitemap.xml", (_req, reply) => {
    const cards = { en: archive.cards("en"), de: archive.cards("de") };
    const collections = [];
    for (const language of ["en", "de"]) {
      const counts = { "": cards[language].length };
      for (const article of cards[language])
        for (const category of article.categories)
          counts[category] = (counts[category] || 0) + 1;
      for (const [category, total] of Object.entries(counts)) {
        const pages = Math.ceil(total / 12) || 1;
        if (!total && language === "de") continue;
        for (let page = 1; page <= pages; page++)
          collections.push({ language, category, page });
      }
    }
    const collectionAlternates = new Map();
    for (const { language, category, page } of collections) {
      const key = category + ":" + page;
      if (!collectionAlternates.has(key)) collectionAlternates.set(key, []);
      collectionAlternates.get(key).push({
        language,
        href: origin + archiveURL({ lang: language, category, page }),
      });
    }
    const entries = [
      { loc: origin + "/" },
      ...["/journal/about", "/buyback-calculator"].flatMap((path) => {
        const alternates = [
          { language: "en", href: origin + path },
          { language: "de", href: origin + path + "?lang=de" },
        ];
        return alternates.map(({ href }) => ({ loc: href, alternates }));
      }),
      ...collections.map(({ language, category, page }) => ({
        loc: origin + archiveURL({ lang: language, category, page }),
        alternates: collectionAlternates.get(category + ":" + page),
      })),
      ...cards.en.flatMap((article) => {
        const alternates = article.availableLanguages.map((language) => ({
          language,
          href: url(article, language),
        }));
        return alternates.map(({ href, language }) => ({
          loc: href,
          // Translation backfills have no recorded publication timestamp.
          date: language === "en" ? iso(article.publishedAt) : undefined,
          alternates,
        }));
      }),
    ];
    return reply
      .type("application/xml; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${entries.map((e) => `<url><loc>${xml(e.loc)}</loc>${e.date ? `<lastmod>${e.date}</lastmod>` : ""}${(e.alternates || []).map((alternate) => `<xhtml:link rel="alternate" hreflang="${alternate.language}" href="${xml(alternate.href)}"/>`).join("")}</url>`).join("")}</urlset>`,
      );
  });
  app.get("/journal/feed.xml", (req, reply) => {
    const language = journalLanguage(req.query.lang);
    const german = language === "de";
    const feedURL = origin + "/journal/feed.xml" + (german ? "?lang=de" : "");
    const description = german
      ? "Unabhängige Analysen zu Unternehmen, regionalen Volkswirtschaften und Wirtschaftspolitik mit Links zu den Quellen jeder Ausgabe."
      : journalDescription;
    const items = archive
      .cards(language)
      .slice(0, 50)
      .map((a) => {
        const categories = [
          a.symbol,
          ...placesFor(a, language).map((place) => place.name),
        ].filter(Boolean);
        return `<item><title>${xml(a.title)}</title><link>${xml(url(a, language))}</link><guid isPermaLink="true">${xml(origin + editionPath(a.slug, a.revision) + (german ? "&lang=de" : ""))}</guid><description>${xml(a.excerpt)}</description>${categories.map((c) => `<category>${xml(c)}</category>`).join("")}<pubDate>${new Date(a.publishedAt).toUTCString()}</pubDate></item>`;
      })
      .join("");
    return reply
      .type("application/rss+xml; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .header("Content-Language", language)
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Reentry Journal</title><link>${xml(origin + archiveURL({ lang: language }))}</link><atom:link href="${xml(feedURL)}" rel="self" type="application/rss+xml"/><description>${xml(description)}</description><language>${language}</language>${items}</channel></rss>`,
      );
  });
  app.get("/journal/about", (req, reply) => {
    if (
      req.query.lang === undefined &&
      req.cookies?.["reentry-journal-language"] === "de"
    )
      return reply
        .header("Cache-Control", "private, no-store")
        .header("Vary", "Cookie")
        .redirect("/journal/about?lang=de");
    const language = journalLanguage(req.query.lang);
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
          [
            "Mit den Forschungsdaten arbeiten",
            "Das öffentliche JSON-Verzeichnis führt zu den Artikeln und ihren Markdown-Fassungen. In Markdown lassen sich Tabellenwerte, Quellen und die zeitlichen Annahmen eines Diagramms als Text lesen. Wer daraus eine Zahl übernimmt, sollte den Link zur nummerierten Ausgabe und die angegebene Originalquelle zusammen aufbewahren.",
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
          [
            "Working with the research data",
            "The public JSON directory links to each article and its Markdown edition. Use Markdown to read table values, source links and diagram assumptions as text. When reusing a figure, keep the numbered edition link alongside the original source so another reader can check both.",
          ],
        ];
    const meta = pageMetadata({
      origin,
      path,
      title,
      description,
      language,
      graph: {
        "@type": "AboutPage",
        name: title,
        url: origin + path,
        description,
        inLanguage: language,
        about: {
          "@type": "Periodical",
          "@id": origin + "/journal#publication",
          name: "Reentry Journal",
          url: origin + archive,
          author: {
            "@type": "Person",
            "@id": origin + "/journal/about#author",
            name: authorName,
            url: origin + "/journal/about#author",
          },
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
      .header("Link", assets.styleHint("journal.css"))
      .header("Cache-Control", "no-cache")
      .header("Vary", "Cookie")
      .header("Content-Language", language)
      .send(
        `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="Reentry"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="format-detection" content="telephone=no"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#101212">${assets.theme}${assets.head("journal.css", "journal-about.js")}<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${meta}<link rel="alternate" hreflang="en" href="${esc(origin)}/journal/about"><link rel="alternate" hreflang="x-default" href="${esc(origin)}/journal/about"><link rel="alternate" hreflang="de" href="${esc(origin)}/journal/about?lang=de"><link rel="icon" href="/favicon.svg"></head><body class="journal-experience"><div class="shell journal-shell"><header class="journal-masthead"><a class="brand" href="${archive}" aria-label="Reentry Journal">${brandMark()}reentry</a><div class="journal-masthead-tools">${languageSwitch(language, () => "/journal/about")}${themePicker(undefined, language)}<a href="/">${t("Workspace")}</a></div></header><main><article class="journal-story journal-guide"><header class="journal-story-head"><h1>${esc(title)}</h1></header><div class="journal-prose">${sections.map(([heading, paragraph], index) => `<h2${index === 0 ? ' id="author"' : ""}>${esc(heading)}</h2><p>${esc(paragraph)}</p>`).join("")}<p><a href="${archive}">${german ? "Journal durchsuchen" : "Browse the journal"}</a> · <a href="/journal/feed.xml${german ? "?lang=de" : ""}">${german ? "Per RSS abonnieren" : "Subscribe via RSS"}</a> · <a href="/api/public/journal${german ? "?lang=de" : ""}">${german ? "Artikelverzeichnis als JSON" : "Article directory in JSON"}</a></p></div></article><footer class="journal-footer">${legalLinks(language)}</footer></main></div></body></html>`,
      );
  });
  app.get("/llms.txt", (_req, reply) => {
    const cards = { en: archive.cards("en"), de: archive.cards("de") };
    const categories = [
      ...new Set(cards.en.flatMap((article) => article.categories)),
    ].sort();
    const german = new Map(cards.de.map((article) => [article.slug, article]));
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
      `- [German RSS](${origin}/journal/feed.xml?lang=de): Recent German editions.`,
      `- [Sitemap](${origin}/sitemap.xml): Canonical reading URLs.`,
      `- [Journal JSON](${origin}/api/public/journal): Publication dates, geographic coverage, associated assets and revision numbers.`,
      "",
      "## Public calculator",
      "",
      `- [After-tax stock re-entry calculator](${origin}/buyback-calculator): Formula, worked example and anonymous calculator.`,
      `- [Aktien-Wiedereinstiegsrechner](${origin}/buyback-calculator?lang=de): Rechenweg, Beispiel und Rechner auf Deutsch.`,
      "",
      "## Categories",
      "",
      ...categories.map(
        (category) =>
          `- [${journalTopics[category]}](${origin}${archiveURL({ category })})`,
      ),
      "",
      "## Recent research",
      "",
      ...cards.en
        .slice(0, 50)
        .flatMap((a) => [
          `- [${a.title.replace(/[\r\n[\]]/g, " ")}](${url(a)}/markdown): ${a.symbol ? a.symbol + ", " : ""}English, edition ${a.revision}, ${iso(a.publishedAt).slice(0, 10)}.`,
          ...(german.has(a.slug)
            ? [
                `- [${german.get(a.slug).title.replace(/[\r\n[\]]/g, " ")}](${url(a)}/markdown?lang=de): ${a.symbol ? a.symbol + ", " : ""}German, edition ${a.revision}, ${iso(a.publishedAt).slice(0, 10)}.`,
              ]
            : []),
        ]),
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
      journalLanguage(req.query.lang),
    );
    let canonical =
      origin +
      editionPath(a.slug, a.revision !== a.currentRevision ? a.revision : null);
    if (a.language === "de")
      canonical += (canonical.includes("?") ? "&" : "?") + "lang=de";
    const citation = origin + editionPath(a.slug, a.revision, null, a.language);
    const places = placesFor(a, a.language)
      .map((place) => place.name)
      .join(" · ");
    const lines = [
      "# " + a.title,
      "",
      [
        a.author,
        a.symbol,
        "Edition " + a.revision,
        iso(a.publishedAt).slice(0, 10),
      ]
        .filter(Boolean)
        .join(" · "),
      ...(places ? ["", places] : []),
      "",
      `${a.language === "de" ? "Quelle" : "Source"}: ${citation}`,
      "",
      `${a.language === "de" ? "Kanonische URL" : "Canonical URL"}: ${canonical}`,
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
      .header("Content-Language", a.language)
      .header("X-Robots-Tag", "noindex, follow")
      .header("Cache-Control", "no-cache")
      .header(
        "Link",
        `<${canonical}>; rel="canonical", <${citation}>; rel="cite-as"`,
      )
      .send(lines.join("\n") + "\n");
  });
}
