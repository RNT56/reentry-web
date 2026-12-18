import { workspaceURL } from "../../app/router.js";
import { recordSale, recordBuyback } from "../../domain/trades.js";
import { $, money, number, counted, esc, uid, today } from "../../shared/format.js";
import { icon, monogram, modal, close, toast } from "../../shared/ui.js";
import { target } from "../../domain/reentry.js";
import { transactionProgress } from "../portfolio/transaction-progress.js";

export function saleReceipt(sale) {
  const fee = Math.max(0, sale.q * sale.price - sale.tax - sale.cash);
  return `<details class="sale-receipt"><summary>Recorded sale · ${esc(sale.date)}</summary><dl class="transaction-summary"><div><dt>Shares sold</dt><dd>${number(sale.q)}</dd></div><div><dt>Actual price per share</dt><dd>${money(sale.price)}</dd></div><div><dt>Gross proceeds</dt><dd>${money(sale.q * sale.price)}</dd></div><div><dt>Sale fee</dt><dd>${money(fee)}</dd></div><div><dt>Tax withheld</dt><dd>${money(sale.tax)}</dd></div><div><dt>Cash after tax and fee</dt><dd>${money(sale.cash)}</dd></div></dl></details>`;
}

export function buybackReceipt(sale) {
  const change = sale.rebuyQty - sale.q;
  const percent = (change / sale.q) * 100;
  return `<section class="buyback-receipt" aria-label="Completed buyback receipt"><div class="buyback-share-change"><span>Share change after buyback</span><strong class="${change >= 0 ? "positive" : "negative"}">${change > 0 ? "+" : ""}${counted(change, "share")} <small>${percent > 0 ? "+" : ""}${percent.toFixed(2)}%</small></strong></div><dl class="transaction-summary"><div><dt>Shares bought</dt><dd>${number(sale.rebuyQty)}</dd></div><div><dt>Actual buyback price</dt><dd>${money(sale.rebuyPrice)}</dd></div><div><dt>Purchase date</dt><dd>${sale.rebuyDate ? esc(sale.rebuyDate) : "Date unavailable"}</dd></div><div><dt>Buyback fee</dt><dd>${Number.isFinite(sale.rebuyFee) ? money(sale.rebuyFee) : "Not recorded"}</dd></div><div><dt>Cash remaining</dt><dd>${money(sale.leftover)}</dd></div></dl></section>`;
}

