import { spawnSync } from "node:child_process";
import {
  databaseOptions,
  databaseErrorMessage,
} from "../lib/database-config.mjs";
function run(args) {
  const r = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: process.env,
  });
  if (r.status !== 0) process.exit(r.status || 1);
}
if (process.env.DEPLOY_ENV === "production") {
  let dbReady = true;
  try {
    databaseOptions();
  } catch (error) {
    dbReady = false;
    console.warn(
      `[build] Skipping database setup: ${databaseErrorMessage(error)}\n` +
        "[build] Set DB_* or DATABASE_URL in Hostinger's environment variables and run `npm run db:setup` once.",
    );
  }
  if (dbReady) run(["--import", "tsx", "lib/setup.ts"]);
}
run(["node_modules/next/dist/bin/next", "build"]);
run(["scripts/postbuild.mjs"]);
