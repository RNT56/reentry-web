import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMacroService,
  parseObservations,
  transformObservations,
  indicators,
} from "../server/macro/service.js";
import {
  normalizePeriodDate,
  parseBisSdmxCsv,
  parseEcbSdmxCsv,
} from "../server/macro/providers.js";
import { observationEnd, observationLabel } from "../src/domain/macro-period.js";
import { buildMacroAnalytics } from "../server/macro/analytics.js";

test("macro CSV parsing preserves missing observations and computes exact prior-year periods", () => {
  const parsed = parseObservations(
    "observation_date,CPIAUCSL\n2025-01-01,100\n2026-01-01,105\n2026-02-01,.\n2026-03-01,\n2026-01-01,106",
    "CPIAUCSL",
  );
  assert.deepEqual(parsed, [
    { date: "2025-01-01", value: 100 },
    { date: "2026-01-01", value: 106 },
  ]);
  assert.ok(
    Math.abs(transformObservations(parsed, "yoy")[0].value - 6) < 1e-10,
  );
  assert.deepEqual(
    transformObservations([{ date: "2026-01-01", value: 100 }], "yoy"),
    [],
  );
  assert.throws(() =>
    parseObservations("DATE,WRONG\n2026-01-01,2", "CPIAUCSL"),
  );
});

test("institutional period normalizer and SDMX parsers decode ECB, BIS, BoE, ONS, MOF, and US dates cleanly", () => {
  assert.equal(normalizePeriodDate("2026-12-09"), "2026-12-09");
  assert.equal(normalizePeriodDate("2026-11"), "2026-11-01");
  assert.equal(normalizePeriodDate("2026-Q3"), "2026-07-01");
  assert.equal(normalizePeriodDate("2026Q4"), "2026-10-01");
  assert.equal(normalizePeriodDate("2026-W49"), "2026-12-02");
  assert.equal(normalizePeriodDate("12/10/2026"), "2026-12-10");
  assert.equal(normalizePeriodDate("2026/12/10"), "2026-12-10");
  assert.equal(normalizePeriodDate("09 Dec 2026"), "2026-12-09");
  assert.equal(normalizePeriodDate("2026 OCT"), "2026-10-01");

  const nowMs = Date.parse("2026-12-11");
  const ecbParsed = parseEcbSdmxCsv(
    [
      "KEY,FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE",
      "FM.B.U2.EUR.4F.KR.DFR.LEV,B,U2,2026-06-17,2.25",
      "FM.B.U2.EUR.4F.KR.DFR.LEV,B,U2,2026-09-16,2.50",
      "HICP.M.U2.N.000000.4D0.ANR,M,U2,2026-11,3.7",
    ].join("\n"),
    { nowMs },
  );
  assert.equal(ecbParsed["FM.B.U2.EUR.4F.KR.DFR.LEV"].at(-1).value, 2.5);
  assert.equal(ecbParsed["HICP.M.U2.N.000000.4D0.ANR"][0].date, "2026-11-01");
  assert.equal(ecbParsed["HICP.M.U2.N.000000.4D0.ANR"][0].value, 3.7);

  const bisParsed = parseBisSdmxCsv(
    [
      "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE",
      "D,JP,2026-12-08,1.25",
      "D,CN,2026-12-08,3.00",
    ].join("\n"),
    { nowMs },
  );
  assert.equal(bisParsed.JP[0].value, 1.25);
  assert.equal(bisParsed.CN[0].value, 3.0);
});

test("macro service in FRED mode bounds concurrency, omits uncached cosd, isolates failures and caches snapshots", async () => {
  let active = 0,
    max = 0,
    calls = 0;
  const fredCount = indicators.filter((i) => i.fredId).length;
  const service = createMacroService({
    mode: "fred",
    now: () => Date.parse("2026-11-14"),
    fetcher: async (url, options) => {
      calls++;
      active++;
      max = Math.max(max, active);
      const u = new URL(url);
      assert.equal(u.origin, "https://fred.stlouisfed.org");
      assert.equal(u.searchParams.has("cosd"), false);
      assert.equal(options.redirect, "error");
      await new Promise((resolve) => setImmediate(resolve));
      active--;
      const id = u.searchParams.get("id");
      if (id === "DGS2") throw Error("offline");
      return new Response(
        `observation_date,${id}\n2025-10-01,100\n2026-10-01,105\n2026-11-01,.`,
      );
    },
  });
  const [a, b] = await Promise.all([service.snapshot(), service.snapshot()]);
  assert.deepEqual(a, b);
  assert.equal(calls, fredCount);
  assert.ok(max <= 3);
  assert.equal(a.indicators.find((i) => i.id === "DGS2").status, "unavailable");
  assert.equal(
    a.indicators.find((i) => i.id === "CPIAUCSL").latest.date,
    "2026-10-01",
  );
  const evidence = await service.getMacroEvidence();
  assert.equal(evidence.length, fredCount - 1);
  assert.ok(
    evidence.every((e) =>
      e.url.startsWith("https://fred.stlouisfed.org/series/"),
    ),
  );
});

