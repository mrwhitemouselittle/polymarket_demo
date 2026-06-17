import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "prisma", "migrations");
const args = new Set(process.argv.slice(2));
const databaseUrl = process.env.DATABASE_URL ?? "file:./prisma/dev.db";

function resolveSqlitePath(url) {
  if (!url.startsWith("file:")) {
    throw new Error("Only file: SQLite DATABASE_URL values are supported");
  }

  const rawPath = url.slice("file:".length);
  return path.resolve(root, rawPath);
}

function assertInsideProject(filePath) {
  const relative = path.relative(root, filePath);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to modify database outside project: ${filePath}`);
  }
}

function runSeed() {
  const result = spawnSync(process.execPath, ["prisma/seed.mjs"], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const dbPath = resolveSqlitePath(databaseUrl);
assertInsideProject(dbPath);
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

if (args.has("--reset") && fs.existsSync(dbPath)) {
  fs.unlinkSync(dbPath);
}

const db = new Database(dbPath);
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS "_demo_migrations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "appliedAt" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const applied = new Set(
  db
    .prepare('SELECT "id" FROM "_demo_migrations"')
    .all()
    .map((row) => row.id),
);

const migrations = fs
  .readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

for (const migration of migrations) {
  if (applied.has(migration)) {
    continue;
  }

  const sqlPath = path.join(migrationsDir, migration, "migration.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  db.transaction(() => {
    db.exec(sql);
    db.prepare('INSERT INTO "_demo_migrations" ("id") VALUES (?)').run(
      migration,
    );
  })();

  console.log(`Applied migration ${migration}`);
}

db.close();

if (args.has("--seed")) {
  runSeed();
}
