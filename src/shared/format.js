const euros = (maximumFractionDigits) =>
  new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits,
  });
const cents = euros(2),
  fractional = euros(8);
const decimals = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 8 });
export const $ = (s) => document.querySelector(s),
  money = (n) =>
    (Math.abs(n) > 0 && Math.abs(n) < 0.01 ? fractional : cents).format(n),
  number = (n) => decimals.format(n),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    ),
  uid = () => crypto.randomUUID(),
  today = () => new Date().toLocaleDateString("en-CA");

export function counted(value, singular, plural = singular + "s") {
  return number(value) + " " + (Math.abs(value) === 1 ? singular : plural);
}
