import { icon } from "../../shared/ui.js";
import { loadingSurface } from "../../shared/motion.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { usd, when } from "../intelligence/shared.js";
export function ownerException(d) {
  if (d.controls.aiPaused)
    return {
      title: "AI dispatch paused",
      detail: "Queued runs wait until dispatch resumes.",
      action: "Resume dispatch",
      target: "dispatch",
    };
  if (!d.runtime.worker)
    return {
      title: "Background worker offline",
      detail:
        "Queued runs need an available worker before processing can continue.",
      action: "Inspect runtime",
      target: "runtime",
    };
  if (!d.runtime.vault)
    return {
      title: "Key storage unavailable",
      detail: "Provider connections need an available key vault.",
      action: "Inspect runtime",
      target: "runtime",
    };
  if (d.ledger.uncertain)
    return {
      title: `${d.ledger.uncertain} charges need reconciliation`,
      detail: "Held reservations include calls awaiting confirmed charges.",
      action: "Inspect ledger totals",
      target: "runtime",
    };
  if (d.jobs.failed)
    return {
      title: `${d.jobs.failed} failed runs`,
      detail: "Open the affected research job to inspect its error and retry.",
      action: "Open Research",
      target: "research",
    };
  if (d.jobs.queued)
    return {
      title: `${d.jobs.queued} runs queued`,
      detail: `${d.jobs.running || 0} runs processing. Review the waiting queue below.`,
      action: "Review queue",
      target: "queue",
    };
  return {
    title: "Queue clear",
    detail: `${d.jobs.running || 0} runs processing. Dispatch is available.`,
    action: "",
    target: "",
  };
}
export function mountAdmin(
  root,
  {
    onStudio = () => {},
    navigate = () => {},
    ready = () => {},
    initialPage,
  } = {},
) {
  let alive = true,
    timer,
    lastData,
    busy = false,
    feedback = "",
    feedbackError = false,
    feedbackScope = "controls";
  if (!root.firstElementChild?.classList.contains("loading-surface"))
    root.innerHTML = loadingSurface("owner");
  const bytes = (n) =>
    n > 1024 ** 3
      ? (n / 1024 ** 3).toFixed(1) + " GB"
      : Math.round(n / 1024 ** 2) + " MB";
  async function load(initial) {
    try {
      const d = await (initial || request("/api/admin"));
      if (!alive || !root.isConnected) return;
      lastData = d;
      render(d);
      ready();
      return true;
    } catch (e) {
      if (alive && lastData) {
        showFeedback("Refresh unavailable. " + e.message, true);
        return false;
      }
      if (alive)
        root.innerHTML = `<div class="owner-error">${esc(e.message)}<button class="link" data-owner-retry>Retry ${icon("arrow")}</button></div>`;
      root.querySelector("[data-owner-retry]")?.addEventListener("click", load);
      if (alive && root.isConnected) ready();
    }
  }
  function render(d) {
    const total = Object.values(d.jobs).reduce((a, b) => a + b, 0);
    const opened = [...root.querySelectorAll("details[open]")].map(
      (d) => d.dataset.ownerSection,
    );
    const exception = ownerException(d);
    root.innerHTML = `<section class="owner-console"><header class="owner-heading"><div><h2 class="owner-health">${esc(exception.title)}</h2><p class="account-helper">${esc(exception.detail)}</p>${exception.action ? `<button class="secondary" data-owner-exception>${esc(exception.action)}</button>` : ""}</div><button class="link" data-owner-refresh>${icon("refresh")} ${esc(when(d.at))}</button></header><div class="owner-operation-feedback"><p role="status" aria-live="polite" data-owner-feedback class="${feedbackError ? "account-save-error" : ""}">${feedbackScope === "queue" ? "" : esc(feedback)}</p><button class="link" data-owner-retry ${feedbackError ? "" : "hidden"}>Refresh status</button></div><nav class="owner-shortcuts"><button data-owner-studio>Write ${icon("arrow")}</button><a href="/journal" target="_blank" rel="noopener noreferrer">Journal ${icon("arrow")}</a><button data-owner-settings>Models & keys ${icon("arrow")}</button></nav><details class="owner-diagnostics" data-owner-section="census"><summary class="disclosure-summary">Account and platform totals</summary><div class="owner-census">${Object.entries(
      d.counts,
    )
      .map(
        ([k, n]) =>
          `<div><strong>${n.toLocaleString()}</strong><span>${esc(k)}</span></div>`,
      )
      .join(
        "",
      )}</div></details><div class="owner-split"><section class="owner-section" id="owner-queue"><div class="section-line"><h2>Dispatch and queue</h2><span class="small">${total} runs</span></div><div class="owner-switches"><button role="switch" aria-checked="${!d.controls.aiPaused}" data-owner-ai><span>AI dispatch</span><b>${d.controls.aiPaused ? "Paused" : "Enabled"}</b><small>Worker ${d.runtime.worker ? "online" : "offline"} · ${d.jobs.queued || 0} queued</small><i aria-hidden="true"></i></button><button role="switch" aria-checked="${d.controls.registrationOpen}" data-owner-registration><span>Registration</span><b>${d.controls.registrationOpen ? "Open" : "Closed"}</b><small>Controls new account creation</small><i aria-hidden="true"></i></button></div><div class="owner-queue">${["queued", "running", "completed", "failed", "cancelled"].map((k) => `<div><span>${k}</span><strong>${d.jobs[k] || 0}</strong><i style="--fill:${total ? Math.max(1, ((d.jobs[k] || 0) / total) * 100) : 0}%"></i></div>`).join("")}</div><div class="section-line"><span class="small">${d.ledger.uncertain} unconfirmed</span><button class="link" data-owner-cancel ${!d.jobs.queued ? "disabled" : ""}>Cancel queued runs ${icon("arrow")}</button></div><div class="owner-cancel" hidden><div><strong>Cancel ${d.jobs.queued || 0} queued runs?</strong><p class="account-helper">Cancels runs awaiting dispatch. ${d.jobs.running || 0} running calls continue processing.</p></div><button class="secondary" data-owner-keep>Keep</button><button class="primary" data-owner-confirm>Cancel queued runs</button></div><p class="account-save-feedback ${feedbackError ? "account-save-error" : ""}" role="status" data-owner-queue-feedback>${feedbackScope === "queue" ? esc(feedback) : ""}</p><button class="link" data-owner-queue-refresh ${feedbackScope === "queue" && feedbackError ? "" : "hidden"}>Refresh queue</button></section><details class="owner-section owner-runtime-details" data-owner-section="runtime"><summary class="disclosure-summary">Runtime and ledger totals</summary><div class="section-line"><h2>Runtime</h2><span class="small">${esc(d.runtime.node)}</span></div><dl class="owner-runtime"><div><dt>Uptime</dt><dd>${Math.floor(d.runtime.uptime / 3600)}h ${Math.floor((d.runtime.uptime % 3600) / 60)}m</dd></div><div><dt>Memory</dt><dd>${bytes(d.runtime.memory)}</dd></div>${d.runtime.disk ? `<div><dt>Disk free</dt><dd>${bytes(d.runtime.disk.free)}</dd></div>` : ""}<div><dt>Worker</dt><dd>${d.runtime.worker ? "Enabled" : "Offline"}</dd></div><div><dt>Key vault</dt><dd>${d.runtime.vault ? "Configured" : "Missing"}</dd></div><div><dt>Release</dt><dd>${esc(d.revision.slice(0, 8))}</dd></div><div><dt>API usage · all accounts</dt><dd>${usd(d.ledger.cost)}</dd></div><div><dt>Open reservations</dt><dd>${usd(d.ledger.held)}</dd></div>${Array.isArray(d.connectors) && d.connectors.length ? `<div><dt>Connectors</dt><dd>${d.connectors.map((c) => `${esc(c.label || c.id)} (${c.configured ? "OK" : "Off"})`).join(" · ")}</dd></div>` : ""}</dl></details></div><details class="owner-section" data-owner-section="pricing"><summary class="disclosure-summary">Model rates · USD per million tokens</summary><div class="section-line"><span class="small">${esc(d.pricing.version)} · USD / M tokens</span></div><div class="owner-models">${d.pricing.models.map((m) => `<div><b>${esc(m.label)}</b><span>${m.valid ? "$" + m.input + " / $" + m.output : "Refresh required"}</span></div>`).join("")}</div></details>${
      d.activity.length
        ? `<section class="owner-section"><h2>Control history</h2><div class="owner-history">${d.activity
            .map(
              (a) =>
                `<div><time>${esc(when(a.at))}</time><b>${
                  a.action === "platform-queue-cancelled"
                    ? "Queue cleared"
                    : Object.entries(a.details)
                        .map(([k, v]) =>
                          k === "aiPaused"
                            ? "AI " + (v ? "paused" : "resumed")
                            : "Registration " + (v ? "opened" : "closed"),
                        )
                        .join(" · ")
                }</b></div>`,
            )
            .join("")}</div></section>`
        : ""
    }</section>`;
    for (const id of opened) {
      const details = root.querySelector(`[data-owner-section="${id}"]`);
      if (details) details.open = true;
    }
    root.querySelector("[data-owner-refresh]").onclick = () => load();
    root.querySelector("[data-owner-retry]").onclick = () => load();
    root.querySelector("[data-owner-queue-refresh]").onclick = () => load();
    root.querySelector("[data-owner-studio]").onclick = onStudio;
    root.querySelector("[data-owner-settings]").onclick = () =>
      navigate("settings", null, { section: "ai" });
    const dispatch = async (button) => {
      const paused = !d.controls.aiPaused;
      await operate(button, async () => {
        await request("/api/admin/settings", "PUT", { aiPaused: paused });
        return paused
          ? "AI dispatch paused. Queued runs will wait."
          : "AI dispatch resumed. Queued runs can be processed.";
      });
    };
    root.querySelector("[data-owner-ai]").onclick = (e) =>
      dispatch(e.currentTarget);
    root.querySelector("[data-owner-registration]").onclick = (e) =>
      operate(e.currentTarget, async () => {
        const open = !d.controls.registrationOpen;
        await request("/api/admin/settings", "PUT", { registrationOpen: open });
        return open
          ? "Registration opened. New accounts can be created."
          : "Registration closed. Existing accounts can continue signing in.";
      });
    root.querySelector("[data-owner-cancel]").onclick = () => {
      root.querySelector(".owner-cancel").hidden = false;
      root.querySelector("[data-owner-keep]").focus();
    };
    root.querySelector("[data-owner-keep]").onclick = () => {
      root.querySelector(".owner-cancel").hidden = true;
      root.querySelector("[data-owner-cancel]").focus();
    };
    root.querySelector("[data-owner-confirm]").onclick = (e) =>
      operate(e.currentTarget, async () => {
        const result = await request("/api/admin/queue/cancel", "POST", {
          confirmed: true,
        });
        return `${result.cancelled} queued ${result.cancelled === 1 ? "run" : "runs"} cancelled.`;
      });
    const exceptionButton = root.querySelector("[data-owner-exception]");
    if (exceptionButton)
      exceptionButton.onclick = (event) => {
        if (exception.target === "dispatch") dispatch(event.currentTarget);
        else if (exception.target === "research") navigate("explore");
        else {
          const target = root.querySelector(
            exception.target === "runtime"
              ? "[data-owner-section=runtime]"
              : "#owner-queue",
          );
          if (target.tagName === "DETAILS") target.open = true;
          target.scrollIntoView({ behavior: "instant", block: "start" });
          target
            .querySelector("summary,button")
            ?.focus({ preventScroll: true });
        }
      };
  }
  function showFeedback(message, error = false) {
    feedback = message;
    feedbackError = error;
    const node = root.querySelector("[data-owner-feedback]");
    if (node) {
      node.textContent = feedbackScope === "queue" ? "" : message;
      node.classList.toggle("account-save-error", error);
    }
    const queueStatus = root.querySelector("[data-owner-queue-feedback]");
    if (queueStatus) {
      queueStatus.textContent = feedbackScope === "queue" ? message : "";
      queueStatus.classList.toggle("account-save-error", error);
    }
    const queueRefresh = root.querySelector("[data-owner-queue-refresh]");
    if (queueRefresh) queueRefresh.hidden = feedbackScope !== "queue" || !error;
    const retry = root.querySelector("[data-owner-retry]");
    if (retry) retry.hidden = !error;
  }
  async function operate(button, task) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    const focusHook = [
      "data-owner-ai",
      "data-owner-registration",
      "data-owner-exception",
      "data-owner-confirm",
    ].find((key) => button.hasAttribute(key));
    feedbackScope = button.hasAttribute("data-owner-confirm")
      ? "queue"
      : "controls";
    showFeedback("Updating…");
    try {
      const message = await task();
      showFeedback(message);
      const refreshed = await load();
      if (refreshed) {
        showFeedback(message);
        let target =
          root.querySelector(
            focusHook === "data-owner-confirm"
              ? "[data-owner-cancel]"
              : `[${focusHook}]`,
          ) || root.querySelector("[data-owner-ai]");
        if (target?.disabled) {
          target = root.querySelector("[data-owner-queue-feedback]");
          target.tabIndex = -1;
        }
        target?.focus({ preventScroll: true });
      } else {
        showFeedback(
          message +
            " Status refresh unavailable. Refresh to see the latest state.",
          true,
        );
      }
    } catch (error) {
      showFeedback(error.message + " Retry the action when ready.", true);
    } finally {
      busy = false;
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  load(initialPage);
  timer = setInterval(() => {
    if (
      alive &&
      !busy &&
      !document.hidden &&
      !root.contains(document.activeElement) &&
      !root.querySelector(".owner-cancel:not([hidden])")
    )
      load();
  }, 30000);
  return {
    destroy() {
      alive = false;
      clearInterval(timer);
    },
  };
}
