import { rename, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
const source = new URL("../src/app/api", import.meta.url),
  temporary = new URL("../src/api-mobile-build", import.meta.url);
try {
  await access(temporary);
  throw new Error(
    "An interrupted mobile build left src/api-mobile-build. Move it back to src/app/api first.",
  );
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
await rename(source, temporary);
try {
  const result = spawnSync(
    process.execPath,
    ["node_modules/next/dist/bin/next", "build", "--webpack"],
    { stdio: "inherit", env: { ...process.env, BUILD_TARGET: "mobile" } },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rename(temporary, source);
}
