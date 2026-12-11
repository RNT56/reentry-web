import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.js";
import { createApp } from "../server/app.js";
import { decodeGrib2Message, resampleEquirectangularGrid } from "../server/globe/grib2.js";
import {
  WEATHER_BOUNDS,
  WEATHER_GRID_H,
  WEATHER_GRID_HD_H,
  WEATHER_GRID_HD_W,
  WEATHER_GRID_W,
  assessWeatherRisk,
  beaufortFromKnots,
  classifyPrecipPhase,
  compassLabel,
  computeDewpointC,
  computeFeelsLikeC,
  decodeByteLinear,
  decodePrecipByte,
  encodeByteLinear,
  encodePrecipByte,
  estimateWaveHeightM,
  samplePackedWeatherGrid,
  subsolarLatLon,
  windFlowArrow,
  windFromDegrees,
} from "../src/domain/globe-weather.js";
import {
  buildWeatherSupplyAnalytics,
  chainGeoSegments,
  classifyGlobalRegion,
  computeGlobalExtremes,
  decodeBand13Ir,
  detectPressureCenters,
  packFieldsToRgba,
} from "../server/globe/weather-service.js";

// Helper: construct a valid minimal WMO GRIB2 binary message (Template 5.0 Simple Packing)
function buildSyntheticGrib2Simple({ ni = 8, nj = 5, values, refValue = 0, binaryScale = 0, decimalScale = 0, nbits = 8 }) {
  const sec1 = Buffer.alloc(21);
  sec1.writeUInt32BE(21, 0);
  sec1[4] = 1;
  sec1.writeUInt16BE(2026, 12);
  sec1[14] = 12;
  sec1[15] = 11;
  sec1[16] = 6;

  const sec3 = Buffer.alloc(72);
  sec3.writeUInt32BE(72, 0);
  sec3[4] = 3;
  sec3.writeUInt32BE(ni * nj, 6);
  sec3.writeUInt16BE(0, 12); // Template 3.0 Lat/Lon
  sec3.writeUInt32BE(ni, 30);
  sec3.writeUInt32BE(nj, 34);
  sec3.writeUInt32BE(90_000_000, 46); // la1 = +90
  sec3.writeUInt32BE(0, 50); // lo1 = 0 (GFS style)
  sec3.writeUInt32BE((0x80000000 | 90_000_000) >>> 0, 55); // la2 = -90 (signed-mag)
  sec3.writeUInt32BE(315_000_000, 59); // lo2
  sec3.writeUInt32BE(Math.round((360 / ni) * 1e6), 63);
  sec3.writeUInt32BE(Math.round((180 / (nj - 1)) * 1e6), 67);
  sec3[71] = 0; // +i, -j (North-to-South)

  const sec5 = Buffer.alloc(21);
  sec5.writeUInt32BE(21, 0);
  sec5[4] = 5;
  sec5.writeUInt32BE(values.length, 5);
  sec5.writeUInt16BE(0, 9); // Template 5.0 simple
  sec5.writeFloatBE(refValue, 11);
  sec5.writeUInt16BE(binaryScale < 0 ? 0x8000 | Math.abs(binaryScale) : binaryScale, 15);
  sec5.writeUInt16BE(decimalScale < 0 ? 0x8000 | Math.abs(decimalScale) : decimalScale, 17);
  sec5[19] = nbits;
  sec5[20] = 0;

  const sec6 = Buffer.from([0, 0, 0, 6, 6, 255]); // No bitmap

  const dataBytes = Buffer.alloc(values.length);
  for (let i = 0; i < values.length; i++) dataBytes[i] = values[i] & 0xff;
  const sec7 = Buffer.alloc(5 + dataBytes.length);
  sec7.writeUInt32BE(sec7.length, 0);
  sec7[4] = 7;
  dataBytes.copy(sec7, 5);

  const sec8 = Buffer.from("7777", "ascii");
  const totalLen = 16 + sec1.length + sec3.length + sec5.length + sec6.length + sec7.length + sec8.length;
  const sec0 = Buffer.alloc(16);
  sec0.write("GRIB", 0, "ascii");
  sec0[7] = 2;
  sec0.writeBigUInt64BE(BigInt(totalLen), 8);

  return Buffer.concat([sec0, sec1, sec3, sec5, sec6, sec7, sec8]);
}

