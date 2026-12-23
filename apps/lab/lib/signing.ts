"use client";

// A browser-held Ed25519 signing key. The private key never leaves the
// browser; it is stored as a JWK in localStorage so the same identity can sign
// later artifacts. Clearing site data deletes it.
import { exportPublicKey, publicKeyFingerprint, signEvidence, type EvidenceV3 } from "./core.ts";

const KEY = "epsilon_signing_key_v1";

export async function loadOrCreateKey(): Promise<{ keys: CryptoKeyPair; publicKey: string; fingerprint: string }> {
  const stored = window.localStorage.getItem(KEY);
  if (stored) {
    try {
      const { privateJwk, publicJwk } = JSON.parse(stored) as { privateJwk: JsonWebKey; publicJwk: JsonWebKey };
      const privateKey = await crypto.subtle.importKey("jwk", privateJwk, { name: "Ed25519" }, true, ["sign"]);
      const publicKeyObject = await crypto.subtle.importKey("jwk", publicJwk, { name: "Ed25519" }, true, ["verify"]);
      const publicKey = await exportPublicKey(publicKeyObject);
      return { keys: { privateKey, publicKey: publicKeyObject }, publicKey, fingerprint: publicKeyFingerprint(publicKey) };
    } catch {
      window.localStorage.removeItem(KEY);
    }
  }
  const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const privateJwk = await crypto.subtle.exportKey("jwk", keys.privateKey);
  const publicJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  window.localStorage.setItem(KEY, JSON.stringify({ privateJwk, publicJwk }));
  const publicKey = await exportPublicKey(keys.publicKey);
  return { keys, publicKey, fingerprint: publicKeyFingerprint(publicKey) };
}

export async function signInBrowser(artifact: EvidenceV3, signer?: string): Promise<EvidenceV3> {
  const { keys } = await loadOrCreateKey();
  return signEvidence(artifact, keys, signer);
}
