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
  try {
    databaseOptions();
  } catch (error) {
    console.error(databaseErrorMessage(error));
    process.exit(1);
  }
  run(["--import", "tsx", "lib/setup.ts"]);
}
run(["node_modules/next/dist/bin/next", "build"]);
run(["scripts/postbuild.mjs"]);
