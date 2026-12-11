// Deterministic, machine-verifiable non-price telemetry observations for Scenario Sets
// backed by the non-reentrant Reentry Globe Read Facade.

import { id, fail } from "../platform/util.js";

export const TELEMETRY_METRICS = Object.freeze([
  "chokepoint_delta",
  "eu_gas_fill",
  "weather_hub_risk",
  "conflict_intensity",
  "cb_policy_rate",
]);

export const TELEMETRY_OPERATORS = Object.freeze(["lt", "lte", "gt", "gte"]);

export function validateTelemetryTrigger(raw) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw fail("Invalid telemetry trigger.");
  }
  const metric = String(raw.metric || "").trim();
  const targetId = String(raw.targetId || "").trim().toLowerCase();
  const operator = String(raw.operator || "").trim();
  const threshold = Number(raw.threshold);
  const hasInv =
    raw.invalidationThreshold !== undefined &&
    raw.invalidationThreshold !== null &&
    raw.invalidationThreshold !== "";
  const invalidationThreshold = hasInv ? Number(raw.invalidationThreshold) : undefined;

  if (
    !TELEMETRY_METRICS.includes(metric) ||
    !/^[a-z0-9_-]{1,64}$/.test(targetId) ||
    !TELEMETRY_OPERATORS.includes(operator) ||
    !Number.isFinite(threshold) ||
    Math.abs(threshold) > 1e9 ||
    (hasInv && (!Number.isFinite(invalidationThreshold) || Math.abs(invalidationThreshold) > 1e9))
  ) {
    throw fail(
      "Check each telemetry trigger's metric, targetId, operator and numeric threshold.",
    );
  }
  return {
    metric,
    targetId,
    operator,
    threshold,
    ...(hasInv ? { invalidationThreshold } : {}),
  };
}

export function matchesTelemetryThreshold(value, operator, threshold) {
  if (!Number.isFinite(value) || !Number.isFinite(threshold)) return false;
  if (operator === "lt") return value < threshold;
  if (operator === "lte") return value <= threshold;
  if (operator === "gt") return value > threshold;
  if (operator === "gte") return value >= threshold;
  return false;
}

export function matchesTelemetryInvalidation(value, operator, invalidationThreshold) {
  if (!Number.isFinite(value) || !Number.isFinite(invalidationThreshold)) return false;
  // Invalidation triggers on the opposite boundary of the thesis direction.
  if (operator === "lt" || operator === "lte") return value >= invalidationThreshold;
  if (operator === "gt" || operator === "gte") return value <= invalidationThreshold;
  return false;
}

export function observeGlobeTelemetry(db, globe, row, now = Date.now()) {
  if (!globe?.getTelemetryMetric) return [];
  let branches;
  try {
    branches = JSON.parse(row.branches || "[]");
  } catch {
    return [];
  }
  const telemetryBranches = branches.filter((b) => b?.telemetryTrigger);
  if (!telemetryBranches.length) return [];

  const recorded = [];
  const insertObs = db.prepare(
    "INSERT OR IGNORE INTO scenario_observations(id,set_id,kind,event_key,value,currency,verified,source_title,source_url,occurred_at,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  );

  for (const branch of telemetryBranches) {
    const deadline = row.created_at + branch.horizonDays * 86400000;
    if (now > deadline) continue;
    const reading = globe.getTelemetryMetric(branch.telemetryTrigger);
    if (!reading || !Number.isFinite(reading.value) || !reading.verified) continue;

    const occurredAt = Math.max(row.created_at, Number(reading.asOf) || now);
    insertObs.run(
      id(),
      row.id,
      "telemetry",
      `${branch.eventKey}:reading`,
      reading.value,
      String(reading.unit || "IDX").slice(0, 12),
      1,
      String(reading.sourceTitle || "Reentry Globe Telemetry").slice(0, 300),
      reading.sourceUrl || null,
      occurredAt,
      now,
    );
    recorded.push(reading);

    if (
      matchesTelemetryThreshold(
        reading.value,
        branch.telemetryTrigger.operator,
        branch.telemetryTrigger.threshold,
      )
    ) {
      insertObs.run(
        id(),
        row.id,
        "event",
        branch.eventKey,
        reading.value,
        String(reading.unit || "IDX").slice(0, 12),
        1,
        String(reading.sourceTitle || "Reentry Globe Telemetry").slice(0, 300),
        reading.sourceUrl || null,
        occurredAt,
        now,
      );
    }

    if (
      Number.isFinite(branch.telemetryTrigger.invalidationThreshold) &&
      matchesTelemetryInvalidation(
        reading.value,
        branch.telemetryTrigger.operator,
        branch.telemetryTrigger.invalidationThreshold,
      )
    ) {
      insertObs.run(
        id(),
        row.id,
        "event",
        `${branch.eventKey}-invalidated`,
        reading.value,
        String(reading.unit || "IDX").slice(0, 12),
        1,
        String(reading.sourceTitle || "Reentry Globe Telemetry").slice(0, 300),
        reading.sourceUrl || null,
        occurredAt,
        now,
      );
    }
  }

  db.prepare("UPDATE scenario_sets SET last_check=? WHERE id=?").run(now, row.id);
  return recorded;
}
