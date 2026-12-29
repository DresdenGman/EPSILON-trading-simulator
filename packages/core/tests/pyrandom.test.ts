import assert from "node:assert/strict";
import { test } from "node:test";
import { PyRandom, mulberry32, seedFromString } from "../src/pyrandom.ts";

test("PyRandom matches CPython random.Random for integer and string seeds", () => {
  const fromZero = new PyRandom(0);
  assert.deepEqual(
    [fromZero.random(), fromZero.random(), fromZero.random()],
    [0.8444218515250481, 0.7579544029403025, 0.420571580830845],
  );

  const fromString = new PyRandom("epsilon-test");
  assert.deepEqual(
    [fromString.random(), fromString.random(), fromString.random()],
    [0.6617466135707805, 0.5171023985068415, 0.11492933213471834],
  );

  // Negative seeds use absolute value in CPython's MT19937 initialization.
  const neg = new PyRandom(-42);
  const pos = new PyRandom(42);
  assert.equal(neg.random(), pos.random());
});

test("PyRandom uniform, getrandbits, randbelow, and choice enforce bounds", () => {
  const rng = new PyRandom(123);
  const ref = new PyRandom(123);
  assert.equal(rng.uniform(-5, 10), -5 + 15 * ref.random());

  assert.throws(() => rng.getrandbits(0), /1–32 bits/);
  assert.throws(() => rng.getrandbits(33), /1–32 bits/);
  assert.ok(rng.getrandbits(1) === 0 || rng.getrandbits(1) === 1);
  const word = rng.getrandbits(32);
  assert.ok(Number.isInteger(word) && word >= 0 && word <= 0xffffffff);

  assert.throws(() => rng.randbelow(0), /randbelow requires/);
  assert.throws(() => rng.randbelow(-1), /randbelow requires/);
  assert.throws(() => rng.randbelow(1.5), /randbelow requires/);
  assert.throws(() => rng.randbelow(0x1_0000_0000), /randbelow requires/);
  assert.equal(rng.randbelow(1), 0);
  for (let i = 0; i < 20; i += 1) {
    const value = rng.randbelow(10);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 10);
  }

  assert.throws(() => rng.choice([]), /empty sequence/);
  const items = ["a", "b", "c", "d"] as const;
  for (let i = 0; i < 10; i += 1) {
    assert.ok(items.includes(rng.choice(items)));
  }
});

test("PyRandom gauss matches CPython and resets cached spare value on seed()", () => {
  const rng = new PyRandom(42);
  const expected = [9.711819340844142, 9.654192799336961, 9.777368276864674];
  const first = [rng.gauss(10, 2), rng.gauss(10, 2), rng.gauss(10, 2)];
  for (let i = 0; i < expected.length; i += 1) {
    assert.ok(Math.abs(first[i] - expected[i]) < 1e-12, `gauss[${i}] = ${first[i]} != ${expected[i]}`);
  }

  // After an odd number of gauss() calls, gaussNext is populated; seed() must clear it.
  rng.seed(42);
  assert.ok(Math.abs(rng.gauss(10, 2) - expected[0]) < 1e-12);
});

test("mulberry32 and seedFromString are deterministic", () => {
  const a = mulberry32(99);
  const b = mulberry32(99);
  for (let i = 0; i < 10; i += 1) {
    const va = a();
    const vb = b();
    assert.equal(va, vb);
    assert.ok(va >= 0 && va < 1);
  }

  const s1 = seedFromString("EPSILON");
  const s2 = seedFromString("EPSILON");
  assert.equal(s1, s2);
  assert.ok(Number.isInteger(s1) && s1 >= 0 && s1 <= 0xffffffff);
  assert.notEqual(seedFromString("EPSILON"), seedFromString("epsilon"));
});
