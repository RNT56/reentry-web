import { calculate, target } from "../../domain/reentry.js";

export const calculatorExample = Object.freeze({
  currency: "EUR",
  quantity: 100,
  purchasePrice: 100,
  purchaseFee: 0,
  salePrice: 150,
  saleFee: 1,
  buybackFee: 1,
  taxRate: 20,
  allowance: 0,
  losses: 0,
  extraShares: 0,
  whole: false,
});

export const calculatorFields = [
  { key: "quantity", min: 0.00000001, max: 1e9, step: "0.00000001" },
  { key: "purchasePrice", min: 0.0001, max: 1e12, step: "0.0001" },
  { key: "purchaseFee", min: 0, max: 1e12, step: "0.01" },
  { key: "salePrice", min: 0.0001, max: 1e12, step: "0.0001" },
  { key: "saleFee", min: 0, max: 1e12, step: "0.01" },
  { key: "buybackFee", min: 0, max: 1e12, step: "0.01" },
  { key: "taxRate", min: 0, max: 100, step: "any" },
  { key: "allowance", min: 0, max: 1e12, step: "0.01" },
  { key: "losses", min: 0, max: 1e12, step: "0.01" },
  { key: "extraShares", min: 0, max: 1000, step: "any" },
];

function invalid(field, reason) {
  throw Object.assign(new Error(reason), { field, reason });
}

export function calculatorEstimate(values) {
  const input = {};
  for (const { key, min, max, step } of calculatorFields) {
    const raw = values[key];
    const value = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (
      raw === undefined ||
      String(raw).trim() === "" ||
      !Number.isFinite(value)
    )
      invalid(key, "number");
    if (value < min || value > max) invalid(key, "range");
    if (step !== "any") {
      const nearest = Math.round(value / Number(step)) * Number(step);
      if (
        Math.abs(value - nearest) > Math.max(1e-12, value * Number.EPSILON * 4)
      )
        invalid(key, "precision");
    }
    input[key] = value;
  }
  if (!["EUR", "USD", "GBP"].includes(values.currency))
    invalid("currency", "currency");
  input.currency = values.currency;
  input.whole = values.whole === true;
  const total =
    input.quantity * (input.purchasePrice + input.salePrice) +
    input.purchaseFee +
    input.saleFee +
    input.buybackFee +
    input.allowance +
    input.losses;
  if (!Number.isSafeInteger(Math.round(total * 100)))
    invalid("quantity", "size");
  if (input.quantity * input.salePrice <= input.saleFee)
    invalid("saleFee", "funds");
  let sale;
  try {
    sale = calculate(
      [
        {
          qty: input.quantity,
          price: input.purchasePrice,
          fee: input.purchaseFee,
          date: "2000-01-01",
        },
      ],
      input.quantity,
      input.salePrice,
      input.saleFee,
      input.buybackFee,
      input.taxRate,
      input.allowance,
      input.losses,
    );
  } catch {
    invalid("buybackFee", "funds");
  }
  const ceiling = target(sale, input.extraShares, input.whole);
  if (!Number.isSafeInteger(Math.round(ceiling.price * 100)))
    invalid("salePrice", "size");
  return { input, sale, ceiling };
}
