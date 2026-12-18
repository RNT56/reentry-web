import { readAISettings } from "./page-data.js";
import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { aiProviders } from "../../shared/ai-providers.js";
import { icon, modal, close, toast } from "../../shared/ui.js";
import { usd, when, empty, loading, download, action } from "./shared.js";
import { mountMcpGuide } from "../settings/mcp-guide.js";

export function mountAISettings(
  host,
  { ready = () => {}, initialPage, showClients = false } = {},
) {
  host.innerHTML =
    '<div class="ai-settings"></div><details class="account-clients"><summary>Connect an MCP client</summary><section class="panel mcp-guide" aria-labelledby="mcp-title"></section></details>';
  mountMcpGuide(host.querySelector(".mcp-guide"));
  const root = host.querySelector(".ai-settings");
  let alive = true,
    info,
    costs,
    loadVersion = 0;
  const messages = new Map();
  root.innerHTML = loading("settings");
  async function load(mode = "load", preferredProvider, initial) {
    const version = ++loadVersion;
    const drafts = [
      ...root.querySelectorAll("#ai-preferences, #ai-image-preferences"),
    ].map((form) => ({
      id: form.id,
      values: [...form.elements]
        .filter((el) => el.name)
        .map((el) => [el.name, el.type === "checkbox" ? el.checked : el.value]),
    }));
    try {
      const values = await (initial || readAISettings(mode));
      if (!alive || !root.isConnected || version !== loadVersion) return;
      [info, costs] = values;
      render(preferredProvider, drafts);
      ready();
    } catch (e) {
      if (alive && root.isConnected && version === loadVersion) {
        if (info) {
          const status = root.querySelector("[data-ai-connection-status]");
          if (status) {
            status.textContent = "Refresh failed. " + e.message;
            status.classList.add("account-save-error");
          }
          return;
        }
        root.innerHTML = empty(
          "AI settings unavailable",
          e.message,
          '<button class="secondary" data-ai-retry>Retry</button>',
        );
        ready();
      }
    }
  }
  async function submitSettings(form, task, message) {
    if (form.inert) return;
    const status = form.querySelector("[data-ai-save]");
    form.inert = true;
    form.setAttribute("aria-busy", "true");
    if (status) {
      status.textContent = "Saving…";
      status.classList.remove("account-save-error");
    }
    try {
      await task();
      messages.set(form.id, message);
      if (status?.isConnected) status.textContent = message;
    } catch (error) {
      if (status?.isConnected) {
        status.textContent =
          error.message + " Your entries are kept. Retry when ready.";
        status.classList.add("account-save-error");
      }
    } finally {
      form.inert = false;
      form.removeAttribute("aria-busy");
    }
  }
  function render(preferredProvider, drafts = []) {
    const p = info.preferences,
      s = info.spending;
    const connected = (id) => info.credentials.some((c) => c.provider === id);
    const provider =
      preferredProvider ||
      (connected(p.provider)
        ? p.provider
        : info.credentials[0]?.provider || p.provider);
    const connections = Object.entries(aiProviders)
      .map(([id, details]) => {
        const key = connected(id);
        const catalog = info.modelCatalogs.find(
          (entry) => entry.provider === id,
        );
        return `<div class="provider-row"><span class="provider-glyph">${icon(details.icon)}</span><div><b>${details.label}</b><small>${key ? esc(catalog?.error || (catalog?.refreshedAt ? "Models synced " + when(catalog.refreshedAt) : "Connected")) : "No API key connected"}</small></div><button class="secondary small-button" data-connect="${id}" ${!info.vaultAvailable ? "disabled" : ""}>${key ? "Replace" : "Connect"}</button>${key ? `<button class="icon-button" aria-label="Remove ${details.label} key" data-disconnect="${id}">${icon("close")}</button>` : ""}</div>`;
      })
      .join("");
    function modelOptions(id) {
      const choices = info.models.filter((model) => model.provider === id);
      const saved =
        id === p.provider &&
        choices.find((model) => model.id === p.model && model.valid);
      const selected =
        saved?.id ||
        ((id !== p.provider || !p.enabled) &&
          choices.find((model) => model.valid)?.id);
      const placeholder = !connected(id)
        ? "Connect an API key"
        : !choices.length
          ? "No compatible models available"
          : p.enabled && p.provider === id && !saved
            ? "Choose an available model"
            : "Select a model";
      return `<option value="" ${selected ? "" : "selected"} disabled>${placeholder}</option>${choices
        .map(
          (model) =>
            `<option value="${esc(model.id)}" ${selected === model.id ? "selected" : ""} ${model.valid ? "" : "disabled"}>${esc(model.label)}${model.valid ? "" : " · Pricing unavailable"}</option>`,
        )
        .join("")}`;
    }
    const images = connected("gemini") ? info.imageModels : [];
    const savedImage = images.find(
      (m) => m.valid && m.id === info.imagePreferences.model,
    );
    const imagePlaceholder = !connected("gemini")
      ? "Connect a Gemini key"
      : !images.length
        ? "No compatible image models"
        : "Choose an available image model";
    const imageOptions = images
      .map(
        (m) =>
          `<option value="${esc(m.id)}" ${m === savedImage ? "selected" : ""} ${m.valid ? "" : "disabled"}>${esc(m.label)}${m.valid ? "" : " · Pricing unavailable"}</option>`,
      )
      .join("");
    root.innerHTML = `<div class="section-line"><h2>Private AI</h2><span class="small">${esc(s.month)}</span></div><div class="ai-settings-grid"><section class="panel ai-budget"><span class="eyebrow">Settled spend · USD</span><div class="budget-display"><div><strong>${usd(s.spent)}</strong></div></div><div class="budget-breakdown"><span>Active reservations <b>${usd(s.held)}</b></span><span>Monthly cap <b data-budget-limit>${usd(p.monthlyLimit)}</b></span><span>Available <b data-budget-available>${usd(Math.max(0, p.monthlyLimit - s.spent - s.held))}</b></span></div></section><section class="panel ai-connections"><div class="section-line"><h3>Provider connections</h3>${info.credentials.length && info.vaultAvailable ? `<button class="link" data-model-refresh>${icon("refresh")} Refresh models</button>` : ""}</div>${connections}<p class="account-save-feedback" role="status" data-ai-connection-status></p>${!info.vaultAvailable ? '<p class="inline-notice">Key storage unavailable.</p>' : ""}</section><section class="panel ai-controls"><form id="ai-preferences"><div class="section-line"><h3>Model and spending limits</h3><label class="toggle-label"><input name="enabled" type="checkbox" ${p.enabled ? "checked" : ""}> Enable AI</label></div><div class="form-row"><div class="field"><label for="ai-provider">Provider</label><select name="provider" id="ai-provider">${Object.entries(
      aiProviders,
    )
      .map(
        ([id, details]) =>
          `<option value="${id}" ${provider === id ? "selected" : ""}>${details.label}</option>`,
      )
      .join(
        "",
      )}</select></div><div class="field"><label for="ai-model">Model</label><select name="model" id="ai-model">${modelOptions(provider)}</select></div><div class="field"><label for="ai-run">Per-run cap · US$</label><input id="ai-run" name="run" type="number" min=".001" max="10" step=".001" value="${p.runLimit / 1000000}" required><span class="small" id="ai-max-hold"></span></div><div class="field"><label for="ai-monthly">Monthly cap · US$</label><input id="ai-monthly" name="monthly" type="number" min="0" max="1000" step=".01" value="${p.monthlyLimit / 1000000}" required></div></div>${!p.consentAt ? '<label class="consent-line"><input name="consent" type="checkbox"> Send selected research and drafts to this provider</label>' : ""}<p class="account-helper">Each run reserves up to the displayed hold before starting. Settled charges and active reservations count toward the monthly cap.</p><div class="actions"><button class="primary" type="submit">Save AI settings</button></div><p class="account-save-feedback" role="status" data-ai-save>${esc(messages.get("ai-preferences") || "")}</p>${!info.workerEnabled ? '<p class="inline-notice">AI worker offline.</p>' : ""}${p.enabled && !info.pricesValid ? '<p class="inline-notice">Refresh models or choose an available model to resume AI.</p>' : ""}</form></section><section class="panel ai-image-controls"><div class="section-line"><h3>Image generation</h3>${connected("gemini") && info.vaultAvailable ? `<button type="button" class="link" data-model-refresh aria-label="Refresh image models">${icon("refresh")} Refresh</button>` : ""}</div><form id="ai-image-preferences"><div class="form-row"><label>Image model<select name="model" required>${savedImage ? "" : `<option value="" selected disabled>${imagePlaceholder}</option>`}${imageOptions}</select></label><label>Image cap · US$<input name="limit" type="number" min=".001" max="10" step=".001" value="${info.imagePreferences.runLimit / 1000000}" required></label></div><div class="actions"><button class="secondary" type="submit" ${images.some((m) => m.valid) ? "" : "disabled"}>Save image settings</button></div><p class="account-save-feedback" role="status" data-ai-save>${esc(messages.get("ai-image-preferences") || "")}</p></form></section></div><section class="panel cost-ledger"><div class="section-line"><div><h3>Usage</h3></div><button class="secondary small-button" data-cost-export>Export ledger ${icon("download")}</button></div>${costs.entries.length ? `<div class="ledger-scroll"><table><thead><tr><th>Research</th><th>Model</th><th>Tokens in / out</th><th>Status</th><th>USD</th></tr></thead><tbody>${costs.entries.map((e) => `<tr><td><b>${esc(e.symbol)}</b><small>${esc(when(e.created_at))}</small></td><td>${esc(e.model)}</td><td>${e.usage ? `${(e.usage.input + e.usage.cached + e.usage.write5m + e.usage.write1h + (e.usage.write30m || 0) + (e.usage.write12h || 0)).toLocaleString()} / ${(e.usage.output + (e.usage.imageOutput || 0)).toLocaleString()}` : "—"}${e.usage?.imageOutput ? `<small>${e.usage.imageOutput.toLocaleString()} image tokens</small>` : ""}${e.usage?.cached ? `<small>${e.usage.cached.toLocaleString()} cached</small>` : ""}</td><td>${esc(e.state)}${e.state === "uncertain" ? ` <button class="link" data-reconcile="${esc(e.id)}">Reconcile ${icon("arrow")}</button>` : ""}</td><td>${usd(e.cost ?? e.reserved)}${e.cost === null ? " held" : ""}</td></tr>`).join("")}</tbody></table></div>` : '<p class="small">No activity</p>'}</section>`;
    root.querySelector("#ai-image-preferences").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const preferences = {
        model: f.elements.model.value,
        runLimit: Math.round(Number(f.elements.limit.value) * 1000000),
      };
      submitSettings(
        f,
        async () => {
          await request("/api/ai/media-preferences", "PUT", preferences);
          info.imagePreferences = preferences;
        },
        "Image settings saved.",
      );
    };
    const providerSelect = root.querySelector("#ai-provider");
    const modelSelect = root.querySelector("#ai-model");
    function showHold() {
      const model = info.models.find(
        (m) =>
          m.provider === providerSelect.value &&
          m.id === modelSelect.value &&
          m.valid,
      );
      const limits = info.reservationLimits;
      const hold = model
        ? Math.ceil(
            limits.input * model.inputHoldRate +
              (model.maxOutput || limits.output) * model.output,
          )
        : null;
      root.querySelector("#ai-max-hold").textContent =
        hold === null
          ? ""
          : "Max hold · $" + (Math.ceil(hold / 1000) / 1000).toFixed(3);
    }
    modelSelect.onchange = showHold;
    showHold();
    providerSelect.onchange = () => {
      modelSelect.innerHTML = modelOptions(providerSelect.value);
      showHold();
    };
    root.querySelector("#ai-preferences").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      submitSettings(
        f,
        async () => {
          const enabled = f.elements.namedItem("enabled").checked;
          if (enabled && !modelSelect.value)
            throw Error("Connect a key and choose an available text model.");
          const preferences = {
            enabled,
            provider: modelSelect.value ? providerSelect.value : p.provider,
            model: modelSelect.value || p.model,
            monthlyLimit: Math.round(
              Number(f.elements.namedItem("monthly").value) * 1000000,
            ),
            runLimit: Math.round(
              Number(f.elements.namedItem("run").value) * 1000000,
            ),
            consent: !!f.elements.namedItem("consent")?.checked,
          };
          await request("/api/ai/preferences", "PUT", preferences);
          Object.assign(p, preferences, {
            consentAt: p.consentAt || (preferences.consent ? Date.now() : null),
          });
          info.preferences = p;
          root.querySelector("[data-budget-limit]").textContent = usd(
            preferences.monthlyLimit,
          );
          root.querySelector("[data-budget-available]").textContent = usd(
            Math.max(0, preferences.monthlyLimit - s.spent - s.held),
          );
        },
        "AI settings saved.",
      );
    };
    for (const draft of drafts) {
      const form = root.querySelector("#" + draft.id);
      if (!form) continue;
      for (const [name, value] of draft.values) {
        const field = form.elements.namedItem(name);
        if (
          !field ||
          (preferredProvider &&
            ["provider", "model"].includes(name) &&
            draft.id === "ai-preferences")
        )
          continue;
        if (field.type === "checkbox") field.checked = value;
        else if (
          field.tagName !== "SELECT" ||
          [...field.options].some(
            (option) => option.value === value && !option.disabled,
          )
        )
          field.value = value;
        if (name === "provider")
          field.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    showHold();
    for (const form of root.querySelectorAll(
      "#ai-preferences, #ai-image-preferences",
    )) {
      const changed = () => {
        messages.delete(form.id);
        const status = form.querySelector("[data-ai-save]");
        status.textContent = "Unsaved changes";
        status.classList.remove("account-save-error");
      };
      form.addEventListener("input", changed);
      form.addEventListener("change", changed);
    }
  }

  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-ai-retry")) load();
    if (b.hasAttribute("data-model-refresh")) action(b, () => load("refresh"));
    if (b.dataset.connect) {
      const provider = b.dataset.connect,
        details = aiProviders[provider];
      modal(
        `<span class="eyebrow">PRIVATE CONNECTION</span><h2>Connect ${details.label}</h2><form id="provider-key-form"><div class="field"><label for="provider-key">Your API key</label><input id="provider-key" name="key" type="password" autocomplete="off" spellcheck="false" minlength="20" maxlength="512" required></div><p class="account-helper">The key is encrypted for this account and enables model discovery.</p><p class="account-save-feedback" role="status" data-ai-save></p><div class="actions"><button class="primary" type="submit">Save connection</button><a class="link" target="_blank" rel="noopener noreferrer" href="${details.keyURL}">Get a key ${icon("arrow")}</a></div></form>`,
      );
      document.querySelector("#provider-key-form").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        submitSettings(
          f,
          async () => {
            const key = f.elements.namedItem("key").value;
            await request("/api/ai/credentials/" + provider, "PUT", { key });
            f.elements.namedItem("key").value = "";
            close();
            toast("Key encrypted and stored.");
            await load("load", provider);
          },
          "Connection saved.",
        );
      };
    }
    if (b.dataset.disconnect) {
      const provider = b.dataset.disconnect;
      modal(
        `<h2>Remove ${esc(aiProviders[provider].label)} connection?</h2><p class="account-helper">Removes this account’s stored API key and cancels its queued calls. AI is disabled when this is the selected provider. A new key can be connected later.</p><form id="disconnect-provider"><p class="account-save-feedback" role="status" data-ai-save></p><div class="actions"><button class="secondary" type="button" data-keep-provider>Keep connection</button><button class="danger" type="submit">Remove connection</button></div></form>`,
      );
      document.querySelector("[data-keep-provider]").onclick = close;
      document.querySelector("#disconnect-provider").onsubmit = (event) => {
        event.preventDefault();
        submitSettings(
          event.target,
          async () => {
            await request("/api/ai/credentials/" + provider, "DELETE");
            if (root.querySelector("#ai-provider").value === provider)
              root.querySelector('#ai-preferences [name="enabled"]').checked =
                false;
            close();
            await load();
            const status = root.querySelector("[data-ai-connection-status]");
            if (status)
              status.textContent =
                "Connection removed. Its queued calls were cancelled.";
          },
          "Connection removed.",
        );
      };
    }
    if (b.hasAttribute("data-cost-export"))
      download(costs, "reentry-ai-ledger.json");
    if (b.dataset.reconcile) {
      modal(
        '<h2>Reconcile an unconfirmed call</h2><form id="reconcile-form"><div class="field"><label for="reconcile-cost">Confirmed charge · US$</label><input id="reconcile-cost" name="cost" type="number" min="0" max="1000" step=".000001" required></div><div class="field"><label for="reconcile-note">Evidence / invoice reference</label><input id="reconcile-note" name="note" maxlength="500" required></div><p class="account-save-feedback" role="status" data-ai-save></p><button class="primary" type="submit">Record reconciliation</button></form>',
      );
      document.querySelector("#reconcile-form").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        submitSettings(
          f,
          async () => {
            await request(
              "/api/ai/costs/" + b.dataset.reconcile + "/reconcile",
              "POST",
              {
                cost: Math.round(
                  Number(f.elements.namedItem("cost").value) * 1000000,
                ),
                note: f.elements.namedItem("note").value,
              },
            );
            close();
            await load();
          },
          "Reconciliation recorded.",
        );
      };
    }
  };
  load("load", undefined, initialPage).then(() => {
    if (!alive || !showClients) return;
    const guide = host.querySelector(".account-clients");
    guide.open = true;
    guide.querySelector("summary").focus({ preventScroll: true });
    guide.scrollIntoView({ block: "center" });
  });
  return {
    destroy() {
      alive = false;
      root.onclick = null;
    },
  };
}
