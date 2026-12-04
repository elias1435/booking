import { cp, mkdir } from "node:fs/promises";

await mkdir(".next/standalone/.next", { recursive: true });

await cp(".next/static", ".next/standalone/.next/static", {
  recursive: true,
});

// Create public if it is missing from the Git checkout.
await mkdir("public", { recursive: true });

await cp("public", ".next/standalone/public", {
  recursive: true,
});
