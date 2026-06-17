import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: "file:./prisma/test.db",
};

function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(["node_modules/prisma/build/index.js", "generate"]);
run(["scripts/setup-db.mjs", "--reset", "--seed"]);
run(["node_modules/vitest/vitest.mjs", "run"]);