export function createActivity(model, services) {
  const { save, render, current, getResult, navigate } = services;
  function record() {
    const h = current(),
      r = getResult(),
      sc = { ...model.scenario[model.selected] };
    modal(
      `<h2>Review sale</h2><p class="sub">Check the executed price, fees and tax for ${esc(h.symbol)}.</p><form id="sale-form"><p class="note">${counted(r.q, "share")} of ${esc(h.name)} · ${esc(h.broker)}</p><div class="form-row"><div><label>Price per share (€)</label><input name="price" type="number" inputmode="decimal" min="0.00000001" step="any" value="${r.price}" required></div><div><label>Sale fee (€)</label><input name="fee" type="number" inputmode="decimal" min="0" step="any" value="${sc.sf}" required></div></div><div class="form-row"><div class="field"><label>Tax withheld (€)</label><input name="tax" type="number" inputmode="decimal" min="0" step="any" value="${r.tax}" required></div><div class="field"><label>Sale date</label><input name="date" type="date" max="${today()}" value="${today()}" required></div></div><dl class="transaction-summary transaction-form-summary" aria-live="polite"><div><dt>Gross proceeds</dt><dd data-sale-gross></dd></div><div><dt>Buyback budget</dt><dd data-sale-cash></dd></div></dl><p class="transaction-next">Recording this sale updates your holdings and starts tracking the buyback.</p><div class="error" id="sale-error" role="alert"></div><div class="actions"><button type="button" class="secondary" id="cancel-sale">Cancel</button><button class="primary">Record sale</button></div></form>`,
    );
    const form = $("#sale-form");
    function preview() {
      const price = form.elements.price.valueAsNumber;
      const fee = form.elements.fee.valueAsNumber;
      const tax = form.elements.tax.valueAsNumber;
      const gross = r.q * price;
      $("[data-sale-gross]").textContent = Number.isFinite(gross)
        ? money(gross)
        : "—";
      $("[data-sale-cash]").textContent = Number.isFinite(gross - fee - tax)
        ? money(gross - fee - tax)
        : "—";
    }
    form.oninput = preview;
    preview();
    $("#cancel-sale").onclick = close;
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        const f = new FormData(e.target);
        model.state = recordSale(model.state, {
          id: uid(),
          holdingId: h.id,
          quantity: r.q,
          price: Number(f.get("price")),
          sellFee: Number(f.get("fee")),
          buyFee: r.buyFee,
          tax: Number(f.get("tax")),
          targetGain: model.percent,
          date: String(f.get("date")),
        });
        delete model.scenario[h.id];
        save();
        close();
        navigate("activity", null, { sale: model.state.sales[0].id });
        toast("Sale recorded. Your buyback targets use the confirmed actuals.");
      } catch (err) {
        $("#sale-error").textContent = err.message;
      }
    };
  }
  function saleQuote(sale) {
    const quote = model.quotes[sale.symbol];
    if (sale.demo) return "Illustrative demo plan";
    if (
      !quote?.time ||
      !Number.isFinite(quote.price) ||
      quote.price <= 0 ||
      (quote.currency && quote.currency !== "EUR") ||
      quote.error
    )
      return "Comparable EUR quote unavailable · refresh quotes or enter your actual buyback price.";
    const limit = target(
      sale,
      sale.targetGain ?? 0,
      model.state.settings.whole,
    ).price;
    const date = new Date(quote.time * 1000);
    const reading =
      date.toISOString().slice(0, 10) < sale.date
        ? "Quote before sale"
        : quote.price <= limit
          ? "At or below target"
          : "Above target";
    const distance = date.toISOString().slice(0, 10) < sale.date || !limit
      ? "" : ` · ${money(Math.abs(quote.price - limit))} from target`;
    return reading + " · " + money(quote.price) + distance + " · " + date.toLocaleString();
  }
  function holdingForSale(sale) {
    return model.state.holdings.find(
      (h) =>
        h.symbol === sale.symbol &&
        h.broker === sale.broker &&
        !!h.demo === !!sale.demo,
    );
  }
  function saleRecord(s) {
    const completed = s.status === "complete";
    const holding = holdingForSale(s);
    const gain = s.targetGain ?? 0;
    return `<article class="history-item" data-sale-id="${esc(s.id)}"><div class="row"><div class="history-identity">${monogram(s)}<div><strong><a href="${esc(workspaceURL("activity", { sale: s.id }))}">${esc(s.name)}</a></strong><span class="small">${esc(s.symbol)} · ${esc(s.broker)}</span>${s.demo ? '<span class="demo-tag">Demo</span>' : ""}</div></div><span class="trade-state">${completed ? "Completed" : "Open buyback"}</span></div>${transactionProgress(completed ? 3 : 2)}${saleReceipt(s)}${completed ? `${buybackReceipt(s)}${holding ? `<a class="secondary" href="${esc(workspaceURL("portfolio", { asset: holding.id }))}">View holding ${icon("arrowRight")}</a>` : ""}` : `<div class="buyback-next"><span>Cash available for buyback</span><strong>${money(s.cash)}</strong><span>${gain ? "+" + number(gain) + "% shares" : "Same shares"} target · buy back at or below</span><b>${money(target(s, gain, model.state.settings.whole).price)} <small>per share</small></b></div><p class="sale-quote" data-sale-quote="${esc(s.id)}">${esc(saleQuote(s))}</p><button class="link buyback-refresh" data-refresh-quotes>Refresh quotes ${icon("refresh")}</button><div class="history-targets" aria-label="Buyback target comparison">${[0, 5, 10, ...(![0, 5, 10].includes(gain) ? [gain] : [])].map((g) => `<span>${g === 0 ? "Same shares" : "+" + g + "% shares"}<b>${money(target(s, g, model.state.settings.whole).price)}</b></span>`).join("")}</div><p class="transaction-next">Record the actual purchase to complete this buyback. The target includes ${money(s.buyFee)} estimated buyback fee.</p><button class="primary" data-rebuy="${esc(s.id)}">Record buyback ${icon("arrowRight")}</button>`}</article>`;
  }
  function activity(saleId) {
    const { sales } = model.state;
    if (!sales.length)
      return `<section class="panel"><div class="empty"><div class="large-icon">${icon("arrow")}</div><h2>No recorded sales yet</h2><p>Plan a sale from a holding, then confirm the actual execution to track its buyback.</p><a class="secondary" href="#/portfolio">Open holdings ${icon("arrowRight")}</a></div></section>`;
    const selected =
      sales.find((s) => s.id === saleId) ||
      sales.find((s) => s.status === "waiting") ||
      sales[0];
    const other = sales.filter((s) => s.id !== selected.id);
    return `<div class="buyback-board"><section class="buyback-record panel">${saleRecord(selected)}</section><section id="buyback-chart" class="buyback-chart"></section>${other.length ? `<section class="buyback-other panel"><h2>Other sale records</h2>${other.map(saleRecord).join("")}</section>` : ""}</div>`;
  }
  function rebuy(id) {
    const s = model.state.sales.find((sale) => sale.id === id);
    if (!s || s.status !== "waiting") return;
    modal(
      `<h2>Record your buyback</h2><p class="sub">${esc(s.name)} · ${money(s.cash)} available</p><form id="rebuy-form"><p class="transaction-next">Sold ${counted(s.q, "share")} on ${esc(s.date)}. Confirm the purchase details below.</p><div class="form-row"><div class="field"><label>Shares bought</label><input name="qty" type="number" inputmode="decimal" min="0.00000001" step="any" value="${s.q}" required></div><div class="field"><label>Price per share (€)</label><input name="price" type="number" inputmode="decimal" min="0.00000001" step="any" required></div></div><div class="form-row"><div><label>Buyback fee (€)</label><input name="fee" type="number" inputmode="decimal" min="0" step="any" value="${s.buyFee}" required></div><div><label>Purchase date</label><input name="date" type="date" min="${esc(s.date)}" max="${today()}" value="${today()}" required></div></div><dl class="transaction-summary transaction-form-summary" aria-live="polite"><div><dt>Total purchase cost</dt><dd data-buyback-cost>—</dd></div><div><dt>Cash remaining</dt><dd data-buyback-cash>—</dd></div><div><dt>Share change</dt><dd data-buyback-change>—</dd></div></dl><div class="error" id="rebuy-error" role="alert"></div><div class="actions"><button class="secondary" type="button" id="cancel-buyback">Cancel</button><button class="primary">Complete buyback</button></div></form>`,
    );
    const form = $("#rebuy-form");
    function preview() {
      const quantity = form.elements.qty.valueAsNumber;
      const cost =
        quantity * form.elements.price.valueAsNumber +
        form.elements.fee.valueAsNumber;
      $("[data-buyback-cost]").textContent = Number.isFinite(cost)
        ? money(cost)
        : "—";
      $("[data-buyback-cash]").textContent = Number.isFinite(cost)
        ? money(s.cash - cost)
        : "—";
      const change = quantity - s.q;
      $("[data-buyback-change]").textContent = Number.isFinite(change)
        ? `${change > 0 ? "+" : ""}${counted(change, "share")}`
        : "—";
    }
    form.oninput = preview;
    preview();
    $("#cancel-buyback").onclick = close;
    form.onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        model.state = recordBuyback(model.state, {
          saleId: id,
          quantity: Number(f.get("qty")),
          price: Number(f.get("price")),
          fee: Number(f.get("fee")),
          date: String(f.get("date")),
          holdingId: uid(),
          lotId: uid(),
        });
      } catch (error) {
        $("#rebuy-error").textContent = error.message;
        return;
      }
      save();
      close();
      render();
      const holding = holdingForSale(s);
      toast(
        "Buyback completed.",
        holding
          ? {
              actionLabel: "View holding",
              onAction: () => navigate("portfolio", holding.id),
            }
          : {},
      );
    };
  }
  return { record, rebuy, activity, saleQuote };
}
