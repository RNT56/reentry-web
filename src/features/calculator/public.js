import { calculatorExample, calculatorEstimate } from "./model.js";
import { installTheme } from "../../shared/theme.js";
import { motionStudy } from "../../shared/motion-study.js";
import {
  calculatorCopy,
  calculatorResultView,
  calculatorErrorView,
} from "./view.js";

installTheme();
const form = document.querySelector("#public-calculator");
const result = document.querySelector("#calculator-result");
const errorMessage = document.querySelector("#calculator-error");
const language = document.documentElement.lang === "de" ? "de" : "en";
const fields = [...form.querySelectorAll("[data-field]")];

function recalculate({ focusError = false } = {}) {
  errorMessage.hidden = true;
  for (const field of fields) {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-errormessage");
  }
  const values = Object.fromEntries(
    fields.map((field) => [
      field.dataset.field,
      field.type === "checkbox" ? field.checked : field.value,
    ]),
  );
  try {
    result.innerHTML = calculatorResultView(
      calculatorEstimate(values),
      language,
    );
  } catch (error) {
    errorMessage.textContent = calculatorErrorView(error, language);
    errorMessage.hidden = false;
    const field = fields.find((field) => field.dataset.field === error.field);
    field?.setAttribute("aria-invalid", "true");
    field?.setAttribute("aria-errormessage", "calculator-error");
    if (focusError) field?.focus();
    result.innerHTML = `<h2 id="calculator-result-heading">${calculatorCopy[language].result}</h2><p>${calculatorCopy[language].pendingResult}</p>`;
  }
  const ceiling = result.querySelector(".calculator-price");
  document.querySelector("[data-quick-ceiling]").textContent =
    ceiling?.textContent || "—";
}

form.addEventListener("input", () => recalculate());
form.addEventListener("submit", (event) => {
  event.preventDefault();
  recalculate({ focusError: true });
  if (errorMessage.hidden) {
    result.focus({ preventScroll: true });
    result.scrollIntoView({ block: "nearest" });
  }
});
form.addEventListener("reset", (event) => {
  event.preventDefault();
  for (const field of fields) {
    if (field.type === "checkbox")
      field.checked = calculatorExample[field.dataset.field];
    else field.value = calculatorExample[field.dataset.field];
  }
  recalculate();
});
form.noValidate = true;
form.querySelector("[data-calculator-controls]").disabled = false;
recalculate();
const example = motionStudy("mint");
if (example)
  document.querySelector(".calculator-methodology h3 + p")?.after(example);
