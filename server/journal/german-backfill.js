import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import catalog from "./german/catalog.json" with { type: "json" };
import {
  requireGermanTranslation,
  validateTranslations,
} from "./translations.js";

// Compare only immutable editorial fields. Observation state can change after publication.
export function editorialDigest({ title, body, branches, sources }) {
  const snapshot = [
    title,
    body,
    branches.map((b) => [
      b.eventKey,
      b.title,
      b.condition,
      b.invalidation,
      b.passage,
      b.low,
      b.high,
      b.currency,
      b.horizonDays,
    ]),
    sources.map((s) => [s.url, s.title]),
  ];
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

// Called inside the schema migration transaction. A private edit must never
// inherit the translation of an older public edition simply because its slug matches.
export function installGermanEditions(db) {
  const draft = db.prepare(`
    SELECT id, title, body, branches, sources FROM articles a
    WHERE slug = ? AND NOT EXISTS (SELECT 1 FROM journal_draft_translations WHERE id = a.id)
  `);
  const edition = db.prepare(`
    SELECT r.id, r.title, r.body, r.branches, r.sources
    FROM article_revisions r JOIN articles a ON a.id = r.article_id
    WHERE a.slug = ? AND r.revision = ?
      AND NOT EXISTS (SELECT 1 FROM journal_edition_translations WHERE id = r.id)
  `);
  const saveDraft = db.prepare(
    "INSERT INTO journal_draft_translations(id, content) VALUES (?, ?)",
  );
  const saveEdition = db.prepare(
    "INSERT INTO journal_edition_translations(id, content) VALUES (?, ?)",
  );
  for (const { slug, revision, sha256, file } of catalog) {
    let translations;
    for (const [row, insert] of [
      [edition.get(slug, revision), saveEdition],
      [draft.get(slug), saveDraft],
    ]) {
      if (!row) continue;
      const branches = JSON.parse(row.branches),
        sources = JSON.parse(row.sources);
      if (editorialDigest({ ...row, branches, sources }) !== sha256) continue;
      if (!translations) {
        const de = JSON.parse(
          readFileSync(new URL("./german/" + file, import.meta.url), "utf8"),
        );
        translations = validateTranslations({ de });
        requireGermanTranslation(translations, branches, sources);
      }
      insert.run(row.id, JSON.stringify(translations));
    }
  }
}
