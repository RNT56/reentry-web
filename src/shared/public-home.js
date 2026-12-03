import { esc } from "./format.js";

export const homeTitle =
  "Reentry · Investment research and portfolio workspace";
export const homeDescription =
  "Read independent equity research in English and German. Explore valuation assumptions and sources, or sign in to track your portfolio and model after-tax buybacks.";

export function journalEntrance(latest) {
  const story = latest
    ? `<p class="home-latest">Latest research<br><a href="/journal/${encodeURIComponent(latest.slug)}">${esc(latest.title)}</a></p>`
    : "";
  return `<section class="auth-footer home-journal" data-public-journal aria-labelledby="public-journal-title">
    <h2 id="public-journal-title"><a href="/journal">Reentry Journal</a></h2>
    <p>Read independent equity research with valuation ranges, scenario assumptions and links to the original sources.</p>
    ${story}
    <nav aria-label="Journal editions and methodology"><a href="/journal?lang=en" hreflang="en">English editions</a><a href="/journal?lang=de" hreflang="de" lang="de">Deutsche Ausgaben</a><a href="/journal/about">Research methodology</a></nav>
  </section>`;
}
