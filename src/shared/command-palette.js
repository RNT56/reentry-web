// Global Cmd+K / Ctrl+K Command Palette for cross-surface navigation,
// portfolio holdings, Globe chokepoints & presets, and quick actions.

import { esc } from "./format.js";

const GLOBE_SHORTCUTS = [
  {
    label: "Globe · Portfolio Risk Preset",
    sub: "Holdings footprints & chokepoints",
    href: "#/globe?preset=portfolio",
    group: "Globe",
  },
  {
    label: "Globe · Energy & Maritime Preset",
    sub: "AIS vessels, refineries, pipelines, straits",
    href: "#/globe?preset=energy",
    group: "Globe",
  },
  {
    label: "Globe · Geopolitical War Room",
    sub: "Conflicts, ADS-B aviation, AIS tankers",
    href: "#/globe?preset=warroom",
    group: "Globe",
  },
  {
    label: "Globe · Tech & Supply Chain",
    sub: "Fabs, subsea cables, cloud/AI regions",
    href: "#/globe?preset=tech",
    group: "Globe",
  },
  {
    label: "Globe · Earth & Orbit Preset",
    sub: "Live GFS weather, satellites, Starlink",
    href: "#/globe?preset=orbit",
    group: "Globe",
  },
  {
    label: "Fly to Strait of Hormuz",
    sub: "20.5M bbl/d oil · 20% global LNG",
    href: "#/globe?node=hormuz",
    group: "Chokepoints",
  },
  {
    label: "Fly to Taiwan Strait",
    sub: "90%+ leading-edge AI chips · 48% containers",
    href: "#/globe?node=taiwan-strait",
    group: "Chokepoints",
  },
  {
    label: "Fly to Bab el-Mandeb / Red Sea",
    sub: "Suez southern gate & subsea cables",
    href: "#/globe?node=bab-el-mandeb",
    group: "Chokepoints",
  },
  {
    label: "Fly to Suez Canal",
    sub: "Europe–Asia maritime corridor",
    href: "#/globe?node=suez",
    group: "Chokepoints",
  },
  {
    label: "Fly to Strait of Malacca",
    sub: "23.7M bbl/d crude · Indo-Pacific",
    href: "#/globe?node=malacca",
    group: "Chokepoints",
  },
  {
    label: "Fly to Panama Canal",
    sub: "Gatun Lake Atlantic–Pacific locks",
    href: "#/globe?node=panama",
    group: "Chokepoints",
  },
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
      {
        label: "Portfolio",
        sub: "Holdings, valuation and tax estimates",
        href: "#/portfolio",
        group: "Workspaces",
      },
      {
        label: "Research & Scenarios",
        sub: "Evidence, AI memos, strategies & scenario trees",
        href: "#/explore",
        group: "Workspaces",
      },
      {
        label: "Heatmaps",
        sub: "Stocks, sectors, assets, portfolios, watchlists & replay",
        href: "#/markets?view=heatmap",
        group: "Markets",
      },
      {
        label: "Markets",
        sub: "Economic indicators and central bank policy",
        href: "#/markets",
        group: "Workspaces",
      },
      {
        label: "Globe",
        sub: "3D Earth, live weather, satellites, AIS & stress tests",
        href: "#/globe",
        group: "Workspaces",
      },
      {
        label: "Capitol",
        sub: "Congressional disclosures, returns & bipartisan clusters",
        href: "#/politics",
        group: "Workspaces",
      },
      {
        label: "Journal",
        sub: "Published EN/DE research editions",
        href: "#/journal",
        group: "Workspaces",
      },
      {
        label: "Buybacks & Activity",
        sub: "Open sales & reentry target ledger",
        href: "#/activity",
        group: "Workspaces",
      },
      {
        label: "Account & Settings",
        sub: "AI providers, passkeys, backups & preferences",
        href: "#/settings",
        group: "Workspaces",
      },
    ];
    if (isAuthor) {
      items.push(
        {
          label: "Author Studio",
          sub: "Bilingual EN/DE research editor",
          href: "#/studio",
          group: "Workspaces",
        },
        {
          label: "Owner Console",
          sub: "Queue controls, runtime & connector health",
          href: "#/owner",
          group: "Workspaces",
        },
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
      ? all.filter((it) =>
          `${it.label} ${it.sub} ${it.group}`.toLowerCase().includes(q),
        )
      : all;
    activeIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));
    const list = dialog.querySelector("[data-cmdk-list]");
    if (!list) return;
    list.innerHTML = filtered.length
      ? filtered
          .map(
            (
              it,
              idx,
            ) => `<div role="option" id="command-${idx}" aria-selected="${idx === activeIdx}" class="cmdk-item ${idx === activeIdx ? "is-active" : ""}" data-cmdk-idx="${idx}">
              <div><strong>${esc(it.label)}</strong><small>${esc(it.sub)}</small></div>
              <span class="cmdk-group">${esc(it.group)}</span>
            </div>`,
          )
          .join("")
      : "";
    dialog.querySelector(".cmdk-empty").hidden = !!filtered.length;
    list.scrollTop = 0;
    highlight(activeIdx);
  }

  function highlight(idx) {
    const input = dialog.querySelector("[data-cmdk-input]");
    if (!filtered.length) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    const previous = dialog.querySelector(".cmdk-item.is-active");
    previous?.classList.remove("is-active");
    previous?.setAttribute("aria-selected", "false");
    activeIdx = Math.max(0, Math.min(idx, filtered.length - 1));
    const option = dialog.querySelector(`#command-${activeIdx}`);
    option.classList.add("is-active");
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest", behavior: "instant" });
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
    if (
      !getModel()?.currentUser ||
      document.querySelector("dialog[open]:not(.cmdk-dialog)")
    )
      return;
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "cmdk-dialog";
      dialog.setAttribute("aria-label", "Quick command palette");
      dialog.innerHTML = `<div class="cmdk-box">
        <div class="cmdk-head">
          <input type="search" class="cmdk-input" data-cmdk-input role="combobox" aria-controls="command-results" aria-expanded="true" aria-autocomplete="list" aria-label="Search workspaces and holdings" placeholder="Workspace, holding or place…" autocomplete="off" spellcheck="false" />
          <button type="button" class="cmdk-esc" aria-label="Close search">Esc</button>
        </div>
        <div class="cmdk-list" id="command-results" data-cmdk-list role="listbox" aria-label="Destinations"></div><p class="cmdk-empty" role="status" hidden>No matches. Try a ticker or workspace name.</p>
      </div>`;
      dialog.addEventListener("click", (e) => {
        if (e.target === dialog || e.target.closest(".cmdk-esc")) {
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
        if (e.isComposing) return;
        const moves = {
          ArrowDown: activeIdx + 1,
          ArrowUp: activeIdx - 1,
          Home: 0,
          End: filtered.length - 1,
        };
        if (
          Object.hasOwn(moves, e.key) &&
          !e.shiftKey &&
          !e.metaKey &&
          !e.ctrlKey
        ) {
          e.preventDefault();
          highlight(moves[e.key]);
        } else if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          if (e.key === "Escape") closePalette();
          else selectIndex(activeIdx);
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

  function trigger(event) {
    if (event.target.closest("[data-open-commands]")) openPalette();
  }
  document.addEventListener("click", trigger);
  window.addEventListener("keydown", onKeyDown);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("click", trigger);
    dialog?.remove();
  };
}
