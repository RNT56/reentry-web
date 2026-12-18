import { esc } from "../../shared/format.js";
import { modal, close } from "../../shared/ui.js";
import { request } from "../../shared/http.js";
import { action } from "./shared.js";
export function editPrivateScenario(set, onSaved) {
  if (!set?.branches?.length || set.provenance?.kind === "published-article")
    return;
  const input = (name, label, value, type = "text", attrs = "") =>
    `<label class="field"><span>${label}</span><input name="${name}" value="${esc(value)}" type="${type}" ${attrs} required></label>`;
  const prose = (name, label, value, limit, required = true) =>
    `<label class="field"><span>${label}</span><textarea rows="3" name="${name}" maxlength="${limit}" ${required ? "required" : ""}>${esc(value || "")}</textarea></label>`;
  modal(`<span class="eyebrow">${esc(set.symbol)} · Private</span><h2>Revise scenario</h2>
    <p class="sub">Each revision starts a new horizon. The original and its evidence stay intact.</p>
    <form id="private-scenario-form">
    ${prose("set-title", "Thesis", set.title, 200)}
    ${set.branches
      .map(
        (b, i) => `<details data-edit-branch="${i}" ${i === 0 ? "open" : ""}>
      <summary class="disclosure-summary">${i + 1} · ${esc(b.title)}</summary>
      ${prose("title", "Branch", b.title, 120)}
      ${prose("condition", "Condition", b.condition, 600)}
      <div class="revision-numbers">
      ${input("low", "Low", b.low, "number", 'min="0" max="1000000000000" step="any" inputmode="decimal"')}
      ${input("high", "High", b.high, "number", 'min="0" max="1000000000000" step="any" inputmode="decimal"')}
      ${input("currency", "Currency", b.currency, "text", 'pattern="[A-Z]{3}" maxlength="3" autocapitalize="characters"')}
      ${input("horizonDays", "Days", b.horizonDays, "number", 'min="1" max="730" inputmode="numeric"')}
      </div>
      ${prose("invalidation", "Invalidation", b.invalidation, 400, false)}
      </details>`,
      )
      .join("")}
    <button class="primary" disabled>Save private revision</button></form>`);
  const form = document.querySelector("#private-scenario-form");
  const changed = () =>
    [...form.querySelectorAll("input,textarea")].some((field) =>
      field.type === "number"
        ? Number(field.value) !== Number(field.defaultValue)
        : field.value.trim() !== field.defaultValue.trim(),
    );
  form.addEventListener(
    "invalid",
    (e) => {
      const section = e.target.closest("details");
      if (section) section.open = true;
    },
    true,
  );
  form.oninput = (event) => {
    if (event.target.name === "currency")
      event.target.value = event.target.value.toUpperCase();
    form.querySelector(".primary").disabled = !changed();
    if (event.target.name === "title") {
      const section = event.target.closest("details");
      section.querySelector("summary").textContent =
        Number(section.dataset.editBranch) + 1 + " · " + event.target.value;
    }
    if (["low", "high"].includes(event.target.name))
      event.target
        .closest("[data-edit-branch]")
        ?.querySelector('[name="high"]')
        .setCustomValidity("");
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!changed()) return;
    action(form.querySelector(".primary"), async () => {
      const branches = [...form.querySelectorAll("[data-edit-branch]")].map(
        (f, i) => {
          const v = (n) => f.querySelector(`[name="${n}"]`).value;
          return {
            ...set.branches[i],
            title: v("title"),
            condition: v("condition"),
            low: Number(v("low")),
            high: Number(v("high")),
            currency: v("currency"),
            horizonDays: Number(v("horizonDays")),
            invalidation: v("invalidation"),
            passage: set.branches[i].passage || "",
          };
        },
      );
      const invalidRange = branches.findIndex(
        (branch) => branch.high < branch.low,
      );
      if (invalidRange !== -1) {
        const high = form.querySelector(
          `[data-edit-branch="${invalidRange}"] [name="high"]`,
        );
        high.setCustomValidity("High must be greater than or equal to Low.");
        high.reportValidity();
        return;
      }
      const revision = await request(
        "/api/scenarios/" + set.id + "/revise",
        "POST",
        {
          title: form.elements.namedItem("set-title").value,
          branches,
        },
      );
      close();
      await onSaved(revision.id);
    });
  };
}
