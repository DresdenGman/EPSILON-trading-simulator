import assert from "node:assert/strict";
import test from "node:test";
import { checkRateLimit } from "../lib/rate-limit.ts";

const url = "https://epsilon.test/api";
const headers = { "cf-connecting-ip": "192.0.2.1" };

void test("requests without cf-connecting-ip share a limit separate from an explicit IP", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const bucket = "missing-ip";

  assert.equal(checkRateLimit(new Request(url), bucket, 1).limited, false);
  assert.equal(checkRateLimit(new Request(url), bucket, 1).limited, true);
  assert.equal(checkRateLimit(new Request(url, { headers }), bucket, 1).limited, false);
  assert.equal(checkRateLimit(new Request(url, { headers }), bucket, 1).limited, true);
});

void test("the first request over the limit is blocked and retryAfter rounds up to whole seconds", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const request = new Request(url);
  const check = () => checkRateLimit(request, "retry-after", 2, 5_000);

  assert.equal(check().limited, false);
  assert.equal(check().limited, false);
  assert.deepEqual(check(), { limited: true, retryAfter: 5 });

  t.mock.timers.tick(2_999);
  assert.deepEqual(check(), { limited: true, retryAfter: 3 });
  t.mock.timers.tick(1);
  assert.deepEqual(check(), { limited: true, retryAfter: 2 });
});

void test("the counter resets exactly when the window expires", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const request = new Request(url);
  const check = () => checkRateLimit(request, "window-reset", 1, 1_000);

  assert.equal(check().limited, false);
  assert.equal(check().limited, true);
  t.mock.timers.tick(999);
  assert.deepEqual(check(), { limited: true, retryAfter: 1 });
  t.mock.timers.tick(1);
  assert.deepEqual(check(), { limited: false, retryAfter: 0 });
  assert.equal(check().limited, true);
});

void test("the same IP has independent counters in different buckets", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const request = new Request(url, { headers });

  assert.equal(checkRateLimit(request, "isolation-first", 1).limited, false);
  assert.equal(checkRateLimit(request, "isolation-first", 1).limited, true);
  assert.equal(checkRateLimit(request, "isolation-second", 1).limited, false);
  assert.equal(checkRateLimit(request, "isolation-first", 1).limited, true);
});
