import {
  journalRegions,
  journalCountries,
  journalCountryName,
  validateJournalGeography,
} from "../../domain/journal-geography.js";
import { inferJournalDraftGeography } from "../../domain/journal-draft-geography.js";
import { esc } from "../../shared/format.js";

const countrySearchText = (value) =>
  value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();

export function geographyLabel(geography, limit = Infinity) {
  const places = [
    ...(geography?.regions || []).map((id) => journalRegions[id]),
    ...(geography?.countries || []).map((code) =>
      journalCountryName(code, "en"),
    ),
  ].filter(Boolean);
  const visible = places.slice(0, Math.max(0, limit));
  if (visible.length < places.length)
    visible.push(`${places.length - visible.length} more`);
  return visible.join(" · ");
}

function coverageStatus(geography, automatic) {
  const label = geographyLabel(geography, 6);
  return automatic
    ? "Automatic · " + (label || "No geographic coverage detected")
    : "Manual · " + (label || "No geographic coverage selected");
}

export function articleGeographyMarkup(draft, prefix = "draft") {
  const geography = draft.geography;
  const automatic = geography == null;
  const resolved = automatic
    ? draft.resolvedGeography || inferJournalDraftGeography(draft)
    : validateJournalGeography(geography);
  const countries = Object.entries(journalCountries).sort((a, b) =>
    journalCountryName(a[0], "en").localeCompare(
      journalCountryName(b[0], "en"),
    ),
  );
  return `<section class="article-geography" data-article-geography aria-label="Geographic coverage">
    <div class="article-geography-status"><span>Geographic coverage</span><p role="status" aria-live="polite" aria-atomic="true" data-geography-status>${esc(coverageStatus(resolved, automatic))}</p></div>
    <details class="editor-geography" data-editor-section="geography">
      <summary class="disclosure-summary">Edit coverage</summary>
      <p>Choose the economies, markets and events this article covers. Countries also include their region.</p>
      <p class="small" data-geography-full${automatic && resolved.regions.length + resolved.countries.length > 6 ? "" : " hidden"}>${esc(geographyLabel(resolved))}</p>
      <label class="consent-line"><input type="checkbox" name="journal-geography-auto" ${automatic ? "checked" : ""}> Suggest coverage from the article’s title, text and assets</label>
      <fieldset class="article-geography-selection" ${automatic ? "disabled hidden" : ""}>
        <legend>Regions and countries</legend>
        <div class="article-geography-regions">${Object.entries(journalRegions)
          .map(
            ([id, label]) =>
              `<label><input type="checkbox" name="journal-region" value="${id}" ${geography?.regions.includes(id) ? "checked" : ""}>${esc(label)}</label>`,
          )
          .join("")}</div>
        <details class="article-geography-countries"><summary>Countries and territories <span data-country-count></span></summary>
          <label for="${esc(prefix)}-country-search">Find a country</label><input type="search" id="${esc(prefix)}-country-search" data-country-search autocomplete="off" placeholder="Country name or code">
          <div class="article-geography-country-list">${countries.map(([code, value]) => `<label data-country-option data-country-match="${esc(countrySearchText([code, value.en, value.de, ...(value.aliases || [])].join(" ")))}"><input type="checkbox" name="journal-country" value="${code}" ${geography?.countries.includes(code) ? "checked" : ""}>${esc(journalCountryName(code, "en"))}</label>`).join("")}</div>
          <p class="small" data-country-empty hidden>No matching countries.</p>
        </details>
      </fieldset>
    </details>
  </section>`;
}

export function readArticleGeography(root) {
  if (root.querySelector('[name="journal-geography-auto"]').checked)
    return null;
  return {
    regions: [...root.querySelectorAll('[name="journal-region"]:checked')].map(
      (input) => input.value,
    ),
    countries: [
      ...root.querySelectorAll('[name="journal-country"]:checked'),
    ].map((input) => input.value),
  };
}

export function mountArticleGeography(root, getManuscript) {
  const automatic = root.querySelector('[name="journal-geography-auto"]');
  const selection = root.querySelector(".article-geography-selection");
  const search = root.querySelector("[data-country-search]");
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let manualInitialized = !automatic.checked;
  let timer;
  let alive = true;

  function sync() {
    clearTimeout(timer);
    if (!alive) return;
    selection.hidden = automatic.checked;
    selection.disabled = automatic.checked;
    const manual = readArticleGeography(root);
    const geography = automatic.checked
      ? inferJournalDraftGeography(getManuscript())
      : validateJournalGeography(manual);
    const status = root.querySelector("[data-geography-status]");
    const text = coverageStatus(geography, automatic.checked);
    if (status.textContent !== text) status.textContent = text;
    const full = root.querySelector("[data-geography-full]");
    full.hidden =
      !automatic.checked ||
      geography.regions.length + geography.countries.length <= 6;
    if (!full.hidden) full.textContent = geographyLabel(geography);
    root.querySelector("[data-country-count]").textContent = manual?.countries
      .length
      ? `· ${manual.countries.length} selected`
      : "";
  }

  function schedule() {
    clearTimeout(timer);
    if (alive) timer = setTimeout(sync, 180);
  }

  root.addEventListener(
    "change",
    (event) => {
      if (
        event.target === automatic &&
        !automatic.checked &&
        !manualInitialized
      ) {
        const detected = inferJournalDraftGeography(getManuscript());
        const impliedRegions = new Set(
          detected.countries.map((code) => journalCountries[code]?.region),
        );
        for (const input of root.querySelectorAll('[name="journal-region"]'))
          input.checked =
            detected.regions.includes(input.value) &&
            !impliedRegions.has(input.value);
        for (const input of root.querySelectorAll('[name="journal-country"]'))
          input.checked = detected.countries.includes(input.value);
        manualInitialized = true;
      }
      sync();
    },
    options,
  );
  search.addEventListener(
    "input",
    (event) => {
      event.stopPropagation();
      const query = countrySearchText(search.value.trim());
      let matches = 0;
      for (const option of root.querySelectorAll("[data-country-option]")) {
        option.hidden = !option.dataset.countryMatch.includes(query);
        if (!option.hidden) matches++;
      }
      root.querySelector("[data-country-empty]").hidden = matches > 0;
    },
    options,
  );
  search.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter") event.preventDefault();
    },
    options,
  );
  sync();
  return {
    sync,
    schedule,
    destroy() {
      alive = false;
      clearTimeout(timer);
      listeners.abort();
    },
  };
}
