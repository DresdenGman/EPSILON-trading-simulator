import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PROTOCOL_LABELS } from "../lib/impact-labels.ts";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [readFileSync(path, "utf8")] : [];
  });
}

void test("every protocol event shown on /impact is recorded somewhere in the lab", () => {
  const code = [...sources("app"), ...sources("components")].join("\n");
  const recorded = new Set([...code.matchAll(/recordImpactEvent\(\s*"([a-z_]+)"/g)].map((match) => match[1]));
  const neverRecorded = Object.keys(PROTOCOL_LABELS).filter((event) => !recorded.has(event));
  assert.deepEqual(neverRecorded, []);
});
