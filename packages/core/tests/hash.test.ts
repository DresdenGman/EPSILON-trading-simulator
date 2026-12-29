import assert from "node:assert/strict";
import { test } from "node:test";
import { fromHex, sha256, sha256Hex, sha512, toHex, utf8 } from "../src/hash.ts";

// Published FIPS 180-4 / NIST CAVP test vectors.
const SHA256_VECTORS: ReadonlyArray<[string, string]> = [
  ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
  [
    "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  ],
];

const SHA512_VECTORS: ReadonlyArray<[string, string]> = [
  [
    "",
    "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce" +
      "47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e",
  ],
  [
    "abc",
    "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a" +
      "2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
  ],
  [
    "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmno" +
      "ijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu",
    "8e959b75dae313da8cf4f72814fc143f8f7779c6eb9f7fa17299aeadb6889018" +
      "501d289e4900f7e4331b99dec4b5433ac7d329eeb6dd26545e96e55b874be909",
  ],
];

test("sha256 matches FIPS 180-4 test vectors", () => {
  for (const [input, expected] of SHA256_VECTORS) {
    assert.equal(toHex(sha256(utf8(input))), expected, `sha256 failed for length ${input.length}`);
    assert.equal(sha256Hex(input), expected, `sha256Hex(string) failed for length ${input.length}`);
    assert.equal(sha256Hex(utf8(input)), expected, `sha256Hex(bytes) failed for length ${input.length}`);
  }
});

test("sha512 matches FIPS 180-4 test vectors", () => {
  for (const [input, expected] of SHA512_VECTORS) {
    assert.equal(toHex(sha512(utf8(input))), expected, `sha512 failed for length ${input.length}`);
  }
});

test("toHex and fromHex round-trip bytes and reject invalid input", () => {
  const bytes = new Uint8Array([0x00, 0x0f, 0x10, 0x7f, 0x80, 0xab, 0xff]);
  const hex = toHex(bytes);
  assert.equal(hex, "000f107f80abff");
  assert.deepEqual(fromHex(hex), bytes);
  assert.deepEqual(fromHex(hex.toUpperCase()), bytes);
  assert.deepEqual(fromHex(""), new Uint8Array());
  assert.equal(toHex(new Uint8Array()), "");
  assert.throws(() => fromHex("abc"), /Invalid hex string/);
  assert.throws(() => fromHex("zz"), /Invalid hex string/);
});