// Helper: construct a valid GRIB2 Template 5.3 message (Complex Packing + 2nd-order Spatial Differencing)
function buildSyntheticGrib2Template53({ ni = 8, nj = 4, values }) {
  // Compute 2nd-order spatial differences: d[i] = v[i] - 2*v[i-1] + v[i-2]
  const n = values.length;
  const h1 = values[0];
  const h2 = values[1];
  const diffs = new Array(n).fill(0);
  let hmin = 0;
  for (let i = 2; i < n; i++) {
    diffs[i] = values[i] - 2 * values[i - 1] + values[i - 2];
    if (diffs[i] < hmin) hmin = diffs[i];
  }
  const shifted = diffs.map((d, i) => (i < 2 ? 0 : d - hmin));

  const sec1 = Buffer.alloc(21);
  sec1.writeUInt32BE(21, 0);
  sec1[4] = 1;
  sec1.writeUInt16BE(2026, 12);
  sec1[14] = 12;
  sec1[15] = 11;
  sec1[16] = 12;

  const sec3 = Buffer.alloc(72);
  sec3.writeUInt32BE(72, 0);
  sec3[4] = 3;
  sec3.writeUInt32BE(n, 6);
  sec3.writeUInt16BE(0, 12);
  sec3.writeUInt32BE(ni, 30);
  sec3.writeUInt32BE(nj, 34);
  sec3.writeUInt32BE(90_000_000, 46);
  sec3.writeUInt32BE(0, 50);
  sec3.writeUInt32BE((0x80000000 | 90_000_000) >>> 0, 55);
  sec3.writeUInt32BE(315_000_000, 59);
  sec3[71] = 0;

  // Section 5 Template 5.3 (49 bytes): 1 group containing all n points, width=8 bits, extraDescOctets=2
  const sec5 = Buffer.alloc(49);
  sec5.writeUInt32BE(49, 0);
  sec5[4] = 5;
  sec5.writeUInt32BE(n, 5);
  sec5.writeUInt16BE(3, 9); // Template 5.3
  sec5.writeFloatBE(250.0, 11); // R = 250.0
  sec5.writeUInt16BE(0, 15); // E = 0
  sec5.writeUInt16BE(0, 17); // D = 0
  sec5[19] = 8; // nbits for group ref = 8
  sec5[20] = 0;
  sec5[21] = 1;
  sec5[22] = 0; // no missing values
  sec5.writeUInt32BE(1, 31); // NG = 1 group
  sec5[35] = 8; // refGroupWidth = 8
  sec5[36] = 0; // bitsGroupWidth = 0
  sec5.writeUInt32BE(n, 37); // refGroupLength = n
  sec5[41] = 1;
  sec5.writeUInt32BE(n, 42); // trueLastGroupLen = n
  sec5[46] = 0; // bitsScaledGroupLen = 0
  sec5[47] = 2; // orderSpatialDiff = 2
  sec5[48] = 2; // extraDescOctets = 2

  const sec6 = Buffer.from([0, 0, 0, 6, 6, 255]);

  // Section 7: 5-byte header + h1(2B) + h2(2B) + hmin(2B signed-mag) + groupRef(1B=0) + n data bytes
  const sec7 = Buffer.alloc(5 + 6 + 1 + n);
  sec7.writeUInt32BE(sec7.length, 0);
  sec7[4] = 7;
  sec7.writeUInt16BE(h1, 5);
  sec7.writeUInt16BE(h2, 7);
  const hminEnc = hmin < 0 ? 0x8000 | Math.abs(hmin) : hmin;
  sec7.writeUInt16BE(hminEnc, 9);
  sec7[11] = 0; // groupRef[0] = 0
  for (let i = 0; i < n; i++) sec7[12 + i] = shifted[i] & 0xff;

  const sec8 = Buffer.from("7777", "ascii");
  const totalLen = 16 + sec1.length + sec3.length + sec5.length + sec6.length + sec7.length + sec8.length;
  const sec0 = Buffer.alloc(16);
  sec0.write("GRIB", 0, "ascii");
  sec0[7] = 2;
  sec0.writeBigUInt64BE(BigInt(totalLen), 8);

  return Buffer.concat([sec0, sec1, sec3, sec5, sec6, sec7, sec8]);
}

