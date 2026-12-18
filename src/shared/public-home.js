import { esc } from "./format.js";

export const homeTitle =
  "Reentry · Investment research and portfolio workspace";
export const homeDescription =
  "Read equity research in English and German, calculate your after-tax stock buyback price, or sign in to track your portfolio.";

export function journalEntrance(latest) {
  return `<footer class="auth-footer home-journal" data-public-journal>
    <nav aria-label="Public resources">
      <a href="/journal">Journal</a>
      <a href="/globe">Globe</a>
      <a href="/buyback-calculator">Buyback calculator</a>
      <a href="/journal/about">Methodology</a>
      <a href="/journal?lang=en" hreflang="en">English editions</a>
      <a href="/journal?lang=de" hreflang="de" lang="de">Deutsche Ausgaben</a>
    </nav>
    ${latest ? `<p class="home-latest">Latest research <a href="/journal/${encodeURIComponent(latest.slug)}">${esc(latest.title)}</a></p>` : ""}
  </footer>`;
}
