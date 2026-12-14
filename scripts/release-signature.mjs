import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import verifier from "../vendor/brightdesk-common-libs/release-manifest-signature.cjs";

const { MAX_RELEASE_MANIFEST_BYTES, verifySignedManifest } = verifier;
const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function createReleaseSignatureDocument({ manifestBytes, privateKeyPem, keyId } = {}) {
  if (!Buffer.isBuffer(manifestBytes) && !(manifestBytes instanceof Uint8Array)) {
    throw new TypeError("The release manifest must be provided as bytes.");
  }
  const bytes = Buffer.from(manifestBytes);
  if (bytes.length === 0 || bytes.length > MAX_RELEASE_MANIFEST_BYTES) {
    throw new RangeError("The release manifest is empty or exceeds the 1 MiB signing limit.");
  }
  if (typeof keyId !== "string" || !KEY_ID_PATTERN.test(keyId)) {
    throw new TypeError("A safe Brightdesk release signing key ID is required.");
  }
  if (typeof privateKeyPem !== "string" || privateKeyPem.length === 0 || privateKeyPem.length > 16_384) {
    throw new TypeError("A bounded Ed25519 private key PEM must be supplied through the protected signing environment.");
  }

  let privateKey;
  try {
    privateKey = createPrivateKey(privateKeyPem);
  } catch {
    throw new TypeError("The Brightdesk release signing private key could not be read.");
  }
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new TypeError("Brightdesk release manifests must be signed with an Ed25519 private key.");
  }

  const signature = sign(null, bytes, privateKey);
  const envelope = Buffer.from(JSON.stringify({
    schemaVersion: 1,
    algorithm: "Ed25519",
    keyId,
    signature: signature.toString("base64")
  }, null, 2) + "\n", "utf8");

  // Verify before returning any signature output; a broken or mismatched key fails closed.
  const publicKeyPem = createPublicKey(privateKey).export({ type: "spki", format: "pem" });
  verifySignedManifest({
    manifestBytes: bytes,
    signatureBytes: envelope,
    trustedKeys: { [keyId]: publicKeyPem }
  });
  return envelope;
}
