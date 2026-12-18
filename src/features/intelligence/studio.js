import { readStudioIndex } from "./page-data.js";
import {
  journalDraftInLanguage,
  journalDraftTitle,
  journalDraftLanguage,
  updateJournalDraftLanguage,
} from "../../domain/journal-draft.js";
import { createArticleTranslation } from "./article-translation.js";
import { formatArticle } from "../../domain/article-format.js";
import { externalURL } from "../../shared/external-url.js";
import { journalTopics } from "../../domain/journal-topics.js";
import { articleAssetsMarkup, mountArticleAssets } from "./article-assets.js";
import {
  articleGeographyMarkup,
  mountArticleGeography,
  readArticleGeography,
  geographyLabel,
} from "./article-geography.js";
import { createWritingAssistant } from "./writing-assistant.js";
import { assetMarks } from "../journal/edition-list.js";
import { openArticlePreview } from "./article-preview.js";
import { openMediaComposer } from "./media-composer.js";
import { mediaMarkdown } from "../../domain/article-media.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { icon, modal, close, toast, associateLabels } from "../../shared/ui.js";
import { action, empty, when } from "./shared.js";
export function createStudio({
  root,
  onMapped,
  refreshJournal,
  initialId,
  initialIndex,
  initialLanguage,
  onSelect = () => {},
  ready = () => {},
}) {
  let draft = null,
    dirty = false,
    saving = false,
    deleting = false,
    selecting = false,
    loadVersion = 0,
    destroyed = false,
    items = [];
  let writing,
    assetPicker,
    geographyEditor,
    writer,
    assistant,
    translation,
    translationPending = false,
    preview,
    mediaComposer,
    editorDraftId = null,
    language = "en";
  let cleanupNewArticle = () => {};
  const warn = (e) => {
    if (dirty || saving || deleting) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", warn);
  const field = (label, name, value = "", type = "text", extra = "") =>
    `<div class="field"><label>${label}</label><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></div>`;
  const localizedDraft = (value, locale = language) =>
    journalDraftInLanguage(value, locale);
  function lockTranslation(pending) {
    translationPending = pending;
    for (const element of root.querySelectorAll(
      "[data-draft-fields], .studio-language, .writing-assistant",
    ))
      element.inert = pending;
  }
  const validateAssets = () =>
    draft?.coverage === "macro" || !!assetPicker?.validate();
  function activeDraft() {
    const value = read();
    const active = localizedDraft(value);
    const german = value.translations?.de;
    return {
      ...active,
      manuscript: {
        title: value.title,
        body: value.body,
        translations: german
          ? { de: { title: german.title, body: german.body } }
          : {},
      },
      sources: active.sources.map((source, index) => ({
        ...source,
        title: source.title || value.sources[index]?.title || source.url,
      })),
      language,
      lang: language,
    };
  }
  function publicationText(value, locale) {
    const formatted = formatArticle(value.body, { language: locale });
    return `<h3 lang="${locale}">${esc(value.title)}</h3><article class="journal-prose" lang="${locale}">${formatted.html}</article><h4>Public source links · ${value.sources.length}</h4>${value.sources.length ? value.sources.map((source) => `<a lang="${locale}" href="${esc(externalURL(source.url))}" target="_blank" rel="noopener noreferrer">${esc(source.title)} ${icon("arrowUpRight")}</a>`).join("") : "<p>No public source links.</p>"}${value.coverage === "macro" ? "" : `<h4>Scenario map · ${value.branches.length}</h4>${value.branches.length ? value.branches.map((branch) => `<article class="publication-branch"><h4 lang="${locale}">${esc(branch.title)}</h4><blockquote lang="${locale}">${esc(branch.passage)}</blockquote><p><strong>Condition</strong> <span lang="${locale}">${esc(branch.condition)}</span></p><p><strong>Conditional range</strong> ${esc(branch.low)}–${esc(branch.high)} ${esc(branch.currency)} · ${branch.horizonDays} days</p><p><strong>Invalidation</strong> ${branch.invalidation ? `<span lang="${locale}">${esc(branch.invalidation)}</span>` : "None specified"}</p></article>`).join("") : "<p>No mapped scenarios.</p>"}`}`;
  }
  function branchesHTML(branches) {
    return branches
      .map(
        (b, i) =>
          `<fieldset class="editor-branch" data-branch-index="${i}"><legend>Branch ${i + 1}</legend>${field("Title", "title", b.title, "text", 'maxlength="120"')}${field("Condition to verify", "condition", b.condition, "text", 'maxlength="600"')}<div class="form-row">${field("Low", "low", b.low, "number", 'min="0" step="any" required')}${field("High", "high", b.high, "number", 'min="0" step="any" required')}${field("Currency", "currency", b.currency || "USD", "text", 'pattern="[A-Z]{3}" maxlength="3" required')}${field("Days", "horizonDays", b.horizonDays || 90, "number", 'min="1" max="730" required')}</div>${field("Invalidated if…", "invalidation", b.invalidation, "text", 'maxlength="400"')}<label>Exact article passage</label><textarea name="passage" maxlength="2000">${esc(b.passage)}</textarea><input type="hidden" name="eventKey" value="${esc(b.eventKey)}"><button class="link" type="button" data-remove-branch="${i}">Remove branch</button></fieldset>`,
      )
      .join("");
  }
  function read() {
    const form = root.querySelector("#article-form");
    if (!form) return draft;
    const branches = [...form.querySelectorAll("[data-branch-index]")].map(
      (f) => {
        const v = (n) => f.querySelector(`[name="${n}"]`).value;
        return {
          title: v("title"),
          condition: v("condition"),
          low: Number(v("low")),
          high: Number(v("high")),
          currency: v("currency").toUpperCase(),
          horizonDays: Number(v("horizonDays")),
          invalidation: v("invalidation"),
          passage: v("passage"),
          eventKey: v("eventKey"),
        };
      },
    );
    const current = {
      ...draft,
      title: form.elements.namedItem("article-title").value,
      body: writer?.getBody() ?? form.elements.namedItem("article-body").value,
      symbol: assetPicker?.values()[0]?.symbol || "",
      assets: assetPicker?.values() || [],
      geography: readArticleGeography(form),
      categories: [
        ...form.querySelectorAll('[name="journal-category"]:checked'),
      ].map((input) => input.value),
      branches,
      sources: [...form.querySelectorAll("[data-source-row]")]
        .map((r) => ({
          title: r.querySelector('[name="source-title"]').value,
          url: r.querySelector('[name="source-url"]').value,
        }))
        .filter((s) => s.url.trim()),
    };
    return updateJournalDraftLanguage(draft, current, language);
  }

  function draftCardDetail(value) {
    return [when(value.updatedAt), geographyLabel(value.resolvedGeography, 3)]
      .filter(Boolean)
      .join(" · ");
  }

  const library = root.previousElementSibling?.querySelector(
    "[data-studio-library]",
  );
  function toggleLibrary(open) {
    const index = root.querySelector("#article-index");
    if (!index || !library) return;
    index.hidden = !open;
    library.disabled = false;
    library.setAttribute("aria-expanded", String(open));
    library.querySelector("span").textContent = items.length;
  }
  if (library)
    library.onclick = () =>
      toggleLibrary(library.getAttribute("aria-expanded") !== "true");

  function editor() {
    if (destroyed || !root.isConnected) return;
    const retainedSelection =
      editorDraftId === `${draft?.id}:${language}` ? writer?.selection() : null;
    const current = draft ? localizedDraft(draft) : null;
    const expanded = [
      ...root.querySelectorAll("#article-form details[open]"),
    ].map((element) => element.dataset.editorSection);
    writer?.destroy();
    mediaComposer?.destroy();
    assistant?.destroy();
    translation?.destroy();
    assetPicker?.destroy();
    geographyEditor?.destroy();
    geographyEditor = null;
    writer = null;
    assistant = null;
    root.innerHTML = `<div class="studio-layout"><section class="studio-list" id="article-index" aria-label="Articles"><div class="draft-index"><button class="secondary" data-new-article>${icon("plus")} New article</button>${items.map((a) => `<div class="studio-card"><button type="button" class="studio-item ${draft?.id === a.id ? "selected" : ""} ${a.canDelete ? "deletable" : ""}" data-edit-article="${esc(a.id)}"><span class="eyebrow">${esc(a.symbol || "Economies & events")} / ${a.publishedRevision ? "Published" : a.canDelete ? "Draft" : "Unpublished"}</span><b>${esc(journalDraftTitle(a))}</b><small>${esc(draftCardDetail(a))}</small></button>${a.canDelete ? `<button type="button" class="studio-delete" data-delete-article="${esc(a.id)}" aria-label="Delete draft: ${esc(journalDraftTitle(a))}" title="Delete draft">${icon("close")}</button>` : ""}</div>`).join("")}</div></section><div class="studio-workbench" data-workspace-mode="write">
    ${
      draft
        ? `<nav class="studio-modes" aria-label="Writing workspace">
      <button type="button" data-studio-mode="write" aria-pressed="true" aria-controls="article-form">Manuscript</button>
      <button type="button" data-studio-mode="ask" aria-pressed="false" aria-controls="writing-partner" aria-keyshortcuts="Meta+J Control+J" title="Writing partner (⌘/Ctrl+J)">${icon("sparkles")} Writing partner</button>
      <button type="button" data-studio-mode="review" aria-pressed="false" aria-controls="writing-partner" hidden>Review</button>
      <span data-studio-selection></span>
    </nav>`
        : ""
    }<div class="studio-editor">${
      draft
        ? `<form id="article-form" lang="en"><div data-draft-fields><div class="editor-toolbar">
        <div class="writing-mode studio-language" role="group" aria-label="Article language"><button type="button" data-article-language="en" aria-pressed="${language === "en"}">English</button><button type="button" data-article-language="de" aria-pressed="${language === "de"}" lang="de">Deutsch</button></div><span id="draft-status" role="status" aria-live="polite" data-state="${dirty ? "unsaved" : "saved"}">${dirty ? "Unsaved changes" : "Saved · revision " + draft.revision}</span><button type="submit" class="primary">Save draft</button><button type="button" class="secondary" data-preview-article>Preview</button><button type="button" class="secondary" data-publish>Review publication</button>${draft.publishedRevision ? `<details class="edition-actions"><summary class="disclosure-summary">Edition ${draft.publishedRevision}</summary><a class="link" href="/journal/${esc(draft.slug)}?v=${draft.publishedRevision}&amp;lang=${language}" target="_blank" rel="noopener">View published edition ${icon("arrow")}</a><button type="button" class="link" data-unpublish>Unpublish</button></details>` : ""}</div><div class="article-heading-fields"><label class="sr-only" for="draft-title">Article title</label><textarea id="draft-title" lang="${language}" name="article-title" rows="1" placeholder="Article title" maxlength="200">${esc(current.title)}</textarea></div>${writing.writingEditorMarkup(current.body)}
          <div class="studio-edition-status"><span class="privacy-chip">${draft.publishedRevision ? "Published edition " + draft.publishedRevision + " · editing privately" : "Private draft"}</span></div>
          <details class="studio-context" data-editor-section="context">
            <summary class="disclosure-summary">Translation &amp; geography <span>${draft.translations?.de?.title && draft.translations.de.body ? "English · Deutsch" : "German text needed"}</span></summary>
            <p class="studio-language-note">Publication includes English and German text. Geographic coverage, ${draft.coverage === "macro" ? "" : "scenario values and "}source URLs are shared between the editions.</p><div data-article-translation></div>${articleGeographyMarkup(draft)}
          </details>${draft.coverage === "macro" ? '<p class="studio-language-note">Economies, policy & events</p>' : `<details class="studio-listings" data-editor-section="assets"><summary class="disclosure-summary">Article listings · ${esc(draft.symbol)}</summary>${articleAssetsMarkup("studio")}</details>`}<details class="editor-scenarios" data-editor-section="categories"><summary class="disclosure-summary">Journal categories</summary><fieldset class="journal-topic-editor"><legend>Choose categories or leave them empty for automatic classification.</legend>${Object.entries(
            journalTopics,
          )
            .map(
              ([id, label]) =>
                `<label><input type="checkbox" name="journal-category" value="${id}" ${draft.categories?.includes(id) ? "checked" : ""}>${esc(label)}</label>`,
            )
            .join(
              "",
            )}</fieldset></details>${draft.coverage === "macro" ? "" : `<details class="editor-scenarios" data-editor-section="scenarios"><summary>Scenario map · ${draft.branches.length} ${draft.branches.length === 1 ? "branch" : "branches"}</summary>${language === "en" ? `<button type="button" class="secondary" data-map-article>${icon("sparkles")} Map with AI</button>` : ""}<div id="branch-editor">${branchesHTML(current.branches)}</div><button class="secondary" type="button" data-add-branch>${icon("plus")} Map selected passage</button></details>`}<details class="editor-sources" data-editor-section="sources"><summary>Public source links · ${draft.sources.length}</summary><div id="source-editor">${current.sources.map((s) => `<div class="form-row" data-source-row>${field("Source title", "source-title", s.title, "text", 'maxlength="300"')}${field("HTTPS link", "source-url", s.url, "url", 'maxlength="2000"')}</div>`).join("")}</div><button class="secondary" type="button" data-add-public-source>${icon("plus")} Source link</button></details></div></form>`
        : empty(
            "New article",
            "",
            `<button class="primary" data-new-article>Write an article ${icon("arrow")}</button>`,
          )
    }</div>${draft ? '<section hidden id="writing-partner" class="writing-assistant" aria-label="AI writing partner"></section>' : ""}</div></div>`;
    toggleLibrary(!draft);
    associateLabels(root);
    const form = root.querySelector("#article-form");
    if (form) {
      for (const input of form.querySelectorAll(
        '#branch-editor input[type="text"], #branch-editor textarea, [name="source-title"]',
      ))
        input.lang = language;
      const markDirty = () => {
        dirty = true;
        assistant?.invalidateRequest();
        translation?.invalidate();
        root.querySelector("#draft-status").textContent = "Unsaved changes";
        root.querySelector("#draft-status").dataset.state = "unsaved";
      };
      assetPicker =
        draft.coverage === "macro"
          ? null
          : mountArticleAssets(root.querySelector("[data-article-assets]"), {
              assets: draft.assets || [
                { symbol: draft.symbol, name: draft.symbol },
              ],
              onChange: (assets) => {
                markDirty();
                geographyEditor?.schedule();
                assistant?.refresh();
                const note = root.querySelector("[data-asset-change-note]");
                note.hidden =
                  assets[0]?.symbol === draft.symbol || !read().branches.length;
                note.textContent = `Review the existing scenario ranges and conditions for ${assets[0]?.symbol} before saving.`;
              },
            });
      writer = writing.createWritingEditor(
        root.querySelector(".writing-surface"),
        {
          body: current.body,
          onChange: () => {
            markDirty();
            geographyEditor?.schedule();
          },
          onSelection: (range) => {
            const count = range.text.trim()
              ? range.text.trim().split(/\s+/).length
              : 0;
            root.querySelector("[data-studio-selection]").textContent = count
              ? count + " " + (count === 1 ? "word" : "words") + " selected"
              : "";
          },
          onMedia: (initial, context) => {
            if (!validateAssets()) return;
            mediaComposer?.destroy();
            mediaComposer = openMediaComposer({
              getDraft: activeDraft,
              initial,
              context,
              onInsert: (media) => {
                if (!validateAssets())
                  throw Error("Choose an article asset first.");
                writer.apply(
                  "\n\n" + mediaMarkdown(media) + "\n\n",
                  "selection",
                  context,
                );
              },
            });
          },
        },
      );
      geographyEditor = mountArticleGeography(
        form.querySelector("[data-article-geography]"),
        read,
      );
      const titleField = form.elements.namedItem("article-title");
      if (!CSS.supports("field-sizing", "content")) {
        const fit = () => {
          if (!titleField.offsetWidth) return;
          titleField.style.height = "auto";
          titleField.style.height = titleField.scrollHeight + "px";
        };
        titleField.addEventListener("input", fit);
        fit();
      }
      root.querySelector(".writing-prose").lang = language;
      root.querySelector("#article-body").lang = language;
      editorDraftId = `${draft.id}:${language}`;
      if (retainedSelection) writer.restore(retainedSelection);
      for (const element of form.querySelectorAll("details"))
        if (expanded.includes(element.dataset.editorSection))
          element.open = true;
      const bench = root.querySelector(".studio-workbench");
      const partner = bench.querySelector(".writing-assistant");
      const modes = bench.querySelector(".studio-modes");
      const review = modes.querySelector('[data-studio-mode="review"]');
      let documentScroll = 0;
      function switchMode(mode, focus = true) {
        const previous = bench.dataset.workspaceMode;
        if (previous === mode) return;
        if (mode !== "write" && !validateAssets()) return;
        if (previous === "write") documentScroll = window.scrollY;
        if (mode !== "write") startAssistant();
        bench.dataset.workspaceMode = mode;
        form.hidden = mode !== "write";
        partner.hidden = mode === "write";
        for (const element of modes.querySelectorAll("button"))
          element.setAttribute(
            "aria-pressed",
            String(element.dataset.studioMode === mode),
          );
        const active = modes.querySelector('[aria-pressed="true"]');
        if (focus) active.focus({ preventScroll: true });
        if (mode === "write") {
          if (!CSS.supports("field-sizing", "content")) {
            titleField.style.height = "auto";
            titleField.style.height = titleField.scrollHeight + "px";
          }
          window.scrollTo({ top: documentScroll, behavior: "instant" });
          return;
        }
        assistant.open(mode);
        // Position the document from the workbench, even when the tabs are sticky.
        bench.scrollIntoView({ block: "start", behavior: "instant" });
      }
      function startAssistant() {
        if (assistant) return;
        assistant = createWritingAssistant(
          root.querySelector(".writing-assistant"),
          {
            getDraft: activeDraft,
            validate: validateAssets,
            getWriter: () => writer,
            onResult: (ready, reveal) => {
              review.hidden = !ready;
              if (ready && reveal && bench.dataset.workspaceMode === "ask")
                switchMode("review");
              if (!ready && bench.dataset.workspaceMode === "review")
                switchMode("ask");
            },
            switchMode,
            canEdit: () =>
              !saving && !deleting && !selecting && !translationPending,
            onTitle: (title) => {
              titleField.value = title;
              markDirty();
              geographyEditor.schedule();
            },
          },
        );
      }
      modes.onclick = (e) => {
        const target = e.target.closest("[data-studio-mode]");
        if (target && !saving && !selecting && !deleting && !translationPending)
          switchMode(target.dataset.studioMode);
      };
      bench.onkeydown = (e) => {
        if (
          e.isComposing ||
          e.repeat ||
          saving ||
          selecting ||
          deleting ||
          translationPending
        )
          return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
          e.preventDefault();
          if (bench.dataset.workspaceMode === "write") {
            switchMode("ask");
            if (!partner.hidden)
              partner.querySelector("#writing-prompt").focus();
          } else {
            switchMode("write");
            writer.focus();
          }
        } else if (
          e.key === "Escape" &&
          bench.dataset.workspaceMode !== "write" &&
          !e.defaultPrevented &&
          !e.target.closest('[aria-expanded="true"]')
        ) {
          e.preventDefault();
          switchMode("write");
        }
      };
      form.oninput = (event) => {
        if (event.target.name === "article-title") geographyEditor.schedule();
        if (
          !event.target.closest(
            ".writing-surface,.article-assets,.article-translation",
          )
        )
          markDirty();
      };
      form.onkeydown = (event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "s"
        ) {
          event.preventDefault();
          action(form.querySelector('[type="submit"]'), save);
        }
      };
      form.onsubmit = (e) => {
        e.preventDefault();
        action(form.querySelector('[type="submit"]'), save);
      };
      translation = createArticleTranslation(
        root.querySelector("[data-article-translation]"),
        {
          getDraft: read,
          getLanguage: () => language,
          isDirty: () => dirty,
          save,
          validate: validateAssets,
          onPending: lockTranslation,
          onApplied: async (targetLanguage, discard, translated = true) => {
            if (dirty && !discard) return false;
            const id = draft.id;
            const version = ++loadVersion;
            const current = await request(
              "/api/journal/" + encodeURIComponent(id),
            );
            if (destroyed || version !== loadVersion || draft?.id !== id)
              return false;
            if (dirty && !discard) return false;
            draft = current;
            dirty = false;
            language = targetLanguage;
            translationPending = false;
            items = items.map((item) =>
              item.id === current.id ? current : item,
            );
            onSelect(current.id, true, language);
            editor();
            root
              .querySelector(`[data-article-language="${language}"]`)
              ?.focus({ preventScroll: true });
            toast(
              translated
                ? "Translation saved. Review the " +
                    (language === "de" ? "German" : "English") +
                    " version of this draft before publishing."
                : "Latest saved draft loaded.",
            );
            return true;
          },
        },
      );
    }
  }
  async function save() {
    if (translationPending)
      throw Error(
        "Wait for the translation to finish before changing this draft.",
      );
    if (saving) throw Error("A draft save is already in progress.");
    if (deleting) throw Error("Wait for the draft deletion to finish.");
    loadVersion++;
    const form = root.querySelector("#article-form");
    if (form && !form.reportValidity())
      throw Error("Complete the article and scenario fields first.");
    const data = read();
    if (
      data.body.length > 40000 ||
      (data.translations?.de?.body || "").length > 40000
    )
      throw Error(
        "The article exceeds 40,000 characters. Shorten it before saving.",
      );
    saving = true;
    const saveStatus = root.querySelector("#draft-status");
    if (saveStatus) {
      saveStatus.textContent = "Saving…";
      saveStatus.dataset.state = "saving";
    }
    if (form) form.inert = true;
    try {
      draft = await request("/api/journal/" + data.id, "PUT", data);
      dirty = false;
      geographyEditor?.sync();
      // A list refresh failure must not disguise a successful, revision-advancing save.
      items = items.map((a) => (a.id === draft.id ? draft : a));
      root.querySelector("#draft-status").textContent =
        "Saved · revision " + draft.revision;
      const card = [...root.querySelectorAll("[data-edit-article]")].find(
        (b) => b.dataset.editArticle === draft.id,
      );
      if (card) {
        card.querySelector(".eyebrow").textContent =
          `${draft.symbol || "Economies & events"} / ${draft.publishedRevision ? "Published" : draft.canDelete ? "Draft" : "Unpublished"}`;
        card.querySelector("b").textContent = journalDraftTitle(draft);
        card.querySelector("small").textContent = draftCardDetail(draft);
      }
      const assetNote = root.querySelector("[data-asset-change-note]");
      if (assetNote) assetNote.hidden = true;
      if (saveStatus) saveStatus.dataset.state = "saved";
      toast("Draft saved.");
    } catch (error) {
      if (saveStatus) {
        saveStatus.textContent = "Save failed · " + error.message;
        saveStatus.dataset.state = "error";
      }
      throw error;
    } finally {
      saving = false;
      if (form) form.inert = false;
    }
  }
  async function load(id, requestedLanguage, initialIndex) {
    const version = ++loadVersion;
    const previousForm = root.querySelector("#article-form");
    selecting = true;
    if (previousForm) previousForm.inert = true;
    try {
      const requested = id || draft?.id;
      const [index, editorModule] = await Promise.all([
        initialIndex || readStudioIndex(requested),
        requested && import("./writing-editor.js"),
      ]);
      if (destroyed || version !== loadVersion) return;
      const { articles: list, selected } = index;
      if (selected)
        writing = editorModule || (await import("./writing-editor.js"));
      if (destroyed || version !== loadVersion) return;
      const initial = !items.length;
      items = list;
      if (draft?.id !== selected?.id)
        language =
          requestedLanguage ||
          (initial && ["en", "de"].includes(initialLanguage)
            ? initialLanguage
            : selected
              ? journalDraftLanguage(selected)
              : "en");
      draft = selected || null;
      translationPending = false;
      onSelect(draft?.id, initial, language);
      editor();
      ready();
    } catch (e) {
      if (!destroyed && version === loadVersion) {
        toast(e.message);
        if (!root.querySelector("#article-form")) {
          root.innerHTML =
            '<p role="alert">Draft unavailable.</p><button class="secondary" data-retry-drafts>Open article list</button>';
          root.querySelector("[data-retry-drafts]").onclick = () => load();
        }
        ready();
      }
    } finally {
      if (version === loadVersion) selecting = false;
      if (previousForm?.isConnected) previousForm.inert = false;
    }
  }
  async function removeDraft(button) {
    const id = button.dataset.deleteArticle;
    const item = items.find((a) => a.id === id);
    if (!item?.canDelete)
      throw Error("This article cannot be deleted as a draft.");
    const selected = draft?.id === id;
    const revision = selected ? draft.revision : item.revision;
    const form = selected ? root.querySelector("#article-form") : null;
    const wasInert = form?.inert;
    const card = button.closest(".studio-card");
    deleting = true;
    loadVersion++;
    if (form) form.inert = true;
    try {
      try {
        await request("/api/journal/" + id, "DELETE", { revision });
      } catch (error) {
        // A retry after a lost successful response, or deletion in another tab.
        if (error.status !== 404) throw error;
      }
      const index = items.findIndex((a) => a.id === id);
      items = items.filter((a) => a.id !== id);
      if (selected) {
        draft = null;
        onSelect(null, true);
        dirty = false;
        editor();
      } else {
        // Preserve the active editor, including its unsaved text and selection.
        card?.remove();
        if (library) library.querySelector("span").textContent = items.length;
      }
      if (destroyed || !root.isConnected) return;
      const next = items[Math.min(index, items.length - 1)];
      const focus = next
        ? [...root.querySelectorAll("[data-edit-article]")].find(
            (b) => b.dataset.editArticle === next.id,
          )
        : root.querySelector("[data-new-article]");
      focus?.focus({ preventScroll: true });
      toast("Draft deleted.");
    } finally {
      deleting = false;
      if (form) form.inert = wasInert;
    }
  }
  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (
      translationPending &&
      !b.hasAttribute("data-new-article") &&
      !b.dataset.editArticle &&
      !b.dataset.deleteArticle
    ) {
      toast(
        "The article is being translated. You can open another draft while it finishes.",
      );
      return;
    }
    if (saving || deleting || selecting) {
      toast(
        selecting
          ? "Opening the selected article…"
          : deleting
            ? "The draft is being deleted."
            : "The draft is being saved.",
      );
      return;
    }
    if (
      ["data-preview-article", "data-map-article", "data-publish"].some(
        (attr) => b.hasAttribute(attr),
      ) &&
      !validateAssets()
    )
      return;
    if (b.dataset.articleLanguage) {
      if (b.dataset.articleLanguage === language) return;
      draft = read();
      language = b.dataset.articleLanguage;
      onSelect(draft.id, true, language);
      preview?.close();
      editor();
      root
        .querySelector(`[data-article-language="${language}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    if (b.hasAttribute("data-preview-article")) {
      preview?.close();
      mediaComposer?.destroy();
      preview = openArticlePreview(() => ({ ...read(), lang: language }));
      return;
    }
    if (b.dataset.deleteArticle) {
      action(b, () => removeDraft(b));
      return;
    }
    if (b.hasAttribute("data-new-article")) {
      if (dirty) {
        toast("Save this draft before starting another.");
        return;
      }
      cleanupNewArticle();
      const manuscript = {
        title: "",
        body: "",
        symbol: "",
        assets: [],
        translations: {},
        geography: null,
      };
      modal(
        `<h2>New article</h2><form id="new-article"><label for="new-article-coverage">Article focus</label><select id="new-article-coverage" name="coverage"><option value="asset">Companies & assets</option><option value="macro">Economies, policy & events</option></select><div data-new-asset-fields>${articleAssetsMarkup("new-article")}</div><label for="new-article-language">Write first in</label><select id="new-article-language" name="lang"><option value="en">English</option><option value="de">Deutsch</option></select><div class="field"><label for="new-title">Title</label><input id="new-title" name="title" maxlength="200" placeholder="Working title" required></div>${articleGeographyMarkup(manuscript, "new-article")}<button type="submit" class="primary">Create private draft</button></form>`,
      );
      const dialog = document.querySelector("#modal");
      const form = dialog.querySelector("#new-article");
      const listeners = new AbortController();
      const options = { signal: listeners.signal };
      let geography;
      let active = true;
      const picker = mountArticleAssets(
        form.querySelector("[data-article-assets]"),
        {
          onChange: () => geography?.schedule(),
        },
      );
      const getManuscript = () => {
        const sourceLanguage = form.elements.namedItem("lang").value;
        const title = form.elements.namedItem("title").value;
        const coverage = form.elements.namedItem("coverage").value;
        const assets = coverage === "macro" ? [] : picker.values();
        return {
          coverage,
          symbol: assets[0]?.symbol || "",
          assets,
          title: sourceLanguage === "en" ? title : "",
          body: "",
          translations:
            sourceLanguage === "de"
              ? { de: { title, body: "", branches: [], sources: [] } }
              : {},
        };
      };
      geography = mountArticleGeography(
        form.querySelector("[data-article-geography]"),
        getManuscript,
      );
      const observer = new MutationObserver(() => {
        if (!form.isConnected) dispose();
      });
      function dispose() {
        if (!active) return;
        active = false;
        listeners.abort();
        observer.disconnect();
        geography.destroy();
        picker.destroy();
        if (cleanupNewArticle === dispose) cleanupNewArticle = () => {};
        if (dialog.open && form.isConnected) close();
      }
      cleanupNewArticle = dispose;
      observer.observe(dialog, { childList: true });
      dialog.addEventListener(
        "close",
        () => {
          if (!dialog.open || !form.isConnected) dispose();
        },
        options,
      );
      form.elements
        .namedItem("title")
        .addEventListener("input", geography.schedule, options);
      form.elements.namedItem("coverage").addEventListener(
        "change",
        (event) => {
          const assets = form.querySelector("[data-new-asset-fields]");
          const macro = event.target.value === "macro";
          assets.hidden = macro;
          assets.inert = macro;
          for (const input of assets.querySelectorAll("input"))
            input.disabled = macro;
          geography.sync();
        },
        options,
      );
      form.elements.namedItem("lang").addEventListener(
        "change",
        (event) => {
          form.elements.namedItem("title").lang = event.target.value;
          geography.sync();
        },
        options,
      );
      form.addEventListener(
        "submit",
        (event) => {
          event.preventDefault();
          action(form.querySelector('button[type="submit"]'), async () => {
            const data = getManuscript();
            if (data.coverage === "asset" && !picker.validate()) return;
            const sourceLanguage = form.elements.namedItem("lang").value;
            const result = await request("/api/journal", "POST", {
              ...data,
              lang: sourceLanguage,
              geography: readArticleGeography(form),
            });
            if (destroyed || !active || !dialog.open || !form.isConnected)
              return;
            close();
            await load(result.id, sourceLanguage);
          });
        },
        options,
      );
    }
    if (b.dataset.editArticle) {
      if (b.dataset.editArticle === draft?.id) {
        writer?.focus();
        return;
      }
      if (dirty) {
        toast("Save this draft before switching articles.");
        return;
      }
      load(b.dataset.editArticle);
    }
    if (b.hasAttribute("data-add-branch")) {
      const passage = writer?.selection().text || "";
      draft = read();
      if (!passage) {
        toast("Select a passage in your article first.");
        writer?.focus();
        return;
      }
      if (draft.branches.length >= 12) {
        toast("Twelve branches is the maximum.");
        return;
      }
      const current = localizedDraft(draft);
      current.branches = [
        ...current.branches,
        {
          title: "",
          condition: "",
          low: "",
          high: "",
          currency: "USD",
          horizonDays: 90,
          invalidation: "",
          eventKey: "condition-" + crypto.randomUUID().slice(0, 8),
          passage,
        },
      ];
      draft = updateJournalDraftLanguage(draft, current, language);
      dirty = true;
      editor();
      root.querySelector('[data-editor-section="scenarios"]').open = true;
      root.querySelector("[data-branch-index]:last-child input")?.focus();
    }
    if (b.dataset.removeBranch !== undefined) {
      draft = read();
      const current = localizedDraft(draft);
      current.branches = current.branches.filter(
        (_branch, index) => index !== Number(b.dataset.removeBranch),
      );
      draft = updateJournalDraftLanguage(draft, current, language);
      dirty = true;
      editor();
    }
    if (b.hasAttribute("data-add-public-source")) {
      draft = read();
      const current = localizedDraft(draft);
      current.sources = [...current.sources, { title: "", url: "" }];
      draft = updateJournalDraftLanguage(draft, current, language);
      dirty = true;
      editor();
      root.querySelector(".editor-sources").open = true;
    }
    if (b.hasAttribute("data-map-article"))
      action(b, async () => {
        if (dirty) await save();
        const r = await request("/api/journal/" + draft.id + "/map", "POST", {
          requestKey: crypto.randomUUID(),
        });
        toast("AI mapping queued.");
        onMapped(r.id);
      });
    if (b.hasAttribute("data-publish"))
      action(b, async () => {
        if (dirty) await save();
        const reviewed = structuredClone(draft);
        const assets = reviewed.assets || [];
        const linkedAssets = assets.length
          ? `<details class="publication-assets"><summary>Article assets<small>${esc(assets[0].symbol)}${assets.length > 1 ? ` +${assets.length - 1}` : ""}</small></summary>${assetMarks(reviewed, "en", { showNames: true })}</details>`
          : "";
        const editions = [
          { locale: "en", label: "English", value: reviewed },
          {
            locale: "de",
            label: "Deutsch",
            value: localizedDraft(reviewed, "de"),
          },
        ];
        const editionRows = editions
          .map(
            ({ locale, label, value }) =>
              `<details name="publication-edition" class="publication-text"><summary><span lang="${locale}">${label}</span><small>${value.sources.length} ${value.sources.length === 1 ? "source" : "sources"}</small></summary></details>`,
          )
          .join("");
        modal(
          `<span class="eyebrow">PUBLIC JOURNAL</span><h2>Review publication</h2>
          <section class="publication-review">
            <header><p class="publication-revision">Saved revision ${reviewed.revision}${reviewed.coverage === "macro" ? " · Economies, policy &amp; events" : ""}</p><h3>${esc(reviewed.title)}</h3></header>
            <div class="publication-geography"><h4>Geographic coverage</h4><p>${esc(geographyLabel(reviewed.resolvedGeography || reviewed.geography) || "No geographic coverage selected")}</p></div>
            ${linkedAssets}
            <section class="publication-editions" aria-label="Language editions"><h4>Language editions</h4>
              ${editionRows}
            </section>
          </section>
          <footer class="publication-confirm"><label class="consent-line"><input id="publication-reviewed" type="checkbox"> I reviewed both editions and their publication details.</label>
            <button type="button" class="primary" id="confirm-publish" disabled>Publish this edition ${icon("arrow")}</button>
          </footer>`,
        );
        document
          .querySelectorAll("#modal .publication-text")
          .forEach((panel, index) => {
            panel.ontoggle = () => {
              if (!panel.open) return;
              const { value, locale } = editions[index];
              panel.insertAdjacentHTML(
                "beforeend",
                publicationText(value, locale),
              );
              panel.ontoggle = null;
            };
          });
        const consent = document.querySelector("#publication-reviewed");
        const publish = document.querySelector("#confirm-publish");
        consent.onchange = () => {
          publish.disabled = !consent.checked;
        };
        publish.onclick = () =>
          action(publish, async () => {
            if (!consent.checked)
              throw Error("Confirm your review before publishing.");
            consent.disabled = true;
            try {
              await request(
                "/api/journal/" + reviewed.id + "/publish",
                "POST",
                {
                  reviewed: true,
                  revision: reviewed.revision,
                },
              );
            } finally {
              consent.disabled = false;
            }
            if (publish.closest("dialog[open]")) close();
            await load(reviewed.id);
            refreshJournal();
            toast("Edition published to the Journal.");
          });
      });
    if (b.hasAttribute("data-unpublish"))
      action(b, async () => {
        await request("/api/journal/" + draft.id + "/publication", "DELETE");
        await load(draft.id);
        refreshJournal();
        toast("Article removed from public view.");
      });
  };
  load(initialId, undefined, initialIndex);
  return {
    isDirty: () => dirty || saving || deleting,
    async apply(job) {
      if (deleting || saving || translationPending)
        throw Error("Wait for the current draft change to finish.");
      const version = ++loadVersion;
      const [current, editorModule] = await Promise.all([
        request("/api/journal/" + job.article.id),
        import("./writing-editor.js"),
      ]);
      writing = editorModule;
      if (destroyed || version !== loadVersion) return;
      if (current.revision !== job.article.revision || dirty)
        throw Error(
          "The draft changed since this mapping. Save and map the latest version.",
        );
      draft = {
        ...current,
        branches: job.result.scenarios,
        sources: [
          ...current.sources,
          ...job.sources
            .filter((s) => s.url)
            .map((s) => ({ title: s.title, url: s.url })),
        ]
          .filter((s, i, a) => a.findIndex((t) => t.url === s.url) === i)
          .slice(0, 20),
      };
      dirty = true;
      editor();
      toast("Mapping applied to the draft. Review and save before publishing.");
    },
    async createFromSeed(seed) {
      if (!seed || destroyed) return;
      const payload = {
        coverage: seed.coverage === "macro" ? "macro" : "asset",
        symbol: seed.coverage === "macro" ? "" : seed.symbol || "",
        assets: seed.coverage === "macro" ? [] : seed.assets || [],
        title: String(seed.title || "").slice(0, 200),
        body: String(seed.body || "").slice(0, 40000),
        geography: seed.geography ?? null,
        globe: seed.globe ?? null,
        sources: Array.isArray(seed.sources) ? seed.sources.slice(0, 20) : [],
      };
      const created = await request("/api/journal", "POST", payload);
      if (destroyed || !created?.id) return;
      await load(created.id);
      toast("Draft seeded from Globe intelligence.");
    },
    destroy() {
      destroyed = true;
      if (library) library.onclick = null;
      assetPicker?.destroy();
      cleanupNewArticle();
      geographyEditor?.destroy();
      writer?.destroy();
      assistant?.destroy();
      translation?.destroy();
      mediaComposer?.destroy();
      preview?.close();
      loadVersion++;
      window.removeEventListener("beforeunload", warn);
      root.onclick = null;
    },
  };
}
