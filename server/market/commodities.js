import { commodity } from "../../src/domain/commodities.js";
import { createRequestCache } from "./cache.js";
import { readMarketJSON, readMarketText } from "./read-json.js";
import { withHistoryPaging } from "./history-window.js";

const DAY = 86400;
const seconds = (date) => Date.parse(date) / 1000;
const unavailable = () =>
  Object.assign(Error("Commodity observations unavailable."), {
    statusCode: 502,
  });
const valid = (n) => Number.isFinite(n) && n > 0;
const monthNames = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
function day(year, month, date) {
  const m = monthNames.indexOf(month.slice(0, 3));
  if (m < 0) return NaN;
  const stamp = Date.UTC(Number(year), m, Number(date));
  return new Date(stamp).getUTCMonth() === m ? stamp / 1000 : NaN;
}

// Preserve weekday slots, including blank holiday cells, in EIA's weekly rows.
export function oilPrices(html, symbol) {
  const name = symbol === "WTI-SPOT" ? "WTI" : "Brent";
  if (
    !html.includes(name + " Spot Price FOB") ||
    !html.includes("Dollars per Barrel")
  )
    throw unavailable();
  const points = [];
  for (const row of html.split(/<tr\b/i)) {
    const start = row.match(/(\d{4}) ([A-Z][a-z]{2})-\s*(\d{1,2}) to /);
    if (!start) continue;
    const first = day(...start.slice(1));
    if (new Date(first * 1000).getUTCDay() !== 1) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([^<]*)<\/td>/gi)];
    if (cells.length !== 6) continue;
    for (let i = 1; i <= 5; i++) {
      const price = Number(cells[i][1]);
      if (Number.isFinite(price) && price !== 0)
        points.push({ time: first + (i - 1) * DAY, price });
    }
  }
  return points;
}
export function copperPrices(html, year) {
  if (
    !/<th[^>]*>date<\/th>\s*<th[^>]*>LME Copper Cash-Settlement<\/th>/i.test(
      html,
    )
  )
    throw unavailable();
  const points = [];
  for (const [, d, m, y, value] of html.matchAll(
    /<td[^>]*>(\d{1,2})\. ([A-Za-z]+) (\d{4})<\/td>\s*<td[^>]*>([\d,.]+)<\/td>/gi,
  )) {
    const price = Number(value.replaceAll(",", ""));
    if (Number(y) === year && valid(price))
      points.push({ time: day(y, m, d), price });
  }
  return points;
}
export function metalPrices(data, metal) {
  if (
    data.metal !== metal ||
    data.currency !== "USD" ||
    data.weight_unit !== "oz" ||
    !Array.isArray(data._embedded?.items)
  )
    throw unavailable();
  const points = [];
  for (const { date, weight_unit, open, high, low, close } of data._embedded
    .items) {
    if (
      weight_unit !== "oz" ||
      !valid(close) ||
      !/^\d{4}-\d\d-\d\d$/.test(date)
    )
      continue;
    const p = { time: seconds(date), price: close };
    if (
      [open, high, low].every(valid) &&
      low <= Math.min(open, close) &&
      high >= Math.max(open, close)
    )
      Object.assign(p, { open, high, low, close });
    points.push(p);
  }
  return points;
}

function weekly(points) {
  const weeks = new Map();
  for (const p of points) {
    const monday =
      Math.floor(p.time / DAY) * DAY -
      ((new Date(p.time * 1000).getUTCDay() + 6) % 7) * DAY;
    weeks.set(monday, { time: p.time, price: p.price });
  }
  return [...weeks.values()];
}

