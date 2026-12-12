import { archiveURL } from "./archive-view.js";
import { installArchiveSearch } from "./live-search.js";

const metadataSelector = [
  'meta[name="description"]',
  'meta[name="robots"]',
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'link[rel="canonical"]',
  'link[rel="alternate"]',
  'script[type="application/ld+json"]',
].join(",");

// Template contents are inert. Images begin loading only after accepted results mount.
function parseArchive(html, doc, language) {
  const template = doc.createElement("template");
  template.innerHTML = html;
  const contents = template.content;
  const libraries = contents.querySelectorAll(".journal-library");
  const library = libraries[0];
  if (
    libraries.length !== 1 ||
    library.lang !== language ||
    !library.querySelector("[data-journal-search]") ||
    !library.querySelector("#journal-results")
  )
    throw new Error("Journal archive response unavailable");

  for (const element of library.querySelectorAll(
    "script, iframe, object, embed, base, link, meta, style",
  ))
    element.remove();
  const title = contents.querySelector("title")?.textContent;
  const metadata = [...contents.querySelectorAll(metadataSelector)];
  for (const node of metadata) {
    if (node.matches('script[type="application/ld+json"]'))
      JSON.parse(node.textContent);
  }
  const languageNavigation = contents.querySelector(
    ".journal-masthead-tools .journal-language",
  );
  return {
    library,
    sync() {
      if (title) doc.title = title;
      doc.head
        .querySelectorAll(metadataSelector)
        .forEach((node) => node.remove());
      for (const node of metadata) doc.head.append(doc.importNode(node, true));
      const current = doc.querySelector(
        ".journal-masthead-tools .journal-language",
      );
      if (languageNavigation) {
        const navigation = doc.importNode(languageNavigation, true);
        if (current) current.replaceWith(navigation);
        else doc.querySelector(".journal-masthead-tools")?.prepend(navigation);
      } else current?.remove();
    },
  };
}

export function installPublicArchiveSearch(doc = document, onResults) {
  if (!doc.querySelector(".journal-library")) return () => {};
  const win = doc.defaultView;
  const language = doc.documentElement.lang;
  let acceptedPath = win.location.pathname + win.location.search;
  const destroy = installArchiveSearch(doc, {
    async load(filters, signal) {
      const requestURL = new URL(archiveURL(filters), win.location.href);
      requestURL.searchParams.set("lang", language);
      const path = requestURL.pathname + requestURL.search;
      const response = await win.fetch(path, {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
        signal: win.AbortSignal.any([signal, win.AbortSignal.timeout(15000)]),
      });
      const destination = new URL(response.url || path, win.location.href);
      if (
        !response.ok ||
        destination.origin !== win.location.origin ||
        destination.pathname !== "/journal" ||
        !/^text\/html(?:;|$)/i.test(response.headers.get("content-type") || "")
      )
        throw new Error("Journal archive response unavailable");
      return parseArchive(await response.text(), doc, language);
    },
    commit(filters) {
      win.history.replaceState(win.history.state, "", archiveURL(filters));
      acceptedPath = win.location.pathname + win.location.search;
      onResults?.();
    },
  });
  function restoreHistory() {
    // Index fragment jumps share the accepted query and keep their native history.
    if (win.location.pathname + win.location.search !== acceptedPath) {
      destroy();
      win.location.reload();
    }
  }
  win.addEventListener("popstate", restoreHistory);
  return () => {
    destroy();
    win.removeEventListener("popstate", restoreHistory);
  };
}
