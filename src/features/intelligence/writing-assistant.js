import { inferJournalDraftGeography } from "../../domain/journal-draft-geography.js";
import { validateJournalGeography } from "../../domain/journal-geography.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { writingReview } from "./writing-review.js";
import { icon, toast } from "../../shared/ui.js";
import { action, usd, when } from "./shared.js";

import {
  writingPresets,
  WRITING_STYLE,
  createWritingPresetState,
} from "../../domain/writing-presets.js";
import { createWritingContextPanel } from "./writing-context.js";
const tasks = Object.fromEntries(
  Object.entries(writingPresets).map(([key, preset]) => [key, preset.label]),
);
const style = WRITING_STYLE;

export function createWritingAssistant(
  root,
  {
    getDraft,
    getWriter,
    onTitle,
    onResult,
    switchMode,
    canEdit = () => true,
    validate = () => true,
  },
) {
  let alive = true,
    job = null,
    context = null,
    pollTimer,
    loading = false,
    generation = 0,
    ready = false,
    appliedBody = null;
  const articleId = getDraft().id;
  const presetState = createWritingPresetState();
  let currentTask = "article";
  root.innerHTML = `<div class="writing-brief">
    <div class="writing-ai-model" data-writing-model>Loading your AI settings…</div>
    <div class="writing-inputs">
      <label>Task<select id="writing-task">${Object.entries(tasks)
        .map(([key, label]) => `<option value="${key}">${label}</option>`)
        .join("")}</select></label>
      <label>Response<select id="writing-format"><option value="text">Text suggestion</option><option value="review">Corrections & advice</option></select></label>
      <label>Target words<input id="writing-length" type="number" inputmode="numeric" min="50" max="2600" value="1600" step="50"></label>
    </div>
    <div class="writing-ai-selection" data-assistant-selection>Whole article</div>
    <div class="writing-prompt-label"><label for="writing-prompt">Instructions</label><button type="button" class="link" data-reset-writing-prompt>Reset preset</button></div>
    <textarea id="writing-prompt" rows="5" maxlength="6000">${esc(writingPresets.article.prompt)}</textarea>
    <div class="writing-submit">
      <button type="button" class="primary writing-generate" data-writing-generate disabled>${icon("sparkles")} Generate suggestion</button>
      <button type="button" class="link writing-request-preview" data-review-writing-request>Review full request</button>
    </div>
    <div class="writing-ai-status" role="status" aria-live="polite" data-writing-job-status></div>
    <details class="writing-voice"><summary class="disclosure-summary">Voice & style</summary><label class="sr-only" for="writing-voice">Writing direction</label><textarea id="writing-voice" rows="5" maxlength="2000">${esc(style)}</textarea></details>
    <div data-writing-context></div>
    <details class="writing-history"><summary class="disclosure-summary">Recent writing tasks</summary><div data-writing-history>Loading…</div></details>
  </div>
  <div data-writing-result></div>`;
  const status = root.querySelector("[data-writing-job-status]");
  const resultRoot = root.querySelector("[data-writing-result]");
  const contextPanel = createWritingContextPanel(
    root.querySelector("[data-writing-context]"),
    { getDraft, articleId },
  );
  function currentGeography(draft) {
    const manual = draft.geography != null;
    const geography = manual
      ? validateJournalGeography(draft.geography)
      : inferJournalDraftGeography({
          ...(draft.manuscript || draft),
          symbol: draft.symbol,
          assets: draft.assets,
        });
    return { source: manual ? "manual" : "inferred", ...geography };
  }
  function geographyChanged(draft) {
    const previous = job?.article.geographyContext;
    if (!previous) return false;
    const current = currentGeography(draft);
    return (
      JSON.stringify(current) !==
      JSON.stringify({
        source: previous.source,
        regions: previous.regions,
        countries: previous.countries,
      })
    );
  }
  function refreshScope() {
    const writer = getWriter();
    if (!writer) return;
    const draft = getDraft();
    const selected = writer.selection();
    const review = root.querySelector("#writing-format").value === "review";
    root.querySelector("[data-assistant-selection]").textContent =
      !review && selected.text
        ? "Selected passage · “" +
          selected.text.slice(0, 180) +
          (selected.text.length > 180 ? "…”" : "”")
        : "Whole article · " +
          ((draft.assets || [{ symbol: draft.symbol }])
            .map((asset) => asset.symbol)
            .filter(Boolean)
            .join(", ") ||
            draft.title ||
            "Economies, policy & events");
  }
  function writingPayload() {
    const data = getDraft(),
      writer = getWriter(),
      requestedContext = writer.selection();
    const format = root.querySelector("#writing-format").value;
    return {
      requestedContext,
      payload: {
        revision: data.revision,
        language: data.language || "en",
        title: data.title,
        symbol: data.symbol,
        assets: data.assets,
        coverage: data.coverage,
        geography: data.geography ?? null,
        ...(data.manuscript
          ? { manuscript: data.manuscript }
          : { translations: data.translations }),
        body: writer.getBody(),
        selection: format === "review" ? "" : requestedContext.text,
        sources: data.sources,
        branches: data.branches,
        task: root.querySelector("#writing-task").value,
        format,
        words: Number(root.querySelector("#writing-length").value),
        prompt: root.querySelector("#writing-prompt").value,
        style: root.querySelector("#writing-voice").value,
      },
    };
  }
  function syncFormat() {
    root.querySelector("[data-writing-generate]").innerHTML =
      `${icon("sparkles")} ${root.querySelector("#writing-format").value === "review" ? "Check article" : "Generate suggestion"}`;
  }
  function live() {
    return alive && root.isConnected && getDraft()?.id === articleId;
  }
  async function settings() {
    try {
      const info = await request("/api/intelligence");
      if (!live()) return;
      const p = info.preferences,
        model = info.activeModel;
      ready =
        info.workerEnabled &&
        info.vaultAvailable &&
        info.pricesValid &&
        p.enabled &&
        p.consentAt &&
        info.credentials.some((c) => c.provider === p.provider);
      root.querySelector("[data-writing-model]").innerHTML =
        `<span>${icon("sparkles")} ${esc(model?.label || p.model)}</span><small>${ready ? `Per-run cap ${usd(p.runLimit)}` : "Enable your connected model in AI settings"}</small><button type="button" class="link" data-ai-settings>AI settings ${icon("arrow")}</button>`;
      root.querySelector("[data-writing-generate]").disabled =
        !ready || loading || ["queued", "running"].includes(job?.status);
    } catch (error) {
      if (live())
        root.querySelector("[data-writing-model]").textContent = error.message;
    }
  }
  function showJob(reveal = false) {
    if (!live() || !job) return;
    const pending = ["queued", "running"].includes(job.status);
    status.innerHTML = pending
      ? `<span class="writing-job-indicator"></span>${job.status === "queued" ? "Queued" : "Writing"} · ${esc(tasks[job.writing?.task] || "Suggestion")} ${job.status === "queued" ? '<button type="button" class="link" data-writing-cancel>Cancel</button>' : ""}`
      : job.status === "failed"
        ? esc(job.error || "This writing task failed.")
        : job.status === "cancelled"
          ? "Writing task cancelled."
          : "Suggestion ready for review.";
    root.querySelector("[data-writing-generate]").disabled =
      !ready || pending || loading;
    if (!job.result) {
      resultRoot.innerHTML = "";
      onResult(false);
      return;
    }
    const draft = getDraft();
    const stale =
      getWriter().getBody() !== job.article.body ||
      draft.symbol !== job.article.symbol ||
      (draft.language || "en") !== (job.article.language || "en") ||
      geographyChanged(draft);
    resultRoot.innerHTML = writingReview(job, {
      context,
      stale,
      applied: appliedBody !== null && appliedBody === getWriter().getBody(),
      task: tasks[job.writing.task],
    });
    onResult(true, reveal);
  }
  async function history() {
    const data = await request(`/api/journal/${articleId}/assist`);
    if (!live()) return;
    root.querySelector("[data-writing-history]").innerHTML = data.jobs.length
      ? data.jobs
          .map(
            (j) =>
              `<button type="button" data-writing-job="${esc(j.id)}"><b>${esc(tasks[j.task])}</b><span>${esc(j.status)} · ${esc(when(j.created_at))}</span></button>`,
          )
          .join("")
      : '<p class="small">No writing tasks yet</p>';
    if (!job) {
      const pending = data.jobs.find((j) =>
        ["queued", "running"].includes(j.status),
      );
      if (pending) await loadJob(pending.id);
    }
  }
  async function loadJob(id, requestedContext = null) {
    const version = ++generation;
    clearTimeout(pollTimer);
    try {
      const value = await request(`/api/journal/${articleId}/assist/${id}`);
      if (!live() || version !== generation) return;
      if (job?.id !== value.id) {
        context = requestedContext;
        appliedBody = null;
      }
      job = value;
      showJob(true);
      if (["queued", "running"].includes(job.status))
        pollTimer = setTimeout(() => loadJob(id), 2200);
      else history().catch(() => {});
    } catch (error) {
      if (!live() || version !== generation) return;
      status.textContent = error.message + " Reopen the task below to retry.";
      root.querySelector("[data-writing-generate]").disabled = !ready;
    }
  }
  root.querySelector("#writing-task").onchange = (event) => {
    presetState.save(currentTask, root.querySelector("#writing-prompt").value);
    const task = event.target.value;
    currentTask = task;
    root.querySelector("#writing-prompt").value = presetState.get(task);
    root.querySelector("#writing-length").value = writingPresets[task].words;
    root.querySelector("#writing-format").value = writingPresets[task].format;
    syncFormat();
    contextPanel.invalidatePreview();
    refreshScope();
  };
  root.querySelector("#writing-format").onchange = () => {
    syncFormat();
    contextPanel.invalidatePreview();
    refreshScope();
  };
  root.oninput = () => contextPanel.invalidatePreview();
  root.onclick = (event) => {
    const b = event.target.closest("button");
    if (!b || !live()) return;
    if (
      b.dataset.writingApply ||
      b.dataset.writingCorrect !== undefined ||
      b.hasAttribute("data-writing-title")
    ) {
      const draft = getDraft();
      if (
        job?.article.symbol !== draft.symbol ||
        (job?.article.language || "en") !== (draft.language || "en") ||
        geographyChanged(draft)
      )
        return toast(
          "The article language, primary asset or geographic scope changed. Run a new writing task for this edition.",
        );
    }
    if (
      (b.hasAttribute("data-writing-generate") ||
        b.hasAttribute("data-review-writing-request")) &&
      !validate()
    )
      return;
    if ((!canEdit() || loading) && !b.hasAttribute("data-writing-copy"))
      return toast("Wait for the draft change to finish.");
    if (
      b.hasAttribute("data-writing-generate") &&
      (loading || ["queued", "running"].includes(job?.status))
    )
      return;
    if (b.hasAttribute("data-reset-writing-prompt")) {
      root.querySelector("#writing-prompt").value =
        presetState.reset(currentTask);
      contextPanel.invalidatePreview();
    }
    if (b.hasAttribute("data-review-writing-request"))
      action(b, async () => {
        await contextPanel.preview(writingPayload().payload, true);
      });
    if (b.hasAttribute("data-writing-generate"))
      action(b, async () => {
        loading = true;
        try {
          const { payload, requestedContext } = writingPayload();
          status.textContent = "Preparing your article context…";
          const prepared = await contextPanel.preview(payload);
          if (!live()) return;
          status.textContent = "Preparing your writing task…";
          const r = await request(`/api/journal/${articleId}/assist`, "POST", {
            ...payload,
            contextHash: prepared.contextHash,
            requestKey: crypto.randomUUID(),
          });
          if (!live()) return;
          await loadJob(r.id, requestedContext);
          await history();
        } catch (error) {
          if (live()) status.textContent = error.message;
          contextPanel.invalidatePreview();
          if (error.status === 409) contextPanel.refresh(true);
          throw error;
        } finally {
          loading = false;
          if (live())
            setTimeout(() => {
              if (live())
                b.disabled =
                  !ready || ["queued", "running"].includes(job?.status);
            }, 0);
        }
      });
    if (b.hasAttribute("data-return-writing")) switchMode("write");
    if (b.dataset.inspectWritingJob) {
      switchMode("ask");
      contextPanel.inspect(job);
    }
    if (b.dataset.writingJob) {
      if (["queued", "running"].includes(job?.status))
        return toast("Wait for this task to finish.");
      status.textContent = "Opening writing task…";
      loadJob(b.dataset.writingJob);
    }
    if (b.hasAttribute("data-writing-cancel"))
      action(b, async () => {
        await request("/api/research/jobs/" + job.id, "DELETE");
        await loadJob(job.id);
      });
    if (b.dataset.writingApply)
      action(b, async () => {
        if (job.article.body !== getWriter().getBody()) {
          showJob();
          return toast(
            "The manuscript changed. Review the current draft first.",
          );
        }
        const firstBlock = getWriter().apply(
          job.result.content,
          b.dataset.writingApply,
          context
            ? { ...context, body: job.article.body }
            : { body: job.article.body },
        );
        appliedBody = getWriter().getBody();
        switchMode("write");
        firstBlock?.scrollIntoView({ block: "start", behavior: "instant" });
        showJob();
        toast(
          "Suggestion applied. You can undo it in the editor. Save when ready.",
        );
      });
    if (b.dataset.writingCorrect !== undefined)
      action(b, async () => {
        const issue = job.result.issues[Number(b.dataset.writingCorrect)];
        getWriter().replaceQuote(
          issue.quote,
          issue.replacement,
          job.article.body,
        );
        // Subsequent issues remain tied to the text just reviewed after this explicit correction.
        job.article.body = getWriter().getBody();
        job.result.issues.splice(Number(b.dataset.writingCorrect), 1);
        showJob();
        toast("Correction applied. Save when ready.");
      });
    if (b.hasAttribute("data-writing-copy"))
      action(b, async () => {
        await navigator.clipboard.writeText(job.result.content);
        toast("Suggestion copied.");
      });
    if (b.hasAttribute("data-writing-title")) {
      onTitle(job.result.title);
      b.disabled = true;
      toast("Title applied to the draft.");
    }
  };
  if (getWriter().selection().text) {
    const task = root.querySelector("#writing-task");
    task.value = "rewrite";
    task.dispatchEvent(new Event("change", { bubbles: true }));
  } else refreshScope();
  settings();
  history().catch((error) => {
    if (live())
      root.querySelector("[data-writing-history]").textContent = error.message;
  });
  return {
    open(mode) {
      if (mode === "ask") refreshScope();
      else if (job?.result) showJob();
    },
    invalidateRequest() {
      contextPanel.invalidatePreview();
    },
    refresh() {
      contextPanel.refresh();
      if (job?.result) showJob();
    },
    destroy() {
      alive = false;
      contextPanel.destroy();
      generation++;
      clearTimeout(pollTimer);
      root.onclick = null;
      root.oninput = null;
    },
  };
}
