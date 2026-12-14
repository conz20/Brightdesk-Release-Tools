import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createReleaseSignatureDocument } from "../scripts/release-signature.mjs";
import { verifySignedManifest } from "../vendor/brightdesk-common-libs/release-manifest-signature.cjs";

const verifierPath = fileURLToPath(new URL("../vendor/brightdesk-common-libs/release-manifest-signature.cjs", import.meta.url));

function makeKeys() {
  const pair = generateKeyPairSync("ed25519");
  return {
    privateKeyPem: pair.privateKey.export({ type: "pkcs8", format: "pem" }),
    publicKeyPem: pair.publicKey.export({ type: "spki", format: "pem" })
  };
}

test("signs the exact manifest bytes with Ed25519 and verifies the detached envelope", () => {
  const keys = makeKeys();
  const manifestBytes = Buffer.from('{"schemaVersion":1,"releaseVersion":"0.1.0"}\n', "utf8");
  const signatureBytes = createReleaseSignatureDocument({
    manifestBytes,
    privateKeyPem: keys.privateKeyPem,
    keyId: "brightdesk-release-2026"
  });
  const verified = verifySignedManifest({
    manifestBytes,
    signatureBytes,
    trustedKeys: { "brightdesk-release-2026": keys.publicKeyPem }
  });

  assert.equal(verified.valid, true);
  assert.equal(verified.keyId, "brightdesk-release-2026");
  assert.equal(verified.sha256, createHash("sha256").update(manifestBytes).digest("hex"));
  assert.equal(verified.manifest.releaseVersion, "0.1.0");
});

test("signature becomes invalid when any manifest byte changes", () => {
  const keys = makeKeys();
  const manifestBytes = Buffer.from('{"schemaVersion":1,"releaseVersion":"0.1.0"}', "utf8");
  const signatureBytes = createReleaseSignatureDocument({
    manifestBytes,
    privateKeyPem: keys.privateKeyPem,
    keyId: "brightdesk-release-2026"
  });

  assert.throws(() => verifySignedManifest({
    manifestBytes: Buffer.from(manifestBytes.toString("utf8") + "\n"),
    signatureBytes,
    trustedKeys: { "brightdesk-release-2026": keys.publicKeyPem }
  }), error => error.code === "RELEASE_SIGNATURE_INVALID");
});

test("refuses non-Ed25519 private keys and unsafe signing key IDs", () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const manifestBytes = Buffer.from('{"schemaVersion":1}', "utf8");

  assert.throws(() => createReleaseSignatureDocument({
    manifestBytes,
    privateKeyPem: rsa.privateKey.export({ type: "pkcs8", format: "pem" }),
    keyId: "brightdesk-release-2026"
  }), /Ed25519/);
  assert.throws(() => createReleaseSignatureDocument({
    manifestBytes,
    privateKeyPem: makeKeys().privateKeyPem,
    keyId: "../untrusted"
  }), /key ID/);
});

test("rejects empty and oversized manifest bytes before signing", () => {
  const privateKeyPem = makeKeys().privateKeyPem;
  assert.throws(() => createReleaseSignatureDocument({
    manifestBytes: Buffer.alloc(0),
    privateKeyPem,
    keyId: "brightdesk-release-2026"
  }), /empty or exceeds/);
  assert.throws(() => createReleaseSignatureDocument({
    manifestBytes: Buffer.alloc(1_048_577),
    privateKeyPem,
    keyId: "brightdesk-release-2026"
  }), /empty or exceeds/);
});

test("the vendored verifier matches the recorded upstream Git blob SHA", async () => {
  const provenance = JSON.parse(await readFile(new URL("../vendor/brightdesk-common-libs/UPSTREAM.json", import.meta.url), "utf8"));
  const source = await readFile(verifierPath);
  const digest = createHash("sha1").update(Buffer.from("blob " + source.length + "\0")).update(source).digest("hex");

  assert.equal(provenance.repository, "conz20/Brightdesk-Common-Libs");
  assert.equal(provenance.sourcePath, "src/release-manifest-signature.cjs");
  assert.equal(provenance.apiVersion, 1);
  assert.equal(provenance.gitBlobSha, digest);
});
