// Synchronous SHA-256 / SHA-512 and canonical JSON.
//
// The engine needs synchronous hashing in three places that cannot await:
// CSP-v1 seeding (Python-compatible string seeds use SHA-512), stable ticker
// values (SHA-256), and evidence identity. Implementations follow FIPS 180-4
// and are checked against published test vectors in tests/hash.test.ts.

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const encoder = new TextEncoder();

export function utf8(value: string): Uint8Array {
  return encoder.encode(value);
}

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

export function fromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error("Invalid hex string.");
  const out = new Uint8Array(hex.length / 2);
  for (let index = 0; index < out.length; index += 1) out[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return out;
}

function pad(message: Uint8Array, blockBytes: number, lengthBytes: number): Uint8Array {
  const bitLength = message.length * 8;
  let total = message.length + 1 + lengthBytes;
  total += (blockBytes - (total % blockBytes)) % blockBytes;
  const out = new Uint8Array(total);
  out.set(message);
  out[message.length] = 0x80;
  // Messages here are far below 2^53 bits; write the low 53 bits big-endian.
  let remaining = bitLength;
  for (let index = total - 1; index >= total - 8; index -= 1) {
    out[index] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  return out;
}

export function sha256(message: Uint8Array): Uint8Array {
  const data = pad(message, 64, 8);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < data.length; offset += 64) {
    for (let t = 0; t < 16; t += 1) {
      const i = offset + t * 4;
      w[t] = (data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3];
    }
    for (let t = 16; t < 64; t += 1) {
      const x = w[t - 15];
      const y = w[t - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K256[t] + w[t]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i += 1) {
    out[i * 4] = h[i] >>> 24; out[i * 4 + 1] = (h[i] >>> 16) & 255; out[i * 4 + 2] = (h[i] >>> 8) & 255; out[i * 4 + 3] = h[i] & 255;
  }
  return out;
}

// SHA-512 with 64-bit words held as (hi, lo) uint32 pairs.
const K512 = [
  "428a2f98d728ae22", "7137449123ef65cd", "b5c0fbcfec4d3b2f", "e9b5dba58189dbbc", "3956c25bf348b538", "59f111f1b605d019",
  "923f82a4af194f9b", "ab1c5ed5da6d8118", "d807aa98a3030242", "12835b0145706fbe", "243185be4ee4b28c", "550c7dc3d5ffb4e2",
  "72be5d74f27b896f", "80deb1fe3b1696b1", "9bdc06a725c71235", "c19bf174cf692694", "e49b69c19ef14ad2", "efbe4786384f25e3",
  "0fc19dc68b8cd5b5", "240ca1cc77ac9c65", "2de92c6f592b0275", "4a7484aa6ea6e483", "5cb0a9dcbd41fbd4", "76f988da831153b5",
  "983e5152ee66dfab", "a831c66d2db43210", "b00327c898fb213f", "bf597fc7beef0ee4", "c6e00bf33da88fc2", "d5a79147930aa725",
  "06ca6351e003826f", "142929670a0e6e70", "27b70a8546d22ffc", "2e1b21385c26c926", "4d2c6dfc5ac42aed", "53380d139d95b3df",
  "650a73548baf63de", "766a0abb3c77b2a8", "81c2c92e47edaee6", "92722c851482353b", "a2bfe8a14cf10364", "a81a664bbc423001",
  "c24b8b70d0f89791", "c76c51a30654be30", "d192e819d6ef5218", "d69906245565a910", "f40e35855771202a", "106aa07032bbd1b8",
  "19a4c116b8d2d0c8", "1e376c085141ab53", "2748774cdf8eeb99", "34b0bcb5e19b48a8", "391c0cb3c5c95a63", "4ed8aa4ae3418acb",
  "5b9cca4f7763e373", "682e6ff3d6b2b8a3", "748f82ee5defb2fc", "78a5636f43172f60", "84c87814a1f0ab72", "8cc702081a6439ec",
  "90befffa23631e28", "a4506cebde82bde9", "bef9a3f7b2c67915", "c67178f2e372532b", "ca273eceea26619c", "d186b8c721c0c207",
  "eada7dd6cde0eb1e", "f57d4f7fee6ed178", "06f067aa72176fba", "0a637dc5a2c898a6", "113f9804bef90dae", "1b710b35131c471b",
  "28db77f523047d84", "32caab7b40c72493", "3c9ebe0a15c9bebc", "431d67c49c100d4c", "4cc5d4becb3e42b6", "597f299cfc657e2a",
  "5fcb6fab3ad6faec", "6c44198c4a475817",
];
const K512_HI = new Uint32Array(80);
const K512_LO = new Uint32Array(80);
K512.forEach((hex, index) => { K512_HI[index] = parseInt(hex.slice(0, 8), 16); K512_LO[index] = parseInt(hex.slice(8), 16); });

export function sha512(message: Uint8Array): Uint8Array {
  const data = pad(message, 128, 16);
  const H = ["6a09e667f3bcc908", "bb67ae8584caa73b", "3c6ef372fe94f82b", "a54ff53a5f1d36f1", "510e527fade682d1", "9b05688c2b3e6c1f", "1f83d9abfb41bd6b", "5be0cd19137e2179"];
  const hh = new Uint32Array(8);
  const hl = new Uint32Array(8);
  H.forEach((hex, index) => { hh[index] = parseInt(hex.slice(0, 8), 16); hl[index] = parseInt(hex.slice(8), 16); });
  const wh = new Uint32Array(80);
  const wl = new Uint32Array(80);
  // 64-bit add of (ah, al) + (bh, bl) returning hi; lo returned via closure var.
  let lo = 0;
  const add = (ah: number, al: number, bh: number, bl: number) => {
    const l = (al >>> 0) + (bl >>> 0);
    lo = l >>> 0;
    return (ah + bh + Math.floor(l / 0x100000000)) >>> 0;
  };
  const rotrH = (h: number, l: number, n: number) => (n < 32 ? (h >>> n) | (l << (32 - n)) : (l >>> (n - 32)) | (h << (64 - n))) >>> 0;
  const rotrL = (h: number, l: number, n: number) => (n < 32 ? (l >>> n) | (h << (32 - n)) : (h >>> (n - 32)) | (l << (64 - n))) >>> 0;
  const shrH = (h: number, n: number) => (h >>> n) >>> 0;
  const shrL = (h: number, l: number, n: number) => ((l >>> n) | (h << (32 - n))) >>> 0;

  for (let offset = 0; offset < data.length; offset += 128) {
    for (let t = 0; t < 16; t += 1) {
      const i = offset + t * 8;
      wh[t] = ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
      wl[t] = ((data[i + 4] << 24) | (data[i + 5] << 16) | (data[i + 6] << 8) | data[i + 7]) >>> 0;
    }
    for (let t = 16; t < 80; t += 1) {
      const xh = wh[t - 15], xl = wl[t - 15], yh = wh[t - 2], yl = wl[t - 2];
      const s0h = rotrH(xh, xl, 1) ^ rotrH(xh, xl, 8) ^ shrH(xh, 7);
      const s0l = rotrL(xh, xl, 1) ^ rotrL(xh, xl, 8) ^ shrL(xh, xl, 7);
      const s1h = rotrH(yh, yl, 19) ^ rotrH(yh, yl, 61) ^ shrH(yh, 6);
      const s1l = rotrL(yh, yl, 19) ^ rotrL(yh, yl, 61) ^ shrL(yh, yl, 6);
      let h1 = add(wh[t - 16], wl[t - 16], s0h, s0l); let l1 = lo;
      h1 = add(h1, l1, wh[t - 7], wl[t - 7]); l1 = lo;
      wh[t] = add(h1, l1, s1h, s1l); wl[t] = lo;
    }
    let ah = hh[0], al = hl[0], bh = hh[1], bl = hl[1], ch = hh[2], cl = hl[2], dh = hh[3], dl = hl[3];
    let eh = hh[4], el = hl[4], fh = hh[5], fl = hl[5], gh = hh[6], gl = hl[6], h7h = hh[7], h7l = hl[7];
    for (let t = 0; t < 80; t += 1) {
      const S1h = rotrH(eh, el, 14) ^ rotrH(eh, el, 18) ^ rotrH(eh, el, 41);
      const S1l = rotrL(eh, el, 14) ^ rotrL(eh, el, 18) ^ rotrL(eh, el, 41);
      const chh = ((eh & fh) ^ (~eh & gh)) >>> 0;
      const chl = ((el & fl) ^ (~el & gl)) >>> 0;
      let t1h = add(h7h, h7l, S1h, S1l); let t1l = lo;
      t1h = add(t1h, t1l, chh, chl); t1l = lo;
      t1h = add(t1h, t1l, K512_HI[t], K512_LO[t]); t1l = lo;
      t1h = add(t1h, t1l, wh[t], wl[t]); t1l = lo;
      const S0h = rotrH(ah, al, 28) ^ rotrH(ah, al, 34) ^ rotrH(ah, al, 39);
      const S0l = rotrL(ah, al, 28) ^ rotrL(ah, al, 34) ^ rotrL(ah, al, 39);
      const majh = ((ah & bh) ^ (ah & ch) ^ (bh & ch)) >>> 0;
      const majl = ((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0;
      const t2h = add(S0h, S0l, majh, majl); const t2l = lo;
      h7h = gh; h7l = gl; gh = fh; gl = fl; fh = eh; fl = el;
      eh = add(dh, dl, t1h, t1l); el = lo;
      dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
      ah = add(t1h, t1l, t2h, t2l); al = lo;
    }
    const regs = [[ah, al], [bh, bl], [ch, cl], [dh, dl], [eh, el], [fh, fl], [gh, gl], [h7h, h7l]];
    for (let i = 0; i < 8; i += 1) { hh[i] = add(hh[i], hl[i], regs[i][0], regs[i][1]); hl[i] = lo; }
  }
  const out = new Uint8Array(64);
  for (let i = 0; i < 8; i += 1) {
    const words = [hh[i], hl[i]];
    for (let j = 0; j < 2; j += 1) {
      const word = words[j];
      const base = i * 8 + j * 4;
      out[base] = word >>> 24; out[base + 1] = (word >>> 16) & 255; out[base + 2] = (word >>> 8) & 255; out[base + 3] = word & 255;
    }
  }
  return out;
}

export function sha256Hex(value: string | Uint8Array): string {
  return toHex(sha256(typeof value === "string" ? utf8(value) : value));
}

// Canonical JSON: object keys sorted by UTF-16 code unit order, undefined
// entries dropped, arrays preserved, numbers in ECMAScript shortest form.
// Non-finite numbers are rejected because they cannot round-trip through JSON
// and would make hashes ambiguous. The output is written key by key rather than
// through a rebuilt object, because JavaScript objects always enumerate
// integer-like keys ("9", "10") first, which would break the stated order.
function encode(value: unknown): string | undefined {
  if (value === null) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Canonical JSON cannot encode non-finite numbers.");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return undefined;
  if (typeof value === "bigint") throw new Error("Canonical JSON cannot encode bigint.");
  if (Array.isArray(value)) return `[${value.map((item) => encode(item) ?? "null").join(",")}]`;
  if (typeof (value as { toJSON?: unknown }).toJSON === "function") return encode((value as { toJSON: () => unknown }).toJSON());
  const entries = Object.keys(value as object)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .flatMap((key) => {
      const encoded = encode((value as Record<string, unknown>)[key]);
      return encoded === undefined ? [] : [`${JSON.stringify(key)}:${encoded}`];
    });
  return `{${entries.join(",")}}`;
}

export function stableStringify(value: unknown): string {
  const encoded = encode(value);
  if (encoded === undefined) throw new Error("Canonical JSON cannot encode undefined.");
  return encoded;
}

export function digest(value: unknown): string {
  return sha256Hex(stableStringify(value));
}
