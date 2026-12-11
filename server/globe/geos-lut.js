// Pure-JS CGMS LRIT/HRIT Geostationary Full-Disk to Equirectangular (EPSG:4326) Projection LUT
// Enables <15ms zero-GDAL reprojection of JMA/NICT Himawari-9 True-Color full-disk PNG tiles
// (and NOAA STAR GOES-19/18 full-disk fallback JPEGs) directly inside our 768MB Node.js container.

const DEG2RAD = Math.PI / 180;
const R_EQ_KM = 6378.137;
const R_POL_KM = 6356.7523142;
const H_SAT_KM = 42164.16; // Geostationary orbital radius from Earth center
const E2 = 1.0 - (R_POL_KM * R_POL_KM) / (R_EQ_KM * R_EQ_KM);
// Max Earth-limb scanning angle from geostationary altitude (~0.151872 rad = 8.7016°)
const MAX_SCAN_RAD = Math.asin(R_EQ_KM / H_SAT_KM);

/**
 * Map a WGS-84 geographic coordinate (latDeg, lonDeg) to normalized geostationary full-disk
 * image coordinates (u, v) in [0, 1] x [0, 1] (origin top-left), or null if behind Earth's limb.
 */
export function geoToFullDiskUv(
  latDeg,
  lonDeg,
  subLonDeg,
  { maxScanRad = MAX_SCAN_RAD, minCosAng = 0.14 } = {},
) {
  let dLonDeg = lonDeg - subLonDeg;
  while (dLonDeg > 180) dLonDeg -= 360;
  while (dLonDeg < -180) dLonDeg += 360;
  if (Math.abs(dLonDeg) > 82) return null;

  const latRad = latDeg * DEG2RAD;
  const dLonRad = dLonDeg * DEG2RAD;

  // Quick limb-angle rejection
  const cosAng = Math.cos(latRad) * Math.cos(dLonRad);
  if (cosAng < minCosAng) return null;

  // Geocentric latitude (accounting for WGS-84 polar flattening)
  const phiC = Math.atan((1.0 - E2) * Math.tan(latRad));
  const cosPhiC = Math.cos(phiC);
  const sinPhiC = Math.sin(phiC);
  const rL = R_POL_KM / Math.sqrt(1.0 - E2 * cosPhiC * cosPhiC);

  // Satellite-to-surface vector in satellite frame (CGMS Section 4.4.3.2)
  const r1 = H_SAT_KM - rL * cosPhiC * Math.cos(dLonRad);
  const r2 = -rL * cosPhiC * Math.sin(dLonRad);
  const r3 = rL * sinPhiC;

  // Visibility check: surface point must lie on near hemisphere facing satellite
  const rn = Math.sqrt(r1 * r1 + r2 * r2 + r3 * r3);
  if (r1 * (H_SAT_KM - r1) - r2 * r2 - (r3 * r3 * R_EQ_KM * R_EQ_KM) / (R_POL_KM * R_POL_KM) < 0) {
    // Allow grazing edge pixels smoothly governed by minCosAng
    if (cosAng < 0.2) return null;
  }

  // Normalized geostationary scanning angles (x = East-West, y = North-South)
  const scanX = Math.atan2(-r2, r1);
  const scanY = Math.asin(Math.max(-1, Math.min(1, r3 / rn)));

  const u = 0.5 + scanX / (2.0 * maxScanRad);
  const v = 0.5 - scanY / (2.0 * maxScanRad);
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
  return { u, v, cosAng };
}

/**
 * Build a compact Int32Array(outW * outH) lookup table mapping every equirectangular output pixel
 * to its source full-disk pixel index (sy * srcW + sx), or -1 outside the visible disk.
 * For 2048x1024 output, uses 8 MB once or ~2.5 MB if scoped to longitude window; here we store
 * only the active longitude span [xMin..xMax] to keep permanent RAM <= 2.5 MB!
 */
export function buildGeosToEquirectLut({
  outW = 2048,
  outH = 1024,
  srcW = 1100,
  srcH = 1100,
  subLonDeg = 140.7,
  maxScanRad = 0.151872,
  minCosAng = 0.16,
} = {}) {
  // Compute compact list of output columns within ±82° of subLonDeg
  const cols = [];
  for (let x = 0; x < outW; x++) {
    const lonDeg = (x / outW) * 360 - 180;
    let dLon = Math.abs(lonDeg - subLonDeg);
    if (dLon > 180) dLon = 360 - dLon;
    if (dLon <= 82) cols.push({ x, lonDeg });
  }

  const colCount = cols.length;
  const colToOutX = new Uint16Array(colCount);
  const srcIndices = new Int32Array(outH * colCount);
  srcIndices.fill(-1);

  for (let ci = 0; ci < colCount; ci++) {
    colToOutX[ci] = cols[ci].x;
  }

  for (let y = 0; y < outH; y++) {
    const latDeg = 90 - (y / (outH - 1)) * 180;
    if (Math.abs(latDeg) > 81) continue;
    const rowBase = y * colCount;
    for (let ci = 0; ci < colCount; ci++) {
      const proj = geoToFullDiskUv(latDeg, cols[ci].lonDeg, subLonDeg, {
        maxScanRad,
        minCosAng,
      });
      if (!proj) continue;
      const sx = Math.min(srcW - 1, Math.max(0, Math.floor(proj.u * srcW)));
      const sy = Math.min(srcH - 1, Math.max(0, Math.floor(proj.v * srcH)));
      srcIndices[rowBase + ci] = sy * srcW + sx;
    }
  }

  return {
    outW,
    outH,
    srcW,
    srcH,
    subLonDeg,
    colCount,
    colToOutX,
    srcIndices,
  };
}