test("macro retains prior observations as stale on connector failure, never as a new release", async () => {
  let time = Date.parse("2026-11-14"),
    offline = false;
  const service = createMacroService({
    mode: "fred",
    now: () => time,
    ttl: 100,
    fetcher: async (url) => {
      if (offline) throw Error("offline");
      const id = new URL(url).searchParams.get("id");
      return new Response(`DATE,${id}\n2025-11-01,100\n2026-11-01,103`);
    },
  });
  const before = await service.snapshot();
  offline = true;
  time += 1000;
  const after = await service.snapshot();
  assert.equal(after.indicators[0].status, "stale");
  assert.deepEqual(after.indicators[0].latest, before.indicators[0].latest);
  assert.equal(after.indicators[0].fetchedAt, before.indicators[0].fetchedAt);
});

test("multi-source macro pipeline resolves primary ECB/Eurostat/BIS/US/UK/JP sources, computes analytics, and falls back to FRED", async () => {
  const service = createMacroService({
    now: () => Date.parse("2026-12-11"),
    fetcher: async (url) => {
      const s = String(url);
      if (s.includes("data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR")) {
        return new Response(
          [
            "KEY,TIME_PERIOD,OBS_VALUE",
            "FM.B.U2.EUR.4F.KR.DFR.LEV,2026-06-17,2.25",
            "FM.B.U2.EUR.4F.KR.DFR.LEV,2026-09-16,2.50",
            "FM.B.U2.EUR.4F.KR.MRR_FR.LEV,2026-09-16,2.65",
            "FM.B.U2.EUR.4F.KR.MLFR.LEV,2026-09-16,2.90",
          ].join("\n"),
        );
      }
      if (s.includes("data-api.ecb.europa.eu/service/data/HICP/")) {
        return new Response(
          [
            "KEY,TIME_PERIOD,OBS_VALUE",
            "HICP.M.U2.N.000000.4D0.ANR,2026-10,4.0",
            "HICP.M.U2.N.000000.4D0.ANR,2026-11,3.7",
            "HICP.M.U2.N.XEF000.4D0.ANR,2026-11,2.4",
          ].join("\n"),
        );
      }
      if (s.includes("data-api.ecb.europa.eu/service/data/YC/")) {
        return new Response(
          [
            "KEY,TIME_PERIOD,OBS_VALUE",
            "YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y,2026-12-09,3.23",
            "YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y,2026-12-09,2.98",
          ].join("\n"),
        );
      }
      if (s.includes("data-api.ecb.europa.eu/service/data/EST/")) {
        return new Response(
          "KEY,TIME_PERIOD,OBS_VALUE\nEST.B.EU000A2X2A25.WT,2026-12-10,2.44\n",
        );
      }
      if (s.includes("ec.europa.eu/eurostat")) {
        return new Response(
          JSON.stringify({
            dimension: { time: { category: { index: { "2026-Q3": 0 } } } },
            value: { 0: 1.3 },
          }),
        );
      }
      if (s.includes("stats.bis.org/api/v1/data/WS_CBPOL/")) {
        return new Response(
          [
            "FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE",
            "D,JP,2026-12-08,1.25",
            "D,CN,2026-12-08,3.00",
            "D,US,2026-12-08,3.88",
          ].join("\n"),
        );
      }
      if (s.includes("stats.bis.org/api/v1/data/WS_LONG_CPI/")) {
        return new Response(
          [
            "FREQ,REF_AREA,UNIT_MEASURE,TIME_PERIOD,OBS_VALUE",
            "M,JP,771,2026-09,2.10",
            "M,CN,771,2026-10,0.70",
          ].join("\n"),
        );
      }
      if (s.includes("markets.newyorkfed.org/api/rates/unsecured/effr")) {
        return new Response(
          JSON.stringify({
            refRates: [
              { effectiveDate: "2026-12-09", percentRate: 3.89 },
              { effectiveDate: "2026-12-08", percentRate: 3.89 },
            ],
          }),
        );
      }
      if (s.includes("home.treasury.gov") && s.includes("/2026/")) {
        return new Response(
          'Date,"2 Yr","10 Yr"\n12/10/2026,4.78,4.93\n',
        );
      }
      if (s.includes("bankofengland.co.uk") && s.includes("IUDBEDR")) {
        return new Response("DATE,IUDBEDR\n09 Dec 2026,4.00\n");
      }
      if (s.includes("ons.gov.uk")) {
        return new Response(
          JSON.stringify({ months: [{ date: "2026 OCT", value: "3.6" }] }),
        );
      }
      if (s.includes("mof.go.jp") && s.endsWith("jgbcme.csv")) {
        return new Response(
          "Interest Rate\nDate,1Y,10Y\n2026/12/10,1.70,2.68\n",
        );
      }
      // Simulate FRED edge fallback for BAMLH0A0HYM2 and any missing US series (like CPIAUCSL when BLS is down)
      if (s.startsWith("https://fred.stlouisfed.org/graph/fredgraph.csv")) {
        const id = new URL(s).searchParams.get("id");
        if (id === "BAMLH0A0HYM2") {
          return new Response("observation_date,BAMLH0A0HYM2\n2026-12-09,3.65\n");
        }
        if (id === "CPIAUCSL") {
          return new Response(
            "observation_date,CPIAUCSL\n2025-11-01,325.0\n2026-11-01,337.0\n",
          );
        }
      }
      return new Response("not found", { status: 404 });
    },
  });

  const snap = await service.snapshot();
  const byId = Object.fromEntries(snap.indicators.map((i) => [i.id, i]));

  // ECB primary series & derived Eurozone curve slope
  assert.equal(byId.ECBDFR.provider, "ECB Data Portal");
  assert.equal(byId.ECBDFR.latest.value, 2.5);
  assert.equal(byId.CP0000EZ19M086NEST.provider, "ECB Data Portal");
  assert.equal(byId.CP0000EZ19M086NEST.latest.value, 3.7); // NOT double-YoY transformed!
  assert.equal(byId.EUHICPCORE.latest.value, 2.4);
  assert.equal(byId.EU10Y2Y.latest.value, 0.25);
  assert.equal(byId.EUGDP.provider, "Eurostat");
  assert.equal(byId.EUGDP.latest.value, 1.3);

  // UK & Japan & China primary sources
  assert.equal(byId.BOERATE.provider, "Bank of England");
  assert.equal(byId.FPCPITOTLZGGBR.provider, "UK ONS");
  assert.equal(byId.FPCPITOTLZGGBR.latest.value, 3.6);
  assert.equal(byId.JP10Y.provider, "Japan MOF");
  assert.equal(byId.JP10Y.latest.value, 2.68);
  assert.equal(byId.BOJRATE.provider, "BIS");
  assert.equal(byId.PBOCRATE.latest.value, 3.0);

  // Automatic FRED edge fallback worked for CPIAUCSL when BLS returned 404!
  assert.equal(byId.CPIAUCSL.provider, "FRED");
  assert.ok(Math.abs(byId.CPIAUCSL.latest.value - 3.6923) < 0.01);
  assert.equal(byId.BAMLH0A0HYM2.latest.value, 3.65);

  // Analytical engine computations
  assert.equal(snap.analytics.ecbPulse.realPolicyRate, -1.2);
  assert.equal(snap.analytics.ecbPulse.stance, "Accommodative");
  assert.equal(snap.analytics.ecbPulse.corridorWidthBps, 40);
  assert.equal(snap.analytics.ecbPulse.estrToDfrBps, -6);
  assert.equal(snap.analytics.spreads.fedEcbBps, 139);
  assert.equal(snap.analytics.spreads.usEu10yBps, 170);
  assert.equal(snap.providerHealth.ecb.status, "live");
  assert.equal(snap.providerHealth.eurostat.status, "live");

  // Direct analytics helper check
  const derived = buildMacroAnalytics(byId);
  assert.equal(derived.centralBankMatrix.find((b) => b.id === "ecb").cycle, "Hiking");
  assert.equal(derived.centralBankMatrix.find((b) => b.id === "ecb").lastMoveBps, 25);
});

