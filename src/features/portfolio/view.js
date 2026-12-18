import { workspaceURL } from "../../app/router.js";
import { money, number, counted, esc } from "../../shared/format.js";
import { icon, monogram } from "../../shared/ui.js";
import { qty, basis } from "../../domain/portfolio.js";
import { holdingCard } from "./holding-card.js";
import {
  holdingValuation,
  valuationCoverage,
  portfolioSummary,
  plannerQuote,
} from "./valuation.js";
import { transactionProgress } from "./transaction-progress.js";

function holdingHeader(holding, planning, quotes) {
  const reading = holdingValuation(holding, quotes);
  return `<header class="panel-head">
    <div class="row">
      ${monogram(holding)}
      <div>
        <h2>${esc(holding.name.replace(/\s+I$/, "").trim())}</h2>
        <p class="holding-listing">${esc(holding.symbol)} · ${esc(holding.broker)}</p>
        ${planning ? "" : `<p class="selected-position">${counted(qty(holding), "share")} · <span data-selected-value>${reading.priced ? money(reading.value) : "Unpriced"}</span></p>`}
      </div>
    </div>
    <div class="position-actions">
      <a class="${planning ? "secondary" : "primary"}" href="${esc(workspaceURL("portfolio", { asset: holding.id, view: planning ? undefined : "plan" }))}">${planning ? icon("arrowLeft") + " Position" : "Plan sale"}</a>
      <button class="icon-button position-manage" id="manage" aria-label="Manage position" title="Manage position">${icon("sliders")}</button>
    </div>
  </header>`;
}

function positionDetails(holding, quotes) {
  const reading = holdingValuation(holding, quotes);
  return `<section class="position-details" aria-label="Position details">
    <dl class="position-readout">
      <div><dt>Position value</dt><dd data-position-value>${reading.priced ? money(reading.value) : "Unpriced"}</dd></div>
      <div><dt>Shares held</dt><dd>${number(qty(holding))}</dd></div>
      <div><dt>Average cost</dt><dd>${money(basis(holding) / qty(holding))}</dd></div>
      <div><dt>Last price</dt><dd data-position-price>${reading.priced ? money(reading.price) : "—"}</dd></div>
    </dl>
    <div class="position-quote-status">
      ${holding.demo ? "" : `<p class="position-quote-note"><span data-position-source>${esc(reading.source)}</span> · <span data-position-detail>${esc(reading.detail)}</span></p>`}
      <div class="position-quote-actions">
        ${
          holding.demo
            ? ""
            : `<button class="link" data-refresh-quotes>Refresh quotes ${icon("refresh")}</button>
        <a class="link" href="${esc(workspaceURL("globe", { symbol: holding.symbol }))}">Global map ${icon("globe")}</a>`
        }
        <a class="link" data-manual-price href="${esc(workspaceURL("portfolio", { asset: holding.id, view: "plan", price: "manual" }))}">Enter sale price ${icon("arrowRight")}</a>
      </div>
    </div>
  </section>`;
}

const signed = (value) => (value >= 0 ? "+" : "") + money(value);
const tone = (value) =>
  value === null ? "" : value >= 0 ? "positive" : "negative";

export function portfolioMetrics(s) {
  return `<div class="portfolio-total">
      <div class="eyebrow" data-value-label>${s.priced && !s.full ? "Priced subtotal" : "Portfolio value"} · EUR</div>
      <div class="balance" data-number data-portfolio-value>${s.priced ? money(s.value) : "—"}</div>
    </div>
    <div class="overview-secondary">
      <div><span class="eyebrow">Vs. prior close${s.dailyCount && s.dailyCount < s.total ? ` (${s.dailyCount}/${s.total})` : ""}</span>
        <strong class="${tone(s.daily)}" data-portfolio-today>${s.daily !== null ? signed(s.daily) : "—"}</strong>
        <span class="small">${s.change !== null ? (s.change >= 0 ? "+" : "") + s.change.toFixed(2) + "%" : "No comparison"}</span>
      </div>
      <div class="cost-summary"><span class="eyebrow">Invested</span>
        <strong data-portfolio-invested>${money(s.invested)}</strong>
        <span class="small">${s.total} holding${s.total === 1 ? "" : "s"}</span>
      </div>
      <div><span class="eyebrow">Unrealized</span>
        <strong class="${tone(s.gain)}" data-portfolio-unrealized>${s.full ? signed(s.gain) : "—"}</strong>
        <span class="small" data-portfolio-return>${s.full && s.invested ? `${s.gain >= 0 ? "+" : ""}${((s.gain / s.invested) * 100).toFixed(2)}% return` : "Before tax"}</span>
      </div>
    </div>`;
}

