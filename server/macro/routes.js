export function registerMacroRoutes(app, service) {
  app.get("/api/macro", { preHandler: app.requireUser }, async (req) =>
    service.snapshot({ force: req.query?.refresh === "1" }),
  );
}
