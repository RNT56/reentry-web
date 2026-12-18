import { evidenceText } from "./evidence.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { toast } from "../../shared/ui.js";

const date = (stamp) =>
  stamp
    ? new Date(stamp).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "Date unavailable";
const safe = (value) => {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
};
export function writingContextMarkup(context) {
  if (!context) return '<p class="writing-ai-note">Draft context only</p>';
  const geography = context.geography;
  const scope = geography
    ? `<p class="writing-ai-note">${geography.source === "manual" ? "Geographic coverage" : "Suggested geographic coverage"} · ${esc(geography.labels.join(", ") || "None selected")}<br><small>${esc(geography.epistemic)}</small></p>`
    : "";
  const g = context.globe;
  const globeBlock = g
    ? `<details class="writing-context-group"><summary>Globe intelligence <span>${(g.events?.length || 0) + (g.nodes?.length || 0) + (g.conflicts?.length || 0)} signals</span></summary><p class="writing-ai-note">${esc(g.epistemic || "Reentry Globe multi-INT telemetry")}</p>${(g.nodes || []).length ? `<p class="writing-ai-note"><strong>Nodes:</strong> ${esc(g.nodes.map((n) => `${n.name} (${n.status})`).join(", "))}</p>` : ""}${(g.conflicts || []).length ? `<p class="writing-ai-note"><strong>Conflicts:</strong> ${esc(g.conflicts.map((c) => `${c.name} (${c.status})`).join(", "))}</p>` : ""}${(
        g.events || []
      )
        .slice(0, 6)
        .map(
          (ev) =>
            `<article><strong>${esc(ev.title)}</strong><small>${esc(ev.intType || "OSINT")}${ev.date ? ` · ${esc(ev.date)}` : ""}</small>${safe(ev.url) ? `<a href="${esc(safe(ev.url))}" target="_blank" rel="noopener noreferrer">Open source</a>` : ""}</article>`,
        )
        .join("")}</details>`
    : "";
  return `${scope}${globeBlock}<p class="writing-ai-note">Snapshot · ${esc(context.asOf)}</p>${context.assets
    .map(
      (asset) =>
        `<section class="writing-context-asset"><h4>${esc(asset.symbol)} <span>${esc(asset.role)}</span></h4><p>${esc(asset.name)}</p>${Object.entries(
          asset.groups,
        )
          .map(
            ([key, group]) =>
              `<details class="writing-context-group"><summary>${esc(group.label)} <span>${group.included} / ${group.available}</span></summary>${group.items.length ? group.items.map((item) => `<article><strong>${esc(item.title)}</strong><small>${esc(item.epistemic)} · ${date(item.updatedAt)}${item.publishedAt ? ` · Published ${date(item.publishedAt)}` : ""}</small>${safe(item.url) ? `<a href="${esc(safe(item.url))}" target="_blank" rel="noopener noreferrer">Open source</a>` : ""}${evidenceText(item.content)}${item.truncated ? '<span class="writing-context-limit" tabindex="0" data-tooltip="Excerpt shortened for this request.">Excerpt</span>' : ""}</article>`).join("") : `<p class="writing-ai-note">No ${esc(key)} included for this listing.</p>`}${group.omitted ? `<p class="writing-context-limit">${group.omitted} omitted</p>` : ""}</details>`,
          )
          .join("")}</section>`,
    )
    .join("")}`;
}

