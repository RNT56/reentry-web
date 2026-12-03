import { icon } from "../../shared/icons.js";

const stages = ["Estimate", "Recorded sale", "Open buyback", "Completed"];

export function transactionProgress(stage) {
  return `<ol class="transaction-progress" aria-label="Sale and buyback progress">${stages.map((label, index) => `<li${index === stage ? ' aria-current="step"' : ""}${index < stage ? ' class="is-complete"' : ""}><span aria-hidden="true">${index < stage ? icon("check") : index + 1}</span>${label}</li>`).join("")}</ol>`;
}
