import { request } from "../../shared/http.js";

export async function readResearchAssets(list, signal) {
  const query =
    list === undefined ? "" : "?list=" + encodeURIComponent(list || "all");
  const read = (suffix) =>
    request("/api/research/assets" + suffix, "GET", undefined, { signal });
  try {
    return await read(query);
  } catch (error) {
    if (error.status !== 404 || !list) throw error;
    return read("?list=all");
  }
}

export function readEvidence(symbol, signal) {
  const query = "?" + new URLSearchParams({ symbol });
  const read = (path) =>
    request(path + query, "GET", undefined, { signal }).catch(() => null);
  return Promise.all([
    read("/api/research/sources"),
    read("/api/source-monitor"),
    read("/api/scenarios"),
  ]);
}

// A direct asset link already identifies its evidence. Don't serialize these
// requests behind watchlists or the workspace module on a first visit.
export function initialEvidence(selection, signal) {
  if (
    !selection?.symbol ||
    selection.tab === "strategies" ||
    (selection.tab === "research" && selection.view === "chart")
  )
    return;
  return {
    symbol: selection.symbol,
    result: readEvidence(selection.symbol, signal),
  };
}

export function readResearchOverview(list, signal) {
  const read = (url) => request(url, "GET", undefined, { signal });
  return Promise.all([
    read("/api/intelligence"),
    readResearchAssets(list, signal),
    read("/api/research/jobs"),
  ]);
}

export function readAISettings(mode, signal) {
  const read = (url) => request(url, "GET", undefined, { signal });
  return Promise.all([
    read("/api/intelligence?models=" + mode),
    read("/api/ai/costs"),
  ]);
}

export function readStudioIndex(draft, signal) {
  const params = new URLSearchParams({ view: "studio" });
  if (draft) params.set("draft", draft);
  return request("/api/journal?" + params, "GET", undefined, { signal });
}
