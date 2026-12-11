import { isFix } from "../../domain/globe-voyage.js";

// One screen-space pass gives a constant-width casing on bright satellite imagery.
// Both canvases use the same camera, including relief, and the same hemisphere test.
export function paintVoyage(ctx, v, project, width, height) {
  if (!v) return;
  const mint = "#69f0d4",
    ice = "#c0cbff",
    amber = "#ffca7c",
    ink = "#071322";
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  function trace(points, color, estimated = false) {
    ctx.beginPath();
    let pen = false;
    for (const point of points) {
      const xy = project(point);
      if (!xy) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(xy.x, xy.y);
      else ctx.moveTo(xy.x, xy.y);
      pen = true;
    }
    ctx.setLineDash(estimated ? [5, 7] : []);
    ctx.lineWidth = estimated ? 4.5 : 5.5;
    ctx.strokeStyle = "rgba(3,12,24,.87)";
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = estimated ? 2 : 2.6;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const occupied = [];
  function dot(point, color, r, label = "", hollow = false) {
    const p = isFix(point) && project(point);
    if (!p || p.x < 0 || p.y < 0 || p.x > width || p.y > height) return;
    const { x, y } = p;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = hollow ? ink : color;
    ctx.fill();
    ctx.strokeStyle = hollow ? color : ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (!label) return;
    ctx.font = "600 12px Geist, system-ui";
    const text = label.length > 30 ? label.slice(0, 29) + "…" : label;
    const w = ctx.measureText(text).width + 16;
    for (const [left, top] of [
      [x + 12, y - 30],
      [x - w - 12, y + 7],
      [x + 12, y + 7],
      [x - w - 12, y - 30],
    ]) {
      if (
        left < 6 ||
        left + w > width - 6 ||
        top < 6 ||
        top + 24 > height - 6 ||
        occupied.some((b) => left < b.right && left + w > b.left && top < b.bottom && top + 24 > b.top)
      )
        continue;
      occupied.push({ left, top, right: left + w, bottom: top + 24 });
      ctx.beginPath();
      ctx.roundRect(left, top, w, 24, 6);
      ctx.fillStyle = "rgba(4,14,26,.93)";
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(text, left + 8, top + 16);
      break;
    }
  }
  const sections = v.segments || [];
  if (v.route?.path) trace(v.route.path, ice, true);
  for (const s of sections) trace(s, mint);
  const pos = isFix(v) && project(v);
  if (pos) occupied.push({ left: pos.x - 15, right: pos.x + 15, top: pos.y - 15, bottom: pos.y + 15 });
  for (const [i, s] of sections.entries()) {
    if (i > 0) dot(s[0], amber, 3.8, "", true);
    if (i < sections.length - 1) dot(s.at(-1), amber, 3.8, "", true);
  }
  if (v.departure) dot(v.departure.approach || v.departure, mint, 5, v.departure.name);
  else if (sections[0]?.length > 1) dot(sections[0][0], mint, 4, "Track start", true);
  if (v.nextCall) dot(v.nextCall.approach || v.nextCall, ice, 5.5, v.nextCall.name, true);
  if (pos) {
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 12, 0, 2 * Math.PI);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = mint;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    dot(v, mint, 2.4);
  }
  ctx.restore();
}

export function createVoyageLayer(container, dpr) {
  const canvas = document.createElement("canvas");
  canvas.className = "globe-voyage-layer";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  let current = null,
    stamp = "";
  return {
    get active() {
      return !!current;
    },
    set(v) {
      if (v === current) return;
      current = v;
      stamp = "";
      if (!v) {
        canvas.remove();
        canvas.width = 1;
        canvas.height = 1;
      } else if (!canvas.parentNode) container.append(canvas);
    },
    draw(project, version) {
      if (!current || !ctx) return;
      const w = container.clientWidth,
        h = container.clientHeight;
      const key = [w, h, ...version].join("/");
      if (key === stamp) return;
      stamp = key;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      ctx.clearRect(0, 0, w, h);
      paintVoyage(ctx, current, (p) => project(p, w, h), w, h);
    },
    capture(source, w, h, project, mime) {
      if (!current) return source.toDataURL(mime);
      const copy = document.createElement("canvas");
      copy.width = w;
      copy.height = h;
      const c = copy.getContext("2d");
      c.drawImage(source, 0, 0, w, h);
      paintVoyage(c, current, (p) => project(p, w, h), w, h);
      c.fillStyle = "rgba(5,15,28,.9)";
      c.fillRect(0, h - 31, w, 31);
      c.font = "12px system-ui";
      c.fillStyle = "#eaf9ff";
      c.fillText(
        [
          current.name,
          current.source,
          current.seenAt ? new Date(current.seenAt).toISOString() : "Time unknown",
          "Solid · reported track",
          current.route ? "Dashed · model" : "",
          "NGA WPI · Natural Earth",
        ]
          .filter(Boolean)
          .join("   /   "),
        12,
        h - 11,
        w - 24,
      );
      return copy.toDataURL(mime);
    },
  };
}
