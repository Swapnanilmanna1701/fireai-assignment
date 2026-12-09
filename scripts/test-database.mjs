import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = await mkdtemp(join(tmpdir(), "bhara-db-test-"));
const cluster = join(root, "cluster");
const bin = process.env.PG_BIN ?? "";
let started = false;
function run(program, args, input) {
  const result = spawnSync(bin ? join(bin, program) : program, args, {
    encoding: "utf8",
    input,
    env: {
      ...process.env,
      PGHOST: root,
      PGPORT: "55439",
      PGUSER: "postgres",
      PGDATABASE: "postgres",
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${program} failed:\n${result.stderr || result.stdout}`);
  return result.stdout;
}
try {
  run("initdb", [
    "-D",
    cluster,
    "-A",
    "trust",
    "-U",
    "postgres",
    "--locale=C",
    "-E",
    "UTF8",
  ]);
  run("pg_ctl", [
    "-D",
    cluster,
    "-l",
    join(root, "postgres.log"),
    "-o",
    `-k ${root} -p 55439 -c listen_addresses=''`,
    "-w",
    "start",
  ]);
  started = true;
  const bootstrap = await readFile(
    new URL("../supabase/tests/bootstrap.sql", import.meta.url),
    "utf8",
  );
  const migrationsDir = new URL("../supabase/migrations/", import.meta.url);
  const migration = (
    await Promise.all(
      (await readdir(migrationsDir))
        .filter((name) => name.endsWith(".sql"))
        .sort()
        .map((name) => readFile(new URL(name, migrationsDir), "utf8")),
    )
  ).join("\n");
  const assertions = await readFile(
    new URL("../supabase/tests/acceptance.sql", import.meta.url),
    "utf8",
  );
  run(
    "psql",
    ["-X", "-v", "ON_ERROR_STOP=1"],
    bootstrap +
      "\n" +
      migration +
      "\n" +
      assertions +
      "\n" +
      (await readFile(
        new URL("../supabase/tests/authentication.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/tenant-import.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/utility-bills.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/tenant-reminders.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/unit-sheet.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/delete-apartment.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/tenant-sheet-sync.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/move-in-date.sql", import.meta.url),
        "utf8",
      )) + "\n" + (await readFile(
        new URL("../supabase/tests/scheduled-emails.sql", import.meta.url),
        "utf8",
      )),
  );
  run("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-f",
    fileURLToPath(new URL("../supabase/tests/clear-rental-data.sql", import.meta.url))]);
  console.log(
    "Database acceptance checks passed: RLS, constraints, payments, imports, vacancies, snapshots, audit, alert claims, and rental-data reset.",
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  if (started) run("pg_ctl", ["-D", cluster, "-m", "immediate", "-w", "stop"]);
  await rm(root, { recursive: true, force: true });
}
