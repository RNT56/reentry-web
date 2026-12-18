import { journalText } from "../journal/language.js";
import { externalURL } from "../../shared/external-url.js";
import { loadingSurface } from "../../shared/motion.js";
import { esc } from "../../shared/format.js";
import { icon, toast } from "../../shared/ui.js";
export const usd = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: n > 0 && n < 10000 ? 4 : 2,
  }).format((n || 0) / 1000000);
export const when = (n) =>
  n
    ? new Date(n).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
export const empty = (title, body, action = "") =>
  `<div class="research-empty"><h2>${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ""}${action}</div>`;
export const loading = (kind) => loadingSurface(kind);
export const labels = {
  watching: "Watching",
  triggered: "Condition verified",
  observed: "Range observed",
  invalidated: "Invalidated",
  review: "Horizon elapsed",
};
export function download(data, name, type = "application/json") {
  const url = URL.createObjectURL(
      new Blob(
        [typeof data === "string" ? data : JSON.stringify(data, null, 2)],
        { type },
      ),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function action(button, fn) {
  if (button.disabled) return;
  button.disabled = true;
  const form = button.closest("form"),
    wasInert = form?.inert;
  if (form) form.inert = true;
  button.setAttribute("aria-busy", "true");
  try {
    await fn();
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
    if (form) form.inert = wasInert;
    button.removeAttribute("aria-busy");
  }
}
export function sourceLinks(ids, sources) {
  return ids
    .map((id) => sources.find((s) => s.id === id))
    .filter(Boolean)
    .map((s) =>
      externalURL(s.url)
        ? `<a class="source-cite" href="${esc(externalURL(s.url))}" target="_blank" rel="noopener noreferrer" title="${esc(s.title)}">${esc(s.title || s.connector || s.kind)} ${icon("arrow")}</a>`
        : `<span class="source-cite">${esc(s.title)}</span>`,
    )
    .join(" ");
}
export function scenarioCards(
  set,
  interactive = true,
  { selectedKey = null, language = "en" } = {},
) {
  const t = (value) => journalText(language, value);
  const chartJob =
    set.provenance?.kind === "ai-chart" ? set.provenance.jobId : null;
  let edition = set.provenance;
  while (edition?.kind === "private-revision") edition = edition.original;
  const origin = ["public-fork", "published-article"].includes(edition?.kind)
    ? "/journal/" +
      encodeURIComponent(edition.slug) +
      "?v=" +
      encodeURIComponent(edition.revision) +
      "&lang=" +
      (language === "de" ? "de" : "en")
    : "";
  function latestEvidence(branch) {
    const observation = [...(set.observations || [])]
      .filter((entry) => (branch.status?.evidence || []).includes(entry.id))
      .sort((a, b) => b.occurredAt - a.occurredAt)[0];
    const deadline =
      set.createdAt && Number.isFinite(branch.horizonDays)
        ? new Date(
            set.createdAt + branch.horizonDays * 86400000,
          ).toLocaleDateString(language === "de" ? "de-DE" : undefined)
        : t("Unspecified");
    return `<div class="scenario-evidence-summary"><span>${t("Deadline")} <b>${esc(deadline)}</b></span>${observation ? `<span>${t("Latest evidence")} <b>${esc(observation.source)}</b><time>${esc(when(observation.occurredAt))}</time></span>` : `<span>${t("Evidence")} <b>${t("Awaiting qualifying evidence")}</b></span>`}</div>`;
  }
  function citations(branch, index) {
    if (!origin) return "";
    const anchor = edition.passages?.find(
      (p) => p.key === branch.eventKey,
    )?.anchor;
    const sources = (edition.sources || []).filter((s) => externalURL(s.url));
    const target = anchor
      ? "#" + anchor
      : edition.passages
        ? ""
        : "#scenario-" + (index + 1);
    const label = anchor
      ? "Original passage"
      : target
        ? "Original condition"
        : "Original edition";
    return `<div class="edition-citations"><a class="link" href="${esc(origin + target)}">${t(label)} · ${t("Edition")} ${esc(edition.revision)} ${icon("arrow")}</a>${sources.length ? `<span class="small">${t("Edition sources")}</span>${sources.map((s) => `<a href="${esc(externalURL(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.title)} ${icon("arrow")}</a>`).join("")}` : ""}</div>`;
  }
  const next = interactive && set.branches.length > 1 && set.branches
    .filter(b => ["watching", "triggered"].includes(b.status.status))
    .sort((a,b) => a.horizonDays - b.horizonDays)[0];
  const nextCondition = next ? `<aside class="next-condition">
    <strong>Next to review · ${esc(next.title)}</strong>
    <p>${esc(next.condition)}</p>${latestEvidence(next)}
  </aside>` : "";
  return `<div class="scenario-root"><span class="root-dot"></span><span>${esc(set.symbol)}</span><b>${esc(set.title)}</b></div>${nextCondition}<div class="scenario-branches ${set.branches.length > 3 ? "many-branches" : ""}" style="--branches:${Math.min(3, set.branches.length)}">${set.branches
    .map(
      (b, i) =>
        `<article class="scenario-node branch-${esc(b.status.status)} ${b.eventKey === selectedKey ? "is-focused" : ""}" data-state="${esc(b.status.status)}" data-scenario-key="${esc(b.eventKey)}"><span class="node-status state-${esc(b.status.status)}"><i></i>${esc(t(labels[b.status.status]))}${b.status.invalidatedAfterOutcome ? " · " + t("later invalidated") : ""}</span><h3>${esc(b.title)}</h3><p class="branch-condition">${esc(b.condition)}</p>${latestEvidence(b)}<div class="node-range">${b.low.toLocaleString(language === "de" ? "de-DE" : undefined)}<span>–</span>${b.high.toLocaleString(language === "de" ? "de-DE" : undefined)}<small>${esc(b.currency)}</small></div><span class="node-footer">${t("Conditional range")} · ${b.horizonDays} ${t("days")}${set.createdAt ? " · " + t("through") + " " + esc(new Date(set.createdAt + b.horizonDays * 86400000).toLocaleDateString(language === "de" ? "de-DE" : undefined)) : ""}</span>${interactive && chartJob ? `<div class="scenario-actions"><button class="link" data-ai-chart="${esc(chartJob)}" data-ai-symbol="${esc(set.symbol)}" data-event-key="${esc(b.eventKey)}">View on chart ${icon("arrow")}</button><span class="chart-condition-tag">Daily close</span></div>` : interactive ? `<div class="scenario-actions"><button class="link" data-verify="${esc(set.id)}" data-key="${esc(b.eventKey)}">Verify condition ${icon("arrow")}</button><button class="link muted" data-verify="${esc(set.id)}" data-key="${esc(b.eventKey)}-invalidated">Invalidate</button></div>` : ""}<details ${b.eventKey === selectedKey ? "open" : ""}><summary>${t(chartJob ? "Levels & evidence" : "Passage & evidence")}</summary>${b.passage ? `<blockquote>${esc(b.passage)}</blockquote>` : ""}${citations(b, i)}<p class="small">${t("Invalidation")}: ${esc(b.invalidation || t("Not specified"))}</p>${chartJob && b.invalidationRationale ? `<p class="small">${esc(b.invalidationRationale)}</p>` : ""}${
          set.observations
            .filter((o) => b.status.evidence.includes(o.id))
            .map(
              (o) =>
                `<p class="small"><a href="${esc(externalURL(o.url) || "#")}" target="_blank" rel="noopener noreferrer">${esc(o.source)}</a> · ${esc(when(o.occurredAt))}${o.kind === "price" ? ` · ${o.value.toLocaleString()} ${esc(o.currency)}` : ""}</p>`,
            )
            .join("") ||
          `<p class="small">${t("No qualifying evidence yet.")}</p>`
        }</details></article>`,
    )
    .join("")}</div>`;
}
