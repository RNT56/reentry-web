import { archiveURL } from "./archive-view.js";
import { bindEditionLogos } from "./edition-list.js";
import { journalText } from "./language.js";
import { installEditionTimeline } from "./timeline.js";

const normalize = (value) => value.trim().replace(/\s+/gu, " ");

// Keep the forms mounted so typing, IME composition and open select controls
// survive an update. The persistent status node announces the new result count.
function updateArchive(library, next, status) {
  function replace(selector, parent) {
    const current = library.querySelector(selector);
    const incoming = next.querySelector(selector);
    if (current && incoming) current.replaceWith(incoming);
    else if (current) current.remove();
    else if (incoming) parent?.append(incoming);
  }
  status.textContent = next.querySelector('[role="status"]').textContent;
  replace(
    ".journal-cover-date",
    library.querySelector(".journal-frontispiece-copy"),
  );
  replace(".journal-categories");
  replace(".journal-regions");
  replace(
    ".journal-holdings-filter",
    library.querySelector(".journal-filters"),
  );
  replace(".journal-results-bar h2");
  replace(".journal-clear", status.parentElement);
  replace("#journal-results");
  replace(".journal-pages", library);
}

export function installArchiveSearch(root, { load, commit, navigate }) {
  const library = root.querySelector(".journal-library");
  if (!library) return () => {};
  const form = library.querySelector(".journal-search");
  const input = form.elements.q;
  const sort = library.querySelector("[data-journal-sort]");
  const country = library.querySelector("#journal-country");
  const status = library.querySelector('[role="status"]');
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let accepted = normalize(input.value);
  let acceptedStatus = status.textContent;
  let composing = false;
  let timer;
  let pending;
  let pendingCountries;
  let stopTimeline = installEditionTimeline(library);
  bindEditionLogos(library);
  function syncCountries() {
    if (!pendingCountries || !country) return;
    const value = pendingCountries.value;
    country.replaceChildren(...pendingCountries.childNodes);
    country.value = value;
    pendingCountries = undefined;
  }

  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    library.querySelector("#journal-results").removeAttribute("aria-busy");
  }

  async function search(q) {
    const request = new AbortController();
    pending = request;
    library.querySelector("#journal-results").setAttribute("aria-busy", "true");
    const filters = {
      ...Object.fromEntries(new FormData(form)),
      q,
      lang: library.lang,
    };
    try {
      const result = await load(filters, request.signal);
      if (request.signal.aborted || !library.isConnected) return;
      stopTimeline();
      updateArchive(library, result.library, status);
      pendingCountries = result.library.querySelector("#journal-country");
      if (library.ownerDocument.activeElement !== country) syncCountries();
      result.sync?.();
      bindEditionLogos(library);
      commit(filters);
      stopTimeline = installEditionTimeline(library);
      accepted = q;
      acceptedStatus = status.textContent;
    } catch {
      if (!request.signal.aborted)
        status.textContent = journalText(
          library.lang,
          "Couldn’t update the results. Use the search button to retry.",
        );
    } finally {
      if (pending === request) {
        pending = undefined;
        library.querySelector("#journal-results").removeAttribute("aria-busy");
      }
    }
  }

  function schedule() {
    cancel();
    const q = normalize(input.value);
    for (const link of library.querySelectorAll(".journal-filters a")) {
      const filters = new URLSearchParams(
        link.getAttribute("href").split("?")[1],
      );
      link.href = archiveURL({ ...Object.fromEntries(filters), q }, !!navigate);
    }
    if (q === accepted) {
      status.textContent = acceptedStatus;
      return;
    }
    timer = setTimeout(() => search(q), q ? 160 : 0);
  }

  input.addEventListener(
    "compositionstart",
    () => {
      composing = true;
      cancel();
    },
    options,
  );
  input.addEventListener(
    "compositionend",
    () => {
      composing = false;
      schedule();
    },
    options,
  );
  input.addEventListener(
    "input",
    (event) => {
      if (!composing && !event.isComposing) schedule();
    },
    options,
  );

  const filterForms = country ? [sort, country.form] : [sort];
  for (const filterForm of filterForms) {
    filterForm.addEventListener(
      "formdata",
      ({ formData }) => {
        const q = normalize(input.value);
        if (q) formData.set("q", q);
        else formData.delete("q");
      },
      options,
    );
    filterForm.querySelector('button[type="submit"]').hidden = true;
    filterForm
      .querySelector("select")
      .addEventListener("change", () => filterForm.requestSubmit(), options);
  }
  country?.addEventListener("blur", syncCountries, options);

  // Enter and Search keep the original GET navigation, including on failure.
  for (const action of [form, ...filterForms]) {
    action.addEventListener(
      "submit",
      (event) => {
        cancel();
        if (navigate) {
          event.preventDefault();
          navigate(archiveURL(Object.fromEntries(new FormData(action)), true));
        }
      },
      options,
    );
  }

  const win = library.ownerDocument.defaultView;
  win.addEventListener("pagehide", cancel, options);
  win.addEventListener(
    "pageshow",
    (event) => {
      if (event.persisted) schedule();
    },
    options,
  );
  return () => {
    listeners.abort();
    cancel();
    stopTimeline();
  };
}
