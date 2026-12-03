import { request } from "../../shared/http.js";
export function readJournalPage(params, language, signal) {
  const slug = params.get("article");
  const revision = params.get("edition");
  const path = slug
    ? "/api/public/journal/" +
      encodeURIComponent(slug) +
      "?" +
      new URLSearchParams({
        ...(revision ? { v: revision } : {}),
        lang: language,
      })
    : "/api/journal-reader/archive?" +
      new URLSearchParams({ ...Object.fromEntries(params), lang: language });
  return request(path, "GET", undefined, { signal });
}
