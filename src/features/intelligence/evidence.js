import { esc } from "../../shared/format.js";

// Only presentation changes. The original source is still used for export,
// citations and reproducible requests.
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const small = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 5 });
const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});
const label = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
const present = (value) =>
  value !== null && value !== undefined && value !== "";
const partial =
  '<p class="evidence-limit">Incomplete snapshot. Open the source or collect it again to see the full record.</p>';

function valueText(value, key = "") {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (
      /^(time|fxTime|firstEvaluation|lastObservation|timestamp|.*(?:edAt|AsOf))$/.test(
        key,
      ) &&
      value >= 1e9 &&
      value < 1e14
    )
      return date.format(value < 1e11 ? value * 1000 : value);
    return (value && Math.abs(value) < 0.001 ? small : number).format(value);
  }
  if (typeof value !== "string") return "";
  if (/^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)))
    return date.format(new Date(value));
  return value;
}
const scalar = (v) => present(v) && typeof v !== "object";
const amount = (value, unit) =>
  Number.isFinite(value)
    ? [valueText(value), valueText(unit)].filter(Boolean).join(" ")
    : "";
const facts = (rows) => {
  const values = rows.filter(([, v]) => scalar(v));
  return values.length
    ? `<dl class="evidence-values">${values.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`
    : "";
};
const prose = (text) =>
  typeof text === "string" && text.trim()
    ? `<p class="evidence-prose">${esc(text)}</p>`
    : "";

