const line = (short = false) =>
  `<i class="capitol-placeholder-line${short ? " is-short" : ""}"></i>`;
const title = (text) =>
  `<div class="capitol-section-title"><h2>${text}</h2></div>`;

// People and filters keep their reading order when the ledger is replaced.
export function capitolLoading(filters = {}, controls = "") {
  return `<section class="politician-section" data-capitol-people aria-labelledby="capitol-people-heading" ${filters.member ? "hidden" : ""}>${filters.member ? "" : peopleLoading()}</section>
    ${controls}
    <div data-capitol-results class="capitol-results" aria-busy="true">${resultsLoading(filters)}</div>`;
}

export function peopleLoading() {
  return `<div class="capitol-loading-layout" aria-hidden="true">
    <div class="capitol-section-title"><h2 id="capitol-people-heading">People</h2></div>
    <div class="politician-rail">${Array.from({ length: 10 }, () => `<div class="politician-card"><span class="political-avatar large capitol-placeholder"></span><span class="politician-caption">${line()}${line(true)}</span></div>`).join("")}</div></div>`;
}

export function resultsLoading({ member = "", ticker = "", view = "" } = {}) {
  const people = member
    ? `<section class="politician-focus"><span class="political-avatar capitol-placeholder"></span><div class="capitol-placeholder-copy">${line(true)}${line()}${line(true)}</div></section>`
    : "";
  const assets = ticker
    ? `<section class="capitol-asset-focus">${title("Asset activity")}<div class="capitol-placeholder-chart"></div></section>`
    : `<section class="disclosure-assets">${title("Asset activity")}<div class="disclosure-asset-rail">${Array.from({ length: 8 }, () => `<div class="capitol-placeholder-asset"><span class="capitol-placeholder-mark"></span><span>${line()}${line(true)}</span></div>`).join("")}</div></section>`;
  const rows = Array.from(
    { length: 6 },
    () =>
      `<div class="disclosure-row"><div class="disclosure-person"><span class="political-avatar capitol-placeholder"></span><span>${line()}${line(true)}</span></div><div class="disclosure-asset">${line()}</div><span class="disclosure-side">${line(true)}</span><span class="disclosure-amount">${line()}${line(true)}</span><span class="disclosure-dates">${line()}${line(true)}</span><span class="disclosure-expand"></span></div>`,
  ).join("");
  const ledger = `<section class="disclosure-ledger">${title("Disclosures")}<div class="disclosure-columns"><span>Filer</span><span>Asset</span><span>Action</span><span>Range · USD</span><span>Filed</span><span></span></div>${rows}</section>`;
  const content = member
    ? people +
      (view === "returns"
        ? '<section class="capitol-placeholder-estimate"></section>'
        : "") +
      (ticker ? assets : "") +
      ledger
    : ticker
      ? assets + ledger
      : ledger + assets;
  return `<div class="capitol-loading-layout" role="status" aria-label="Loading disclosures"><div aria-hidden="true">${content}</div></div>`;
}

export const filterKeys = Object.freeze([
  "days",
  "chamber",
  "side",
  "scope",
  "q",
  "member",
  "ticker",
]);
export const capitolFilters = (memory) =>
  Object.fromEntries(filterKeys.map((k) => [k, memory[k]]));
export const sameCapitolFilters = (a, b) =>
  !!a && !!b && filterKeys.every((k) => a[k] === b[k]);

export function disclosureQuery(memory, page) {
  const query = new URLSearchParams({ members: "cards" });
  for (const key of filterKeys) {
    const value = memory?.[key];
    if (value !== undefined && value !== "") query.set(key, value);
  }
  if (page) {
    query.set("offset", page.offset);
    query.set("version", page.version);
  } else if (memory?.filing) query.set("filing", memory.filing);
  return "/api/politics?" + query;
}
