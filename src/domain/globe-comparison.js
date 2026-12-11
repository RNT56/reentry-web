// Pure multi-asset geopolitical exposure comparison helper.
// Kept catalog-free so browser bundles never pull server-side infrastructure catalogs.

export function buildMultiAssetComparison(profiles = []) {
  if (!Array.isArray(profiles) || profiles.length < 2) return null;
  const nodeMap = new Map();
  for (const p of profiles) {
    for (const exp of p.exposures || []) {
      const key = exp.nodeId || exp.id;
      if (!nodeMap.has(key)) {
        nodeMap.set(key, {
          nodeId: key,
          name: exp.name,
          shortName: exp.shortName,
          lat: exp.lat,
          lon: exp.lon,
          assets: [],
        });
      }
      nodeMap.get(key).assets.push({
        symbol: p.symbol,
        weight: exp.weight,
        direction: exp.direction,
        channel: exp.channel,
      });
    }
  }
  const sharedNodes = [...nodeMap.values()]
    .filter((n) => n.assets.length >= 2)
    .map((n) => {
      const dirs = new Set(n.assets.map((a) => a.direction));
      const isHedge = dirs.has("headwind") && dirs.has("tailwind");
      return { ...n, isHedge };
    })
    .sort((a, b) => Number(b.isHedge) - Number(a.isHedge) || b.assets.length - a.assets.length);

  return {
    symbols: profiles.map((p) => p.symbol),
    sharedNodes,
  };
}