function comparisons(record) {
  const pct = (value) =>
    Number.isFinite(value)
      ? value.toLocaleString("en-US", {
          style: "percent",
          maximumFractionDigits: 2,
        })
      : "—";
  const methods = record.comparisons.filter(
    (item) => item && typeof item.method === "string",
  );
  return (
    facts([
      ["Start", valueText(record.firstEvaluation, "firstEvaluation")],
      ["Through", valueText(record.lastObservation, "lastObservation")],
      ["Samples", valueText(record.sampleCount)],
      ["Initial cash", amount(record.baselineCapital, record.currency)],
      ["Order fee", amount(record.orderFee, record.currency)],
    ]) +
    (methods.length
      ? `<div class="evidence-table" tabindex="0" role="region" aria-label="Strategy comparison"><table><thead><tr><th>Method</th><th>Return</th><th>Drawdown</th><th>Orders</th><th>Fees (${esc(valueText(record.currency))})</th><th>Cash left</th></tr></thead><tbody>${methods.map((m) => `<tr><th scope="row">${esc(m.method)}</th>${[pct(m.totalReturn), pct(m.drawdown), valueText(m.orders), valueText(m.fees), valueText(m.uninvestedCash)].map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
      : "") +
    prose(record.basis) +
    (record.powerLaw || record.elliottWave2
      ? `<details><summary class="disclosure-summary">Technical assumptions</summary>${structured({ powerLaw: record.powerLaw, "Elliott wave 2": record.elliottWave2 })}</details>`
      : "")
  );
}

function structured(record, depth = 0, budget = { left: 100 }) {
  if (depth > 6 || --budget.left < 0) return "";
  if (scalar(record)) return prose(valueText(record));
  if (!record) return "";
  if (Array.isArray(record)) {
    const list = record
      .filter(present)
      .slice(0, 40)
      .map((v) => structured(v, depth + 1, budget))
      .filter(Boolean);
    return list.length
      ? `<ul class="evidence-items">${list.map((v) => `<li>${v}</li>`).join("")}</ul>` +
          (record.length > 40
            ? `<p class="evidence-limit">First 40 of ${record.length} entries</p>`
            : "")
      : "";
  }
  const values = [],
    groups = [];
  for (const [key, value] of Object.entries(record)) {
    if (!present(value) || key === "id" || key === "nodeId") continue;
    if (scalar(value)) {
      if (--budget.left < 0) break;
      if (typeof value === "string" && /^\s*[{[]\s*["{]/.test(value)) {
        groups.push([key, evidenceText(value, depth + 1, budget)]);
      } else values.push([label(key), valueText(value, key)]);
    } else {
      const body = structured(value, depth + 1, budget);
      if (body) groups.push([key, body]);
    }
  }
  return (
    facts(values) +
    groups
      .map(
        ([key, body]) =>
          `<div class="evidence-group"><strong>${esc(label(key))}</strong>${body}</div>`,
      )
      .join("")
  );
}

function describe(data, depth, budget) {
  if (!data || typeof data !== "object") return prose(valueText(data));
  if (data.series && Number.isFinite(data.value))
    return facts([
      ["Reading", amount(data.value, data.unit)],
      ["Observation", valueText(data.observationDate)],
      [
        "Change from previous",
        Number.isFinite(data.changeFromPrevious)
          ? (data.changeFromPrevious > 0 ? "+" : "") +
            amount(
              data.changeFromPrevious,
              typeof data.unit === "string" && data.unit.includes("%")
                ? "pp"
                : data.unit,
            )
          : "",
      ],
      ["Region", data.region],
      ["Provider", data.provider],
      ["Series", data.series],
      ["Status", data.status],
      ["Retrieved", valueText(data.fetchedAt, "fetchedAt")],
    ]);
  if (data.symbol && Number.isFinite(data.price))
    return facts([
      ["Last price", amount(data.price, data.currency)],
      [
        "Previous close",
        amount(data.previousClose, data.originalCurrency || data.currency),
      ],
      ["Previous close in EUR", amount(data.previousCloseEUR, "EUR")],
      ["Original price", amount(data.originalPrice, data.originalCurrency)],
      ["Market", data.exchange],
      ["Price date", valueText(data.time, "time")],
      ["FX rate", valueText(data.fxRate)],
      ["FX date", valueText(data.fxTime, "fxTime")],
      ["Source", data.source],
    ]);
  if (Array.isArray(data.comparisons)) return comparisons(data);
  if (data.metrics && typeof data.metrics === "object") {
    const rows = Object.entries(data.metrics)
      .filter(([, v]) => Number.isFinite(v?.val))
      .map(([key, v]) => [
        label(key),
        [
          amount(v.val, v.unit),
          [v.start, v.end]
            .filter(scalar)
            .map((x) => valueText(x))
            .join(" – "),
          v.form,
          v.filed && "Filed " + valueText(v.filed),
        ]
          .filter(scalar)
          .join(" · "),
      ]);
    if (rows.length) return facts(rows);
  }
  return structured(data, depth, budget);
}

export function evidenceText(input, depth = 0, budget = { left: 100 }) {
  if (depth > 6) return partial;
  let data = input;
  if (typeof data === "string") {
    const text = data
      .trim()
      .replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i, "$1");
    if (
      !/^(?:\{(?:\s*["}]|$)|\[\s*(?:["{\d\]-]|true|false|null)|"\s*[{[])/.test(
        text,
      )
    )
      return prose(input);
    try {
      data = JSON.parse(text);
    } catch {
      // Preserve source notes that start with a citation or a date.
      if (/^\[[\d.,\s–-]+\]\s*\S/.test(text)) return prose(input);
      // A clipped connector response may end mid-field. Display only complete
      // top-level scalar fields. Never infer a missing digit or a closing quote.
      const fields = [];
      const field =
        /\s*"((?:[^"\\]|\\.)+)"\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)\s*[,}]/y;
      field.lastIndex = 1;
      while (text[0] === "{" && fields.length < 15) {
        const match = field.exec(text);
        if (!match) break;
        try {
          fields.push([
            label(JSON.parse('"' + match[1] + '"')),
            valueText(JSON.parse(match[2]), match[1]),
          ]);
        } catch {
          break;
        }
      }
      return facts(fields) + partial;
    }
    if (typeof data === "string") return evidenceText(data, depth + 1, budget);
  }
  const rendered = describe(data, depth, budget);
  return rendered
    ? rendered +
        (budget.left < 0
          ? '<p class="evidence-limit">Long record · showing the first fields.</p>'
          : "")
    : '<p class="evidence-limit">No values in this snapshot.</p>';
}
