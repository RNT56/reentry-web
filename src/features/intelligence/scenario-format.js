import { esc } from "../../shared/format.js";
import { loadingSurface } from "../../shared/motion.js";
export const when = (n) =>
  n
    ? new Date(n).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
export const empty = (title, body, action = "") =>
  `<div class="research-empty"><h2>${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ""}${action}</div>`;
export const loading = (kind) => loadingSurface(kind);
export const labels = {
  watching: "Watching",
  triggered: "Condition verified",
  observed: "Range observed",
  invalidated: "Invalidated",
  review: "Horizon elapsed",
};
