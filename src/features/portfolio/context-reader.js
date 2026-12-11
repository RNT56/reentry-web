import { request } from "../../shared/http.js";
import { assetRoute, workspaceURL } from "../../app/router.js";
import { preferredJournalLanguage } from "../journal/language.js";

export const contextSections = Object.freeze({
  journal: "Journal",
  research: "Research",
  scenarios: "Scenarios",
  capitol: "Capitol",
  exposure: "Exposure",
});
export function contextDestination(
  symbol,
  section,
  entry = "",
  language = preferredJournalLanguage(),
) {
  if (section === "exposure") {
    return workspaceURL("globe", { symbol });
  }
  if (section === "journal") {
    const query = new URLSearchParams();
    if (!entry) query.set("symbol", symbol);
    query.set("lang", language === "de" ? "de" : "en");
    return (
      "/journal" +
      (entry ? "/" + encodeURIComponent(entry) : "") +
      (query.size ? "?" + query : "")
    );
  }
  return assetRoute(section === "capitol" ? "politics" : "explore", symbol, {
    ...(section === "scenarios"
      ? { tab: "scenarios", ...(entry ? { scenario: entry } : {}) }
      : {}),
    ...(section === "research" && entry ? { job: entry } : {}),
  });
}

/** Load article formatting and the reader UI only when a reader is opened. */
export function openContextReader(options) {
  let cancelled = false;
  let panel;
  import("./context-drawer.js")
    .then(({ openAssetContextDrawer }) => {
      if (!cancelled) panel = openAssetContextDrawer(options);
    })
    .catch(() => {
      if (!cancelled)
        location.assign(
          contextDestination(
            options.asset.symbol,
            options.section,
            options.entry,
            options.language || preferredJournalLanguage(),
          ),
        );
    });
  return {
    destroy() {
      cancelled = true;
      panel?.destroy();
    },
  };
}

/** Each navigation owns its request. Late results cannot replace a newer tab or asset. */
export function createContextReader(symbol, { read = request } = {}) {
  let controller,
    generation = 0,
    destroyed = false;
  return {
    async load({
      section,
      entry = "",
      days = 90,
      offset = 0,
      version,
      language = "en",
    } = {}) {
      if (destroyed) return null;
      if (!Object.hasOwn(contextSections, section))
        throw Error("Unknown context section.");
      const epoch = ++generation;
      controller?.abort();
      controller = new AbortController();
      const options = { signal: controller.signal };
      let path;
      if (section === "capitol") {
        const params = new URLSearchParams({
          ticker: symbol,
          days: String(days),
          offset: String(offset),
        });
        if (version) params.set("version", version);
        path = "/api/politics?" + params;
      } else if (!entry)
        path =
          `/api/asset-context/${section}?` +
          new URLSearchParams({ symbol, offset: String(offset) });
      else
        path =
          (section === "journal"
            ? "/api/public/journal/"
            : section === "research"
              ? "/api/research/jobs/"
              : "/api/scenarios/") + encodeURIComponent(entry);
      if (section === "journal")
        path +=
          (path.includes("?") ? "&" : "?") +
          "lang=" +
          (language === "de" ? "de" : "en");
      try {
        const data = await read(path, "GET", undefined, options);
        if (destroyed || generation !== epoch) return null;
        if (
          section !== "capitol" &&
          data.symbol !== symbol &&
          !(
            section === "journal" &&
            data.assets?.some((asset) => asset.symbol === symbol)
          )
        )
          throw Error("This entry belongs to another asset.");
        if (
          section === "capitol" &&
          data.rows.some((row) => row.ticker !== symbol)
        )
          throw Error("These disclosures belong to another asset.");
        if (
          section === "research" &&
          entry &&
          (data.kind !== "research" || data.status !== "completed")
        )
          throw Error("This brief is unavailable.");
        return data;
      } catch (error) {
        if (destroyed || generation !== epoch || options.signal.aborted)
          return null;
        throw error;
      }
    },
    cancel() {
      generation++;
      controller?.abort();
    },
    destroy() {
      destroyed = true;
      generation++;
      controller?.abort();
    },
  };
}

export function contextEntryFromURL(href, section, base) {
  const url = new URL(href, base);
  if (section === "journal")
    return decodeURIComponent(url.pathname.split("/")[2] || "");
  const query = new URLSearchParams(url.hash.split("?")[1] || url.search);
  return section === "research"
    ? query.get("job") || ""
    : section === "scenarios"
      ? query.get("scenario") || ""
      : "";
}
