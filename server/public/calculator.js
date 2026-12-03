import { pageAssets } from "../public/page-assets.js";
import { pageMetadata } from "../journal/discovery.js";
import { journalLanguage } from "../journal/translations.js";
import {
  calculatorBody,
  calculatorCopy,
} from "../../src/features/calculator/view.js";
import { esc } from "../../src/shared/format.js";

export function registerCalculatorRoutes(app, { origin }) {
  const assets = app.pageAssets || pageAssets();
  app.get("/buyback-calculator/", (req, reply) => {
    const language = journalLanguage(req.query.lang);
    return reply.redirect(
      "/buyback-calculator" + (language === "de" ? "?lang=de" : ""),
      301,
    );
  });
  app.get("/buyback-calculator", (req, reply) => {
    const language = journalLanguage(req.query.lang);
    const t = calculatorCopy[language];
    const path = "/buyback-calculator" + (language === "de" ? "?lang=de" : "");
    const metadata = pageMetadata({
      origin,
      path,
      title: t.title,
      description: t.description,
      language,
      graph: {
        "@type": "WebApplication",
        "@id": origin + path + "#calculator",
        name: t.heading,
        url: origin + path,
        description: t.description,
        inLanguage: language,
        applicationCategory: "FinanceApplication",
        operatingSystem: "Web browser",
        isAccessibleForFree: true,
      },
    });
    return reply
      .type("text/html; charset=utf-8")
      .header("Content-Language", language)
      .header("Cache-Control", "no-cache")
      .send(
        `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(t.title)}</title><meta name="description" content="${esc(t.description)}">${metadata}<link rel="alternate" hreflang="en" href="${esc(origin)}/buyback-calculator"><link rel="alternate" hreflang="de" href="${esc(origin)}/buyback-calculator?lang=de"><link rel="alternate" hreflang="x-default" href="${esc(origin)}/buyback-calculator"><link rel="icon" href="/favicon.svg"><link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin><meta name="theme-color" content="#101212">${assets.theme}${assets.head("calculator.css", "calculator.js")}</head><body class="public-calculator">${calculatorBody(language)}</body></html>`,
      );
  });
}