test("weather domain math encodes/decodes fields accurately and assesses meteorological risk", () => {
  const bTemp = encodeByteLinear(22.5, WEATHER_BOUNDS.temp);
  assert.ok(Math.abs(decodeByteLinear(bTemp, WEATHER_BOUNDS.temp) - 22.5) < 0.45);

  const bPr = encodePrecipByte(12.4);
  assert.ok(Math.abs(decodePrecipByte(bPr) - 12.4) < 0.35);
  assert.equal(decodePrecipByte(0), 0);

  // Wind blowing eastward (u=+10, v=0) comes FROM the West (270°) -> flows East ("→")
  assert.equal(Math.round(windFromDegrees(10, 0)), 270);
  assert.equal(compassLabel(270), "W");
  assert.equal(windFlowArrow(270), "→");
  // Wind blowing southward (u=0, v=-10) comes FROM the North (0°/360°) -> flows South ("↓")
  assert.equal(compassLabel(windFromDegrees(0, -10)), "N");
  assert.equal(windFlowArrow(0), "↓");
  assert.equal(windFlowArrow(180), "↑");
  assert.equal(windFlowArrow(90), "←");

  assert.equal(beaufortFromKnots(38).force, 8);
  assert.equal(beaufortFromKnots(38).label, "Gale");
  assert.equal(beaufortFromKnots(70).force, 12);

  const severe = assessWeatherRisk({
    windKt: 52,
    gustKt: 68,
    precipMmh: 16,
    tempC: 26,
    cape: 2500,
    mslpHpa: 970,
    kind: "maritime",
  });
  assert.equal(severe.level, "critical");
  assert.ok(severe.score >= 80);
  assert.ok(severe.reasons.length >= 3);

  const calm = assessWeatherRisk({ windKt: 6, gustKt: 9, precipMmh: 0, tempC: 18, mslpHpa: 1016 });
  assert.equal(calm.level, "nominal");
  assert.equal(calm.score, 0);

  // Dewpoint, feels-like (wind chill & heat index), wave height, precip phase, and astronomical subsolar point
  assert.ok(computeDewpointC(20, 100) >= 19.8 && computeDewpointC(20, 100) <= 20.1);
  assert.ok(computeFeelsLikeC(-5, 30, 70) < -10); // Wind chill colder than air temp
  assert.ok(computeFeelsLikeC(34, 8, 70) > 40); // Heat index hotter than air temp
  assert.ok(estimateWaveHeightM(20) > 8 && estimateWaveHeightM(0) < 0.6);
  assert.equal(classifyPrecipPhase(3.2, -3), "Snow");
  assert.equal(classifyPrecipPhase(3.2, 0.8), "Wintry Mix");
  assert.equal(classifyPrecipPhase(3.2, 12), "Rain");
  assert.equal(classifyPrecipPhase(0.01, -5), "Dry");

  const decSolsticeNoon = subsolarLatLon(Date.UTC(2026, 11, 21, 12, 0, 0));
  assert.ok(decSolsticeNoon.lat < -22.5 && decSolsticeNoon.lat > -24.0);
  assert.ok(Math.abs(decSolsticeNoon.lon) < 5);
});