test("three-month Euribor uses the latest monthly average and remains stale on failure", async () => {
  let time = Date.parse("2026-12-18T12:00Z");
  let period = "2026-11";
  let calls = 0;
  const service = createMacroService({
    now: () => time,
    fetcher: async (url) => {
      if (!String(url).includes("/FM/M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA?"))
        throw Error("offline");
      calls++;
      if (!period) throw Error("offline");
      return new Response(
        `KEY,TIME_PERIOD,OBS_VALUE\nFM.M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA,${period},2.79\n`,
      );
    },
  });
  const read = async (force = false) =>
    (await service.snapshot({ force })).indicators.find((i) => i.id === "EURIBOR3M");
  const current = await read();
  assert.equal(current.status, "available");
  assert.equal(current.ageDays, 18);
  assert.deepEqual(current.latest, { date: "2026-11-01", value: 2.79 });
  assert.equal(observationLabel(current.id, current.latest.date), "Nov 2026 average");

  time = Date.parse("2027-01-15");
  assert.equal((await read()).status, "stale");
  period = "2026-12";
  const [updated, same] = await Promise.all([read(true), read(true)]);
  assert.equal(calls, 3);
  assert.equal(updated, same);
  assert.equal(updated.status, "available");
  assert.equal(updated.latest.date, "2026-12-01");
  assert.equal(await read(), updated);
  assert.equal(service.peek().fetchedAt, time);

  period = null;
  time += 1000;
  const offline = await read(true);
  assert.equal(offline.status, "stale");
  assert.deepEqual(offline.latest, updated.latest);
  assert.equal(offline.fetchedAt, updated.fetchedAt);
  assert.equal(await read(), offline);
});

test("period coverage handles leap years and leaves dated series unchanged", () => {
  assert.equal(observationEnd("EURIBOR3M", "2024-02-01"), Date.parse("2024-02-29"));
  assert.equal(observationEnd("EURIBOR3M", "2026-12-01"), Date.parse("2026-12-31"));
  assert.equal(observationEnd("DGS10", "2026-12-01"), Date.parse("2026-12-01"));
  assert.equal(observationLabel("DGS10", "2026-12-01"), "2026-12-01");
});
