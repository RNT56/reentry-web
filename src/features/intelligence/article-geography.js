import {
  journalRegions,
  journalCountries,
  journalCountryName,
} from "../../domain/journal-geography.js";
import { esc } from "../../shared/format.js";

export function geographyLabel(geography) {
  return [
    ...(geography?.regions || []).map((id) => journalRegions[id]),
    ...(geography?.countries || []).map((code) =>
      journalCountryName(code, "en"),
    ),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function articleGeographyMarkup(draft) {
  const geography = draft.geography;
  const automatic = geography == null;
  const countries = Object.entries(journalCountries).sort((a, b) =>
    journalCountryName(a[0], "en").localeCompare(
      journalCountryName(b[0], "en"),
    ),
  );
  return `<details class="editor-geography" data-editor-section="geography" data-article-geography>
    <summary class="disclosure-summary">Geographic coverage</summary>
    <p>Choose the economies, markets and events this article covers. Countries also include their region.</p>
    <label class="consent-line"><input type="checkbox" name="journal-geography-auto" ${automatic ? "checked" : ""}> Suggest coverage from the article’s title, headings and assets</label>
    <p class="small" data-geography-suggestion${automatic ? "" : " hidden"}>${esc(geographyLabel(draft.resolvedGeography) || "Coverage suggestions appear after saving the draft.")}</p>
    <fieldset class="article-geography-selection" ${automatic ? "disabled hidden" : ""}>
      <legend>Regions and countries</legend>
      <div class="article-geography-regions">${Object.entries(journalRegions)
        .map(
          ([id, label]) =>
            `<label><input type="checkbox" name="journal-region" value="${id}" ${geography?.regions.includes(id) ? "checked" : ""}>${esc(label)}</label>`,
        )
        .join("")}</div>
      <details class="article-geography-countries"><summary>Countries and territories <span data-country-count></span></summary>
        <label for="draft-country-search">Find a country</label><input type="search" id="draft-country-search" data-country-search autocomplete="off" placeholder="Country name or code">
        <div class="article-geography-country-list">${countries.map(([code, value]) => `<label data-country-option data-country-match="${esc([code, value.en, value.de, ...(value.aliases || [])].join(" ").toLocaleLowerCase())}"><input type="checkbox" name="journal-country" value="${code}" ${geography?.countries.includes(code) ? "checked" : ""}>${esc(journalCountryName(code, "en"))}</label>`).join("")}</div>
        <p class="small" data-country-empty hidden>No matching countries.</p>
      </details>
      <p class="small" data-geography-selected></p>
    </fieldset>
  </details>`;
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

export function mountArticleGeography(root) {
  const automatic = root.querySelector('[name="journal-geography-auto"]');
  const selection = root.querySelector(".article-geography-selection");
  const search = root.querySelector("[data-country-search]");
  function update() {
    selection.hidden = automatic.checked;
    selection.disabled = automatic.checked;
    root.querySelector("[data-geography-suggestion]").hidden =
      !automatic.checked;
    const geography = readArticleGeography(root);
    root.querySelector("[data-country-count]").textContent = geography
      ?.countries.length
      ? `· ${geography.countries.length} selected`
      : "";
    root.querySelector("[data-geography-selected]").textContent =
      geographyLabel(geography) || "Choose the places this article covers.";
  }
  root.addEventListener("change", update);
  search.addEventListener("input", (event) => {
    event.stopPropagation();
    const query = search.value.trim().toLocaleLowerCase();
    let matches = 0;
    for (const option of root.querySelectorAll("[data-country-option]")) {
      option.hidden = !option.dataset.countryMatch.includes(query);
      if (!option.hidden) matches++;
    }
    root.querySelector("[data-country-empty]").hidden = matches > 0;
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  update();
}