test("pure-JS GRIB2 decoder accurately unpacks Template 5.0 and Template 5.3 with longitude wrapping", () => {
  // Template 5.0: row values [0,10,20,30,40,50,60,70] at lon 0..315° -> wrapped so col 0 = lon 180° (40) and col 4 = lon 0° (0)
  const vals0 = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 8; c++) vals0.push(r * 10 + c);
  }
  const msg0 = buildSyntheticGrib2Simple({ ni: 8, nj: 5, values: vals0, refValue: 100, decimalScale: 1 });
  const dec0 = decodeGrib2Message(msg0);
  assert.equal(dec0.ni, 8);
  assert.equal(dec0.nj, 5);
  assert.equal(dec0.template, 0);
  // Row 0 col 4 (lon = 0°) should equal (100 + 0) / 10 = 10.0; col 0 (lon = -180° / 180°) should equal (100 + 4) / 10 = 10.4
  assert.ok(Math.abs(dec0.data[4] - 10.0) < 1e-5);
  assert.ok(Math.abs(dec0.data[0] - 10.4) < 1e-5);

  // Template 5.3: 2nd-order spatial differencing with quadratic ramp
  const vals3 = [];
  for (let i = 0; i < 32; i++) vals3.push(10 + Math.round(Math.sin(i * 0.4) * 8) + i);
  const msg3 = buildSyntheticGrib2Template53({ ni: 8, nj: 4, values: vals3 });
  const dec3 = decodeGrib2Message(msg3);
  assert.equal(dec3.template, 3);
  // Check lon=0° (col 4 of row 0) equals R(250) + vals3[0]
  assert.ok(Math.abs(dec3.data[4] - (250 + vals3[0])) < 1e-4);
  // Check lon=45° (col 5 of row 0) equals R(250) + vals3[1]
  assert.ok(Math.abs(dec3.data[5] - (250 + vals3[1])) < 1e-4);
  // Check lon=-180° (col 0 of row 0) equals R(250) + vals3[4]
  assert.ok(Math.abs(dec3.data[0] - (250 + vals3[4])) < 1e-4);

  // Resampling guardrails
  const resampled = resampleEquirectangularGrid(dec0.data, 8, 5, 16, 9);
  assert.equal(resampled.length, 16 * 9);
  assert.throws(() => decodeGrib2Message(Buffer.from("NOT_A_GRIB")), /Invalid GRIB2 header/);
});

test("global basin classifier and GDACS cyclone track chaining map global geometry accurately", () => {
  assert.equal(classifyGlobalRegion(55, -175), "Bering Sea");
  assert.equal(classifyGlobalRegion(56, 3), "North Sea");
  assert.equal(classifyGlobalRegion(16, 114), "South China Sea");
  assert.equal(classifyGlobalRegion(-58, -64), "Drake Passage");
  assert.equal(classifyGlobalRegion(-32, -25), "South Atlantic");
  assert.equal(classifyGlobalRegion(50, 8.7), "Western / Central Europe");

  // Unordered GDACS LineString segments chain end-to-end into a clean continuous [lat, lon] track
  const features = [
    { geometry: { type: "LineString", coordinates: [[78.0, -10.0], [76.5, -11.2]] } },
    { geometry: { type: "LineString", coordinates: [[81.2, -7.8], [79.6, -8.9]] } },
    { geometry: { type: "LineString", coordinates: [[79.6, -8.9], [78.0, -10.0]] } },
  ];
  const chained = chainGeoSegments(features);
  assert.equal(chained.length, 4);
  assert.deepEqual(chained[0], [-7.8, 81.2]);
  assert.deepEqual(chained[3], [-11.2, 76.5]);

  // Verify NASA GIBS Band-13 Clean Infrared RGB -> calibrated monochrome IR coldness ordering
  const warmSurface = decodeBand13Ir(96, 96, 96);
  const lowCloud = decodeBand13Ir(175, 175, 175);
  const blueCold = decodeBand13Ir(15, 70, 210);
  const greenCold = decodeBand13Ir(30, 210, 45);
  const redAnvil = decodeBand13Ir(235, 35, 20);
  const overshootTop = decodeBand13Ir(18, 18, 18, true);
  assert.ok(warmSurface < lowCloud, `warmSurface(${warmSurface}) < lowCloud(${lowCloud})`);
  assert.ok(lowCloud < blueCold, `lowCloud(${lowCloud}) < blueCold(${blueCold})`);
  assert.ok(blueCold < greenCold, `blueCold(${blueCold}) < greenCold(${greenCold})`);
  assert.ok(greenCold < redAnvil, `greenCold(${greenCold}) < redAnvil(${redAnvil})`);
  assert.equal(overshootTop, 255);
});

