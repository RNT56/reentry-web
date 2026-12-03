import { parseRoute, routeParams } from "./router.js";
import { routeEntries } from "./route-entries.js";

let routes;
const hinted = new Set();
export function loadRoute(key) {
  routes ||= JSON.parse(
    document.getElementById("app").dataset.routeAssets || "{}",
  );
  const [entry, ...imports] = routes[key] || [routeEntries[key]];
  for (const href of imports) {
    if (hinted.has(href)) continue;
    hinted.add(href);
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = href;
    document.head.append(link);
  }
  return import(entry);
}
export function prepareDestination(hash, user) {
  const { page } = parseRoute(hash);
  if ((page === "studio" || page === "owner") && !user.author) return;
  const key =
    page === "settings" && routeParams(hash).get("section") === "ai"
      ? "ai"
      : page;
  // Mounting the destination owns error reporting and retry.
  if (Object.hasOwn(routeEntries, key)) loadRoute(key).catch(() => {});
}
