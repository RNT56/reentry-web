import { icon } from "../shared/icons.js";
import { GLOBE_CORRIDORS, GLOBE_NODES } from "./globe-catalog.js";
import { CONFLICT_THEATERS } from "./globe-conflicts-catalog.js";
import { buildMapSpecFromGlobe, renderMiniMapSVG } from "./globe-minimap.js";

const VALID_MAP_NODES = new Set(GLOBE_NODES.map((n) => n.id));
const VALID_MAP_CORRIDORS = new Set(GLOBE_CORRIDORS.map((c) => c.id));
const VALID_MAP_THEATERS = new Set(CONFLICT_THEATERS.map((t) => t.id));
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const string = (value, max = 400, required = false) => {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim())
  )
    throw Error("Complete the media fields within their limits.");
  return value.trim();
};
export const mediaTypes = {
  image: "Image",
  youtube: "YouTube",
  chart: "Chart",
  table: "Table",
  statistics: "Statistics",
  diagram: "Diagram",
  timeline: "Timeline",
  map: "Map",
};
export function mediaURL(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.href.length <= 2000
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function youtubeReference(value) {
  if (/^[\w-]{11}$/.test(value)) return { videoId: value, start: 0 };
  let u;
  try {
    u = new URL(value);
  } catch {
    throw Error("Paste a YouTube video URL.");
  }
  if (u.protocol !== "https:" || u.username || u.password)
    throw Error("Use a secure YouTube URL.");
  const host = u.hostname.toLowerCase(),
    pieces = u.pathname.split("/").filter(Boolean);
  let videoId;
  if (host === "youtu.be") videoId = pieces[0];
  else if (
    [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "www.youtube-nocookie.com",
    ].includes(host)
  )
    videoId = ["embed", "shorts", "live"].includes(pieces[0])
      ? pieces[1]
      : u.searchParams.get("v");
  if (!/^[\w-]{11}$/.test(videoId || ""))
    throw Error("Choose a YouTube video, not a channel or playlist.");
  const time = u.searchParams.get("start") || u.searchParams.get("t") || "0";
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(time);
  const start = /^\d+$/.test(time)
    ? Number(time)
    : parts
      ? Number(parts[1] || 0) * 3600 +
        Number(parts[2] || 0) * 60 +
        Number(parts[3] || 0)
      : 0;
  return { videoId, start: Math.min(86400, start) };
}
export function validateMedia(input) {
  if (!input || !Object.hasOwn(mediaTypes, input.type))
    throw Error("Choose a supported media type.");
  const m = {
    version: 1,
    type: input.type,
    title: string(input.title || "", 200),
    caption: string(input.caption || "", 1000),
    width: ["inline", "wide", "cover"].includes(input.width)
      ? input.width
      : "inline",
    sources: [],
  };
  if (!Array.isArray(input.sources || []) || (input.sources || []).length > 12)
    throw Error("Use at most twelve media sources.");
  m.sources = (input.sources || []).map((s) => {
    const url = mediaURL(s.url);
    if (!url) throw Error("Media sources need HTTPS links.");
    return { title: string(s.title || "Source", 200), url };
  });
  m.asOf = string(input.asOf || "", 40);
  m.basis = ["reported", "calculated", "scenario", "illustration"].includes(
    input.basis,
  )
    ? input.basis
    : "reported";
  if (m.type === "image") {
    if (!/^[a-f0-9-]{36}$/.test(input.fileId || ""))
      throw Error("Choose an image from your library.");
    m.pixelWidth = Math.max(
      1,
      Math.min(3200, Math.floor(Number(input.pixelWidth) || 1600)),
    );
    m.pixelHeight = Math.max(
      1,
      Math.min(3200, Math.floor(Number(input.pixelHeight) || 900)),
    );
    m.fileId = input.fileId;
    m.alt = string(input.alt || "", 500, true);
    m.credit = string(input.credit || "", 400);
    m.fit = input.fit === "cover" ? "cover" : "contain";
    m.ratio = ["original", "16:9", "4:3", "1:1", "3:4"].includes(input.ratio)
      ? input.ratio
      : "original";
    m.focalX = Math.max(
      0,
      Math.min(
        100,
        Number.isFinite(Number(input.focalX)) ? Number(input.focalX) : 50,
      ),
    );
    m.focalY = Math.max(
      0,
      Math.min(
        100,
        Number.isFinite(Number(input.focalY)) ? Number(input.focalY) : 50,
      ),
    );
  } else if (m.type === "youtube") {
    const ref = youtubeReference(input.videoId || input.url || "");
    m.videoId = ref.videoId;
    m.start = Math.max(
      0,
      Math.min(86400, Math.floor(Number(input.start ?? ref.start) || 0)),
    );
  } else if (["chart", "table", "statistics"].includes(m.type)) {
    if (
      !Array.isArray(input.columns) ||
      input.columns.length < 2 ||
      input.columns.length > 8
    )
      throw Error("Use between two and eight data columns.");
    if (
      !Array.isArray(input.rows) ||
      !input.rows.length ||
      input.rows.length > 200
    )
      throw Error("Add between one and 200 data rows.");
    m.columns = input.columns.map((c) => string(c, 80, true));
    m.rows = input.rows.map((row) => {
      if (!Array.isArray(row) || row.length !== m.columns.length)
        throw Error("Every row must match the column count.");
      return row.map((cell, i) => {
        if (cell === null || cell === "") return null;
        if (
          typeof cell === "number" &&
          Number.isFinite(cell) &&
          Math.abs(cell) <= 1e18
        )
          return cell;
        if (m.type !== "table" && i > 0)
          throw Error(
            "Chart and statistic values must be numbers. Leave missing values blank.",
          );
        return string(String(cell), 300);
      });
    });
    if (
      m.type !== "table" &&
      !m.rows.some((r) => r.slice(1).some((v) => typeof v === "number"))
    )
      throw Error("Add at least one numeric value.");
    m.unit = string(input.unit || "", 60);
    m.chart = input.chart === "bar" ? "bar" : "line";
    m.transform = ["raw", "index", "change"].includes(input.transform)
      ? input.transform
      : "raw";
    m.aggregate = ["latest", "sum", "average", "change"].includes(
      input.aggregate,
    )
      ? input.aggregate
      : "latest";
    if (m.chart === "bar" && m.type === "chart" && m.rows.length > 36)
      throw Error("Use at most 36 rows for a bar chart.");
    if (
      m.basis !== "scenario" &&
      ((m.type === "chart" && m.transform !== "raw") ||
        (m.type === "statistics" && m.aggregate !== "latest"))
    )
      m.basis = "calculated";
  } else if (m.type === "map") {
    const rawNodes = Array.isArray(input.nodes) ? input.nodes : [];
    const rawCorridors = Array.isArray(input.corridors) ? input.corridors : [];
    const rawTheaters = Array.isArray(input.theaters) ? input.theaters : [];
    const rawMarkers = Array.isArray(input.markers) ? input.markers : [];
    if (
      rawNodes.length > 12 ||
      rawCorridors.length > 6 ||
      rawTheaters.length > 4 ||
      rawMarkers.length > 16
    )
      throw Error("Too many map features.");
    m.nodes = [...new Set(rawNodes.map((id) => string(id, 64, true)))];
    if (m.nodes.some((id) => !VALID_MAP_NODES.has(id)))
      throw Error("Unknown Globe node in map block.");
    m.corridors = [...new Set(rawCorridors.map((id) => string(id, 64, true)))];
    if (m.corridors.some((id) => !VALID_MAP_CORRIDORS.has(id)))
      throw Error("Unknown Globe corridor in map block.");
    m.theaters = [...new Set(rawTheaters.map((id) => string(id, 64, true)))];
    if (m.theaters.some((id) => !VALID_MAP_THEATERS.has(id)))
      throw Error("Unknown conflict theater in map block.");
    m.markers = rawMarkers.map((mk) => {
      const lat = Number(mk?.lat);
      const lon = Number(mk?.lon);
      if (!Number.isFinite(lat) || lat < -85 || lat > 85 || !Number.isFinite(lon) || lon < -180 || lon > 180)
        throw Error("Map markers require valid coordinates.");
      return {
        label: string(mk.label || "", 80),
        lat,
        lon,
        kind: ["hub", "alert", "origin"].includes(mk.kind) ? mk.kind : "hub",
      };
    });
    if (
      !m.nodes.length &&
      !m.corridors.length &&
      !m.theaters.length &&
      !m.markers.length
    )
      throw Error("Add at least one node, corridor, theater, or marker to a map block.");
    if (input.centerLat !== undefined) {
      const cLat = Number(input.centerLat);
      if (!Number.isFinite(cLat) || cLat < -85 || cLat > 85)
        throw Error("Invalid map centerLat.");
      m.centerLat = cLat;
    }
    if (input.centerLon !== undefined) {
      const cLon = Number(input.centerLon);
      if (!Number.isFinite(cLon) || cLon < -180 || cLon > 180)
        throw Error("Invalid map centerLon.");
      m.centerLon = cLon;
    }
    if (input.spanLat !== undefined) {
      const sLat = Number(input.spanLat);
      if (!Number.isFinite(sLat) || sLat < 2 || sLat > 140)
        throw Error("Invalid map spanLat.");
      m.spanLat = sLat;
    }
    if (input.spanLon !== undefined) {
      const sLon = Number(input.spanLon);
      if (!Number.isFinite(sLon) || sLon < 4 || sLon > 320)
        throw Error("Invalid map spanLon.");
      m.spanLon = sLon;
    }
    m.accent =
      typeof input.accent === "string" && /^#[0-9a-f]{6}$/i.test(input.accent.trim())
        ? input.accent.trim()
        : "#ff7849";
    if (input.globeLink && typeof input.globeLink === "object" && !Array.isArray(input.globeLink)) {
      const gl = {};
      if (input.globeLink.symbol && /^[A-Z0-9.^=:_/-]{1,40}$/i.test(String(input.globeLink.symbol).trim())) {
        gl.symbol = String(input.globeLink.symbol).trim().toUpperCase();
      }
      if (input.globeLink.node && /^[a-z0-9:_-]{1,64}$/i.test(String(input.globeLink.node).trim())) {
        gl.node = String(input.globeLink.node).trim();
      }
      if (["weather", "satellites"].includes(input.globeLink.mode)) {
        gl.mode = input.globeLink.mode;
      }
      if (Object.keys(gl).length) m.globeLink = gl;
    }
  } else {
    if (
      !Array.isArray(input.nodes) ||
      !input.nodes.length ||
      input.nodes.length > 12
    )
      throw Error("Use one to twelve diagram steps.");
    m.nodes = input.nodes.map((n) => ({
      label: string(n.label, 100, true),
      detail: string(n.detail || "", 600),
      tag: string(n.tag || "", 60),
    }));
  }
  return m;
}
export const mediaMarkdown = (m) =>
  "```reentry-media\n" + JSON.stringify(validateMedia(m)) + "\n```";
export function parseData(text) {
  const delimiter = text.includes("\t") ? "\t" : ",";
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === delimiter || c === "\n" || c === "\r")) {
      row.push(cell.trim());
      cell = "";
      if (c !== delimiter) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else cell += c;
  }
  if (quoted) throw Error("Close the quoted CSV cell.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2)
    throw Error("Paste a header row and at least one data row.");
  return {
    columns: rows[0],
    rows: rows
      .slice(1)
      .map((r) =>
        r.map((c, i) =>
          i && c !== "" && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(c)
            ? Number(c)
            : c === ""
              ? null
              : c,
        ),
      ),
  };
}
export function dataCSV(m) {
  return [m.columns, ...m.rows]
    .map((r) =>
      r.map((c) => '"' + String(c ?? "").replaceAll('"', '""') + '"').join(","),
    )
    .join("\n");
}
export function chartRows(m) {
  const bases = m.columns.map(
    (_, i) => m.rows.find((r) => typeof r[i] === "number")?.[i],
  );
  return m.rows.map((row) =>
    row.map((value, i) =>
      i && typeof value === "number" && m.transform !== "raw"
        ? !bases[i]
          ? null
          : m.transform === "change"
            ? ((value - bases[i]) / Math.abs(bases[i])) * 100
            : (value / bases[i]) * 100
        : value,
    ),
  );
}
export function statisticValues(m) {
  return m.columns.slice(1).map((label, index) => {
    const cells = m.rows
      .map((r) => r[index + 1])
      .filter((v) => typeof v === "number");
    const value = !cells.length
      ? null
      : m.aggregate === "sum"
        ? cells.reduce((s, v) => s + v, 0)
        : m.aggregate === "average"
          ? cells.reduce((s, v) => s + v, 0) / cells.length
          : m.aggregate === "change"
            ? cells.length < 2 || cells[0] === 0
              ? null
              : ((cells.at(-1) - cells[0]) / Math.abs(cells[0])) * 100
            : cells.at(-1);
    return { label, value, unit: m.aggregate === "change" ? "%" : m.unit };
  });
}
export function priceDataset(history) {
  let points = history.points || [];
  if (!points.length) throw Error("No price history returned.");
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: history.timeZone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const date = (p) => formatter.format(new Date(p.time * 1000));
  const nativeWeekly = history.interval === "1wk";
  let cadence = nativeWeekly ? "Weekly closing prices" : "Daily closing prices";
  if (points.length > 200) {
    const monthly = nativeWeekly || points.length > 1100;
    cadence = nativeWeekly
      ? "Weekly closing prices · monthly samples"
      : monthly
        ? "Monthly closing prices"
        : "Weekly closing prices";
    const key = (p) => {
      const day = date(p);
      if (monthly) return day.slice(0, 7);
      const stamp = new Date(day + "T00:00:00Z");
      stamp.setUTCDate(stamp.getUTCDate() - ((stamp.getUTCDay() + 6) % 7));
      return stamp.toISOString().slice(0, 10);
    };
    points = [...new Map(points.map((p) => [key(p), p])).values()];
  }
  if (points.length > 200) throw Error("Choose a shorter period.");
  return {
    columns: [nativeWeekly ? "Week of" : "Date", history.symbol],
    rows: points.map((p) => [date(p), p.price]),
    title: history.symbol + " closing prices",
    unit: history.currency,
    asOf:
      "Retrieved " + new Date(history.retrievedAt).toISOString().slice(0, 10),
    basis: "reported",
    caption:
      cadence +
      " · " +
      history.currency +
      (history.converted ? " · historical FX conversion" : ""),
    sources: [
      {
        title: "Yahoo Finance · " + history.symbol,
        url:
          "https://finance.yahoo.com/quote/" +
          encodeURIComponent(history.symbol) +
          "/history/",
      },
    ],
  };
}
const germanMedia = {
  Unavailable: "Nicht verfügbar",
  "Source data": "Quelldaten",
  "No numeric values": "Keine Zahlenwerte",
  "(indexed)": "(indexiert)",
  "First value = 100": "Erster Wert = 100",
  "Change from first value · %": "Veränderung seit dem ersten Wert · %",
  "Data chart": "Diagramm",
  "Invalid media block. Open Markdown to correct it.":
    "Ungültiger Medienblock. Öffnen Sie Markdown, um ihn zu korrigieren.",
  "Load the YouTube player": "YouTube-Player laden",
  "Watch video": "Video ansehen",
  Scenario: "Szenario",
  Data: "Daten",
  "Download CSV": "CSV herunterladen",
  Source: "Quelle",
  reported: "berichtet",
  calculated: "berechnet",
  scenario: "Szenario",
  illustration: "Illustration",
  "Latest available value per series.":
    "Letzter verfügbarer Wert je Datenreihe.",
  "Sum of available values in each series.":
    "Summe der verfügbaren Werte jeder Datenreihe.",
  "Arithmetic mean of available values in each series.":
    "Arithmetischer Mittelwert der verfügbaren Werte jeder Datenreihe.",
  "(Last − first) ÷ absolute first value × 100. A zero baseline is unavailable.":
    "(Letzter − erster Wert) ÷ Betrag des ersten Werts × 100. Bei einem Ausgangswert von null nicht verfügbar.",
  "Each value ÷ first available value × 100. A zero baseline is unavailable.":
    "Jeder Wert ÷ erster verfügbarer Wert × 100. Bei einem Ausgangswert von null nicht verfügbar.",
  "(Value − first) ÷ absolute first value × 100. A zero baseline is unavailable.":
    "(Wert − erster Wert) ÷ Betrag des ersten Werts × 100. Bei einem Ausgangswert von null nicht verfügbar.",
  "Original source values. Missing observations remain empty.":
    "Ursprüngliche Quelldaten. Fehlende Beobachtungen bleiben leer.",
};
const mediaLabel = (language, value) =>
  language === "de" ? germanMedia[value] || value : value;
