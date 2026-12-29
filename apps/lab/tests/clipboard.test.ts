import assert from "node:assert/strict";
import test from "node:test";
import { copyText } from "../lib/clipboard.ts";

void test("a successful copy writes the text and reports true", async () => {
  const written: string[] = [];
  assert.equal(await copyText("link", { writeText: async (text) => { written.push(text); } }), true);
  assert.deepEqual(written, ["link"]);
});

void test("a rejecting clipboard reports false instead of an unhandled rejection", async () => {
  assert.equal(await copyText("link", { writeText: () => Promise.reject(new DOMException("Denied", "NotAllowedError")) }), false);
});

void test("a missing clipboard reports false", async () => {
  assert.equal(await copyText("link", undefined), false);
});
