import { workspaceURL } from "../../app/router.js";
import { money, number, esc } from "../../shared/format.js";
import { icon, monogram } from "../../shared/ui.js";
import { qty, basis } from "../../domain/portfolio.js";
import { holdingCard } from "./holding-card.js";
import { holdingValuation, valuationCoverage } from "./valuation.js";
import { transactionProgress } from "./transaction-progress.js";

function holdingHeader(holding, planning) {
  return `<header class="panel-head">
    <div class="row">
      ${monogram(holding)}
      <div>
        <h2>${esc(holding.name.replace(/\s+I$/, "").trim())}</h2>
        <p class="holding-listing">${esc(holding.symbol)} · ${esc(holding.broker)}</p>
      </div>
    </div>
    <nav class="section-nav holding-views" aria-label="Holding views">
      <a href="${esc(workspaceURL("portfolio", { asset: holding.id }))}" ${!planning ? 'aria-current="page"' : ""}>Position</a>
      <a href="${esc(workspaceURL("portfolio", { asset: holding.id, view: "plan" }))}" ${planning ? 'aria-current="page"' : ""}>Plan sale</a>
    </nav>
    <button class="secondary position-manage" id="manage">${icon("sliders")} Manage position</button>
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
      <p class="position-quote-note"><span data-position-source>${esc(reading.source)}</span> · <span data-position-detail>${esc(reading.detail)}</span></p>
      <div class="position-quote-actions">
        <button class="link" data-refresh-quotes>Refresh quotes ${icon("refresh")}</button>
        <a class="link" href="${esc(workspaceURL("globe", { symbol: holding.symbol }))}">Global map ${icon("globe")}</a>
        <a class="link" data-manual-price href="${esc(workspaceURL("portfolio", { asset: holding.id, view: "plan", price: "manual" }))}">Enter sale price ${icon("arrowRight")}</a>
      </div>
    </div>
  </section>`;
}