export function pricingStatus(s) {
  return `${s.priced} of ${counted(s.total, "holding")} priced${s.retained ? ` · ${s.retained} last known` : ""}${s.demo ? " · includes demo" : ""}`;
}

export function taxSummary(s) {
  return `<p>${s.full ? "All positions" : "Priced positions only"} · ${number(s.rate)}% tax rate, 30% equity ETF exemption and €1,000 allowance assumed.${s.retained ? " Totals include last known prices." : ""}${s.converted ? " Daily change uses a constant exchange rate." : ""}</p>
    ${
      s.priced
        ? `<dl class="position-readout">
      <div><dt>Unrealized gains</dt><dd>${money(s.gains)}</dd></div>
      <div><dt>Unrealized losses</dt><dd>${money(s.losses)}</dd></div>
      <div><dt>Estimated tax</dt><dd data-tax-estimate>${money(s.tax)}</dd></div>
    </dl>`
        : ""
    }
    ${
      s.candidates.length
        ? `<p>Largest losses · ${s.candidates
            .slice(0, 4)
            .map((c) => `${esc(c.symbol)} (−${money(c.loss)})`)
            .join(" · ")}</p>`
        : ""
    }`;
}

function insights(model, summary, map) {
  return `<div class="portfolio-insights">
    <details class="valuation-coverage" id="valuation">
      <summary>Valuation coverage &amp; tax <span data-coverage-count>${summary.priced} of ${summary.total} priced</span>${icon("chevron")}</summary>
      <p>Each holding compares its latest price with the previous close on its own exchange. Trading dates can differ. Both prices use the same exchange rate.</p>
      <div data-tax-summary>${taxSummary(summary)}</div>
      <ul data-valuation-coverage>${valuationCoverage(model)}</ul>
      <button class="secondary" data-refresh-quotes>Refresh quotes ${icon("refresh")}</button>
    </details>
    <details class="exposure-panel">
      <summary>Portfolio exposure &amp; heatmap ${icon("chevron")}</summary>${map}
      <section id="portfolio-risk-strip" aria-label="Portfolio geopolitical exposure"></section>
      <a class="link" href="#/globe?preset=portfolio">Inspect on Globe ${icon("globe")}</a>
    </details>
  </div>`;
}

function saleInputs(h, model, quoteInput) {
  const scenario = model.scenario[model.selected] ?? {};
  const { settings } = model.state;
  const available = qty(h);
  const quantity = scenario.q ?? available;
  const quote = plannerQuote(h, model.quotes);
  const fees = [
    ["sf", "Sale fee (€)", scenario.sf ?? settings.sellFee],
    ["bf", "Buyback fee (€)", scenario.bf ?? settings.buyFee],
    ["allowance", "Allowance (€)", scenario.allowance ?? 0],
    ["losses", "Loss offset (€)", scenario.losses ?? 0],
  ];
  return `${transactionProgress(0)}
    <p class="transaction-next">Review the execution price, fees, tax and date before recording a sale.</p>
    <div class="planner-grid">
      <div class="trade-inputs">
        <div class="step-label">Sale estimate</div>
        <label for="sellqty">Shares to sell</label>
        <div class="input-wrap">
          <input id="sellqty" type="number" inputmode="decimal" min="0.00000001" max="${available}" step="any" value="${quantity}"><span>shares</span>
        </div>
        <input aria-label="Percentage of shares to sell" id="slider" type="range" min="1" max="100" value="${(quantity / available) * 100}">
        <div class="quantity-actions">
          <span>${number(available)} available</span>
          <div>${[25, 50, 100].map((n) => `<button data-portion="${n}" ${n === 100 ? 'id="sellall"' : ""}>${n === 100 ? "Max" : n + "%"}</button>`).join("")}</div>
        </div>
        <div class="sale-price-field">
          <label for="sellprice">Sale price per share</label>
          <div class="input-wrap">
            <input id="sellprice" type="number" inputmode="decimal" min="0.00000001" step="any" placeholder="0.00" value="${scenario.price ?? quoteInput(h)}"><span>EUR</span>
          </div>
          <div class="quote-line">
            <span title="${esc(quote.title)}">${esc(quote.caption)}</span>
            <button class="link" id="usequote" ${quote.available ? "" : "disabled"}>Use quote</button>
          </div>
          <p class="manual-price-note">Enter your expected EUR sale price. This estimate stays separate from the portfolio valuation.</p>
          <p class="error quote-error">${esc(model.quotes[h.symbol]?.error || "")}</p>
        </div>
        <details class="trade-details">
          <summary>${icon("sliders")} Fees &amp; tax <span>${h.taxRate ?? settings.rate}%</span></summary>
          <div class="form-row">
            ${fees.map(([id, label, value]) => `<div><label for="${id}">${label}</label><input id="${id}" type="number" inputmode="decimal" min="0" step="any" value="${value}"></div>`).join("")}
          </div>
        </details>
        <div class="position-context">
          <div><span>Average cost</span><b>${money(basis(h) / available)}</b></div>
          <div><span>Depot</span><b>${esc(h.broker)}</b></div>
        </div>
      </div>
      <div id="results" class="results"></div>
    </div>`;
}

