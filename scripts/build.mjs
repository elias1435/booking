import { spawnSync } from "node:child_process";
function run(args) {
  const r = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: process.env,
  });
  if (r.status !== 0) process.exit(r.status || 1);
}
if (process.env.DEPLOY_ENV === "production") {
  if (!process.env.DATABASE_URL)
    throw new Error("Production deployment requires DATABASE_URL");
  run(["--import", "tsx", "lib/setup.ts"]);
}
run(["node_modules/next/dist/bin/next", "build"]);
run(["scripts/postbuild.mjs"]);
