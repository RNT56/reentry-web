// Zero-key authoritative open telemetry feeds for /globe Phase 2B:
// 1) Global Military / VIP ADS-B Aviation (api.adsb.lol/v2/mil)
// 2) Live Hydrological Chokepoint Gauges (Pegelonline Rhine Kaub + USGS NWIS Mississippi)
// 3) AIS Spoofing / Kinematic Anomaly Detector (runs deterministically over live vessels)

import { isValidRealCoord } from "../../src/domain/globe-geography.js";

const UA = "Reentry-Global-Intelligence/4.0 (contact@reentry.app)";

async function fetchJsonBounded(fetcher, url, { timeoutMs = 6500, maxBytes = 1_600_000 } = {}) {
  const res = await fetcher(url, {
    headers: { "user-agent": UA, accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    await res.body?.cancel?.().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  const text = await res.text();
  if (text.length > maxBytes) throw new Error("Payload limit exceeded");
  return JSON.parse(text);
}

export function detectAisAnomalies(vessels = []) {
  const anomalies = [];
  for (const v of vessels) {
    if (!isValidRealCoord(v?.lat, v?.lon)) continue;
    const sog = Number(v.sog) || 0;
    const cls = String(v.vesselClass || "");
    if ((cls === "tanker" || cls === "lng" || cls === "cargo" || cls === "container") && sog > 34) {
      anomalies.push({
        id: `ais-anom:${v.mmsi || v.id}`,
        kind: "ais-spoof-candidate",
        mmsi: v.mmsi,
        name: v.name,
        lat: v.lat,
        lon: v.lon,
        sog,
        reason: `Unrealistic commercial speed (${sog.toFixed(1)} kn) — potential GNSS/AIS spoofing`,
        severity: "elevated",
        provenance: "Kinematic AIS Filter",
      });
    }
  }
  return anomalies.slice(0, 40);
}

export function createLiveModalities({ fetcher = fetch, enabled = true } = {}) {
  let aviationCache = { data: null, fetchedAt: 0, inFlight: null };
  let hydroCache = { data: null, fetchedAt: 0, inFlight: null };

  async function fetchAviation({ force = false } = {}) {
    const now = Date.now();
    if (!enabled) {
      return { status: "disabled", checkedAt: 0, aircraft: [], count: 0 };
    }
    if (!force && aviationCache.data && now - aviationCache.fetchedAt < 45_000) {
      return aviationCache.data;
    }
    if (aviationCache.inFlight) return aviationCache.inFlight;
    aviationCache.inFlight = (async () => {
      try {
        const json = await fetchJsonBounded(fetcher, "https://api.adsb.lol/v2/mil", {
          timeoutMs: 6500,
          maxBytes: 2_400_000,
        });
        const raw = Array.isArray(json?.ac) ? json.ac : [];
        const aircraft = [];
        for (const ac of raw) {
          const lat = Number(ac.lat);
          const lon = Number(ac.lon);
          if (!isValidRealCoord(lat, lon)) continue;
          const altFt = Number(ac.alt_baro ?? ac.alt_geom) || 0;
          const gsKt = Number(ac.gs) || 0;
          const track = Number.isFinite(Number(ac.track)) ? Number(ac.track) : null;
          aircraft.push({
            id: `adsb:${String(ac.hex || "").toLowerCase()}`,
            hex: String(ac.hex || "").toUpperCase(),
            callsign: String(ac.flight || "").trim() || String(ac.r || "").trim() || String(ac.hex || "").toUpperCase(),
            registration: String(ac.r || "").trim(),
            aircraftType: String(ac.t || "").trim() || "MIL",
            description: String(ac.desc || "").trim(),
            category: "military",
            lat: Number(lat.toFixed(4)),
            lon: Number(lon.toFixed(4)),
            altFt: Math.round(altFt),
            gsKt: Math.round(gsKt),
            track: track !== null ? Math.round(track) : null,
            squawk: String(ac.squawk || "").trim(),
            provenance: "ADSB.lol Open Military ADS-B",
          });
          if (aircraft.length >= 240) break;
        }
        const payload = {
          status: aircraft.length > 0 ? "live" : "offline",
          checkedAt: Date.now(),
          count: aircraft.length,
          totalSeen: raw.length,
          aircraft,
          source: "ADSB.lol (Open Zero-Key ADS-B)",
        };
        aviationCache.data = payload;
        aviationCache.fetchedAt = Date.now();
        return payload;
      } catch {
        return (
          aviationCache.data || {
            status: "offline",
            checkedAt: Date.now(),
            count: 0,
            totalSeen: 0,
            aircraft: [],
            source: "ADSB.lol (Open Zero-Key ADS-B)",
          }
        );
      } finally {
        aviationCache.inFlight = null;
      }
    })();
    return aviationCache.inFlight;
  }

  async function fetchHydroGauges({ force = false } = {}) {
    const now = Date.now();
    if (!enabled) {
      return { status: "disabled", checkedAt: 0, gauges: [] };
    }
    if (!force && hydroCache.data && now - hydroCache.fetchedAt < 15 * 60_000) {
      return hydroCache.data;
    }
    if (hydroCache.inFlight) return hydroCache.inFlight;
    hydroCache.inFlight = (async () => {
      const gauges = [];
      const [kaubRes, usgsRes] = await Promise.allSettled([
        fetchJsonBounded(
          fetcher,
          "https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/KAUB/W/currentmeasurement.json",
          { timeoutMs: 5500, maxBytes: 120_000 },
        ),
        fetchJsonBounded(
          fetcher,
          "https://waterservices.usgs.gov/nwis/iv/?format=json&sites=07289000,07374000&parameterCd=00065&siteStatus=active",
          { timeoutMs: 6500, maxBytes: 420_000 },
        ),
      ]);

      if (kaubRes.status === "fulfilled" && Number.isFinite(Number(kaubRes.value?.value))) {
        const cm = Number(kaubRes.value.value);
        const status = cm < 40 ? "critical" : cm < 78 ? "elevated" : "normal";
        gauges.push({
          id: "hydro:rhine-kaub",
          name: "Rhine at Kaub (WSV)",
          shortName: "Rhine Kaub",
          nodeId: "frankfurt-ecb",
          lat: 50.0867,
          lon: 7.7647,
          value: cm,
          unit: "cm",
          status,
          thresholdNote:
            cm < 40
              ? "Critical low water (<40 cm): heavy barge restrictions"
              : cm < 78
                ? "Low-water surcharge zone (<78 cm)"
                : "Normal industrial barge draft",
          measuredAt: kaubRes.value.timestamp || null,
          provenance: "Pegelonline WSV Germany",
        });
      }

      if (usgsRes.status === "fulfilled") {
        const series = usgsRes.value?.value?.timeSeries || [];
        for (const ts of series) {
          const code = ts?.sourceInfo?.siteCode?.[0]?.value;
          const geo = ts?.sourceInfo?.geoLocation?.geogLocation;
          const pt = ts?.values?.[0]?.value?.at(-1);
          const ft = Number(pt?.value);
          if (!code || !Number.isFinite(ft) || !geo) continue;
          const isVicksburg = code === "07289000";
          const status = isVicksburg
            ? ft < 6 ? "critical" : ft < 11 ? "elevated" : "normal"
            : ft < 4 ? "critical" : ft < 9 ? "elevated" : "normal";
          gauges.push({
            id: `hydro:usgs-${code}`,
            name: ts.sourceInfo.siteName || `USGS ${code}`,
            shortName: isVicksburg ? "Mississippi Vicksburg" : "Mississippi Baton Rouge",
            nodeId: "houston-lng",
            lat: Number(geo.latitude),
            lon: Number(geo.longitude),
            value: Number(ft.toFixed(2)),
            unit: "ft",
            status,
            thresholdNote:
              status === "normal"
                ? "Normal grain & bulk barge corridor depth"
                : "Low-water grain & bulk barge draft pressure",
            measuredAt: pt?.dateTime || null,
            provenance: "USGS NWIS",
          });
        }
      }

      const payload = {
        status: gauges.length > 0 ? "live" : "offline",
        checkedAt: Date.now(),
        gauges,
      };
      hydroCache.data = payload;
      hydroCache.fetchedAt = Date.now();
      return payload;
    })().finally(() => {
      hydroCache.inFlight = null;
    });
    return hydroCache.inFlight;
  }

  return {
    fetchAviation,
    fetchHydroGauges,
    detectAisAnomalies,
  };
}
