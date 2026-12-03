import { taxPresets } from "../../domain/portfolio.js";
import { $, today, esc, money, number } from "../../shared/format.js";
import { modal, close, toast, icon } from "../../shared/ui.js";
import { accountCard, bindAccount } from "../identity/session.js";
import { validatePortfolio as validate } from "../../domain/portfolio-validation.js";

export function backupCounts(state) {
  const purchases = state.holdings.reduce((sum, h) => sum + h.lots.length, 0);
  const open = state.sales.filter((sale) => sale.status === "waiting").length;
  return `${state.holdings.length} ${state.holdings.length === 1 ? "holding" : "holdings"} · ${purchases} ${purchases === 1 ? "purchase" : "purchases"} · ${state.sales.length} ${state.sales.length === 1 ? "sale" : "sales"} · ${open} open ${open === 1 ? "buyback" : "buybacks"}`;
}

export function createSettings(model, services) {
  const {
    save,
    logout,
    getSync = () => ({}),
    flushSave = async () => {},
    resolveSync = flushSave,
  } = services;
  let draftDefaults = null,
    accountId,
    operation = null,
    saveMessage = "";
  function defaultsSummary() {
    const p = model.state.settings;
    return `<dl class="account-effective"><div><dt>Tax rate</dt><dd>${number(p.rate)}%</dd></div><div><dt>Sale fee</dt><dd>${money(p.sellFee)}</dd></div><div><dt>Buyback fee</dt><dd>${money(p.buyFee)}</dd></div><div><dt>Share precision</dt><dd>${p.whole ? "Whole shares" : "Fractional shares"}</dd></div></dl>`;
  }
  function statusMarkup() {
    return '<div class="account-save-feedback" data-settings-feedback><p role="status" aria-live="polite" data-settings-save></p><button class="link" type="button" data-settings-retry hidden>Retry save</button></div>';
  }
  function settings(section) {
    const user = model.currentUser.id || model.currentUser.username;
    if (accountId !== user) {
      accountId = user;
      draftDefaults = null;
      operation = null;
      saveMessage = "";
    }
    if (section === "security") return accountCard(model.currentUser);
    if (section === "defaults") {
      const p = draftDefaults || model.state.settings;
      return `<section class="panel settings-card" data-settings-card="defaults"><h2>Calculation defaults</h2><p class="account-helper">Applied to new sale plans. Holding-specific tax rates apply where set.</p><div data-effective-defaults>${defaultsSummary()}</div><details class="account-edit-defaults" ${draftDefaults ? "open" : ""}><summary>Edit calculation defaults</summary><form id="settings-form"><div class="field"><label for="tax-preset">Tax preset</label><select id="tax-preset">${taxPresets.map((preset) => `<option value="${preset.rate}" ${Number(p.rate) === preset.rate ? "selected" : ""}>${preset.label}</option>`).join("")}<option value="custom" ${!taxPresets.some((preset) => preset.rate === Number(p.rate)) ? "selected" : ""}>Custom rate</option></select></div><div class="field"><label for="rate">Effective rate (%)</label><input id="rate" type="number" min="0" max="100" step="any" value="${esc(p.rate)}" required></div><div class="form-row"><div><label for="default-sf">Sale fee (€)</label><input id="default-sf" type="number" min="0" max="1000000" step="any" value="${esc(p.sellFee)}" required></div><div><label for="default-bf">Buyback fee (€)</label><input id="default-bf" type="number" min="0" max="1000000" step="any" value="${esc(p.buyFee)}" required></div></div><div class="field"><label for="whole">Buyback share precision</label><select id="whole"><option value="false" ${p.whole ? "" : "selected"}>Allow fractional shares</option><option value="true" ${p.whole ? "selected" : ""}>Whole shares only</option></select></div><button class="primary" type="submit">Save defaults</button></form></details>${statusMarkup()}</section>`;
    }
    return `<section class="panel settings-card" data-settings-card="backups"><h2>Backups</h2><p class="account-helper">Export your portfolio, purchases, recorded sales and calculation defaults.</p><p class="account-backup-counts">${backupCounts(model.state)}</p><div class="field account-backup-actions"><button class="primary" id="export">${icon("download")} Export backup</button><button class="secondary" id="import">${icon("upload")} Restore backup</button><input id="import-file" type="file" accept="application/json" hidden></div>${statusMarkup()}<button class="link" id="method-settings">Calculation method ${icon("arrow")}</button>${localStorage.getItem("reentry-v1") ? '<div class="field"><button class="secondary" id="import-local">Restore old device portfolio</button></div>' : ""}</section>`;
  }
  function updateSaveStatus(status = getSync()) {
    const card = $("[data-settings-card]");
    if (!card || !operation || card.dataset.settingsCard !== operation) return;
    const message = card.querySelector("[data-settings-save]");
    const retry = card.querySelector("[data-settings-retry]");
    if (!message || !retry) return;
    const problem = status.saveProblem;
    retry.hidden = !problem || status.saving;
    if (status.saving && ![401, 409].includes(problem?.status)) {
      message.textContent = "Saving…";
    } else if (problem) {
      message.textContent =
        problem.status === 401
          ? "Session ended. Your edits are kept on this device. Sign in to save."
          : problem.status === 409
            ? "Another device has newer changes. Resolve the portfolio conflict to save these edits."
            : "Could not save. Your edits are kept on this device.";
      retry.textContent =
        problem.status === 401
          ? "Sign in again"
          : problem.status === 409
            ? "Resolve changes"
            : "Retry save";
    } else if (status.pendingSave || status.saving)
      message.textContent = "Saving…";
    else {
      const p = model.state.settings;
      const hasEdits =
        operation === "defaults" &&
        draftDefaults &&
        (Number(draftDefaults.rate) !== p.rate ||
          Number(draftDefaults.sellFee) !== p.sellFee ||
          Number(draftDefaults.buyFee) !== p.buyFee ||
          draftDefaults.whole !== p.whole);
      message.textContent = hasEdits ? "Unsaved changes" : saveMessage;
    }
    message.classList.toggle("account-save-error", !!problem);
    const summary = card.querySelector("[data-effective-defaults]");
    if (summary) summary.innerHTML = defaultsSummary();
  }
  async function persist(kind, message) {
    operation = kind;
    saveMessage = message;
    try {
      save();
      updateSaveStatus(getSync());
      await flushSave();
      updateSaveStatus(getSync());
    } catch (error) {
      const node = $("[data-settings-save]");
      if (node) {
        node.textContent = error.message;
        node.classList.add("account-save-error");
      }
    }
  }
  function confirmRestore(imported, source) {
    const current = backupCounts(model.state);
    modal(
      `<h2>Replace this portfolio?</h2><p class="sub">Restore ${esc(source)} to this account.</p><dl class="account-restore-summary"><div><dt>Current portfolio</dt><dd>${current}</dd></div><div><dt>Incoming backup</dt><dd>${backupCounts(imported)}</dd></div></dl><p class="account-helper">Restoring replaces all portfolio records and calculation defaults. Export the current portfolio before continuing to keep a copy.</p><div class="actions"><button class="secondary" id="cancel-import">Cancel</button><button class="danger" id="confirm-import">Replace portfolio</button></div>`,
    );
    $("#cancel-import").onclick = close;
    $("#confirm-import").onclick = async () => {
      model.state = imported;
      model.scenario = {};
      model.quotes = {};
      draftDefaults = null;
      close();
      const counts = $(".account-backup-counts");
      if (counts) counts.textContent = backupCounts(model.state);
      await persist("backups", "Backup restored and saved.");
    };
  }
  function bindSettings() {
    if ($("#sign-out"))
      return bindAccount({ modal, close, toast, onLogout: logout });
    const retry = $("[data-settings-retry]");
    if (retry) retry.onclick = () => resolveSync();
    updateSaveStatus();
    if ($("#tax-preset")) {
      const capture = () => {
        draftDefaults = {
          rate: $("#rate").value,
          sellFee: $("#default-sf").value,
          buyFee: $("#default-bf").value,
          whole: $("#whole").value === "true",
        };
        if (!getSync().pendingSave && !getSync().saving) {
          operation = "defaults";
          saveMessage = "Unsaved changes";
          const node = $("[data-settings-save]");
          if (node) node.textContent = saveMessage;
        }
      };
      $("#settings-form").oninput = capture;
      $("#settings-form").onchange = capture;
      $("#tax-preset").onchange = (e) => {
        if (e.target.value !== "custom") $("#rate").value = e.target.value;
        capture();
      };
      $("#rate").oninput = () => {
        const preset = taxPresets.find(
          (p) => p.rate === Number($("#rate").value),
        );
        $("#tax-preset").value = preset ? String(preset.rate) : "custom";
        $("#tax-preset").dispatchEvent(new Event("change", { bubbles: true }));
      };
      $("#settings-form").onsubmit = async (e) => {
        e.preventDefault();
        capture();
        model.state.settings = {
          rate: Number(draftDefaults.rate),
          sellFee: Number(draftDefaults.sellFee),
          buyFee: Number(draftDefaults.buyFee),
          whole: draftDefaults.whole,
        };
        await persist("defaults", "Defaults saved.");
      };
      return;
    }
    if (!$("#export")) return;
    $("#export").onclick = () => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(model.state, null, 2)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "reentry-backup-" + today() + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      operation = "backups";
      saveMessage = "Backup download started.";
      updateSaveStatus();
    };
    $("#import").onclick = () => $("#import-file").click();
    $("#import-file").onchange = async (e) => {
      try {
        const file = e.target.files[0];
        if (!file) return;
        if (file.size > 1900000) throw Error("Backup is too large.");
        const imported = validate(JSON.parse(await file.text()));
        confirmRestore(imported, file.name);
      } catch (error) {
        operation = "backups";
        saveMessage = error.message;
        updateSaveStatus();
      } finally {
        e.target.value = "";
      }
    };
    $("#method-settings").onclick = method;
    if ($("#import-local"))
      $("#import-local").onclick = () => {
        try {
          confirmRestore(
            validate(JSON.parse(localStorage.getItem("reentry-v1"))),
            "the saved device portfolio",
          );
        } catch (error) {
          operation = "backups";
          saveMessage = error.message;
          updateSaveStatus();
        }
      };
  }
  function method() {
    modal(
      `<h2>Calculation</h2><dl class="calculation-ledger"><div><dt>Cash</dt><dd>Sale − fee − tax</dd></div><div><dt>Buyback ceiling</dt><dd>(Cash − buyback fee) ÷ target shares</dd></div><div><dt>Cost basis</dt><dd>FIFO · purchase fees included</dd></div><div><dt>Taxable gain</dt><dd>Gain − losses − allowance</dd></div><div><dt>Share increase</dt><dd>Target quantity ÷ sold quantity − 1</dd></div></dl><div class="actions"><a class="link" href="https://www.gesetze-im-internet.de/estg/__20.html" target="_blank" rel="noopener">§20 EStG ${icon("arrow")}</a><a class="link" href="https://www.gesetze-im-internet.de/estg/__32d.html" target="_blank" rel="noopener">§32d EStG ${icon("arrow")}</a></div>`,
    );
  }
  return { settings, bindSettings, method, updateSaveStatus };
}
