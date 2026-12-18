export const navigation = Object.freeze([
  { id: "portfolio", label: "Portfolio", icon: "portfolio" },
  { id: "explore", label: "Research", icon: "research" },
  { id: "markets", label: "Markets", icon: "markets" },
  { id: "globe", label: "Globe", icon: "globe" },
  { id: "politics", label: "Capitol", icon: "capitol" },
  { id: "journal", label: "Journal", icon: "journal" },
]);
const pages = new Set([
  ...navigation.map((item) => item.id),
  "activity",
  "settings",
  "studio",
  "owner",
]);
export function workspaceLabel(page) {
  return (
    navigation.find(({ id }) => id === page)?.label ||
    {
      activity: "Buybacks",
      settings: "Account",
      studio: "Studio",
      owner: "Owner",
    }[page]
  );
}
export const routeParams = (hash) => new URLSearchParams(hash.split("?")[1]);

export function parseRoute(hash) {
  const path = hash.replace(/^#\/?/, "").split("?")[0];
  const params = routeParams(hash);
  const legacy = { journal: "journal", studio: "studio", admin: "owner" };
  const page =
    path === "explore" && Object.hasOwn(legacy, params.get("tab"))
      ? legacy[params.get("tab")]
      : path;
  return {
    page: pages.has(page) ? page : "portfolio",
    selected: params.get("asset"),
  };
}
export function workspaceURL(page, values = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== null && value !== undefined && value !== "")
      params.set(key, value);
  return (
    "#/" +
    (pages.has(page) ? page : "portfolio") +
    (params.size ? "?" + params : "")
  );
}
export function routeURL(page, selected) {
  return workspaceURL(page, { asset: page === "portfolio" ? selected : null });
}
export function assetRoute(
  page,
  symbol,
  { tab, job, scenario, branch, list, view } = {},
) {
  return workspaceURL(page, { symbol, tab, job, scenario, branch, list, view });
}
const listing = (value) => {
  const symbol = (value || "").trim().toUpperCase();
  return /^[A-Z0-9.^=:_/-]{1,40}$/.test(symbol) ? symbol : "";
};
export function applyAssetRoute(model, hash) {
  const { page } = parseRoute(hash);
  const params = routeParams(hash);
  const symbol = listing(params.get("symbol"));
  if (page === "explore") {
    const tab = params.get("tab");
    model.intelligence = {
      ...model.intelligence,
      symbol: symbol || null,
      entrySymbol: symbol || null,
      entryPending: !!(symbol || params.get("view")),
      watchlistId: params.has("list")
        ? params.get("list") === "all"
          ? null
          : params.get("list")
        : symbol
          ? null
          : undefined,
      tab: ["scenarios", "strategies"].includes(tab) ? tab : "research",
      view: ["chart", "evidence"].includes(params.get("view"))
        ? params.get("view")
        : params.has("job") || params.has("monitor") || tab === "evidence"
          ? "evidence"
          : "chart",
      comparison:
        tab === "strategies"
          ? Object.fromEntries(
              ["strategy", "capital", "fee", "bps", "currency"]
                .filter((key) => params.has(key))
                .map((key) => [key, params.get(key)]),
            )
          : {},
      jobId: params.get("job"),
      focusSetId: params.get("scenario"),
      aiJobId: params.get("analysis"),
      aiEventKey: params.get("branch"),
      monitorJobId: params.get("monitor"),
      monitorChange: /^\d+$/.test(params.get("change") || "")
        ? Number(params.get("change"))
        : null,
    };
  } else if (page === "politics") {
    if (params.has("symbol") && !symbol) return;
    model.politics = {
      days: [0, 30, 90, 365].includes(Number(params.get("days") ?? 90))
        ? Number(params.get("days") ?? 90)
        : 90,
      chamber: params.get("chamber") || "all",
      side: params.get("side") || "all",
      scope: params.get("scope") || "all",
      q: params.get("q") || "",
      member: params.get("member") || "",
      ticker: symbol || listing(params.get("ticker")),
    };
    if (params.get("filing")) model.politics.filing = params.get("filing");
    if (params.get("view") === "returns") model.politics.view = "returns";
    if (["high", "low"].includes(params.get("band")))
      model.politics.band = params.get("band");
  }
}

export function initialRoute(user, newAccount = false) {
  let start = location.hash;
  if (!start && !newAccount) {
    try {
      start = sessionStorage.getItem("reentry:last:" + user.id);
    } catch {
      // The portfolio is always available when browser storage is disabled.
    }
  }
  return start?.startsWith("#/") ? start : "#/portfolio";
}
