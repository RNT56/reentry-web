import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { aiProviders } from "../../shared/ai-providers.js";
import { icon, modal, close, toast } from "../../shared/ui.js";
import { usd, when, empty, loading, download, action } from "./shared.js";
export function mountAISettings(root) {
  let alive = true,
    info,
    costs,
    loadVersion = 0;
  root.innerHTML = loading("settings");
  async function load(mode = "load", preferredProvider) {
    const version = ++loadVersion;
    try {
      const values = await Promise.all([
        request("/api/intelligence?models=" + mode),
        request("/api/ai/costs"),
      ]);
      if (!alive || !root.isConnected || version !== loadVersion) return;
      [info, costs] = values;
      render(preferredProvider);
    } catch (e) {
      if (alive && root.isConnected && version === loadVersion)
        root.innerHTML = empty(
          "AI settings unavailable",
          e.message,
          '<button class="secondary" data-ai-retry>Retry</button>',
        );
    }
  }
  function render(preferredProvider) {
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
        return `<div class="provider-row"><span class="provider-glyph">${icon(details.icon)}</span><div><b>${details.label}</b><small>${key ? esc(catalog?.error || (catalog?.refreshedAt ? "Models synced " + when(catalog.refreshedAt) : "Connected")) : "—"}</small></div><button class="secondary small-button" data-connect="${id}" ${!info.vaultAvailable ? "disabled" : ""}>${key ? "Replace" : "Connect"}</button>${key ? `<button class="icon-button" aria-label="Remove ${details.label} key" data-disconnect="${id}">${icon("close")}</button>` : ""}</div>`;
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
    root.innerHTML = `<div class="section-line"><h2>Private AI</h2><span class="small">${esc(s.month)}</span></div><div class="ai-settings-grid"><section class="panel ai-budget"><span class="eyebrow">Settled spend · USD</span><div class="budget-display"><div><strong>${usd(s.spent)}</strong></div></div><div class="budget-breakdown"><span>Held <b>${usd(s.held)}</b></span><span>Limit <b>${usd(p.monthlyLimit)}</b></span><span>Available <b>${usd(Math.max(0, p.monthlyLimit - s.spent - s.held))}</b></span></div></section><section class="panel ai-connections"><div class="section-line"><h3>Connections</h3>${info.credentials.length && info.vaultAvailable ? `<button class="link" data-model-refresh>${icon("refresh")} Refresh models</button>` : ""}</div>${connections}${!info.vaultAvailable ? '<p class="inline-notice">Key storage unavailable.</p>' : ""}</section><section class="panel ai-controls"><form id="ai-preferences"><div class="section-line"><h3>Defaults</h3><label class="toggle-label"><input name="enabled" type="checkbox" ${p.enabled ? "checked" : ""}> Enable AI</label></div><div class="form-row"><div class="field"><label for="ai-provider">Provider</label><select name="provider" id="ai-provider">${Object.entries(
      aiProviders,
    )
      .map(
        ([id, details]) =>
          `<option value="${id}" ${provider === id ? "selected" : ""}>${details.label}</option>`,
      )
      .join(
        "",
      )}</select></div><div class="field"><label for="ai-model">Model</label><select name="model" id="ai-model">${modelOptions(provider)}</select></div><div class="field"><label for="ai-monthly">Monthly cap · US$</label><input id="ai-monthly" name="monthly" type="number" min="0" max="1000" step=".01" value="${p.monthlyLimit / 1000000}" required></div><div class="field"><label for="ai-run">Per-run cap · US$</label><input id="ai-run" name="run" type="number" min=".001" max="10" step=".001" value="${p.runLimit / 1000000}" required><span class="small" id="ai-max-hold"></span></div></div>${!p.consentAt ? '<label class="consent-line"><input name="consent" type="checkbox"> Send selected research and drafts to this provider</label>' : ""}<div class="actions"><button class="primary">Save AI settings</button></div>${!info.workerEnabled ? '<p class="inline-notice">AI worker offline.</p>' : ""}${p.enabled && !info.pricesValid ? '<p class="inline-notice">Refresh models or choose an available model to resume AI.</p>' : ""}</form></section><section class="panel ai-image-controls"><h3>Image generation</h3><form id="ai-image-preferences"><div class="form-row"><label>Image model<select name="model">${info.imageModels.map((m) => `<option value="${esc(m.id)}" ${m.id === info.imagePreferences.model ? "selected" : ""}>${esc(m.label)}</option>`).join("")}</select></label><label>Image cap · US$<input name="limit" type="number" min=".001" max="10" step=".001" value="${info.imagePreferences.runLimit / 1000000}" required></label></div><div class="actions"><button class="primary">Save image settings</button></div></form></section></div><section class="panel cost-ledger"><div class="section-line"><div><h3>Usage</h3></div><button class="secondary small-button" data-cost-export>Export ledger ${icon("download")}</button></div>${costs.entries.length ? `<div class="ledger-scroll"><table><thead><tr><th>Research</th><th>Model</th><th>Tokens in / out</th><th>Status</th><th>USD</th></tr></thead><tbody>${costs.entries.map((e) => `<tr><td><b>${esc(e.symbol)}</b><small>${esc(when(e.created_at))}</small></td><td>${esc(e.model)}</td><td>${e.usage ? `${(e.usage.input + e.usage.cached + e.usage.write5m + e.usage.write1h + (e.usage.write30m || 0) + (e.usage.write12h || 0)).toLocaleString()} / ${(e.usage.output + (e.usage.imageOutput || 0)).toLocaleString()}` : "—"}${e.usage?.imageOutput ? `<small>${e.usage.imageOutput.toLocaleString()} image tokens</small>` : ""}${e.usage?.cached ? `<small>${e.usage.cached.toLocaleString()} cached</small>` : ""}</td><td>${esc(e.state)}${e.state === "uncertain" ? ` <button class="link" data-reconcile="${esc(e.id)}">Reconcile ${icon("arrow")}</button>` : ""}</td><td>${usd(e.cost ?? e.reserved)}${e.cost === null ? " held" : ""}</td></tr>`).join("")}</tbody></table></div>` : '<p class="small">No activity</p>'}</section>`;
    root.querySelector("#ai-image-preferences").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      action(f.querySelector("button"), async () => {
        await request("/api/ai/media-preferences", "PUT", {
          model: f.elements.model.value,
          runLimit: Math.round(Number(f.elements.limit.value) * 1000000),
        });
        toast("Image settings saved.");
        await load();
      });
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
      action(
        f.querySelector('button[type="submit"],button:not([type])'),
        async () => {
          const enabled = f.elements.namedItem("enabled").checked;
          if (enabled && !modelSelect.value)
            throw Error("Connect a key and choose an available text model.");
          await request("/api/ai/preferences", "PUT", {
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
          });
          toast("AI settings saved.");
          await load();
        },
      );
    };
  }
  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-ai-retry")) load();
    if (b.hasAttribute("data-model-refresh"))
      action(b, () =>
        load("refresh", root.querySelector("#ai-provider").value),
      );
    if (b.dataset.connect) {
      const provider = b.dataset.connect,
        details = aiProviders[provider];
      modal(
        `<span class="eyebrow">PRIVATE CONNECTION</span><h2>Connect ${details.label}</h2><form id="provider-key-form"><div class="field"><label for="provider-key">Your API key</label><input id="provider-key" name="key" type="password" autocomplete="off" spellcheck="false" minlength="20" maxlength="512" required></div><div class="actions"><button class="primary">Save connection</button><a class="link" target="_blank" rel="noopener noreferrer" href="${details.keyURL}">Get a key ${icon("arrow")}</a></div></form>`,
      );
      document.querySelector("#provider-key-form").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        action(
          f.querySelector('button[type="submit"],button:not([type])'),
          async () => {
            const key = f.elements.namedItem("key").value;
            f.elements.namedItem("key").value = "";
            await request("/api/ai/credentials/" + provider, "PUT", { key });
            close();
            toast("Key encrypted and stored.");
            await load("load", provider);
          },
        );
      };
    }
    if (b.dataset.disconnect)
      action(b, async () => {
        await request("/api/ai/credentials/" + b.dataset.disconnect, "DELETE");
        toast("Key removed. Queued calls cancelled.");
        await load();
      });
    if (b.hasAttribute("data-cost-export"))
      download(costs, "reentry-ai-ledger.json");
    if (b.dataset.reconcile) {
      modal(
        '<h2>Reconcile an unconfirmed call</h2><form id="reconcile-form"><div class="field"><label for="reconcile-cost">Confirmed charge · US$</label><input id="reconcile-cost" name="cost" type="number" min="0" max="1000" step=".000001" required></div><div class="field"><label for="reconcile-note">Evidence / invoice reference</label><input id="reconcile-note" name="note" maxlength="500" required></div><button class="primary">Record reconciliation</button></form>',
      );
      document.querySelector("#reconcile-form").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        action(
          f.querySelector('button[type="submit"],button:not([type])'),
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
        );
      };
    }
  };
  load();
  return {
    destroy() {
      alive = false;
      root.onclick = null;
    },
  };
}
