import { esc } from "../../shared/format.js";

export function renderSparklineSVG(
  values = [],
  { accent = "#f5a352", height = 46, width = 232, animate = false, prefix = "sp" } = {},
) {
  const pts = values.filter((v) => Number.isFinite(Number(v))).map(Number);
  if (pts.length < 2) return "";
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(0.0001, max - min);
  const padX = 3;
  const padY = 5;
  const coords = pts.map((v, i) => {
    const x = padX + (i / (pts.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (v - min) / span) * (height - padY * 2);
    return [x, y];
  });
  const line = coords
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join("");
  const area = `${line} L${coords.at(-1)[0].toFixed(1)},${height} L${coords[0][0].toFixed(1)},${height} Z`;
  const [lx, ly] = coords.at(-1);
  const gradId =
    esc(prefix) + "-" + Math.abs(Math.round(min * 37 + max * 19 + pts.length * 11 + width));

  return `<svg class="globe-spark-svg ${animate ? "is-animated" : ""}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${esc(accent)}" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="${esc(accent)}" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <path class="globe-spark-area" d="${area}" fill="url(#${gradId})"/>
    <path class="globe-spark-line" d="${line}" fill="none" stroke="${esc(accent)}" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" pathLength="100"/>
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="4" fill="${esc(accent)}" opacity="0.3"/>
    <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2" fill="${esc(accent)}"/>
  </svg>`;
}
