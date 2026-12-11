// Multi-source primary institutional macroeconomic data providers.
// Zero-API-key, bounded-size, timeout-isolated connectors for:
// - ECB Data Portal (SDMX REST API: Policy Corridor, 2026 HICP, Yield Curve, €STR, Euribor, Labor, M3, Eurosystem BS)
// - Eurostat Dissemination API (Eurozone Real GDP YoY)
// - Bank for International Settlements (BIS SDMX: 11 Major Central Bank Policy Rates & Monthly CPI YoY)
// - NY Fed Markets API (EFFR & SOFR)
// - US Treasury Daily Yield Curve CSV (2Y, 10Y, 10Y-2Y)
// - US Bureau of Labor Statistics (BLS v1: CPI-U, Unemployment)
// - Federal Reserve Board DDP (H.4.1 Balance Sheet, SLOOS Bank Lending Tightening)
// - BEA & Federal Reserve via DBnomics (Core PCE, Real GDP, M2, Broad Dollar)
// - Bank of England IADB & UK ONS (BoE Bank Rate, UK 10Y Gilt, Monthly UK CPI YoY)
// - Japan Ministry of Finance (JGB Yield Curve 10Y)
// - CBOE (Daily VIX) & US Treasury OFR (Financial Stress Index)
// - FRED Edge-Cached CSV (BAMLH0A0HYM2 High-Yield OAS, NFCI, Brent FOB & universal fallback)

const UA = "Reentry-Macro-Intelligence/2.0 (contact@reentry.app)";

const MONTHS = Object.freeze({
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
  JANUARY: "01",
  FEBRUARY: "02",
  MARCH: "03",
  APRIL: "04",
  JUNE: "06",
  JULY: "07",
  AUGUST: "08",
  SEPTEMBER: "09",
  OCTOBER: "10",
  NOVEMBER: "11",
  DECEMBER: "12",
});

export function normalizePeriodDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s) {
      return s;
    }
    return null;
  }

  // YYYY-MM
  if (/^\d{4}-\d{2}$/.test(s)) {
    return normalizePeriodDate(`${s}-01`);
  }

  // YYYY-Qn or YYYYQn
  const qm = s.match(/^(\d{4})-?Q([1-4])$/i);
  if (qm) {
    const m = String((Number(qm[2]) - 1) * 3 + 1).padStart(2, "0");
    return `${qm[1]}-${m}-01`;
  }

  // ISO Week: YYYY-Www (map to Wednesday of that ISO week)
  const wm = s.match(/^(\d{4})-W(\d{2})$/i);
  if (wm) {
    const year = Number(wm[1]);
    const week = Number(wm[2]);
    if (week >= 1 && week <= 53) {
      const jan4 = new Date(Date.UTC(year, 0, 4));
      const dayOfWeek = jan4.getUTCDay() || 7;
      const mondayW1 = new Date(jan4.getTime() - (dayOfWeek - 1) * 86_400_000);
      const wed = new Date(mondayW1.getTime() + ((week - 1) * 7 + 2) * 86_400_000);
      return wed.toISOString().slice(0, 10);
    }
    return null;
  }

  // US MM/DD/YYYY (Treasury, CBOE, Chicago Fed)
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) {
    return normalizePeriodDate(
      `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`,
    );
  }

  // Slash YYYY/M/D (Japan MOF)
  const jp = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (jp) {
    return normalizePeriodDate(
      `${jp[1]}-${jp[2].padStart(2, "0")}-${jp[3].padStart(2, "0")}`,
    );
  }

  // BoE: DD Mon YYYY (e.g. "09 Dec 2026")
  const boe = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (boe) {
    const m = MONTHS[boe[2].toUpperCase()];
    if (m) return normalizePeriodDate(`${boe[3]}-${m}-${boe[1].padStart(2, "0")}`);
  }

  // UK ONS: "2026 OCT"
  const ons = s.match(/^(\d{4})\s+([A-Za-z]{3,9})$/);
  if (ons) {
    const m = MONTHS[ons[2].toUpperCase()];
    if (m) return `${ons[1]}-${m}-01`;
  }

  return null;
}