export function portfolioView(
  model,
  { current, quoteInput, quoteLabel, planning = false },
) {
  const h = current();
  const totalBasis = model.state.holdings.reduce((s, h) => s + basis(h), 0),
    valued = model.state.holdings.filter(
      (h) => holdingValuation(h, model.quotes).priced,
    ),
    totalValue = valued.reduce(
      (s, h) => s + model.quotes[h.symbol].price * qty(h),
      0,
    ),
    full = valued.length === model.state.holdings.length && valued.length > 0;
  // Compute Today's Daily P&L when live quotes include previousClose
  let dailyDelta = 0,
    dailyBase = 0,
    dailyCount = 0;
  const taxLossCandidates = [];
  let unrealizedGains = 0,
    unrealizedLosses = 0,
    etfUnrealizedGains = 0;
  for (const item of valued) {
    const q = model.quotes[item.symbol];
    const shares = qty(item);
    const val = q.price * shares;
    const cost = basis(item);
    const diff = val - cost;
    if (diff >= 0) {
      unrealizedGains += diff;
      if (item.assetType === "ETF") etfUnrealizedGains += diff;
    } else {
      unrealizedLosses += Math.abs(diff);
      taxLossCandidates.push({
        symbol: item.symbol,
        name: item.name,
        loss: Math.abs(diff),
        assetType: item.assetType || "EQUITY",
      });
    }
    if (Number.isFinite(q.previousClose) && q.previousClose > 0) {
      dailyDelta += (q.price - q.previousClose) * shares;
      dailyBase += q.previousClose * shares;
      dailyCount++;
    }
  }
  taxLossCandidates.sort((a, b) => b.loss - a.loss);
  const effRate = (model.state.settings?.rate ?? 26.375) / 100;
  const estTaxBeforeAllowance =
    Math.max(0, unrealizedGains - etfUnrealizedGains * 0.3 - unrealizedLosses) *
    effRate;
  const history =
    '<section id="price-history" class="price-history" aria-label="Selected asset price history"></section>';
  return `<section class="overview"><div class="portfolio-total"><div class="eyebrow"><span data-value-label>${valued.length && !full ? "Priced subtotal" : "Portfolio value"}</span> <span class="currency-tag">EUR</span></div><div class="balance"><span data-number data-portfolio-value>${valued.length ? money(totalValue) : "—"}</span><span class="balance-dot"></span></div><span class="small" data-portfolio-status>${model.state.holdings.length ? valued.length + " of " + model.state.holdings.length + " holdings priced" + (model.state.holdings.some((h) => h.demo) ? " · includes demo" : "") : "No holdings yet"}</span></div><div class="overview-secondary"><div><span class="eyebrow">Invested</span><strong data-number data-portfolio-invested>${money(totalBasis)}</strong></div><div><span class="eyebrow">Unrealized</span><strong data-number data-portfolio-unrealized class="${full && totalValue >= totalBasis ? "positive" : full ? "negative" : ""}">${full ? money(totalValue - totalBasis) : "—"}</strong><span class="small" data-portfolio-return>${full && totalBasis ? `${totalValue >= totalBasis ? "+" : ""}${((totalValue / totalBasis - 1) * 100).toFixed(2)}% return` : "Before tax"}</span></div>${dailyCount > 0 && dailyBase > 0 ? `<div><span class="eyebrow">Today</span><strong class="${dailyDelta >= 0 ? "positive" : "negative"}">${dailyDelta >= 0 ? "+" : ""}${money(dailyDelta)}</strong><span class="small">${dailyDelta >= 0 ? "+" : ""}${((dailyDelta / dailyBase) * 100).toFixed(2)}% · ${dailyCount}/${valued.length}</span></div>` : ""}</div></section>${model.state.holdings.length ? `<details class="valuation-coverage"><summary>Valuation coverage &amp; German tax cockpit <span data-coverage-count>${valued.length} of ${model.state.holdings.length} priced</span></summary><p>Position values use the latest available EUR quotes. Tax estimates apply your ${number(model.state.settings?.rate ?? 26.375)}% rate (with 30% Equity-ETF Teilfreistellung &amp; €1,000 Sparer-Pauschbetrag reference).</p>${valued.length ? `<dl class="position-readout"><div><dt>Unrealized gains</dt><dd>${money(unrealizedGains)}</dd></div><div><dt>Harvestable losses</dt><dd>${money(unrealizedLosses)}</dd></div><div><dt>Est. tax (post-offset)</dt><dd>${money(Math.max(0, estTaxBeforeAllowance - 1000 * effRate))}</dd></div><div><dt>Global risk map</dt><dd><a class="link" href="#/globe?preset=portfolio">Inspect on Globe ${icon("globe")}</a></dd></div></dl>` : ""}${taxLossCandidates.length ? `<p class="small">Tax-loss harvest candidates: ${taxLossCandidates.slice(0, 4).map((c) => `${esc(c.symbol)} (−${money(c.loss)})`).join(" · ")}</p>` : ""}<ul data-valuation-coverage>${valuationCoverage(model)}</ul><button class="secondary" data-refresh-quotes>Refresh quotes ${icon("refresh")}</button></details><section id="portfolio-risk-strip" aria-label="Portfolio geopolitical exposure"></section>` : ""}${h ? `<div class="workspace"><section class="holdings-panel"><div class="section-top"><h2>Holdings <span class="count">${model.state.holdings.length.toString().padStart(2, "0")}</span></h2><button class="holdings-toggle link" aria-expanded="false" aria-controls="portfolio-holdings">Choose holding ${icon("chevron")}</button><button class="icon-button ${model.busy ? "spinning" : ""}" aria-label="Refresh quotes" title="Refresh quotes" id="refresh" ${model.busy ? "disabled" : ""}>${icon("refresh")}</button></div><div id="portfolio-holdings" class="holdings-list">${model.state.holdings.map((a) => holdingCard(a, model)).join("")}</div></section><section class="planner">
    ${holdingHeader(h, planning)}
    ${planning ? `${transactionProgress(0)}<p class="transaction-next">Estimate a sale and buyback below. Record sale confirms the actual execution price, fees, tax and date.</p><div class="planner-grid"><div class="trade-inputs"><div class="step-label">Sale estimate</div><label for="sellqty">Shares to sell</label><div class="input-wrap"><input id="sellqty" type="number" min="0.00000001" max="${qty(h)}" step="any" value="${model.scenario[model.selected]?.q ?? qty(h)}"><span>shares</span></div><input aria-label="Percentage of shares to sell" id="slider" type="range" min="1" max="100" value="${((model.scenario[model.selected]?.q ?? qty(h)) / qty(h)) * 100}"><div class="quantity-actions"><span>${number(qty(h))} available</span><div>${[25, 50, 100].map((n) => `<button data-portion="${n}" ${n === 100 ? 'id="sellall"' : ""}>${n === 100 ? "Max" : n + "%"}</button>`).join("")}</div></div><div class="sale-price-field"><label for="sellprice">Sale price per share</label><div class="input-wrap"><input id="sellprice" type="number" min="0.00000001" step="any" placeholder="0.00" value="${model.scenario[model.selected]?.price ?? quoteInput(h)}"><span>EUR</span></div><div class="quote-line"><span title="${esc(quoteLabel(h).replace(/&[^;]+;/g, " "))}">${h.demo ? "Demo price" : model.quotes[h.symbol]?.price ? `${esc(model.quotes[h.symbol].exchange || "Quote")}${model.quotes[h.symbol].converted ? " · " + esc(model.quotes[h.symbol].originalCurrency) + "→EUR" : ""} · ${new Date(model.quotes[h.symbol].time * 1000).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}` : "Manual price"}</span><button class="link" id="usequote" ${!model.quotes[h.symbol]?.price ? "disabled" : ""}>Use quote</button></div><p class="manual-price-note">Enter your expected EUR sale price. This estimate stays separate from the portfolio valuation.</p><p class="error quote-error">${model.quotes[h.symbol]?.error ? esc(model.quotes[h.symbol].error) : ""}</p></div><details class="trade-details"><summary>${icon("sliders")} Fees & tax <span>${h.taxRate ?? model.state.settings.rate}%</span></summary><div class="form-row"><div><label>Sale fee (€)</label><input id="sf" type="number" min="0" step="any" value="${model.scenario[model.selected]?.sf ?? model.state.settings.sellFee}"></div><div><label>Buyback fee (€)</label><input id="bf" type="number" min="0" step="any" value="${model.scenario[model.selected]?.bf ?? model.state.settings.buyFee}"></div><div><label>Allowance (€)</label><input id="allowance" type="number" min="0" step="any" value="${model.scenario[model.selected]?.allowance ?? 0}"></div><div><label>Loss offset (€)</label><input id="losses" type="number" min="0" step="any" value="${model.scenario[model.selected]?.losses ?? 0}"></div></div></details><div class="position-context"><div><span>Average cost</span><b>${money(basis(h) / qty(h))}</b></div><div><span>Depot</span><b>${esc(h.broker)}</b></div></div></div><div id="results" class="results"></div></div>${history}` : `${history}
    ${positionDetails(h, model.quotes)}
    <section id="asset-context"></section>`}
  </section></div>` : `<section class="welcome"><h2>Where would you like to start?</h2><div class="welcome-actions"><button class="primary" id="empty-add">${icon("plus")} Add holding</button><a class="secondary" href="#/explore">Research an asset ${icon("arrowRight")}</a><button class="link" id="demo">Try demo</button></div></section>`}`;
}
