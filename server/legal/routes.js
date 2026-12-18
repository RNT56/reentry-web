import { brandMark } from "../../src/shared/brand.js";
import { readFile } from "node:fs/promises";
import { esc } from "../../src/shared/format.js";
import { privacySections } from "./privacy.js";

const paths = ["/impressum", "/datenschutz"];
const titles = {
  de: ["Impressum", "Datenschutzerklärung"],
  en: ["Legal notice (Impressum)", "Privacy notice"],
};

function complete(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasContact(d) {
  return complete(d?.name) && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(d.email);
}

function hasPrivacyDetails(d) {
  return ["hosting", "retention", "transfers"].every(
    (field) => complete(d[field]?.de) && complete(d[field]?.en),
  );
}

function lines(value) {
  return esc(value).replaceAll("\n", "<br>");
}

export function renderLegalPage(
  path,
  language,
  d,
  incomplete = false,
  stylesheet = "/legal.css",
) {
  const de = language === "de";
  const imprint = path === "/impressum";
  const address = (name, street) =>
    `<address>${lines(name)}<br>${lines(street)}</address>`;
  const email = `<a href="mailto:${esc(d.email)}">${esc(d.email)}</a>`;
  const identity = address(
    d.name,
    d.address ||
      (de
        ? "Postanschrift derzeit nicht angegeben."
        : "Postal address currently unavailable."),
  );
  const contact = `<section><h2>${imprint ? (de ? "Anbieter" : "Publisher") : de ? "Verantwortlicher für die Datenverarbeitung" : "Data controller"}</h2>${identity}<p>${de ? "E-Mail" : "Email"} · ${email}</p></section>`;
  let sections;
  if (imprint) {
    const editorial = d.editor
      ? address(d.editor.name, d.editor.address)
      : identity;
    sections = `<section><h2>${de ? "Verantwortlich für den redaktionellen Inhalt" : "Editor responsible for the Journal"}</h2><p>§ 18 Abs. 2 Medienstaatsvertrag (MStV)</p>${editorial}</section>`;
    if (d.additionalImprint?.[language])
      sections += `<p>${lines(d.additionalImprint[language])}</p>`;
  } else {
    const pending = de
      ? "Diese Angaben stehen noch aus."
      : "These details are pending confirmation.";
    const privacy = { ...d };
    for (const key of ["hosting", "retention", "transfers"])
      privacy[key] = { [language]: d[key]?.[language] || pending };
    sections = privacySections(language, privacy)
      .map(
        ([heading, paragraph]) =>
          `<section><h2>${esc(heading)}</h2><p>${lines(paragraph)}</p></section>`,
      )
      .join("");
  }
  const notice = incomplete
    ? `<p><strong>${de ? "Vorläufige Angaben" : "Interim notice"}</strong></p>`
    : "";
  return legalDocument(path, language, notice + contact + sections, stylesheet);
}

function legalDocument(path, language, content, stylesheet = "/legal.css") {
  const de = language === "de";
  const link = (slug, lang) => slug + (lang === "en" ? "?lang=en" : "");
  const title = titles[language][paths.indexOf(path)];
  const imprint = path === "/impressum";
  const other = imprint ? 1 : 0;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="Reentry"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="format-detection" content="telephone=no"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Reentry</title><link rel="alternate" hreflang="de" href="${path}"><link rel="alternate" hreflang="en" href="${path}?lang=en"><link rel="stylesheet" href="${esc(stylesheet)}"></head><body>
<header><a href="/journal${de ? "?lang=de" : "?lang=en"}" class="legal-brand" aria-label="Reentry Journal">${brandMark()}reentry</a><nav aria-label="${de ? "Sprache" : "Language"}"><a lang="de" hreflang="de" ${de ? 'aria-current="page" ' : ""}href="${path}">Deutsch</a> · <a lang="en" hreflang="en" ${de ? "" : 'aria-current="page" '}href="${path}?lang=en">English</a></nav></header>
<main><h1>${title}</h1>${content}</main><footer><a href="${link(paths[other], language)}">${titles[language][other]}</a> · <a href="/#/settings?section=ai&amp;view=clients">${de ? "MCP einrichten" : "MCP setup"}</a></footer></body></html>`;
}

export function registerLegalRoutes(app, configPath) {
  for (const path of paths) {
    app.get(path, async (req, reply) => {
      const language = req.query.lang === "en" ? "en" : "de";
      reply
        .type("text/html; charset=utf-8")
        .header("Content-Language", language)
        .header("Cache-Control", "no-store")
        .header("Referrer-Policy", "no-referrer");
      let details;
      try {
        details = JSON.parse(await readFile(configPath, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT")
          req.log.warn("Could not read the public legal notice configuration");
      }
      if (
        !hasContact(details) ||
        (path === "/impressum" &&
          details.editor != null &&
          !(complete(details.editor.name) && complete(details.editor.address)))
      ) {
        const message =
          language === "de"
            ? "Diese Angaben stehen noch nicht zur Verfügung."
            : "These details are currently unavailable.";
        return reply
          .code(503)
          .header("X-Robots-Tag", "noindex")
          .send(
            legalDocument(
              path,
              language,
              `<p>${message}</p>`,
              app.pageAssets?.url("legal.css"),
            ),
          );
      }
      const incomplete =
        !complete(details.address) ||
        (path === "/datenschutz" && !hasPrivacyDetails(details));
      if (incomplete) reply.code(503).header("X-Robots-Tag", "noindex");
      return renderLegalPage(
        path,
        language,
        details,
        incomplete,
        app.pageAssets?.url("legal.css"),
      );
    });
  }
}