test("weather analytics detects synthetic synoptic H/L pressure centers, global extremes, and supply-chain indices", () => {
  const n = WEATHER_GRID_W * WEATHER_GRID_H;
  const fields = {
    u10: new Float32Array(n).fill(5),
    v10: new Float32Array(n).fill(2),
    u250: new Float32Array(n).fill(42),
    v250: new Float32Array(n).fill(6),
    tcdc: new Float32Array(n).fill(45),
    prate: new Float32Array(n).fill(0),
    tmp2m: new Float32Array(n).fill(288.15), // 15°C
    prmsl: new Float32Array(n).fill(101300), // 1013 hPa
    gust: new Float32Array(n).fill(8),
    cape: new Float32Array(n).fill(100),
  };

  // Inject a deep 964 hPa cyclone over the North Atlantic (50°N, -30°W) with 30 m/s winds and heavy rain
  // and a strong 1044 hPa Siberian High (55°N, 95°E) with -28°C cold air!
  for (let y = 0; y < WEATHER_GRID_H; y++) {
    const lat = 90 - (y / (WEATHER_GRID_H - 1)) * 180;
    for (let x = 0; x < WEATHER_GRID_W; x++) {
      const lon = (x / WEATHER_GRID_W) * 360 - 180;
      const idx = y * WEATHER_GRID_W + x;

      const dLow = Math.hypot(lat - 50, lon - -30);
      if (dLow < 16) {
        const g = Math.exp(-(dLow * dLow) / 48);
        fields.prmsl[idx] -= g * 4900; // down to ~964 hPa
        fields.u10[idx] = 5 + g * 26;
        fields.gust[idx] = 8 + g * 34;
        fields.prate[idx] = (g * 18) / 3600;
      }

      const dHigh = Math.hypot(lat - 55, lon - 95);
      if (dHigh < 18) {
        const g = Math.exp(-(dHigh * dHigh) / 60);
        fields.prmsl[idx] += g * 3100; // up to ~1044 hPa
        fields.tmp2m[idx] -= g * 43; // down to -28°C
      }
    }
  }

  const packed = packFieldsToRgba(fields, WEATHER_GRID_W, WEATHER_GRID_H);
  const centers = detectPressureCenters(packed.prmslHpa, packed.windSpeedKt);
  const atlLow = centers.find((c) => c.kind === "L" && Math.abs(c.lat - 50) <= 3 && Math.abs(c.lon - -30) <= 3);
  const sibHigh = centers.find((c) => c.kind === "H" && Math.abs(c.lat - 55) <= 3 && Math.abs(c.lon - 95) <= 3);

  assert.ok(atlLow, "Detected North Atlantic cyclone center");
  assert.ok(atlLow.hpa <= 968, `Expected deep low <= 968 hPa, got ${atlLow.hpa}`);
  assert.ok(sibHigh, "Detected Siberian anticyclone center");
  assert.ok(sibHigh.hpa >= 1040, `Expected strong high >= 1040 hPa, got ${sibHigh.hpa}`);

  const extremes = computeGlobalExtremes(fields);
  assert.ok(extremes.deepestLowHpa.value <= 966);
  assert.ok(extremes.peakWindKt.value >= 55);
  assert.ok(extremes.coldestC.value <= -24);

  const pt = samplePackedWeatherGrid({
    windRgba: packed.windRgba,
    atmosRgba: packed.atmosRgba,
    hazardRgba: packed.hazardRgba,
    lat: 50,
    lon: -30,
  });
  assert.ok(pt.mslpHpa < 970);
  assert.ok(pt.windKt > 50);
  assert.equal(pt.riskLevel, "critical");

  const analytics = buildWeatherSupplyAnalytics([
    {
      idx: 0,
      offsetH: 0,
      label: "NOW",
      validUtcIso: new Date().toISOString(),
      windRgba: packed.windRgba,
      atmosRgba: packed.atmosRgba,
      hazardRgba: packed.hazardRgba,
    },
  ]);
  assert.ok(analytics.assetImpacts.length >= 20);
  assert.equal(analytics.regionalIndices.length, 6);
  assert.ok(analytics.regionalIndices.some((r) => r.id === "eu-energy"));
  assert.ok(analytics.regionalIndices.some((r) => r.id === "global-grain"));
  assert.ok(analytics.regionalIndices.some((r) => r.id === "mining-belt"));

  // Verify 0.25° HD grid (1440×721) scale-invariant pressure detection & bicubic sampling precision
  const hdN = WEATHER_GRID_HD_W * WEATHER_GRID_HD_H;
  const hdFields = {
    u10: new Float32Array(hdN).fill(12),
    v10: new Float32Array(hdN).fill(0),
    u250: new Float32Array(hdN).fill(50),
    v250: new Float32Array(hdN).fill(0),
    tcdc: new Float32Array(hdN).fill(60),
    lcdc: new Float32Array(hdN).fill(25),
    mcdc: new Float32Array(hdN).fill(50),
    hcdc: new Float32Array(hdN).fill(80),
    ulwrf: new Float32Array(hdN).fill(150), // Cold upper cloud top (330 - 150 = 180 -> 75% byte)
    prate: new Float32Array(hdN).fill(0),
    tmp2m: new Float32Array(hdN).fill(295.15),
    prmsl: new Float32Array(hdN).fill(101400),
    gust: new Float32Array(hdN).fill(15),
    cape: new Float32Array(hdN).fill(200),
    rh2m: new Float32Array(hdN).fill(72),
  };
  for (let y = 0; y < WEATHER_GRID_HD_H; y++) {
    const lat = 90 - (y / (WEATHER_GRID_HD_H - 1)) * 180;
    if (Math.abs(lat - 24) > 10) continue;
    for (let x = 0; x < WEATHER_GRID_HD_W; x++) {
      const lon = (x / WEATHER_GRID_HD_W) * 360 - 180;
      const d = Math.hypot(lat - 24, lon - 126);
      if (d < 10) {
        const g = Math.exp(-(d * d) / 18);
        hdFields.prmsl[y * WEATHER_GRID_HD_W + x] -= g * 5400; // ~960 hPa West Pacific typhoon
        hdFields.u10[y * WEATHER_GRID_HD_W + x] = 12 + g * 32;
      }
    }
  }
  const hdPacked = packFieldsToRgba(hdFields, WEATHER_GRID_HD_W, WEATHER_GRID_HD_H);
  assert.equal(hdPacked.cloudsRgba.length, hdN * 4);
  // Check 3-layer GFS cloud channels: R=25% low, G=50% mid, B=80% high, A=75% inverted ULWRF TOA IR
  assert.ok(Math.abs(hdPacked.cloudsRgba[0] - 64) <= 2);
  assert.ok(Math.abs(hdPacked.cloudsRgba[1] - 128) <= 2);
  assert.ok(Math.abs(hdPacked.cloudsRgba[2] - 204) <= 2);
  assert.ok(Math.abs(hdPacked.cloudsRgba[3] - 191) <= 2);
  const hdCenters = detectPressureCenters(
    hdPacked.prmslHpa,
    hdPacked.windSpeedKt,
    WEATHER_GRID_HD_W,
    WEATHER_GRID_HD_H,
  );
  const wpTyphoon = hdCenters.find((c) => c.kind === "L" && Math.abs(c.lat - 24) <= 1.5 && Math.abs(c.lon - 126) <= 1.5);
  assert.ok(wpTyphoon, "Detected 0.25° HD West Pacific typhoon center accurately");
  assert.ok(wpTyphoon.hpa <= 964);
  const hdSample = samplePackedWeatherGrid({
    windRgba: hdPacked.windRgba,
    atmosRgba: hdPacked.atmosRgba,
    hazardRgba: hdPacked.hazardRgba,
    width: WEATHER_GRID_HD_W,
    height: WEATHER_GRID_HD_H,
    lat: 24.0,
    lon: 126.0,
  });
  assert.ok(hdSample.mslpHpa <= 964);
  assert.equal(hdSample.windArrow, "→");
});

