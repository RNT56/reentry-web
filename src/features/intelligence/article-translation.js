import { journalDraftInLanguage } from "../../domain/journal-draft.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { icon, toast } from "../../shared/ui.js";
import { usd, when } from "./shared.js";

const names = { en: "English", de: "Deutsch" };
const pending = (job) => ["queued", "running"].includes(job?.status);

export function createArticleTranslation(
  root,
  { getDraft, getLanguage, isDirty, save, validate, onPending, onApplied },
) {
  const articleId = getDraft().id;
  const controller = new AbortController();
  let alive = true,
    busy = false,
    checking = true,
    info = null,
    job = null,
    jobs = [],
    prepared = null,
    preparedRevision,
    preparedLanguage,
    replacement = false,
    replacementConfirmed = false,
    pendingRequest = null,
    error = "",
    stale = false,
    version = 0,
    jobVersion = 0,
    timer,
    notifiedJob = null;
  const live = () => alive && root.isConnected && getDraft()?.id === articleId;
  const api = (suffix = "", method = "GET", body) =>
    request(
      `/api/journal/${encodeURIComponent(articleId)}/translate${suffix}`,
      method,
      body,
      { signal: controller.signal },
    );
  const application = () => job?.result?.application || job?.application;
  function ready() {
    const preferences = info?.preferences;
    return !!(
      info?.workerEnabled &&
      info.vaultAvailable &&
      info.pricesValid &&
      preferences?.enabled &&
      preferences.consentAt &&
      info.credentials.some(
        (credential) => credential.provider === preferences.provider,
      )
    );
  }
  function setLock() {
    onPending(checking || pending(job) || !!pendingRequest);
  }
  function render() {
    if (!live()) return;
    const language = getLanguage();
    const target = language === "en" ? "de" : "en";
    const source = journalDraftInLanguage(getDraft(), language);
    const hasSource = !!(source.title.trim() && source.body.trim());
    const applied = application();
    let status = "";
    if (checking) status = "Checking translation activity…";
    else if (pending(job))
      status = `${job.status === "queued" ? "Queued" : "Translating"} · ${names[job.sourceLanguage] || names[language]} → ${names[job.targetLanguage] || names[target]}. The translated text is saved automatically in the other language of this draft. Editing pauses while it runs. You can leave Studio and return later.`;
    else if (job?.status === "failed")
      status =
        job.error ||
        "Translation failed. Review the saved source and try again.";
    else if (job?.status === "cancelled") status = "Translation cancelled.";
    else if (applied?.status === "conflict")
      status =
        "The draft changed during translation. The result is retained below. Translate the current saved revision to update the other language.";
    else if (applied?.status === "applied")
      status = `Translation saved in ${names[applied.language || job.targetLanguage]}${applied.revision ? " · revision " + applied.revision : ""}. Review it before publishing.`;
    root.innerHTML = `<section class="article-translation" aria-label="Article translation"><div class="translation-heading"><div><h3>Translate article</h3><span>${names[language]} ${icon("arrowRight")} ${names[target]}</span></div><a class="link" data-translation-settings href="#/settings?section=ai">Account → AI ${icon("arrowUpRight")}</a></div><p class="small">${ready() ? `${esc(info.activeModel?.label || info.preferences.model)} · per-run cap ${usd(info.preferences.runLimit)}` : info ? "Connect a provider, choose a model and enable AI with consent in Account → AI." : "Loading your AI settings…"}</p>${!hasSource ? `<p class="small">Write a title and article in ${names[language]} before translating.</p>` : ""}<button type="button" class="secondary" data-translate-article ${busy || checking || pending(job) || pendingRequest || !ready() || !hasSource ? "disabled" : ""}>${icon("sparkles")} ${busy ? "Preparing translation…" : `Translate ${names[language]} to ${names[target]}`}</button><div class="translation-status" data-translation-status role="status" aria-live="polite">${esc(error || status)}</div>${pending(job) && job.status === "queued" ? '<button type="button" class="link" data-cancel-translation>Cancel queued translation</button>' : ""}${error || pendingRequest ? '<button type="button" class="link" data-refresh-translation>Refresh translation status</button>' : ""}${prepared ? `<section class="translation-review" data-translation-review><h4>${names[preparedLanguage]} → ${names[prepared.targetLanguage || target]}</h4><p>Saved revision ${preparedRevision} · ${esc(prepared.model)} · maximum cost ${usd(prepared.maxCost ?? prepared.maximum)}</p><p class="small">The title, article, visual labels, scenario text and source labels are saved in the other language of this draft.${prepared.chunks > 1 ? ` ${prepared.chunks} parts are processed together.` : ""}</p>${replacement ? `<label class="consent-line"><input type="checkbox" data-confirm-replacement ${replacementConfirmed ? "checked" : ""}> Replace the existing ${names[prepared.targetLanguage || target]} text in this draft with this translation.</label>` : ""}<button type="button" class="primary" data-confirm-translation ${busy || (replacement && !replacementConfirmed) ? "disabled" : ""}>${pendingRequest ? "Retry request" : "Translate and save draft"} ${icon("arrowRight")}</button><button type="button" class="link" data-dismiss-translation ${busy || pendingRequest ? "disabled" : ""}>Close review</button></section>` : ""}${applied?.status === "applied" && !pending(job) ? `<div class="translation-open">${isDirty() ? '<label class="consent-line"><input type="checkbox" data-discard-translation-edits> Discard my unsaved editor changes and load the saved translation.</label>' : ""}<button type="button" class="link" data-open-translation>Open saved ${names[applied.language || job.targetLanguage]} text ${icon("arrowRight")}</button></div>` : ""}${stale || applied?.status === "conflict" ? `<div class="translation-open">${isDirty() ? '<label class="consent-line"><input type="checkbox" data-discard-translation-edits> Discard my unsaved editor changes and load the latest saved draft.</label>' : ""}<button type="button" class="link" data-latest-translation>Load latest saved draft ${icon("arrowRight")}</button></div>` : ""}${job?.result && applied?.status === "conflict" ? `<details class="translation-result"><summary>Retained translation</summary><h4 lang="${job.targetLanguage}">${esc(job.result.title)}</h4><pre lang="${job.targetLanguage}">${esc(job.result.body)}</pre>${job.result.branches?.map((branch) => `<article lang="${job.targetLanguage}"><h4>${esc(branch.title)}</h4><p>${esc(branch.condition)}</p><blockquote>${esc(branch.passage)}</blockquote><p>${esc(branch.invalidation)}</p></article>`).join("") || ""}${job.result.sources?.map((source) => `<p lang="${job.targetLanguage}">${esc(source.title)} · ${esc(source.url)}</p>`).join("") || ""}</details>` : ""}${
      jobs.length
        ? `<details class="translation-history"><summary>Recent translations</summary>${jobs
            .slice(0, 5)
            .map(
              (entry) =>
                `<button type="button" class="link" data-translation-job="${esc(entry.id)}" ${pending(job) || pendingRequest ? "disabled" : ""}>${names[entry.sourceLanguage] || "English"} → ${names[entry.targetLanguage] || "Deutsch"} · ${esc(entry.status)} · ${esc(when(entry.createdAt || entry.created_at))}</button>`,
            )
            .join("")}</details>`
        : ""
    }</section>`;
    setLock();
  }
  async function history() {
    const value = await api();
    if (!live()) return;
    jobs = value.jobs;
    const active = jobs.find(pending);
    if (active) await loadJob(active.id, true);
    else if (!job && jobs[0]) await loadJob(jobs[0].id, false);
    checking = false;
    render();
  }
  async function loadJob(id, follow = false) {
    const currentVersion = ++jobVersion;
    clearTimeout(timer);
    const result = await api("/" + encodeURIComponent(id));
    if (!live() || currentVersion !== jobVersion) return;
    job = result;
    checking = false;
    error = "";
    if (pending(job)) {
      render();
      timer = setTimeout(() => loadJob(id, true).catch(pollFailure), 1800);
      return;
    }
    pendingRequest = null;
    render();
    if (follow && application()?.status === "applied" && notifiedJob !== id) {
      notifiedJob = id;
      if (!isDirty())
        await onApplied(application().language || job.targetLanguage, false);
      else {
        error =
          "Translation saved. Your unsaved editor changes are retained. Open the saved draft when you are ready to discard those changes.";
        render();
      }
    }
  }
  function pollFailure(reason) {
    if (!live()) return;
    checking = false;
    error =
      reason.message + " Refresh the status to reconnect to this translation.";
    render();
  }
  async function prepare() {
    if (!validate()) return;
    const currentVersion = ++version;
    busy = true;
    error = "";
    stale = false;
    prepared = null;
    render();
    try {
      if (isDirty()) await save();
      if (!live() || currentVersion !== version) return;
      const saved = getDraft();
      const sourceLanguage = getLanguage();
      const target = sourceLanguage === "en" ? "de" : "en";
      const translated = journalDraftInLanguage(saved, target);
      const value = await api("/preview", "POST", {
        revision: saved.revision,
        lang: sourceLanguage,
      });
      if (!live() || currentVersion !== version) return;
      prepared = value;
      preparedRevision = saved.revision;
      preparedLanguage = sourceLanguage;
      replacement = !!(
        translated.title ||
        translated.body ||
        translated.branches.some(
          (branch) => branch.title || branch.condition || branch.passage,
        ) ||
        translated.sources.some((source) => source.title)
      );
      replacementConfirmed = false;
    } catch (reason) {
      if (live() && currentVersion === version) {
        error = reason.message;
        stale = reason.status === 409;
      }
    } finally {
      if (live() && currentVersion === version) {
        busy = false;
        render();
      }
    }
  }
  async function enqueue() {
    if (replacement && !replacementConfirmed) return;
    if (
      !pendingRequest &&
      (isDirty() ||
        getDraft().revision !== preparedRevision ||
        getLanguage() !== preparedLanguage)
    ) {
      prepared = null;
      error =
        "The draft changed. Prepare a new translation of the saved source.";
      render();
      return;
    }
    if (!pendingRequest)
      pendingRequest = {
        revision: preparedRevision,
        lang: preparedLanguage,
        requestKey: crypto.randomUUID(),
        contextHash: prepared.contextHash,
        provider: prepared.provider,
        model: prepared.model,
        maximum: prepared.maximum,
      };
    busy = true;
    error = "";
    render();
    try {
      const queued = await api("", "POST", pendingRequest);
      if (!live()) return;
      job = {
        ...queued,
        sourceLanguage: preparedLanguage,
        targetLanguage:
          prepared.targetLanguage || (preparedLanguage === "en" ? "de" : "en"),
      };
      pendingRequest = null;
      prepared = null;
      busy = false;
      await loadJob(queued.id, true);
      if (live()) {
        const list = await api();
        if (live()) {
          jobs = list.jobs;
          render();
        }
      }
    } catch (reason) {
      if (!live()) return;
      error = reason.status
        ? reason.message
        : reason.message +
          " Retry the same request to check whether it was queued.";
      if (reason.status) {
        pendingRequest = null;
        prepared = null;
        stale = reason.status === 409;
      }
    } finally {
      if (live()) {
        busy = false;
        render();
      }
    }
  }
  root.onclick = (event) => {
    const button = event.target.closest("button,a[data-translation-settings]");
    if (!button || !live() || button.disabled) return;
    if (button.hasAttribute("data-translation-settings")) {
      if (!isDirty()) return;
      event.preventDefault();
      event.stopPropagation();
      save()
        .then(() => {
          if (live()) root.querySelector("[data-translation-settings]").click();
        })
        .catch((reason) => {
          if (live()) {
            error = reason.message;
            render();
          }
        });
      return;
    }
    event.stopPropagation();
    if (busy) return;
    if (button.hasAttribute("data-translate-article")) prepare();
    if (button.hasAttribute("data-confirm-translation")) enqueue();
    if (button.hasAttribute("data-dismiss-translation")) {
      prepared = null;
      error = "";
      render();
    }
    if (button.hasAttribute("data-refresh-translation")) {
      error = "";
      (pendingRequest
        ? history()
        : job
          ? loadJob(job.id, true)
          : history()
      ).catch(pollFailure);
    }
    if (button.hasAttribute("data-cancel-translation")) {
      request(
        "/api/research/jobs/" + encodeURIComponent(job.id),
        "DELETE",
        undefined,
        { signal: controller.signal },
      )
        .then(() => live() && loadJob(job.id))
        .catch(pollFailure);
    }
    if (button.dataset.translationJob)
      loadJob(button.dataset.translationJob).catch(pollFailure);
    if (button.hasAttribute("data-latest-translation")) {
      const discard = root.querySelector(
        "[data-discard-translation-edits]",
      )?.checked;
      if (isDirty() && !discard)
        return toast(
          "Confirm that your unsaved editor changes can be discarded before loading the latest saved draft.",
        );
      onApplied(getLanguage(), !!discard, false).catch(pollFailure);
    }
    if (button.hasAttribute("data-open-translation")) {
      const discard = root.querySelector(
        "[data-discard-translation-edits]",
      )?.checked;
      if (isDirty() && !discard)
        return toast(
          "Confirm that your unsaved editor changes can be discarded before loading the saved translation.",
        );
      onApplied(application().language || job.targetLanguage, !!discard).catch(
        pollFailure,
      );
    }
  };
  root.onchange = (event) => {
    if (!event.target.hasAttribute("data-confirm-replacement")) return;
    replacementConfirmed = event.target.checked;
    root.querySelector("[data-confirm-translation]").disabled =
      !replacementConfirmed;
  };
  render();
  Promise.allSettled([
    request("/api/intelligence", "GET", undefined, {
      signal: controller.signal,
    }).then((value) => {
      if (live()) {
        info = value;
        render();
      }
    }),
    history(),
  ]).then((results) => {
    for (const result of results)
      if (result.status === "rejected" && live()) pollFailure(result.reason);
  });
  return {
    invalidate() {
      version++;
      busy = false;
      if (prepared && !pendingRequest) {
        prepared = null;
        error =
          "The draft changed. Prepare a new translation of the saved source.";
      }
      render();
    },
    refresh: render,
    destroy() {
      alive = false;
      version++;
      jobVersion++;
      clearTimeout(timer);
      controller.abort();
      root.onclick = null;
      root.onchange = null;
    },
  };
}
