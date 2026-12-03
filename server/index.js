import { createApp } from "./app.js";
const app = await createApp({
  platform: { indexNowEnabled: process.env.NODE_ENV === "production" },
});
await app.listen({
  port: Number(process.env.PORT || 4173),
  host: process.env.HOST || "127.0.0.1",
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await app.close();
    process.exit(0);
  });