const number = (value, language = "en") =>
  value === null
    ? mediaLabel(language, "Unavailable")
    : new Intl.NumberFormat(language === "de" ? "de-DE" : "en-US", {
        maximumFractionDigits: 2,
        notation: Math.abs(value) >= 1e7 ? "compact" : "standard",
      }).format(value);
const colors = [
  "var(--chart-positive, #c9f992)",
  "var(--chart-teal, #85cddd)",
  "var(--chart-purple, #dbb4ff)",
  "var(--chart-orange, #f4bf8b)",
  "var(--chart-negative, #f18ba3)",
  "var(--chart-blue, #99b7ff)",
  "var(--chart-gold, #e5d87e)",
];
function table(m, language) {
  return `<div class="journal-table" tabindex="0" role="region" aria-label="${escape(m.title || mediaLabel(language, "Source data"))}"><table><thead><tr>${m.columns.map((c) => `<th scope="col">${escape(c)}</th>`).join("")}</tr></thead><tbody>${m.rows.map((r) => `<tr>${r.map((c) => `<td>${c === null ? "—" : escape(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function chart(m, language) {
  const t = (value) => mediaLabel(language, value);
  const rows = chartRows(m),
    values = rows
      .flatMap((r) => r.slice(1))
      .filter((v) => typeof v === "number");
  if (!values.length)
    return `<p class="media-empty">${t("No numeric values")}</p>`;
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values),
    span = max - min || 1;
  const y = (n) => 290 - ((n - min) / span) * 240,
    step = 708 / Math.max(1, rows.length),
    x = (i) => 78 + step * (i + 0.5);
  const ticks = Array.from({ length: 5 }, (_, i) => min + (span * i) / 4);
  let svg = ticks
    .map(
      (v) =>
        `<path d="M64 ${y(v)}H800" class="media-grid"/><text x="54" y="${y(v) + 4}" text-anchor="end">${escape(number(v, language))}</text>`,
    )
    .join("");
  const stride = Math.max(1, Math.ceil(rows.length / 5));
  svg += rows
    .map((r, i) =>
      (i % stride === 0 && (i === 0 || rows.length - 1 - i >= stride * 0.65)) ||
      i === rows.length - 1
        ? `<text x="${x(i)}" y="318" text-anchor="middle">${escape(String(r[0] ?? "").slice(0, 16))}</text>`
        : "",
    )
    .join("");
  for (let c = 1; c < m.columns.length; c++) {
    let path = "",
      previous = false;
    rows.forEach((r, i) => {
      const v = r[c];
      if (typeof v !== "number") {
        previous = false;
        return;
      }
      const hint = escape(
        `${r[0]} · ${m.columns[c]}: ${number(v, language)} ${m.transform === "change" ? "%" : m.transform === "index" ? t("(indexed)") : m.unit}`,
      );
      if (m.chart === "bar") {
        const width = (step * 0.8) / (m.columns.length - 1),
          left = x(i) - step * 0.4 + width * (c - 1);
        svg += `<rect x="${left}" y="${Math.min(y(0), y(v))}" width="${Math.max(1, width - 2)}" height="${Math.max(1, Math.abs(y(0) - y(v)))}" rx="2" fill="${colors[c - 1]}" data-tooltip="${hint}" tabindex="0" role="img" aria-label="${hint}"/>`;
      } else {
        path += `${previous ? "L" : "M"}${x(i)},${y(v)} `;
        previous = true;
        svg += `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${colors[c - 1]}" data-tooltip="${hint}" tabindex="0" role="img" aria-label="${hint}"/>`;
      }
    });
    if (path)
      svg += `<path d="${path}" stroke="${colors[c - 1]}" fill="none" stroke-width="2.5" pointer-events="none"/>`;
  }
  return `<div class="media-chart-legend">${m.columns
    .slice(1)
    .map(
      (c, i) =>
        `<span><i style="background:${colors[i]}"></i>${escape(c)}</span>`,
    )
    .join(
      "",
    )}<small>${escape(m.transform === "index" ? t("First value = 100") : m.transform === "change" ? t("Change from first value · %") : m.unit)}</small></div><svg class="media-chart" viewBox="0 0 840 340" role="group" aria-label="${escape(m.title || t("Data chart"))}">${svg}</svg>`;
}
export function mediaText(m) {
  if (m.type === "map") {
    const spec = buildMapSpecFromGlobe(m);
    return [
      m.title,
      m.caption,
      ...(spec.markers || []).map((mk) => mk.label),
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    m.title,
    m.caption,
    ...(m.nodes || []).map((n) => n.label + ": " + n.detail),
  ]
    .filter(Boolean)
    .join("\n");
}
export const mediaVariantWidths = [480, 960];

function imageSources(media, dimensions, priority) {
  if (!dimensions?.width || !dimensions?.height) return "";
  const source = "/journal-media/" + media.fileId;
  const candidates = mediaVariantWidths
    .filter((width) => width < dimensions.width)
    .map((width) => `${source}?width=${width} ${width}w`);
  if (!candidates.length) return "";
  candidates.push(`${source} ${dimensions.width}w`);
  const maximum = { inline: 740, wide: 840, cover: 900 }[media.width];
  const [ratioWidth, ratioHeight] = media.ratio.split(":").map(Number);
  // Cover crops need enough source pixels for the portion outside the image box.
  const scale =
    media.fit === "cover" && media.ratio !== "original"
      ? Math.max(
          1,
          dimensions.width / dimensions.height / (ratioWidth / ratioHeight),
        )
      : 1;
  const mobile = "calc(100vw - clamp(36px, 8vw, 104px))";
  const sizes =
    scale > 1
      ? `(max-width: 800px) calc(${mobile} * ${scale.toFixed(4)}), ${Math.ceil(maximum * scale)}px`
      : `(max-width: 800px) ${mobile}, ${maximum}px`;
  // Auto sizes follow the actual reading column and focus mode for lazy images.
  return ` srcset="${candidates.join(", ")}" sizes="${!priority && scale === 1 ? "auto, " : ""}${sizes}"`;
}

export function renderMedia(
  value,
  {
    editor = false,
    language = "en",
    priority = false,
    dimensions,
    countriesGeo = null,
  } = {},
) {
  const t = (value) => mediaLabel(language, value);
  let m;
  try {
    m = validateMedia(value);
  } catch {
    return `<p class="media-empty">${t("Invalid media block. Open Markdown to correct it.")}</p>`;
  }
  let body;
  if (m.type === "image")
    body = `<img class="article-media-image" src="/journal-media/${m.fileId}"${imageSources(m, dimensions, priority)} alt="${escape(m.alt)}" width="${dimensions?.width || m.pixelWidth}" height="${dimensions?.height || m.pixelHeight}" loading="${priority ? "eager" : "lazy"}"${priority ? ' fetchpriority="high"' : ""} decoding="async" style="object-fit:${m.fit};object-position:${m.focalX}% ${m.focalY}%;${m.ratio !== "original" ? "aspect-ratio:" + m.ratio.replace(":", "/") : ""}">`;
  else if (m.type === "youtube") {
    const german = language === "de";
    const disclosure = german
      ? "Beim Laden verbindet sich Ihr Browser mit YouTube und übermittelt Ihre IP-Adresse und technische Anfragedaten. YouTube kann auch Wiedergabedaten verarbeiten."
      : "Loading connects your browser to YouTube and transmits your IP address and technical request data. YouTube may also process playback data.";
    const removal = german
      ? "Entfernen beendet diesen eingebetteten Player. Für bereits übermittelte Daten gelten die Datenschutzbedingungen von YouTube."
      : "Removing stops this embedded player. YouTube handles data already transmitted under its privacy terms.";
    body = `<div class="media-video" data-youtube="${m.videoId}" data-start="${m.start}" data-video-language="${german ? "de" : "en"}"><div class="media-video-consent">${m.title ? `<b class="media-video-title">${escape(m.title)}</b>` : ""}<p>${disclosure}</p><button type="button" class="media-video-play" data-play-youtube>${german ? "YouTube-Video laden" : "Load YouTube video"}</button></div><div class="media-video-player" hidden><div class="media-video-frame"></div><div class="media-video-controls"><button type="button" class="media-video-stop" data-stop-youtube>${german ? "YouTube-Player entfernen" : "Remove YouTube player"}</button><p>${removal}</p></div></div></div><div class="media-video-links"><a href="/datenschutz${german ? "" : "?lang=en"}">${german ? "Datenschutzhinweise" : "Privacy notice"}</a><a href="https://www.youtube.com/watch?v=${m.videoId}&amp;t=${m.start}s" target="_blank" rel="noopener noreferrer">${german ? "Auf YouTube öffnen" : "Open on YouTube"} ${icon("arrow")}</a></div>`;
  } else if (m.type === "chart") body = chart(m, language);
  else if (m.type === "table") body = table(m, language);
  else if (m.type === "statistics")
    body = `<div class="media-stat-values">${statisticValues(m)
      .map(
        (v) =>
          `<div><span>${escape(v.label)}</span><strong>${escape(number(v.value, language))}<small>${escape(v.unit)}</small></strong></div>`,
      )
      .join("")}</div>`;
  else if (m.type === "map") {
    const spec = buildMapSpecFromGlobe(m);
    const svg = renderMiniMapSVG({
      countriesGeo,
      ...spec,
      accent: m.accent || "#ff7849",
      width: 840,
      height: 380,
      showLabels: true,
      ariaLabel: m.title || (language === "de" ? "Regionale Vektorkarte" : "Regional vector map"),
    });
    const qs = new URLSearchParams(m.globeLink || {});
    const globeHref = `/#/globe${qs.size ? `?${qs}` : ""}`;
    body = `<div class="media-map-frame">${svg}<div class="media-map-bar"><span>${escape((spec.markers || []).map((mk) => mk.label).filter(Boolean).slice(0, 5).join(" · "))}</span><a href="${escape(globeHref)}">${language === "de" ? "Live auf Globe öffnen" : "Inspect live on Globe"} ${icon("globe")}</a></div></div>`;
  } else
    body = `<ol class="media-steps ${m.type === "timeline" ? "media-timeline" : ""}">${m.nodes.map((n, i) => `<li><span>${escape(n.tag || String(i + 1).padStart(2, "0"))}</span><b>${escape(n.label)}</b>${n.detail ? `<p>${escape(n.detail)}</p>` : ""}</li>`).join("")}</ol>`;
  const metadata = [
    m.basis === "scenario" && !["chart", "statistics"].includes(m.type)
      ? t("Scenario")
      : "",
    m.type === "table" ? m.unit : "",
    m.asOf,
  ]
    .filter(Boolean)
    .join(" · ");
  const calculation =
    m.type === "statistics"
      ? {
          latest: "Latest available value per series.",
          sum: "Sum of available values in each series.",
          average: "Arithmetic mean of available values in each series.",
          change:
            "(Last − first) ÷ absolute first value × 100. A zero baseline is unavailable.",
        }[m.aggregate]
      : m.transform === "index"
        ? "Each value ÷ first available value × 100. A zero baseline is unavailable."
        : m.transform === "change"
          ? "(Value − first) ÷ absolute first value × 100. A zero baseline is unavailable."
          : "Original source values. Missing observations remain empty.";
  const heading =
    m.type === "youtube"
      ? ""
      : [
          m.title ? `<span class="media-title">${escape(m.title)}</span>` : "",
          metadata ? `<span class="media-meta">${escape(metadata)}</span>` : "",
        ]
          .filter(Boolean)
          .join(" ");
  const captionTag = heading ? "div" : "figcaption";
  return `<figure class="article-media media-${m.type} media-width-${m.width}" data-article-media="${escape(JSON.stringify(m))}" data-motion-static${editor ? ' contenteditable="false"' : ""}>${heading ? `<figcaption class="media-heading">${heading}</figcaption>` : ""}${body}${m.caption || m.credit ? `<${captionTag} class="media-caption">${escape(m.caption)}${m.credit ? `<span>${escape(m.credit)}</span>` : ""}</${captionTag}>` : ""}${["chart", "statistics"].includes(m.type) ? `<details class="media-data"><summary data-tooltip="${escape(t(calculation))}">${t("Data")} · ${escape(t(m.basis))}</summary>${table(m, language)}<button type="button" class="link" data-download-media>${t("Download CSV")}</button></details>` : ""}${m.sources.length ? `<div class="media-sources">${m.sources.map((s, i) => `<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer" data-tooltip="${escape(s.title)}">${escape(s.title || t("Source") + " " + (i + 1))} ${icon("arrow")}</a>`).join("")}</div>` : ""}</figure>`;
}
