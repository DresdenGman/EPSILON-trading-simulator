import { sha512, utf8 } from "./hash.ts";

// A port of CPython's `random.Random` (MT19937) for the subset EPSILON uses:
// string seeding (version 2), random(), uniform(), choice() and gauss().
// CSP-v1 was defined in Python with `random.Random(f"CSP-v1:{code}:{date}:gap")`;
// reproducing that stream exactly lets the TypeScript and Python engines
// generate the same synthetic market (verified by spec/vectors/csp-v1.json).

const N = 624;
const M = 397;

function mul32(a: number, b: number): number {
  return Math.imul(a, b) >>> 0;
}

export class PyRandom {
  private mt = new Uint32Array(N);
  private index = N + 1;
  private gaussNext: number | null = null;

  constructor(seed: string | number | bigint) {
    this.seed(seed);
  }

  seed(seed: string | number | bigint): void {
    const key: number[] = [];
    if (typeof seed === "string") {
      // int.from_bytes(seed + sha512(seed), "big") split into 32-bit words,
      // least significant first, without leading (most significant) zero words.
      const bytes = utf8(seed);
      const combined = new Uint8Array(bytes.length + 64);
      combined.set(bytes);
      combined.set(sha512(bytes), bytes.length);
      for (let end = combined.length; end > 0; end -= 4) {
        let word = 0;
        for (let index = Math.max(0, end - 4); index < end; index += 1) word = (word * 256 + combined[index]) >>> 0;
        key.push(word);
      }
      while (key.length > 1 && key[key.length - 1] === 0) key.pop();
    } else {
      let value = BigInt(seed);
      if (value < 0n) value = -value;
      if (value === 0n) key.push(0);
      while (value > 0n) {
        key.push(Number(value & 0xffffffffn));
        value >>= 32n;
      }
    }
    this.initByArray(key);
    this.gaussNext = null;
  }

  private initGenrand(s: number): void {
    this.mt[0] = s >>> 0;
    for (let i = 1; i < N; i += 1) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = (mul32(1812433253, prev) + i) >>> 0;
    }
    this.index = N;
  }

  private initByArray(key: number[]): void {
    this.initGenrand(19650218);
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k > 0; k -= 1) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = ((this.mt[i] ^ mul32(prev, 1664525)) + key[j] + j) >>> 0;
      i += 1; j += 1;
      if (i >= N) { this.mt[0] = this.mt[N - 1]; i = 1; }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k -= 1) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = ((this.mt[i] ^ mul32(prev, 1566083941)) - i) >>> 0;
      i += 1;
      if (i >= N) { this.mt[0] = this.mt[N - 1]; i = 1; }
    }
    this.mt[0] = 0x80000000;
  }

  private nextUint32(): number {
    if (this.index >= N) {
      for (let kk = 0; kk < N; kk += 1) {
        const y = (this.mt[kk] & 0x80000000) | (this.mt[(kk + 1) % N] & 0x7fffffff);
        this.mt[kk] = (this.mt[(kk + M) % N] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0)) >>> 0;
      }
      this.index = 0;
    }
    let y = this.mt[this.index];
    this.index += 1;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** Uniform float in [0, 1) with 53 bits of precision, as CPython. */
  random(): number {
    const a = this.nextUint32() >>> 5;
    const b = this.nextUint32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  uniform(a: number, b: number): number {
    return a + (b - a) * this.random();
  }

  getrandbits(k: number): number {
    if (k < 1 || k > 32) throw new Error("getrandbits supports 1–32 bits here.");
    return this.nextUint32() >>> (32 - k);
  }

  randbelow(n: number): number {
    if (!Number.isInteger(n) || n < 1 || n > 0xffffffff) throw new Error("randbelow requires 1 ≤ n < 2^32.");
    const k = Math.floor(Math.log2(n)) + 1;
    let r = this.getrandbits(k);
    while (r >= n) r = this.getrandbits(k);
    return r;
  }

  choice<T>(items: readonly T[]): T {
    if (!items.length) throw new Error("Cannot choose from an empty sequence.");
    return items[this.randbelow(items.length)];
  }

  gauss(mu = 0, sigma = 1): number {
    let z = this.gaussNext;
    this.gaussNext = null;
    if (z === null) {
      const x2pi = this.random() * 2 * Math.PI;
      const g2rad = Math.sqrt(-2 * Math.log(1 - this.random()));
      z = Math.cos(x2pi) * g2rad;
      this.gaussNext = Math.sin(x2pi) * g2rad;
    }
    return mu + z * sigma;
  }
}

/** Small, fast deterministic PRNG for resampling (not Python-compatible). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromString(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return result >>> 0;
}