export function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function dedupeAndSortPoints(points, { nowMs = Date.now(), years = 6 } = {}) {
  const cutoff = new Date(nowMs);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
  // Keep 1 extra year before cutoff so YoY transforms always have a prior-year anchor
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const minDate = cutoff.toISOString().slice(0, 10);
  const byDate = new Map();
  for (const p of points || []) {
    if (!p || !p.date) continue;
    const val = Number(p.value);
    if (!Number.isFinite(val)) continue;
    const ms = Date.parse(p.date);
    if (!Number.isFinite(ms) || ms > nowMs + 86_400_000) continue;
    if (p.date < minDate) continue;
    byDate.set(p.date, { date: p.date, value: val });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchBounded(fetcher, url, { maxBytes = 2_500_000, timeoutMs = 8500, headers = {}, method = "GET", body = undefined, redirect = "follow" } = {}) {
  const response = await fetcher(url, {
    method,
    body,
    redirect,
    signal: AbortSignal.timeout(Math.max(100, timeoutMs)),
    headers: { "User-Agent": UA, Accept: "*/*", ...headers },
  });
  if (!response.ok) {
    await response.body?.cancel?.();
    throw Error(`Upstream HTTP ${response.status}`);
  }
  const reader = response.body?.getReader?.();
  if (!reader) return response.text();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) throw Error("Upstream payload exceeded limit");
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Parse ECB SDMX CSV (detail=dataonly&format=csvdata) grouped by KEY column
export function parseEcbSdmxCsv(csv, { nowMs = Date.now() } = {}) {
  const lines = String(csv || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  if (lines.length < 2) return {};
  const hdr = parseCsvLine(lines[0]);
  const iKey = hdr.indexOf("KEY");
  const iPeriod = hdr.indexOf("TIME_PERIOD");
  const iVal = hdr.indexOf("OBS_VALUE");
  if (iPeriod < 0 || iVal < 0) return {};
  const grouped = {};
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const key = iKey >= 0 ? cols[iKey]?.trim() : "default";
    const date = normalizePeriodDate(cols[iPeriod]);
    const raw = cols[iVal]?.trim();
    if (!key || !date || !raw || raw === "NaN" || raw === ".") continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    (grouped[key] ||= []).push({ date, value: val });
  }
  for (const k of Object.keys(grouped)) {
    grouped[k] = dedupeAndSortPoints(grouped[k], { nowMs });
  }
  return grouped;
}

// Parse BIS SDMX CSV (detail=dataonly&format=csv) grouped by REF_AREA
export function parseBisSdmxCsv(csv, { nowMs = Date.now() } = {}) {
  const lines = String(csv || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  if (lines.length < 2) return {};
  const hdr = parseCsvLine(lines[0]);
  const iArea = hdr.indexOf("REF_AREA");
  const iPeriod = hdr.indexOf("TIME_PERIOD");
  const iVal = hdr.indexOf("OBS_VALUE");
  if (iArea < 0 || iPeriod < 0 || iVal < 0) return {};
  const grouped = {};
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const area = cols[iArea]?.trim();
    const date = normalizePeriodDate(cols[iPeriod]);
    const raw = cols[iVal]?.trim();
    if (!area || !date || !raw || raw === "NaN" || raw === ".") continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    (grouped[area] ||= []).push({ date, value: val });
  }
  for (const k of Object.keys(grouped)) {
    grouped[k] = dedupeAndSortPoints(grouped[k], { nowMs });
  }
  return grouped;
}

// ── 1. ECB Data Portal Batch Loader (12 core Eurozone series in 6 batched SDMX calls) ──
export async function loadEcbBatch(fetcher, nowMs = Date.now()) {
  const startYear = new Date(nowMs).getUTCFullYear() - 6;
  const startDate = `${startYear}-01-01`;
  const startMonth = `${startYear}-01`;
  const base = "https://data-api.ecb.europa.eu/service/data";

  const queries = [
    {
      name: "fm_rates",
      url: `${base}/FM/B.U2.EUR.4F.KR.DFR+MRR_FR+MLFR.LEV?startPeriod=${startDate}&detail=dataonly&format=csvdata`,
    },
    {
      name: "hicp",
      url: `${base}/HICP/M.U2.N.000000+XEF000.4D0.ANR?startPeriod=${startMonth}&detail=dataonly&format=csvdata`,
    },
    {
      name: "yc",
      url: `${base}/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y+SR_2Y?startPeriod=${startDate}&detail=dataonly&format=csvdata`,
    },
    {
      name: "estr",
      url: `${base}/EST/B.EU000A2X2A25.WT?startPeriod=${startDate}&detail=dataonly&format=csvdata`,
    },
    {
      name: "macro_extra",
      url: `${base}/LFSI/M.U2.S.UNEHRT.TOTAL0.15_74.T?startPeriod=${startMonth}&detail=dataonly&format=csvdata`,
    },
    {
      name: "m3",
      url: `${base}/BSI/M.U2.Y.V.M30.X.I.U2.2300.Z01.A?startPeriod=${startMonth}&detail=dataonly&format=csvdata`,
    },
    {
      name: "bs",
      url: `${base}/ILM/W.U2.C.T000000.Z5.Z01?startPeriod=${startYear}-W01&detail=dataonly&format=csvdata`,
    },
    {
      name: "euribor",
      url: `${base}/FM/M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA?startPeriod=${startMonth}&detail=dataonly&format=csvdata`,
    },
  ];

  const settled = await Promise.allSettled(
    queries.map((q) =>
      fetchBounded(fetcher, q.url, {
        maxBytes: 1_500_000,
        timeoutMs: 8500,
        headers: { Accept: "text/csv" },
      }).then((csv) => parseEcbSdmxCsv(csv, { nowMs })),
    ),
  );

  const merged = {};
  for (const r of settled) {
    if (r.status === "fulfilled" && r.value) {
      Object.assign(merged, r.value);
    }
  }

  const out = {};
  const mapKey = (id, ecbKey, sourceUrl, extra = {}) => {
    const pts = merged[ecbKey];
    if (pts?.length) {
      out[id] = {
        points: pts,
        provider: "ECB Data Portal",
        providerKey: "ecb",
        source: sourceUrl,
        ...extra,
      };
    }
  };

  const ecbPortal = (series) =>
    `https://data.ecb.europa.eu/data/datasets/${series.split(".")[0]}/${series}`;

  mapKey("ECBDFR", "FM.B.U2.EUR.4F.KR.DFR.LEV", ecbPortal("FM.B.U2.EUR.4F.KR.DFR.LEV"));
  mapKey("ECBMRR", "FM.B.U2.EUR.4F.KR.MRR_FR.LEV", ecbPortal("FM.B.U2.EUR.4F.KR.MRR_FR.LEV"));
  mapKey("ECBMLFR", "FM.B.U2.EUR.4F.KR.MLFR.LEV", ecbPortal("FM.B.U2.EUR.4F.KR.MLFR.LEV"));
  mapKey("CP0000EZ19M086NEST", "HICP.M.U2.N.000000.4D0.ANR", ecbPortal("HICP.M.U2.N.000000.4D0.ANR"), { alreadyYoy: true });
  mapKey("EUHICPCORE", "HICP.M.U2.N.XEF000.4D0.ANR", ecbPortal("HICP.M.U2.N.XEF000.4D0.ANR"), { alreadyYoy: true });
  mapKey("EU10Y", "YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y", ecbPortal("YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y"));
  mapKey("EU2Y", "YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y", ecbPortal("YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y"));
  mapKey("ECBESTR", "EST.B.EU000A2X2A25.WT", ecbPortal("EST.B.EU000A2X2A25.WT"));
  mapKey("EUUNRATE", "LFSI.M.U2.S.UNEHRT.TOTAL0.15_74.T", ecbPortal("LFSI.M.U2.S.UNEHRT.TOTAL0.15_74.T"));
  mapKey("EUM3", "BSI.M.U2.Y.V.M30.X.I.U2.2300.Z01.A", ecbPortal("BSI.M.U2.Y.V.M30.X.I.U2.2300.Z01.A"));
  mapKey("ECBBS", "ILM.W.U2.C.T000000.Z5.Z01", ecbPortal("ILM.W.U2.C.T000000.Z5.Z01"));
  mapKey("EURIBOR3M", "FM.M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA", ecbPortal("FM.M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA"));

  // Exact analytical Eurozone AAA Yield Curve Slope (10Y - 2Y)
  if (out.EU10Y?.points?.length && out.EU2Y?.points?.length) {
    const by2Y = new Map(out.EU2Y.points.map((p) => [p.date, p.value]));
    const spread = [];
    for (const p10 of out.EU10Y.points) {
      const v2 = by2Y.get(p10.date);
      if (Number.isFinite(v2)) {
        spread.push({ date: p10.date, value: Number((p10.value - v2).toFixed(4)) });
      }
    }
    if (spread.length) {
      out.EU10Y2Y = {
        points: spread,
        provider: "ECB Data Portal",
        providerKey: "ecb",
        source: ecbPortal("YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y"),
      };
    }
  }

  return out;
}

// ── 2. Eurostat Official Dissemination API (Eurozone Real GDP YoY) ──────────
export async function loadEurostatBatch(fetcher, nowMs = Date.now()) {
  const out = {};
  try {
    const raw = await fetchBounded(
      fetcher,
      "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/namq_10_gdp?geo=EA20&unit=CLV_PCH_SM&na_item=B1GQ&s_adj=SCA&lastTimePeriod=28",
      { maxBytes: 400_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    );
    const json = JSON.parse(raw);
    const timeIndex = json?.dimension?.time?.category?.index || {};
    const values = json?.value || {};
    const pts = [];
    for (const [period, idx] of Object.entries(timeIndex)) {
      const val = Number(values[String(idx)]);
      const date = normalizePeriodDate(period);
      if (date && Number.isFinite(val)) pts.push({ date, value: val });
    }
    const sorted = dedupeAndSortPoints(pts, { nowMs });
    if (sorted.length) {
      out.EUGDP = {
        points: sorted,
        provider: "Eurostat",
        providerKey: "eurostat",
        source: "https://ec.europa.eu/eurostat/databrowser/view/namq_10_gdp/default/table",
      };
    }
  } catch {
    // Graceful degradation.
  }
  return out;
}

// ── 3. BIS SDMX Batch Loader (11 Central Bank Policy Rates + 11 Monthly CPIs) ──
const BIS_AREAS = "US+XM+GB+JP+CN+CH+AU+CA+KR+IN+BR";

export async function loadBisBatch(fetcher, nowMs = Date.now()) {
  const startYear = new Date(nowMs).getUTCFullYear() - 6;
  const recent90d = new Date(nowMs - 95 * 86_400_000).toISOString().slice(0, 10);

  const [cbM, cbD, cpiM] = await Promise.allSettled([
    fetchBounded(
      fetcher,
      `https://stats.bis.org/api/v1/data/WS_CBPOL/M.${BIS_AREAS}?startPeriod=${startYear}-01&detail=dataonly&format=csv`,
      { maxBytes: 600_000, timeoutMs: 8000, headers: { Accept: "text/csv" } },
    ).then((csv) => parseBisSdmxCsv(csv, { nowMs })),
    fetchBounded(
      fetcher,
      `https://stats.bis.org/api/v1/data/WS_CBPOL/D.${BIS_AREAS}?startPeriod=${recent90d}&detail=dataonly&format=csv`,
      { maxBytes: 600_000, timeoutMs: 8000, headers: { Accept: "text/csv" } },
    ).then((csv) => parseBisSdmxCsv(csv, { nowMs })),
    fetchBounded(
      fetcher,
      `https://stats.bis.org/api/v1/data/WS_LONG_CPI/M.${BIS_AREAS}.771?startPeriod=${startYear}-01&detail=dataonly&format=csv`,
      { maxBytes: 800_000, timeoutMs: 8000, headers: { Accept: "text/csv" } },
    ).then((csv) => parseBisSdmxCsv(csv, { nowMs })),
  ]);

  const mRates = cbM.status === "fulfilled" ? cbM.value : {};
  const dRates = cbD.status === "fulfilled" ? cbD.value : {};
  const cpiByArea = cpiM.status === "fulfilled" ? cpiM.value : {};

  const out = {};

  const cbMap = [
    ["FEDFUNDS", "US"],
    ["ECBDFR", "XM"],
    ["BOERATE", "GB"],
    ["BOJRATE", "JP"],
    ["PBOCRATE", "CN"],
    ["SNBRATE", "CH"],
    ["RBARATE", "AU"],
    ["BOCRATE", "CA"],
    ["BOKRATE", "KR"],
    ["RBIRATE", "IN"],
    ["BCBRATE", "BR"],
  ];

  for (const [id, area] of cbMap) {
    const monthly = mRates[area] || [];
    const daily = dRates[area] || [];
    // Merge 6-year monthly history with the freshest daily observation(s)
    const latestDaily = daily.at(-1) ? [daily.at(-1)] : [];
    const combined = dedupeAndSortPoints([...monthly, ...latestDaily], { nowMs });
    if (combined.length) {
      out[id] = {
        points: combined,
        provider: "BIS",
        providerKey: "bis",
        source: `https://data.bis.org/topics/CBPOL/data?filter=REF_AREA%3D${area}`,
      };
    }
  }

  const cpiMap = [
    ["CPIAUCSL", "US"],
    ["CP0000EZ19M086NEST", "XM"],
    ["FPCPITOTLZGGBR", "GB"],
    ["FPCPITOTLZGJPN", "JP"],
    ["CNCPI", "CN"],
    ["CHCPI", "CH"],
    ["AUCPI", "AU"],
    ["CACPI", "CA"],
    ["KRCPI", "KR"],
    ["INCPI", "IN"],
    ["BRCPI", "BR"],
  ];

  for (const [id, area] of cpiMap) {
    const pts = cpiByArea[area];
    if (pts?.length) {
      out[id] = {
        points: pts,
        alreadyYoy: true,
        provider: "BIS",
        providerKey: "bis",
        source: `https://data.bis.org/topics/CPI/data?filter=REF_AREA%3D${area}`,
      };
    }
  }

  return out;
}

// ── 4. UK Official Sources: Bank of England IADB + UK ONS Monthly CPI ────────
export async function loadUkOfficialBatch(fetcher, nowMs = Date.now()) {
  const fromYear = new Date(nowMs).getUTCFullYear() - 6;
  const boeUrl = (code) =>
    `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/${fromYear}&Dateto=now&SeriesCodes=${code}&UsingCodes=Y&VPD=Y&VFD=N`;

  const parseBoe = (csv) => {
    const lines = String(csv || "")
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    const pts = [];
    for (let i = 1; i < lines.length; i++) {
      const [dRaw, vRaw] = parseCsvLine(lines[i]);
      const date = normalizePeriodDate(dRaw);
      const val = Number(vRaw);
      if (date && Number.isFinite(val)) pts.push({ date, value: val });
    }
    return dedupeAndSortPoints(pts, { nowMs });
  };

  const [rateRes, giltRes, onsRes] = await Promise.allSettled([
    fetchBounded(fetcher, boeUrl("IUDBEDR"), { maxBytes: 400_000, timeoutMs: 7500 }).then(parseBoe),
    fetchBounded(fetcher, boeUrl("IUDMNPY"), { maxBytes: 400_000, timeoutMs: 7500 }).then(parseBoe),
    fetchBounded(
      fetcher,
      "https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23/data",
      { maxBytes: 500_000, timeoutMs: 7500, headers: { Accept: "application/json" } },
    ).then((txt) => {
      const json = JSON.parse(txt);
      const pts = [];
      for (const m of json?.months || []) {
        const date = normalizePeriodDate(m.date || `${m.year} ${m.month}`);
        const val = Number(m.value);
        if (date && Number.isFinite(val)) pts.push({ date, value: val });
      }
      return dedupeAndSortPoints(pts, { nowMs });
    }),
  ]);

  const out = {};
  if (rateRes.status === "fulfilled" && rateRes.value.length) {
    out.BOERATE = {
      points: rateRes.value,
      provider: "Bank of England",
      providerKey: "ukOfficial",
      source: "https://www.bankofengland.co.uk/boeapps/database/Bank-Rate.asp",
    };
  }
  if (giltRes.status === "fulfilled" && giltRes.value.length) {
    out.UK10Y = {
      points: giltRes.value,
      provider: "Bank of England",
      providerKey: "ukOfficial",
      source: "https://www.bankofengland.co.uk/statistics/yield-curves",
    };
  }
  if (onsRes.status === "fulfilled" && onsRes.value.length) {
    out.FPCPITOTLZGGBR = {
      points: onsRes.value,
      alreadyYoy: true,
      provider: "UK ONS",
      providerKey: "ukOfficial",
      source: "https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23",
    };
  }
  return out;
}

// ── 5. Japan Ministry of Finance Official Daily JGB 10Y Yield ───────────────
export async function loadJapanOfficialBatch(fetcher, nowMs = Date.now()) {
  const parseMof = (csv) => {
    const lines = String(csv || "")
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    let hdrIdx = -1;
    let col10Y = -1;
    for (let i = 0; i < Math.min(8, lines.length); i++) {
      const cols = parseCsvLine(lines[i]).map((c) => c.trim());
      const idx = cols.indexOf("10Y");
      if (idx >= 1) {
        hdrIdx = i;
        col10Y = idx;
        break;
      }
    }
    if (hdrIdx < 0 || col10Y < 0) return [];
    const pts = [];
    for (let i = hdrIdx + 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const date = normalizePeriodDate(cols[0]);
      const val = Number(cols[col10Y]);
      if (date && Number.isFinite(val)) pts.push({ date, value: val });
    }
    return pts;
  };

  const [currRes, histRes] = await Promise.allSettled([
    fetchBounded(
      fetcher,
      "https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/jgbcme.csv",
      { maxBytes: 120_000, timeoutMs: 6500 },
    ).then(parseMof),
    fetchBounded(
      fetcher,
      "https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/historical/jgbcme_all.csv",
      { maxBytes: 2_600_000, timeoutMs: 7500 },
    ).then(parseMof),
  ]);

  const combined = dedupeAndSortPoints(
    [
      ...(histRes.status === "fulfilled" ? histRes.value : []),
      ...(currRes.status === "fulfilled" ? currRes.value : []),
    ],
    { nowMs },
  );

  if (!combined.length) return {};
  return {
    JP10Y: {
      points: combined,
      provider: "Japan MOF",
      providerKey: "jpOfficial",
      source: "https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/",
    },
  };
}

// ── 6. US Official Primary Suite (NY Fed, US Treasury, US BLS, Fed DDP, CBOE, OFR, BEA/Fed DBnomics) ──
export async function loadUsOfficialBatch(fetcher, nowMs = Date.now()) {
  const year = new Date(nowMs).getUTCFullYear();
  const prevYear = year - 1;
  const startYear = year - 6;

  const parseNyFed = (txt) => {
    const j = JSON.parse(txt);
    const pts = [];
    for (const r of j?.refRates || []) {
      const date = normalizePeriodDate(r.effectiveDate);
      const val = Number(r.percentRate);
      if (date && Number.isFinite(val)) pts.push({ date, value: val });
    }
    return dedupeAndSortPoints(pts, { nowMs });
  };

  const parseTreasuryCsv = (csv) => {
    const lines = String(csv || "")
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    if (lines.length < 2) return { y2: [], y10: [] };
    const hdr = parseCsvLine(lines[0]).map((c) => c.trim());
    const i2 = hdr.indexOf("2 Yr");
    const i10 = hdr.indexOf("10 Yr");
    const y2 = [];
    const y10 = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const date = normalizePeriodDate(cols[0]);
      if (!date) continue;
      if (i2 >= 0) {
        const v2 = Number(cols[i2]);
        if (Number.isFinite(v2)) y2.push({ date, value: v2 });
      }
      if (i10 >= 0) {
        const v10 = Number(cols[i10]);
        if (Number.isFinite(v10)) y10.push({ date, value: v10 });
      }
    }
    return { y2, y10 };
  };

  const parseDdpCsv = (csv, targetCode) => {
    const lines = String(csv || "")
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    let hdrIdx = -1;
    let idx = -1;
    for (let i = 0; i < Math.min(10, lines.length); i++) {
      const codes = parseCsvLine(lines[i]).map((c) => c.trim());
      const found = codes.indexOf(targetCode);
      if (found >= 1) {
        hdrIdx = i;
        idx = found;
        break;
      }
    }
    if (hdrIdx < 0 || idx < 1) return [];
    const pts = [];
    for (let i = hdrIdx + 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const date = normalizePeriodDate(cols[0]);
      const raw = cols[idx]?.trim();
      if (!date || !raw || raw === "ND") continue;
      const val = Number(raw);
      if (Number.isFinite(val)) pts.push({ date, value: val });
    }
    return dedupeAndSortPoints(pts, { nowMs });
  };

  const parseDbnomics = (txt) => {
    const j = JSON.parse(txt);
    const doc = j?.series?.docs?.[0];
    if (!doc || !Array.isArray(doc.period) || !Array.isArray(doc.value)) return [];
    const pts = [];
    for (let i = 0; i < doc.period.length; i++) {
      const date = normalizePeriodDate(doc.period[i]);
      const val = Number(doc.value[i]);
      if (date && Number.isFinite(val) && val > -900000) {
        pts.push({ date, value: val });
      }
    }
    return dedupeAndSortPoints(pts, { nowMs });
  };

  const [
    effrRes,
    sofrRes,
    tsyCurrRes,
    tsyPrevRes,
    blsRes,
    h41Res,
    sloosRes,
    vixRes,
    ofrRes,
    pceRes,
    gdpRes,
    m2Res,
    dxyRes,
  ] = await Promise.allSettled([
    fetchBounded(
      fetcher,
      "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json",
      { maxBytes: 400_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    ).then(parseNyFed),
    fetchBounded(
      fetcher,
      "https://markets.newyorkfed.org/api/rates/secured/sofr/last/500.json",
      { maxBytes: 400_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    ).then(parseNyFed),
    fetchBounded(
      fetcher,
      `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`,
      { maxBytes: 300_000, timeoutMs: 7500 },
    ).then(parseTreasuryCsv),
    fetchBounded(
      fetcher,
      `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${prevYear}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${prevYear}&page&_format=csv`,
      { maxBytes: 300_000, timeoutMs: 7500 },
    ).then(parseTreasuryCsv),
    fetchBounded(fetcher, "https://api.bls.gov/publicAPI/v1/timeseries/data/", {
      method: "POST",
      maxBytes: 400_000,
      timeoutMs: 7500,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        seriesid: ["CUSR0000SA0", "LNS14000000"],
        startyear: String(startYear),
        endyear: String(year),
      }),
    }).then((txt) => {
      const j = JSON.parse(txt);
      const outBls = {};
      for (const s of j?.Results?.series || []) {
        const pts = [];
        for (const d of s.data || []) {
          if (!/^M(0[1-9]|1[0-2])$/.test(d.period || "")) continue;
          const date = `${d.year}-${d.period.slice(1)}-01`;
          const val = Number(d.value);
          if (Number.isFinite(val)) pts.push({ date, value: val });
        }
        outBls[s.seriesID] = dedupeAndSortPoints(pts, { nowMs });
      }
      return outBls;
    }),
    fetchBounded(
      fetcher,
      "https://www.federalreserve.gov/datadownload/Output.aspx?rel=H41&series=f52e72511be65e16f71d4f5858951312&lastobs=312&from=&to=&filetype=csv&label=include&layout=seriescolumn",
      { maxBytes: 1_800_000, timeoutMs: 8000 },
    ).then((csv) => parseDdpCsv(csv, "RESH4S_N.WW")),
    fetchBounded(
      fetcher,
      "https://www.federalreserve.gov/datadownload/Output.aspx?rel=SLOOS&series=e64f07187815f0e7ed89237d8cb91eeb&lastobs=32&from=&to=&filetype=csv&label=include&layout=seriescolumn",
      { maxBytes: 500_000, timeoutMs: 7500 },
    ).then((csv) => parseDdpCsv(csv, "SUBLPDCILS_N.Q")),
    fetchBounded(
      fetcher,
      "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv",
      { maxBytes: 1_200_000, timeoutMs: 7500 },
    ).then((csv) => {
      const lines = String(csv || "").trim().split(/\r?\n/);
      const pts = [];
      for (let i = Math.max(1, lines.length - 1700); i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const date = normalizePeriodDate(cols[0]);
        const val = Number(cols[4]);
        if (date && Number.isFinite(val)) pts.push({ date, value: val });
      }
      return dedupeAndSortPoints(pts, { nowMs });
    }),
    fetchBounded(
      fetcher,
      "https://www.financialresearch.gov/financial-stress-index/data/fsi.csv",
      { maxBytes: 1_200_000, timeoutMs: 7500 },
    ).then((csv) => {
      const lines = String(csv || "").trim().split(/\r?\n/);
      const pts = [];
      for (let i = Math.max(1, lines.length - 1700); i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const date = normalizePeriodDate(cols[0]);
        const val = Number(cols[1]);
        if (date && Number.isFinite(val)) pts.push({ date, value: val });
      }
      return dedupeAndSortPoints(pts, { nowMs });
    }),
    fetchBounded(
      fetcher,
      "https://api.db.nomics.world/v22/series/BEA/NIPA-T20804/DPCCRG-M?observations=1",
      { maxBytes: 300_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    ).then(parseDbnomics),
    fetchBounded(
      fetcher,
      "https://api.db.nomics.world/v22/series/BEA/NIPA-T10106/A191RX-Q?observations=1",
      { maxBytes: 250_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    ).then(parseDbnomics),
    fetchBounded(
      fetcher,
      "https://api.db.nomics.world/v22/series/FED/H6_H6_M2/M2.M?observations=1",
      { maxBytes: 300_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    ).then(parseDbnomics),
    fetchBounded(
      fetcher,
      "https://api.db.nomics.world/v22/series/FED/H10/JRXWTFB_N.B?observations=1",
      { maxBytes: 400_000, timeoutMs: 7000, headers: { Accept: "application/json" } },
    ).then(parseDbnomics),
  ]);

  const out = {};

  if (effrRes.status === "fulfilled" && effrRes.value.length) {
    out.FEDFUNDS = {
      points: effrRes.value,
      provider: "NY Fed",
      providerKey: "usOfficial",
      source: "https://www.newyorkfed.org/markets/reference-rates/effr",
    };
  }
  if (sofrRes.status === "fulfilled" && sofrRes.value.length) {
    out.USSOFR = {
      points: sofrRes.value,
      provider: "NY Fed",
      providerKey: "usOfficial",
      source: "https://www.newyorkfed.org/markets/reference-rates/sofr",
    };
  }

  const y2Pts = dedupeAndSortPoints(
    [
      ...(tsyPrevRes.status === "fulfilled" ? tsyPrevRes.value.y2 : []),
      ...(tsyCurrRes.status === "fulfilled" ? tsyCurrRes.value.y2 : []),
    ],
    { nowMs },
  );
  const y10Pts = dedupeAndSortPoints(
    [
      ...(tsyPrevRes.status === "fulfilled" ? tsyPrevRes.value.y10 : []),
      ...(tsyCurrRes.status === "fulfilled" ? tsyCurrRes.value.y10 : []),
    ],
    { nowMs },
  );
  if (y2Pts.length) {
    out.DGS2 = {
      points: y2Pts,
      provider: "US Treasury",
      providerKey: "usOfficial",
      source: "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve",
    };
  }
  if (y10Pts.length) {
    out.DGS10 = {
      points: y10Pts,
      provider: "US Treasury",
      providerKey: "usOfficial",
      source: "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve",
    };
  }
  if (y2Pts.length && y10Pts.length) {
    const by2 = new Map(y2Pts.map((p) => [p.date, p.value]));
    const spread = [];
    for (const p10 of y10Pts) {
      const v2 = by2.get(p10.date);
      if (Number.isFinite(v2)) {
        spread.push({ date: p10.date, value: Number((p10.value - v2).toFixed(4)) });
      }
    }
    if (spread.length) {
      out.T10Y2Y = {
        points: spread,
        provider: "US Treasury",
        providerKey: "usOfficial",
        source: "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve",
      };
    }
  }

  if (blsRes.status === "fulfilled") {
    if (blsRes.value?.CUSR0000SA0?.length) {
      out.CPIAUCSL = {
        points: blsRes.value.CUSR0000SA0,
        provider: "US BLS",
        providerKey: "usOfficial",
        source: "https://data.bls.gov/timeseries/CUSR0000SA0",
      };
    }
    if (blsRes.value?.LNS14000000?.length) {
      out.UNRATE = {
        points: blsRes.value.LNS14000000,
        provider: "US BLS",
        providerKey: "usOfficial",
        source: "https://data.bls.gov/timeseries/LNS14000000",
      };
    }
  }

  if (h41Res.status === "fulfilled" && h41Res.value.length) {
    out.WALCL = {
      points: h41Res.value,
      provider: "Federal Reserve H.4.1",
      providerKey: "usOfficial",
      source: "https://www.federalreserve.gov/releases/h41/",
    };
  }
  if (sloosRes.status === "fulfilled" && sloosRes.value.length) {
    out.DRTSCILM = {
      points: sloosRes.value,
      provider: "Federal Reserve SLOOS",
      providerKey: "usOfficial",
      source: "https://www.federalreserve.gov/data/sloos.htm",
    };
  }
  if (vixRes.status === "fulfilled" && vixRes.value.length) {
    out.VIXCLS = {
      points: vixRes.value,
      provider: "CBOE",
      providerKey: "usOfficial",
      source: "https://www.cboe.com/tradable_products/vix/vix_historical_data/",
    };
  }
  if (ofrRes.status === "fulfilled" && ofrRes.value.length) {
    out.OFRFSI = {
      points: ofrRes.value,
      provider: "US Treasury OFR",
      providerKey: "ofr",
      source: "https://www.financialresearch.gov/financial-stress-index/",
    };
  }
  if (pceRes.status === "fulfilled" && pceRes.value.length) {
    out.PCEPILFE = {
      points: pceRes.value,
      provider: "US BEA",
      providerKey: "usOfficial",
      source: "https://apps.bea.gov/iTable/?reqid=19&step=2&isuri=1&categories=survey",
    };
  }
  if (gdpRes.status === "fulfilled" && gdpRes.value.length) {
    out.GDPC1 = {
      points: gdpRes.value,
      provider: "US BEA",
      providerKey: "usOfficial",
      source: "https://apps.bea.gov/iTable/?reqid=19&step=2&isuri=1&categories=survey",
    };
  }
  if (m2Res.status === "fulfilled" && m2Res.value.length) {
    out.M2SL = {
      points: m2Res.value,
      provider: "Federal Reserve H.6",
      providerKey: "usOfficial",
      source: "https://www.federalreserve.gov/releases/h6/current/",
    };
  }
  if (dxyRes.status === "fulfilled" && dxyRes.value.length) {
    out.DTWEXBGS = {
      points: dxyRes.value,
      provider: "Federal Reserve H.10",
      providerKey: "usOfficial",
      source: "https://www.federalreserve.gov/releases/h10/summary/",
    };
  }

  return out;
}

// ── 7. FRED Edge-Cached CSV Fetcher (NO dynamic cosd= param -> hits Akamai CDN in ~60-180ms!) ──
export async function fetchFredEdgeSeries(fetcher, id, { parseObservations, timeoutMs = 6500, nowMs = Date.now() }) {
  // Omitting cosd hits FRED's static Akamai CDN edge cache reliably; we slice the 6-year window locally.
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}`;
  const csv = await fetchBounded(fetcher, url, {
    maxBytes: 2_500_000,
    timeoutMs,
    redirect: "error",
    headers: { Accept: "text/csv", "User-Agent": UA },
  });
  const parsed = parseObservations(csv, id);
  return {
    points: dedupeAndSortPoints(parsed, { nowMs }),
    provider: "FRED",
    providerKey: "fred",
    source: `https://fred.stlouisfed.org/series/${id}`,
  };
}
