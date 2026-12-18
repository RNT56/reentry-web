// The ECB's three-month Euribor series is a monthly average. Its normalized
// YYYY-MM-01 key stays stable for chart links and historical comparisons.
const month = new Intl.DateTimeFormat("en", {
  timeZone: "UTC",
  month: "short",
  year: "numeric",
});

export function observationEnd(id, date) {
  if (id !== "EURIBOR3M") return Date.parse(date);
  const [year, monthNumber] = date.split("-").map(Number);
  return Date.UTC(year, monthNumber, 0);
}

export function observationDate(id, date) {
  if (id !== "EURIBOR3M" || !date) return date;
  const time = Date.parse(date);
  return Number.isFinite(time) ? month.format(time) : date;
}

export function observationLabel(id, date, fallback = date) {
  return id === "EURIBOR3M" && date
    ? observationDate(id, date) + " average"
    : fallback;
}
