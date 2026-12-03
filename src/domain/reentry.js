// Number strings retain the user's decimal value. Integer arithmetic avoids
// moving a price or quantity across an affordability boundary through rounding.
function decimal(value) {
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [integer, fraction = ""] = mantissa.split(".");
  const places = fraction.length - Number(exponent);
  const units = BigInt(integer + fraction);
  return places < 0
    ? { units: units * 10n ** BigInt(-places), places: 0 }
    : { units, places };
}

function addDecimal(left, right) {
  const places = Math.max(left.places, right.places);
  return {
    units:
      left.units * 10n ** BigInt(places - left.places) +
      right.units * 10n ** BigInt(places - right.places),
    places,
  };
}

const subtractDecimal = (left, right) =>
  addDecimal(left, { units: -right.units, places: right.places });

function multiplyDecimal(left, right) {
  return {
    units: left.units * right.units,
    places: left.places + right.places,
  };
}

const decimalNumber = ({ units, places }) => Number(`${units}e-${places}`);

function saleCashAmount(quantity, price, sellFee, tax) {
  return subtractDecimal(
    subtractDecimal(
      multiplyDecimal(decimal(quantity), decimal(price)),
      decimal(sellFee),
    ),
    decimal(tax),
  );
}

export const cashAfterSale = (quantity, price, sellFee, tax) =>
  decimalNumber(saleCashAmount(quantity, price, sellFee, tax));

export function fifo(lots, quantity) {
  if (!Number.isFinite(quantity) || quantity <= 0)
    throw Error("Enter a positive share quantity.");
  const sorted = [...lots].sort((a, b) => a.date.localeCompare(b.date));
  let left = quantity,
    basis = decimal(0);
  const remaining = [];
  for (const lot of sorted) {
    const used = Math.min(left, lot.qty);
    const cost = multiplyDecimal(decimal(used), decimal(lot.price));
    const fee = decimal(
      used === lot.qty ? lot.fee : (lot.fee * used) / lot.qty,
    );
    basis = addDecimal(addDecimal(basis, cost), fee);
    left -= used;
    if (lot.qty - used > 1e-8)
      remaining.push({
        ...lot,
        qty: lot.qty - used,
        fee: (lot.fee * (lot.qty - used)) / lot.qty,
      });
  }
  if (left > 1e-7) throw Error("You cannot sell more shares than you own.");
  return { basis: decimalNumber(basis), remaining };
}
export function calculate(
  lots,
  q,
  price,
  sellFee,
  buyFee,
  rate,
  allowance = 0,
  losses = 0,
) {
  if (
    ![price, sellFee, buyFee, rate, allowance, losses].every(Number.isFinite) ||
    price <= 0 ||
    Math.min(sellFee, buyFee, rate, allowance, losses) < 0 ||
    rate > 100
  )
    throw Error("Check your prices, fees and tax settings.");
  const f = fifo(lots, q);
  const quantity = decimal(q),
    salePrice = decimal(price),
    gross = multiplyDecimal(quantity, salePrice);
  const proceeds = decimalNumber(gross),
    exactGain = subtractDecimal(
      subtractDecimal(gross, decimal(sellFee)),
      decimal(f.basis),
    ),
    gain = decimalNumber(exactGain);
  const usedLoss = Math.min(Math.max(gain, 0), losses),
    usedAllowance = Math.min(
      Math.max(decimalNumber(subtractDecimal(exactGain, decimal(usedLoss))), 0),
      allowance,
    );
  const taxable = subtractDecimal(
    subtractDecimal(exactGain, decimal(usedLoss)),
    decimal(usedAllowance),
  );
  const taxAmount = multiplyDecimal(taxable, decimal(rate));
  const taxDivisor = 10n ** BigInt(taxAmount.places);
  const taxCents =
    taxAmount.units > 0n
      ? (2n * taxAmount.units + taxDivisor) / (2n * taxDivisor)
      : 0n;
  const tax = decimalNumber({ units: taxCents, places: 2 });
  const cash = cashAfterSale(q, price, sellFee, tax);
  if (cash <= buyFee) throw Error("Fees exceed the available proceeds.");
  return {
    ...f,
    q,
    price,
    proceeds,
    gain,
    tax,
    cash,
    sellFee,
    buyFee,
    usedLoss,
    usedAllowance,
  };
}
export function target(result, gain, whole = false) {
  if (!Number.isFinite(gain) || gain < 0 || gain > 1000)
    throw Error("Choose a target between 0% and 1000%.");
  const original = decimal(result.q),
    percentage = decimal(gain);
  let quantity = {
    units:
      original.units *
      (100n * 10n ** BigInt(percentage.places) + percentage.units),
    places: original.places + percentage.places + 2,
  };
  if (whole) {
    const divisor = 10n ** BigInt(quantity.places);
    quantity = { units: (quantity.units + divisor - 1n) / divisor, places: 0 };
  }
  const available =
    Number.isFinite(result.sellFee) && Number.isFinite(result.tax)
      ? saleCashAmount(result.q, result.price, result.sellFee, result.tax)
      : decimal(result.cash);
  const budget = subtractDecimal(available, decimal(result.buyFee));
  const precision = result.precision === 8 ? 8 : 2;
  const numerator = budget.units * 10n ** BigInt(quantity.places + precision);
  const denominator = quantity.units * 10n ** BigInt(budget.places);
  let priceUnits = numerator / denominator;
  if (numerator < 0n && numerator % denominator !== 0n) priceUnits -= 1n;
  const qty = decimalNumber(quantity);
  const price = decimalNumber({ units: priceUnits, places: precision });
  return { qty, price, drop: (1 - price / result.price) * 100 };
}
