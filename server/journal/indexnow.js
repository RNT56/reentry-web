import { editionPath } from "../../src/features/journal/edition-list.js";

// Public proof of host ownership, served for IndexNow verification.
export const indexNowKey = "0be18d66fe080fe39464b5b9aa9f5829";
export const indexNowKeyPath = "/" + indexNowKey + ".txt";

export async function submitIndexNow(origin, urls, fetcher = fetch) {
  const site = new URL(origin);
  if (site.protocol !== "https:")
    throw Error("IndexNow submission requires an HTTPS origin.");
  const urlList = [...new Set(urls)].map((value) => {
    const url = new URL(value);
    if (
      url.origin !== site.origin ||
      url.username ||
      url.password ||
      url.hash ||
      !/^\/(?:journal(?:\/[^/]+)?|buyback-calculator)?$/.test(url.pathname) ||
      (url.pathname === "/buyback-calculator" &&
        url.search !== "" &&
        url.search !== "?lang=de") ||
      [...url.searchParams.keys()].some(
        (key) => !["category", "lang", "page"].includes(key),
      )
    )
      throw Error("IndexNow accepts only canonical public reading URLs.");
    return url.href;
  });
  if (!urlList.length || urlList.length > 10000)
    throw Error("Submit between 1 and 10,000 changed public URLs.");
  const response = await fetcher("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      host: site.hostname,
      key: indexNowKey,
      keyLocation: site.origin + indexNowKeyPath,
      urlList,
    }),
    signal: AbortSignal.timeout(8000),
  });
  await response.body?.cancel();
  if (![200, 202].includes(response.status))
    throw Error("IndexNow rejected the update with HTTP " + response.status);
  return { status: response.status, submitted: urlList.length };
}

export function registerIndexNow(app, { origin, enabled = false, fetcher }) {
  app.get(indexNowKeyPath, (_req, reply) =>
    reply
      .type("text/plain; charset=utf-8")
      .header("X-Robots-Tag", "noindex")
      .send(indexNowKey),
  );
  if (!enabled) return () => {};
  const pending = new Set();
  const notifyPublicChange = ({ slug, languages }) => {
    const articleURL = origin + editionPath(slug);
    const urls = [...new Set(languages)].flatMap((language) => {
      const suffix = language === "de" ? "?lang=de" : "";
      return [origin + "/journal" + suffix, articleURL + suffix];
    });
    if (!urls.length) return;
    // Called only after the public mutation commits, with actual public languages.
    const task = submitIndexNow(origin, urls, fetcher)
      .catch((error) =>
        app.log.warn(
          { err: { message: error.message } },
          "IndexNow notification failed",
        ),
      )
      .finally(() => pending.delete(task));
    pending.add(task);
  };
  app.addHook("onClose", async () => {
    await Promise.allSettled([...pending]);
  });
  return notifyPublicChange;
}
