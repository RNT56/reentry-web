// SQLite persistence helpers for journal_draft_globe and journal_edition_globe.

import { fail } from "../platform/util.js";
import {
  inferJournalGlobe,
  validateJournalGlobe,
} from "../../src/domain/journal-globe.js";

const table = (edition) =>
  edition ? "journal_edition_globe" : "journal_draft_globe";

export function globeTagsFor(db, id, edition = false) {
  try {
    const row = db
      .prepare(`SELECT globe FROM ${table(edition)} WHERE id=?`)
      .get(id);
    if (!row?.globe) return null;
    return validateJournalGlobe(JSON.parse(row.globe));
  } catch {
    return null;
  }
}

export function validateGlobeTags(value) {
  try {
    return validateJournalGlobe(value);
  } catch (error) {
    throw fail(error.message);
  }
}

export function saveGlobeTags(db, id, value, edition = false) {
  const checked = validateGlobeTags(value);
  if (!checked) {
    db.prepare(`DELETE FROM ${table(edition)} WHERE id=?`).run(id);
    return null;
  }
  db.prepare(
    `INSERT INTO ${table(edition)}(id,globe) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET globe=excluded.globe`,
  ).run(id, JSON.stringify(checked));
  return checked;
}

export function resolvedDraftGlobe(article, manual = null, geography = null) {
  if (manual && (manual.nodes?.length || manual.theaters?.length)) return manual;
  return inferJournalGlobe({
    title: article?.title || "",
    body: article?.body || "",
    symbol: article?.symbol || "",
    assets: article?.assets || [],
    geography,
  });
}

export function resolvedEditionGlobe(db, revisionId, article, geography = null) {
  const stored = globeTagsFor(db, revisionId, true);
  if (stored) return stored;
  return inferJournalGlobe({
    title: article?.title || "",
    body: article?.body || "",
    symbol: article?.symbol || "",
    assets: article?.assets || [],
    geography,
  });
}
