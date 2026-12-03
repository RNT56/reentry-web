import { createHash } from "node:crypto";

const reviewedEditions = [
  {
    slug: "applied-optoelectronics-must-build-the-factories-behind-its-ai-orders-43fb905c",
    revision: 2,
    symbol: "AAOI",
    bodySHA256:
      "ced1cd585ca94a25e2abef8d12af4b3c409d533f05c1a43a92bc6268dd071869",
    countries: ["CN", "TW", "US"],
  },
  {
    slug: "huang-is-back-what-does-the-export-control-inquiry-mean-for-nvidia-shareholders-6e3f0cf3",
    revision: 2,
    symbol: "NVDA",
    bodySHA256:
      "f4484375987021b5576147a67065e79626afacbd65c11276175d28fe1479f176",
    countries: ["CN", "US"],
  },
];

// These reviewed editions cover cross-border operations and export policy.
// Match their immutable English manuscript and preserve every existing selection.
export function installReviewedJournalGeography(
  db,
  editions = reviewedEditions,
) {
  const find = db.prepare(`
    SELECT r.id,r.body FROM article_revisions r
    JOIN articles a ON a.id=r.article_id
    WHERE a.slug=? AND r.revision=? AND r.symbol=?
  `);
  const insert = db.prepare(
    "INSERT OR IGNORE INTO journal_edition_geography(id,geography) VALUES(?,?)",
  );
  for (const edition of editions) {
    const row = find.get(edition.slug, edition.revision, edition.symbol);
    if (
      !row ||
      createHash("sha256").update(row.body).digest("hex") !== edition.bodySHA256
    )
      continue;
    insert.run(
      row.id,
      JSON.stringify({
        regions: ["north-america", "asia"],
        countries: edition.countries,
      }),
    );
  }
}
