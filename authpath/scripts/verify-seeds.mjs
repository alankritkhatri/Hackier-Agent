// Validate every hand-checked guide in /guides against the schema, then re-check its links
// (following redirects, flagging stale sources) and write the results back.
// Usage: npm run verify-seeds            (all guides)
//        npm run verify-seeds -- notion  (one guide)
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "../api/_lib/schema.js";
import { finalize } from "../api/_lib/finalize.js";

const DIR = fileURLToPath(new URL("../guides/", import.meta.url));
const only = process.argv[2];
const files = (await readdir(DIR)).filter((f) => f.endsWith(".json") && f !== "index.json" && (!only || f === `${only}.json`));

let failed = false;
for (const f of files) {
  const guide = JSON.parse(await readFile(join(DIR, f), "utf8"));
  const meta = guide.meta;
  delete guide.checks;
  delete guide.meta;
  const problems = validate(guide);
  if (problems.length) {
    failed = true;
    console.error(`✗ ${f}: ${problems.length} schema problem(s)\n  ${problems.join("\n  ")}`);
    continue;
  }
  // Seeds keep the date a person last checked them; links are re-checked every run.
  const verified = guide.last_verified;
  await finalize(guide);
  guide.last_verified = verified;
  guide.meta = meta;
  await writeFile(join(DIR, f), JSON.stringify(guide, null, 2) + "\n");
  const c = guide.checks;
  console.log(`${c.broken.length ? "!" : "✓"} ${f}: ${c.links_checked} links, ${c.broken.length} broken, ${c.moved.length} moved, ${c.stale.length} stale, ${c.downgraded_claims} claim(s) downgraded`);
  for (const u of c.broken) console.log(`    broken: ${u}`);
  for (const m of c.moved) console.log(`    moved:  ${m.from} → ${m.to}`);
}
process.exit(failed ? 1 : 0);
