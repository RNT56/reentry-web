// Run only with Reentry stopped, after taking a separate current backup.
import { DatabaseSync } from "node:sqlite";
import { chmod, chown, copyFile, mkdtemp, rename, rm } from "node:fs/promises";
import path from "node:path";

const source = process.argv[2];
const target = process.env.DATABASE_PATH;
if (!source || !target || path.resolve(source) === path.resolve(target))
  throw Error("Provide a separate SQLite backup and DATABASE_PATH.");

const dir = await mkdtemp(path.join(path.dirname(target), ".restore-"));
try {
  const staged = path.join(dir, "restored.sqlite");
  await copyFile(source, staged);
  await chmod(staged, 0o600);
  const db = new DatabaseSync(staged, { readOnly: true });
  try {
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
      throw Error("Backup failed SQLite integrity check.");
    for (const table of ["users", "portfolios", "passkeys"])
      db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get();
  } finally {
    db.close();
  }
  if (process.getuid() === 0) await chown(staged, 1000, 1000);
  for (const suffix of ["-wal", "-shm", "-journal"])
    await rm(target + suffix, { force: true });
  await rename(staged, target);
} finally {
  await rm(dir, { recursive: true, force: true });
}
