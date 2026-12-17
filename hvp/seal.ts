// Seal (or check) the HVP-1 vault:  node hvp/seal.ts
// Writes hvp/vault.json from hvp/preregistration.json. The anchor is the public
// git commit that first contains this vault file; it is recorded in a follow-up
// commit (node hvp/seal.ts --anchor <commit> <ISO time>) and is meaningful only
// once that commit is publicly visible. Execution is not part of this script.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { anchorVault, preregistrationHash, sealVault, vaultStatus, type Preregistration, type VaultState } from "../packages/core/src/index.ts";

const prereg = JSON.parse(readFileSync(new URL("./preregistration.json", import.meta.url), "utf8")) as Preregistration;
const vaultPath = new URL("./vault.json", import.meta.url);
const existing = existsSync(vaultPath) ? JSON.parse(readFileSync(vaultPath, "utf8")) as VaultState : null;
const [flag, reference, at] = process.argv.slice(2);

let vault: VaultState;
if (existing) {
  if (existing.preregistrationHash !== preregistrationHash(prereg)) {
    console.error(`preregistration.json no longer matches the sealed hash ${existing.preregistrationHash}. Changing it requires a new protocol version.`);
    process.exit(1);
  }
  vault = existing;
} else {
  vault = sealVault(prereg);
}
if (flag === "--anchor") {
  if (vault.anchor) { console.error("Already anchored; an anchor is never replaced."); process.exit(1); }
  if (!/^[0-9a-f]{40}$/.test(reference ?? "") || !at) { console.error("Usage: node hvp/seal.ts --anchor <40-char commit> <ISO time>"); process.exit(1); }
  vault = anchorVault(vault, { at, method: "git commit containing hvp/vault.json, pushed to the public repository", reference });
}
writeFileSync(vaultPath, JSON.stringify(vault, null, 1) + "\n");
const status = vaultStatus(vault);
console.log(`HVP-1 ${vault.preregistrationHash}\nsealed ${vault.sealedFrom} .. ${vault.sealedUntil}\nstatus ${status.state}: ${status.reason}`);
