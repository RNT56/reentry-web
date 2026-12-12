import { id, fail, transaction, audit } from "../platform/util.js";
import {
  priceFor,
  reservationFor,
  costFor,
  effectiveModel,
} from "./catalog.js";
import { modelPrice } from "./model-discovery.js";
export const monthStart = (now = Date.now()) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
export function spending(db, user, now = Date.now()) {
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN created_at>=? AND state IN ('settled','reconciled') THEN cost ELSE 0 END),0) AS spent,COALESCE(SUM(CASE WHEN state IN ('reserved','uncertain') THEN reserved ELSE 0 END),0) AS held FROM ai_ledger WHERE user_id=?`,
    )
    .get(monthStart(now), user);
  // Outstanding holds carry across month boundaries until reconciled.
  return {
    ...totals,
    month: new Date(monthStart(now)).toISOString().slice(0, 7),
    currency: "USD",
  };
}
export function preferences(db, user) {
  db.prepare(
    "INSERT OR IGNORE INTO ai_preferences(user_id,updated_at) VALUES(?,?)",
  ).run(user, Date.now());
  const stored = db
    .prepare("SELECT * FROM ai_preferences WHERE user_id=?")
    .get(user);
  return {
    ...stored,
    model: stored.model_catalogued
      ? stored.model
      : effectiveModel(stored.provider, stored.model),
  };
}
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});
const usd = (amount) => dollars.format(amount / 1_000_000);

export function checkBudget(maximum, p, totals, action = "AI") {
  const available = Math.max(0, p.monthly_limit - totals.spent - totals.held);
  const overRun = maximum > p.run_limit;
  const overMonth = maximum > available;
  if (!overRun && !overMonth) return;
  const limit =
    overRun && overMonth
      ? "per-run and monthly caps"
      : overRun
        ? "per-run cap"
        : "monthly cap";
  throw fail(
    `Spending limit reached for the ${limit}. This run needs a hold of ${usd(maximum)}. Per-run cap ${usd(p.run_limit)}. Monthly budget remaining ${usd(available)} of ${usd(p.monthly_limit)} (${usd(totals.spent)} spent, ${usd(totals.held)} held). No ${action} request was sent.`,
    409,
  );
}

export function reserve(
  db,
  job,
  prompt,
  now = Date.now(),
  additionalInput = "",
  requestInputs = null,
) {
  return transaction(db, () => {
    const p = preferences(db, job.user_id);
    if (!p.enabled || !p.consent_at)
      throw fail("Enable AI and approve data sharing in AI settings.", 409);
    const pricing = modelPrice(db, job.user_id, job.provider, job.model, now),
      reserved = requestInputs
        ? requestInputs.reduce(
            (total, input) => total + reservationFor(input, pricing),
            0,
          )
        : reservationFor(prompt + additionalInput, pricing),
      totals = spending(db, job.user_id, now);
    checkBudget(reserved, p, totals);
    db.prepare(
      "INSERT INTO ai_ledger(id,job_id,user_id,provider,model,state,reserved,pricing,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      id(),
      job.id,
      job.user_id,
      job.provider,
      job.model,
      "reserved",
      reserved,
      JSON.stringify(pricing),
      now,
    );
    return { pricing, reserved };
  });
}
function responsePrice(job, response, pricing) {
  const totalInput =
    response.usage.input +
    response.usage.cached +
    response.usage.write5m +
    response.usage.write1h +
    (response.usage.write30m || 0) +
    (response.usage.write12h || 0);
  const tier = pricing.tiers?.findLast(({ above }) => totalInput > above);
  const priced = tier
    ? { ...pricing, ...tier }
    : !pricing.tiers && totalInput > 100000
      ? priceFor(job.model, Date.now(), totalInput)
      : pricing;
  // Never silently price a different model returned by provider routing.
  if (
    response.responseModel !== job.model &&
    !new RegExp(
      "^" +
        job.model.replaceAll(".", "\\.") +
        "-(?:[0-9]{3}|[0-9]{8}|[0-9]{4}-[0-9]{2}-[0-9]{2})$",
    ).test(response.responseModel)
  )
    throw fail(
      "Provider routed to an unpriced model. Usage needs reconciliation.",
      409,
    );
  return { priced, cost: costFor(response.usage, priced) };
}
export function settle(db, job, response, pricing) {
  db.prepare(
    "UPDATE ai_ledger SET usage=?,request_id=?,response_model=? WHERE job_id=? AND state='reserved'",
  ).run(
    JSON.stringify({ ...response.usage, reported: response.reportedUsage }),
    response.requestId,
    response.responseModel,
    job.id,
  );
  const { priced, cost } = responsePrice(job, response, pricing);
  db.prepare(
    "UPDATE ai_ledger SET state='settled',cost=?,usage=?,request_id=?,response_model=?,pricing=?,settled_at=? WHERE job_id=? AND state='reserved'",
  ).run(
    cost,
    JSON.stringify({ ...response.usage, reported: response.reportedUsage }),
    response.requestId,
    response.responseModel,
    JSON.stringify(priced),
    Date.now(),
    job.id,
  );
  const row = db
    .prepare("SELECT reserved FROM ai_ledger WHERE job_id=?")
    .get(job.id);
  if (cost > row.reserved) {
    db.prepare("UPDATE ai_preferences SET enabled=0 WHERE user_id=?").run(
      job.user_id,
    );
    audit(db, job.user_id, "reservation-overrun", {
      job: job.id,
      cost,
      reserved: row.reserved,
    });
  }
  return cost;
}
export function release(db, jobId, uncertain) {
  db.prepare(
    "UPDATE ai_ledger SET state=?,cost=?,settled_at=? WHERE job_id=? AND state='reserved'",
  ).run(
    uncertain ? "uncertain" : "settled",
    uncertain ? null : 0,
    uncertain ? null : Date.now(),
    jobId,
  );
}

// A translation reserves all its calls together and keeps that hold until the
// complete result is ready. Confirmed partial usage survives a worker restart.
export function recordBatchUsage(db, job, response, pricing) {
  const row = db
    .prepare(
      "SELECT usage,cost,reserved FROM ai_ledger WHERE job_id=? AND state='reserved'",
    )
    .get(job.id);
  if (!row) throw fail("Translation reservation is unavailable.", 409);
  const previous = JSON.parse(row.usage || "{}");
  const usage = {};
  for (const key of [
    "input",
    "output",
    "cached",
    "write5m",
    "write1h",
    "write30m",
    "write12h",
    "reasoning",
    "imageOutput",
  ])
    usage[key] = (previous[key] || 0) + (response.usage[key] || 0);
  usage.batches = [
    ...(previous.batches || []),
    {
      requestId: response.requestId,
      responseModel: response.responseModel,
      usage: response.usage,
      reported: response.reportedUsage,
    },
  ];
  usage.confirmedCost = row.cost || 0;
  db.prepare(
    "UPDATE ai_ledger SET usage=?,request_id=?,response_model=? WHERE job_id=? AND state='reserved'",
  ).run(
    JSON.stringify(usage),
    response.requestId,
    response.responseModel,
    job.id,
  );
  const { cost } = responsePrice(job, response, pricing);
  usage.confirmedCost += cost;
  db.prepare(
    "UPDATE ai_ledger SET cost=?,usage=? WHERE job_id=? AND state='reserved'",
  ).run(usage.confirmedCost, JSON.stringify(usage), job.id);
  if (usage.confirmedCost > row.reserved) {
    db.prepare("UPDATE ai_preferences SET enabled=0 WHERE user_id=?").run(
      job.user_id,
    );
    audit(db, job.user_id, "reservation-overrun", {
      job: job.id,
      cost: usage.confirmedCost,
      reserved: row.reserved,
    });
    throw Object.assign(
      fail(
        "Translation exceeded its reservation. Further calls were stopped.",
        409,
      ),
      { uncertain: false },
    );
  }
}
export function finishBatchBilling(db, job) {
  db.prepare(
    "UPDATE ai_ledger SET state='settled',cost=COALESCE(cost,0),settled_at=? WHERE job_id=? AND state='reserved'",
  ).run(Date.now(), job.id);
}