export function holdingView(
  model,
  h,
  planning,
  quoteInput,
  overview = '<div class="portfolio-insights"></div>',
) {
  const history = h.demo
    ? `<p class="demo-price-note">${planning ? "Demo holding. Change the quantity or sale price to compare your buyback options." : "This example uses a fixed price. Choose Plan sale to see how fees and taxes affect your buyback price."}</p>`
    : `<section id="price-history" class="price-history asset-chart has-reference-space" aria-label="Selected asset price history">
        <div class="asset-chart-heading" aria-hidden="true"><div class="asset-readout"><span class="asset-chart-subject">${esc(h.symbol)} · Price history</span><div class="asset-price-line"><strong>—</strong></div><div class="asset-observation"></div></div></div>
        <div class="asset-chart-controls" aria-hidden="true"></div>
        <div class="asset-plot ta-plot loading-surface" role="status" aria-label="Loading price history"></div>
        <div class="asset-reference-legend"></div>
        <div class="asset-chart-caption"></div>
      </section>`;
  return `<section class="planner">
    ${holdingHeader(h, planning, model.quotes)}
    ${planning ? saleInputs(h, model, quoteInput) : ""}
    ${history}
    ${planning ? "" : positionDetails(h, model.quotes)}
    ${overview}
    ${planning || h.demo ? "" : '<section id="asset-context"></section>'}
  </section>`;
}

export function portfolioView(
  model,
  { current, quoteInput, planning = false, tabs = "", map = "" },
) {
  const h = current();
  if (!h)
    return `<header class="workspace-heading portfolio-heading"><h1>Portfolio</h1>${tabs}</header>
    <section class="welcome"><h2>Start your portfolio</h2>
      <p>Add your first purchase to track its value and plan a buyback.</p>
      <div class="welcome-actions">
        <button class="primary" id="empty-add">${icon("plus")} Add holding</button>
        <a class="secondary" href="#/explore">Research an asset ${icon("arrowRight")}</a>
        <button class="link" id="demo">Try demo</button>
      </div>
    </section>`;
  const summary = portfolioSummary(model);
  return `<h1 class="sr-only">Portfolio</h1>
    <section class="overview" aria-label="Portfolio valuation">
      <div data-portfolio-metrics>${portfolioMetrics(summary)}</div>
      <button title="Open valuation coverage and tax" class="coverage-link" aria-controls="valuation" data-show-coverage>
        <span data-portfolio-status class="${summary.retained || !summary.full ? "incomplete" : ""}">${pricingStatus(summary)}</span> ${icon("chevron")}
      </button>
    </section>
    <div class="workspace">
      <section class="holdings-panel">
        <div class="section-top">${tabs}
          <button class="icon-button ${model.busy ? "spinning" : ""}" aria-label="Refresh quotes" title="Refresh quotes" id="refresh" ${model.busy ? "disabled" : ""}>${icon("refresh")}</button>
          <button class="holdings-toggle link" aria-label="Switch holding" aria-expanded="false" aria-controls="portfolio-holdings"><span>Switch</span> ${icon("chevron")}</button>
        </div>
        <div id="portfolio-holdings" class="holdings-list">${model.state.holdings.map((a) => holdingCard(a, model)).join("")}</div>
        <button class="secondary small-button" aria-label="Add holding" id="add">${icon("plus")} Add holding</button>
      </section>
      ${holdingView(model, h, planning, quoteInput, insights(model, summary, map))}</div>`;
}
