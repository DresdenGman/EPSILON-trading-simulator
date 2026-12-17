import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertAccessible, preregistrationHash, redactSealed, VaultSealedError, vaultStatus, type Preregistration, type VaultState } from "../src/index.ts";

const root = new URL("../../../", import.meta.url);
const prereg = JSON.parse(readFileSync(new URL("hvp/preregistration.json", root), "utf8")) as Preregistration;
const vault = JSON.parse(readFileSync(new URL("hvp/vault.json", root), "utf8")) as VaultState;

test("HVP-1 preregistration matches its sealed hash and stays sealed", () => {
  assert.equal(preregistrationHash(prereg), vault.preregistrationHash, "hvp/preregistration.json changed after sealing: that is a new protocol version");
  assert.equal(vault.sealedFrom, prereg.windows.primary[0]);
  assert.equal(vault.sealedUntil, prereg.windows.replication[1]);
  assert.equal(vault.opened, null);
  assert.notEqual(vaultStatus(vault, new Date("2027-03-01T00:00:00Z")).state, "openable");
  const config = { strategy: "legacy-service-momentum", universe: ["AAPL"], start: "2026-12-01", end: "2027-01-04", fee: 0, slippage: 0 };
  assert.throws(() => assertAccessible(config, vault), VaultSealedError);
  assert.doesNotThrow(() => assertAccessible({ ...config, end: "2027-01-01" }, vault));
  const bar = (date: string, close: number) => ({ date, open: close, high: close, low: close, close, volume: 0 });
  const redacted = redactSealed({ AAPL: [bar("2026-12-31", 1), bar("2027-01-04", 2)] }, vault);
  assert.deepEqual(redacted.AAPL.map((bar) => bar.date), ["2026-12-31"]);
});