test("weather HTTP routes expose summary, validate params, and persist/serve blobs cleanly", async () => {
  const db = openStore(":memory:");
  const app = await createApp({
    db,
    origin: "http://localhost:4173",
    logger: false,
    disableRateLimit: true,
    platform: {
      workerEnabled: false,
      enableLiveFeeds: false,
    },
  });

  const sumRes = await app.inject({ method: "GET", url: "/api/globe/weather/summary" });
  assert.equal(sumRes.statusCode, 200);
  assert.ok(sumRes.headers.etag, "Summary endpoint returns ETag");
  const sum = sumRes.json();
  assert.equal(sum.status, "disabled");
  assert.ok(Array.isArray(sum.frames));

  const notModRes = await app.inject({
    method: "GET",
    url: "/api/globe/weather/summary",
    headers: { "if-none-match": sumRes.headers.etag },
  });
  assert.equal(notModRes.statusCode, 304);

  // Verify SQLite globe_weather_blobs table exists via migration v16 and serves persisted PNG cleanly
  const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  db.prepare("INSERT INTO globe_weather_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "test-cycle:0:wind",
    "image/png",
    pngHeader,
    Date.now(),
  );
  const texRes = await app.inject({
    method: "GET",
    url: "/api/globe/weather/tex/test-cycle/0/wind",
  });
  assert.equal(texRes.statusCode, 200);
  assert.equal(texRes.headers["content-type"], "image/png");
  assert.deepEqual(texRes.rawPayload, pngHeader);

  // Verify new 3-layer cloud texture endpoint works identically
  db.prepare("INSERT INTO globe_weather_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "test-cycle:0:clouds",
    "image/png",
    pngHeader,
    Date.now(),
  );
  const cloudsTexRes = await app.inject({
    method: "GET",
    url: "/api/globe/weather/tex/test-cycle/0/clouds",
  });
  assert.equal(cloudsTexRes.statusCode, 200);
  assert.equal(cloudsTexRes.headers["content-type"], "image/png");

  // Verify legacy sat-ir:latest blob is ignored and only versioned sat-ir:v2-pub is served
  const webpStub = Buffer.from("RIFF\x00\x00\x00\x00WEBP");
  db.prepare("INSERT INTO globe_weather_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "sat-ir:latest",
    "image/webp",
    webpStub,
    Date.now(),
  );
  const legacySatRes = await app.inject({
    method: "GET",
    url: "/api/globe/weather/tex/test-cycle/0/sat-ir",
  });
  assert.equal(legacySatRes.statusCode, 404);

  db.prepare("INSERT INTO globe_weather_blobs(key, mime, bytes, updated_at) VALUES(?, ?, ?, ?)").run(
    "sat-ir:v2-pub",
    "image/webp",
    webpStub,
    Date.now(),
  );
  const v2SatRes = await app.inject({
    method: "GET",
    url: "/api/globe/weather/tex/test-cycle/0/sat-ir",
  });
  assert.equal(v2SatRes.statusCode, 200);
  assert.equal(v2SatRes.headers["content-type"], "image/webp");
  assert.deepEqual(v2SatRes.rawPayload, webpStub);

  // Validation checks
  const badLayer = await app.inject({ method: "GET", url: "/api/globe/weather/tex/test-cycle/0/invalid" });
  assert.equal(badLayer.statusCode, 400);

  const badPoint = await app.inject({ method: "GET", url: "/api/globe/weather/point?lat=999&lon=0" });
  assert.equal(badPoint.statusCode, 400);

  const okPoint = await app.inject({ method: "GET", url: "/api/globe/weather/point?lat=51.5&lon=-0.1" });
  assert.equal(okPoint.statusCode, 200);
  assert.equal(okPoint.json().live, false);
  assert.equal(okPoint.json().region, "Western / Central Europe");

  await app.close();
  db.close();
});
