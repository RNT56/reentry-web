// Global Cmd+K / Ctrl+K Command Palette for cross-surface navigation,
// portfolio holdings, Globe chokepoints & presets, and quick actions.

import { esc } from "./format.js";

const GLOBE_SHORTCUTS = [
  { label: "Globe · Portfolio Risk Preset", sub: "Holdings footprints & chokepoints", href: "#/globe?preset=portfolio", group: "Globe" },
  { label: "Globe · Energy & Maritime Preset", sub: "AIS vessels, refineries, pipelines, straits", href: "#/globe?preset=energy", group: "Globe" },
  { label: "Globe · Geopolitical War Room", sub: "Conflicts, ADS-B aviation, AIS tankers", href: "#/globe?preset=warroom", group: "Globe" },
  { label: "Globe · Tech & Supply Chain", sub: "Fabs, subsea cables, cloud/AI regions", href: "#/globe?preset=tech", group: "Globe" },
  { label: "Globe · Earth & Orbit Preset", sub: "Live GFS weather, satellites, Starlink", href: "#/globe?preset=orbit", group: "Globe" },
  { label: "Fly to Strait of Hormuz", sub: "20.5M bbl/d oil · 20% global LNG", href: "#/globe?node=hormuz", group: "Chokepoints" },
  { label: "Fly to Taiwan Strait", sub: "90%+ leading-edge AI chips · 48% containers", href: "#/globe?node=taiwan-strait", group: "Chokepoints" },
  { label: "Fly to Bab el-Mandeb / Red Sea", sub: "Suez southern gate & subsea cables", href: "#/globe?node=bab-el-mandeb", group: "Chokepoints" },
  { label: "Fly to Suez Canal", sub: "Europe–Asia maritime corridor", href: "#/globe?node=suez", group: "Chokepoints" },
  { label: "Fly to Strait of Malacca", sub: "23.7M bbl/d crude · Indo-Pacific", href: "#/globe?node=malacca", group: "Chokepoints" },
  { label: "Fly to Panama Canal", sub: "Gatun Lake Atlantic–Pacific locks", href: "#/globe?node=panama", group: "Chokepoints" },
];

export function installCommandPalette({ getModel, onNavigate }) {
  if (typeof document === "undefined") return () => {};
  let dialog = null;
  let activeIdx = 0;
  let filtered = [];

  function buildItems() {
    const model = getModel?.();
    const isAuthor = Boolean(model?.currentUser?.author);
    const items = [
      { label: "Portfolio", sub: "Holdings, valuation & German tax cockpit", href: "#/portfolio", group: "Surfaces" },
      { label: "Research & Scenarios", sub: "Evidence, AI memos, strategies & scenario trees", href: "#/explore", group: "Surfaces" },
      { label: "Heatmaps", sub: "Stocks, sectors, assets, portfolios, watchlists & replay", href: "#/markets?view=heatmap", group: "Markets" },
      { label: "Markets (Macro)", sub: "53 official series & 11-Central-Bank Policy Matrix", href: "#/markets", group: "Surfaces" },
      { label: "Global Intelligence (/globe)", sub: "3D Earth, live weather, satellites, AIS & stress tests", href: "#/globe", group: "Surfaces" },
      { label: "Capitol (Politics)", sub: "Congressional disclosures, returns & bipartisan clusters", href: "#/politics", group: "Surfaces" },
      { label: "Journal", sub: "Published EN/DE research editions", href: "#/journal", group: "Surfaces" },
      { label: "Buybacks & Activity", sub: "Open sales & reentry target ledger", href: "#/activity", group: "Surfaces" },
      { label: "Account & Settings", sub: "AI providers, passkeys, backups & preferences", href: "#/settings", group: "Surfaces" },
    ];
    if (isAuthor) {
      items.push(
        { label: "Author Studio", sub: "Bilingual EN/DE research editor", href: "#/studio", group: "Surfaces" },
        { label: "Owner Console", sub: "Queue controls, runtime & connector health", href: "#/owner", group: "Surfaces" },
      );
    }
    const holdings = model?.state?.holdings || [];
    for (const h of holdings) {
      if (!h?.symbol) continue;
      items.push(
        {
          label: `${h.symbol} · ${h.name || h.symbol}`,
          sub: `Portfolio position (${h.broker || "Depot"})`,
          href: `#/portfolio?asset=${encodeURIComponent(h.id)}`,
          group: "Holdings",
        },
        {
          label: `${h.symbol} on Global Map`,
          sub: `Inspect ${h.symbol} supply-chain exposure on /globe`,
          href: `#/globe?symbol=${encodeURIComponent(h.symbol)}`,
          group: "Holdings",
        },
      );
    }
    items.push(...GLOBE_SHORTCUTS);
    return items;
  }

  function renderList(query = "") {
    if (!dialog) return;
    const q = query.trim().toLowerCase();
    const all = buildItems();
    filtered = q
      ? all.filter((it) => `${it.label} ${it.sub} ${it.group}`.toLowerCase().includes(q))
      : all;
    filtered = filtered.slice(0, 14);
    activeIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));
    const list = dialog.querySelector("[data-cmdk-list]");
    if (!list) return;
    list.innerHTML = filtered.length
      ? filtered
          .map(
            (it, idx) => `<button type="button" class="cmdk-item ${idx === activeIdx ? "is-active" : ""}" data-cmdk-idx="${idx}">
              <div><strong>${esc(it.label)}</strong><small>${esc(it.sub)}</small></div>
              <span class="cmdk-group">${esc(it.group)}</span>
            </button>`,
          )
          .join("")
      : '<p class="cmdk-empty">No matching surfaces, holdings, or chokepoints.</p>';
  }

  function selectIndex(idx) {
    const item = filtered[idx];
    if (!item) return;
    closePalette();
    onNavigate?.(item.href);
  }

  function closePalette() {
    if (dialog?.open) dialog.close();
  }

  function openPalette() {
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "cmdk-dialog";
      dialog.setAttribute("aria-label", "Quick command palette");
      dialog.innerHTML = `<div class="cmdk-box">
        <div class="cmdk-head">
          <input type="search" class="cmdk-input" data-cmdk-input placeholder="Jump to any surface, holding, preset, or chokepoint…" autocomplete="off" spellcheck="false" />
          <kbd class="cmdk-esc">ESC</kbd>
        </div>
        <div class="cmdk-list" data-cmdk-list role="listbox"></div>
      </div>`;
      dialog.addEventListener("click", (e) => {
        if (e.target === dialog) {
          closePalette();
          return;
        }
        const btn = e.target.closest("[data-cmdk-idx]");
        if (btn) selectIndex(Number(btn.dataset.cmdkIdx));
      });
      const input = dialog.querySelector("[data-cmdk-input]");
      input.addEventListener("input", () => {
        activeIdx = 0;
        renderList(input.value);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          activeIdx = Math.min(filtered.length - 1, activeIdx + 1);
          renderList(input.value);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          activeIdx = Math.max(0, activeIdx - 1);
          renderList(input.value);
        } else if (e.key === "Enter") {
          e.preventDefault();
          selectIndex(activeIdx);
        }
      });
      document.body.append(dialog);
    }
    const input = dialog.querySelector("[data-cmdk-input]");
    input.value = "";
    activeIdx = 0;
    renderList("");
    if (!dialog.open) dialog.showModal();
    input.focus();
  }

  function onKeyDown(e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      if (dialog?.open) closePalette();
      else openPalette();
    }
  }

  window.addEventListener("keydown", onKeyDown);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    dialog?.remove();
  };
}