export function createWritingContextPanel(root, { getDraft, articleId }) {
  let alive = true,
    generation = 0,
    previewGeneration = 0,
    assetKey = "",
    controller,
    prepared = null,
    preparedKey = "";
  root.innerHTML = `<details class="writing-context"><summary>Article context <span data-context-count>Loading…</span></summary><div class="writing-context-tools"><button type="button" class="link" data-refresh-context>Refresh</button></div><div data-context-records></div></details><details class="writing-full-request" hidden><summary data-request-heading>Full request</summary><label for="writing-request-text">Instructions sent to the model</label><textarea id="writing-request-text" rows="16" readonly></textarea><button type="button" class="link" data-copy-writing-request>Copy full request</button><details><summary>Response format</summary><pre data-writing-response-schema></pre></details></details>`;
  const count = root.querySelector("[data-context-count]"),
    records = root.querySelector("[data-context-records]"),
    full = root.querySelector(".writing-full-request");
  function key() {
    const draft = getDraft();
    return JSON.stringify([
      draft.symbol,
      draft.assets,
      draft.geography,
      draft.globe,
      draft.manuscript || draft.translations,
      draft.title,
      draft.body,
    ]);
  }
  function render(context) {
    const totals = context.assets.flatMap((a) => Object.values(a.groups));
    const assets = context.assets.map((asset) => asset.symbol).join(", ");
    const globeSignals = context.globe
      ? (context.globe.events?.length || 0) +
        (context.globe.nodes?.length || 0) +
        (context.globe.conflicts?.length || 0)
      : 0;
    const totalCount =
      totals.reduce((n, g) => n + g.included, 0) + globeSignals;
    count.textContent = `${totalCount} records${assets ? " · " + assets : globeSignals ? " · Globe" : ""}`;
    records.innerHTML = writingContextMarkup(context);
  }
  function changedContext() {
    assetKey = "";
    count.textContent = "Draft changed";
    records.textContent =
      "The manuscript changed. Use Refresh to load its current context.";
  }
  async function refresh(force = false) {
    const nextKey = key();
    if (!alive || (!force && nextKey === assetKey)) return;
    assetKey = nextKey;
    previewGeneration++;
    prepared = null;
    full.hidden = true;
    const current = ++generation,
      draft = getDraft();
    controller?.abort();
    controller = new AbortController();
    count.textContent = "Loading…";
    records.textContent = "Loading article context…";
    try {
      const data = await request(
        `/api/journal/${articleId}/assist/context`,
        "POST",
        {
          symbol: draft.symbol,
          assets: draft.assets,
          coverage: draft.coverage,
          geography: draft.geography ?? null,
          globe: draft.globe ?? null,
          language: draft.language,
          ...(draft.manuscript
            ? { manuscript: draft.manuscript }
            : { translations: draft.translations }),
          title: draft.title,
          body: draft.body,
        },
        { signal: controller.signal },
      );
      if (!alive || current !== generation) return;
      if (key() !== nextKey) {
        changedContext();
        return;
      }
      render(data.context);
    } catch (error) {
      if (!alive || current !== generation || error.name === "AbortError")
        return;
      count.textContent = "Unavailable";
      records.textContent = error.message + " Use Refresh to retry.";
    }
  }
  function showRequest(value, title) {
    full.hidden = false;
    full.open = true;
    requestAnimationFrame(() => {
      if (alive && full.isConnected && !full.hidden)
        full.scrollIntoView({ block: "start" });
    });
    root.querySelector("[data-request-heading]").textContent = title;
    root.querySelector("#writing-request-text").value =
      value.prompt || "The full prompt was not saved for this older request.";
    root.querySelector("[data-writing-response-schema]").textContent =
      value.schema
        ? JSON.stringify(value.schema, null, 2)
        : "Structured text and review suggestions.";
  }
  root.onclick = async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-refresh-context")) await refresh(true);
    if (button.hasAttribute("data-copy-writing-request")) {
      try {
        await navigator.clipboard.writeText(
          root.querySelector("#writing-request-text").value,
        );
        toast("Full request copied.");
      } catch {
        toast("Copy unavailable. Select the request text to copy it.");
      }
    }
  };
  refresh();
  return {
    refresh,
    invalidatePreview() {
      previewGeneration++;
      prepared = null;
      full.hidden = true;
      if (count.textContent === "Loading…" && key() !== assetKey) {
        generation++;
        controller?.abort();
        changedContext();
      } else if (count.textContent === "Preparing request…") changedContext();
    },
    async preview(payload, reveal = false) {
      const fingerprint = JSON.stringify(payload),
        selectionKey = key();
      if (!prepared || preparedKey !== fingerprint) {
        const currentPreview = ++previewGeneration;
        generation++;
        controller?.abort();
        assetKey = selectionKey;
        if (count.textContent === "Loading…") {
          count.textContent = "Preparing request…";
          records.textContent = "Preparing the current manuscript context…";
        }
        let value;
        try {
          value = await request(
            `/api/journal/${articleId}/assist/preview`,
            "POST",
            payload,
          );
        } catch (error) {
          if (alive && currentPreview === previewGeneration) {
            count.textContent = "Unavailable";
            records.textContent = error.message + " Use Refresh to retry.";
          }
          throw error;
        }
        if (
          !alive ||
          key() !== selectionKey ||
          currentPreview !== previewGeneration
        ) {
          if (alive && count.textContent === "Preparing request…")
            changedContext();
          throw Error(
            "The draft or request changed. Prepare this request again.",
          );
        }
        prepared = value;
        preparedKey = fingerprint;
      }
      if (alive) {
        render(prepared.context);
        if (reveal)
          showRequest(prepared, "Prepared request · " + prepared.model);
      }
      return prepared;
    },
    inspect(job) {
      previewGeneration++;
      generation++;
      controller?.abort();
      prepared = null;
      records.innerHTML = writingContextMarkup(job.assetContext);
      count.textContent = "Saved request snapshot";
      showRequest(job, "Request used · " + job.model);
      root.querySelector(".writing-context").open = true;
    },
    destroy() {
      alive = false;
      generation++;
      previewGeneration++;
      controller?.abort();
      root.onclick = null;
    },
  };
}