export function commodityProvider({
  fetcher = fetch,
  now = () => Math.floor(Date.now() / 1000),
} = {}) {
  const liveCache = createRequestCache({ ttl: 60000, limit: 4 });
  const cache = createRequestCache({ ttl: 900000, limit: 32 });
  async function get(url, json = false) {
    const r = await fetcher(url, {
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (!r.ok) throw unavailable();
    return json ? readMarketJSON(r) : readMarketText(r);
  }
  async function daily(spec, from, to) {
    const { symbol } = spec;
    if (symbol === "CU-CASH") {
      const year = (t) => new Date(t * 1000).getUTCFullYear();
      const all = [];
      for (let y = year(to); y >= Math.max(2000, year(from)); y--) {
        const rows = await cache("cu" + y, async () =>
          copperPrices(
            await get(
              "https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Cu_cash&year=" +
                y,
            ),
            y,
          ),
        );
        all.push(...rows);
      }
      return all;
    }
    return cache(symbol, async () => {
      if (symbol.endsWith("-SPOT")) {
        const id = symbol === "WTI-SPOT" ? "RWTC" : "RBRTE";
        return oilPrices(
          await get("https://www.eia.gov/dnav/pet/hist/" + id + "D.htm"),
          symbol,
        );
      }
      const metal = symbol.slice(0, 3);
      return metalPrices(
        await get(
          "https://goldbroker.com/api/historical-spot-prices?metal=" +
            metal +
            "&currency=USD&weight_unit=oz&include_fallback=false",
          true,
        ),
        metal,
      );
    });
  }
  // Only an open session can extend the daily series. Closed-market feeds
  // repeat the last midpoint through the weekend, which would add false bars.
  async function currentMetal(symbol) {
    const metal = symbol.slice(0, 3);
    return liveCache(symbol, async () => {
      const data = await get(
        "https://goldbroker.com/api/spot-prices?metal=" +
          metal +
          "&currency=USD&weight_unit=oz",
        true,
      );
      if (
        data.metal !== metal ||
        data.currency !== "USD" ||
        data.weight_unit !== "oz" ||
        data._embedded?.markets_closed !== 0
      )
        return null;
      const item = data._embedded.items.at(-1);
      const time = seconds(item?.date);
      if (
        item?.weight_unit !== "oz" ||
        !valid(item.mid) ||
        !valid(time) ||
        time > now() ||
        now() - time > 3600
      )
        return null;
      return { time, price: item.mid };
    });
  }
  async function history(symbol, range, window = null) {
    const spec = commodity(symbol);
    const end = window?.to ?? now();
    const days = { "1mo": 31, "3mo": 92, "1y": 365, "5y": 1825 }[range];
    if (!days || !spec) throw unavailable();
    const start = window?.from ?? end - days * DAY;
    const [rows, latest] = await Promise.all([
      daily(spec, start, end),
      !window && spec.source === "GoldBroker"
        ? currentMetal(symbol).catch(() => null)
        : null,
    ]);
    const prices = new Map();
    for (const p of rows)
      if (valid(p.time) && p.time <= end) prices.set(p.time, p);
    const sorted = [...prices.values()].sort((a, b) => a.time - b.time);
    let points = sorted.filter(
      (p) => p.time >= start && (!window || p.time < end),
    );
    if (!window && points.length < 2) throw unavailable();
    if (latest && latest.time > points.at(-1).time) {
      if (
        Math.floor(latest.time / DAY) === Math.floor(points.at(-1).time / DAY)
      )
        points.pop();
      points.push(latest);
    }
    if (range === "5y") points = weekly(points);
    return withHistoryPaging(
      {
        symbol,
        range,
        points,
        source:
          spec.source +
          (spec.source === "GoldBroker"
            ? latest
              ? " · spot midpoint"
              : " · daily close"
            : " · daily"),
        currency: "USD",
        timeZone: "UTC",
        exchange: spec.exchange,
        firstTradeTime:
          symbol === "CU-CASH" ? seconds("2000-01-01") : sorted[0]?.time,
        interval: range === "5y" ? "1wk" : "1d",
      },
      window,
    );
  }
  return {
    history,
    async quote(symbol) {
      const data = await history(symbol, "1mo");
      return {
        ...commodity(symbol),
        source: data.source,
        currency: "USD",
        ...data.points.at(-1),
        previousClose: data.points.at(-2).price,
      };
    },
  };
}
