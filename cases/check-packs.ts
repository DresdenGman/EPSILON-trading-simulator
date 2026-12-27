// Verify every committed data pack in cases/packs/ (or a given directory)
// opens cleanly and matches its manifest SHA-256 hash:
//   node cases/check-packs.ts [dir]

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDataPack, type DataPack } from "../packages/core/src/index.ts";

const DEFAULT_PACKS_DIR = fileURLToPath(new URL("./packs", import.meta.url));
const targetDir = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_PACKS_DIR;

if (!existsSync(targetDir)) {
  console.log(`No data packs directory found at ${targetDir}; nothing to verify.`);
  process.exit(0);
}

const files = readdirSync(targetDir)
  .filter((name) => name.endsWith(".json"))
  .sort();

if (files.length === 0) {
  console.log(`No data pack (*.json) files found in ${targetDir}; nothing to verify.`);
  process.exit(0);
}

let failures = 0;
for (const file of files) {
  const fullPath = join(targetDir, file);
  try {
    const raw = JSON.parse(readFileSync(fullPath, "utf8")) as DataPack;
    openDataPack(raw);
    console.log(`PASS ${file}`);
  } catch (error) {
    failures += 1;
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`FAIL ${file}: ${reason}`);
  }
}

if (failures > 0) {
  console.error(`${failures} of ${files.length} data pack(s) failed verification.`);
  process.exit(1);
}

console.log(`Verified ${files.length} data pack(s) in ${targetDir}.`);
