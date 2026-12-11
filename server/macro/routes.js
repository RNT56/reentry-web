export function registerMacroRoutes(app, service, { globe } = {}) {
  app.get("/api/macro", { preHandler: app.requireUser }, async (req) => {
    const snap = await service.snapshot({ force: req.query?.refresh === "1" });
    if (!globe) return snap;
    return {
      ...snap,
      catalysts: globe.getMacroCatalysts?.({ daysAhead: 45 }) || [],
      physical: globe.getPhysicalMacro?.() || null,
    };
  });
}
