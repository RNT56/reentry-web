import { parseRoute, routeParams } from "./router.js";
import { routeEntries } from "./route-entries.js";

let routes;
const hinted = new Set();
const loadedStyles = new Map();
function ensureStylesheet(href) {
  if (loadedStyles.has(href)) return loadedStyles.get(href);
  const promise = new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = resolve;
    link.onerror = () => {
      link.remove();
      loadedStyles.delete(href);
      reject(new Error("Workspace styles could not load. Please retry."));
    };
    document.head.append(link);
  });
  loadedStyles.set(href, promise);
  return promise;
}
export function loadRoute(key) {
  routes ||= JSON.parse(
    document.getElementById("app").dataset.routeAssets || "{}",
  );
  const [entry, ...imports] = routes[key] || [routeEntries[key]];
  const stylePromises = [];
  for (const href of imports) {
    if (href.endsWith(".css")) {
      stylePromises.push(ensureStylesheet(href));
      continue;
    }
    if (hinted.has(href)) continue;
    hinted.add(href);
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = href;
    document.head.append(link);
  }
  const modPromise = import(entry);
  return stylePromises.length
    ? Promise.all([modPromise, ...stylePromises]).then(([mod]) => mod)
    : modPromise;
}
export function prepareDestination(hash, user) {
  if (!user) return;
  const { page } = parseRoute(hash);
  if ((page === "studio" || page === "owner") && !user.author) return;
  const key =
    page === "settings" && routeParams(hash).get("section") === "ai"
      ? "ai"
      : page === "markets" && routeParams(hash).get("view") === "heatmap"
        ? "heatmaps"
        : page;
  // Mounting the destination owns error reporting and retry.
  if (Object.hasOwn(routeEntries, key)) loadRoute(key).catch(() => {});
}
