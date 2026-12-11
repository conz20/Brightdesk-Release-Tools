'use strict';

const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');

const MAX_RELEASE_MANIFEST_BYTES = 1024 * 1024;
const MAX_SIGNATURE_DOCUMENT_BYTES = 4096;
const MAX_TRUSTED_KEY_BYTES = 8192;
const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

class ReleaseManifestSignatureError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ReleaseManifestSignatureError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new ReleaseManifestSignatureError(code, message);
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function toBoundedBuffer(value, label, maximum, emptyCode) {
  if (!Buffer.isBuffer(value) && !(value instanceof Uint8Array)) {
    fail('RELEASE_MANIFEST_INPUT_INVALID', label + ' must be supplied as bytes.');
  }
  const bytes = Buffer.from(value);
  if (bytes.length === 0 || bytes.length > maximum) {
    fail(emptyCode, label + ' is empty or exceeds its permitted size.');
  }
  return bytes;
}

function parseUtf8Json(bytes, label, errorCode) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    fail(errorCode, label + ' must be valid UTF-8.');
  }
  try {
    return JSON.parse(text);
  } catch {
    fail(errorCode, label + ' must contain valid JSON.');
  }
}

function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
  return Object.freeze(value);
}

/**
 * Verify a detached Ed25519 signature before parsing or trusting a release manifest.
 *
 * The signature document is a small JSON envelope:
 * {
 *   "schemaVersion": 1,
 *   "algorithm": "Ed25519",
 *   "keyId": "brightdesk-release-2026",
 *   "signature": "<base64-encoded 64-byte signature>"
 * }
 *
 * The signature covers the exact manifest bytes. Do not parse and re-serialise the
 * manifest before verification: even harmless whitespace changes must invalidate it.
 * Private signing keys never belong in this runtime library.
 */
function verifySignedManifest({
  manifestBytes,
  signatureBytes,
  trustedKeys,
  maximumManifestBytes = MAX_RELEASE_MANIFEST_BYTES
} = {}) {
  if (!Number.isSafeInteger(maximumManifestBytes)
    || maximumManifestBytes < 1
    || maximumManifestBytes > MAX_RELEASE_MANIFEST_BYTES) {
    fail('RELEASE_MANIFEST_LIMIT_INVALID', 'The manifest size limit is outside the supported safe range.');
  }

  const manifest = toBoundedBuffer(
    manifestBytes,
    'The release manifest',
    maximumManifestBytes,
    'RELEASE_MANIFEST_SIZE_INVALID'
  );
  const signatureDocumentBytes = toBoundedBuffer(
    signatureBytes,
    'The release signature document',
    MAX_SIGNATURE_DOCUMENT_BYTES,
    'RELEASE_SIGNATURE_ENVELOPE_INVALID'
  );
  const envelope = parseUtf8Json(
    signatureDocumentBytes,
    'The release signature document',
    'RELEASE_SIGNATURE_ENVELOPE_INVALID'
  );

  if (!isPlainObject(envelope)
    || Object.keys(envelope).some(key => !['schemaVersion', 'algorithm', 'keyId', 'signature'].includes(key))
    || Object.keys(envelope).length !== 4
    || envelope.schemaVersion !== 1
    || envelope.algorithm !== 'Ed25519'
    || typeof envelope.keyId !== 'string'
    || !KEY_ID_PATTERN.test(envelope.keyId)
    || typeof envelope.signature !== 'string'
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.signature)) {
    fail('RELEASE_SIGNATURE_ENVELOPE_INVALID', 'The release signature document is malformed or uses an unsupported format.');
  }

  const signature = Buffer.from(envelope.signature, 'base64');
  if (signature.length !== 64 || signature.toString('base64') !== envelope.signature) {
    fail('RELEASE_SIGNATURE_ENVELOPE_INVALID', 'The Ed25519 signature must be canonical base64 for exactly 64 bytes.');
  }

  if (!isPlainObject(trustedKeys)
    || !Object.hasOwn(trustedKeys, envelope.keyId)) {
    fail('RELEASE_SIGNING_KEY_UNKNOWN', 'The release manifest was signed by a key that Brightdesk does not trust.');
  }

  const publicKeyPem = trustedKeys[envelope.keyId];
  if (typeof publicKeyPem !== 'string'
    || publicKeyPem.length === 0
    || publicKeyPem.length > MAX_TRUSTED_KEY_BYTES
    || !publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----')
    || !publicKeyPem.trimEnd().endsWith('-----END PUBLIC KEY-----')) {
    fail('RELEASE_SIGNING_KEY_INVALID', 'The trusted release key must be a bounded Ed25519 SubjectPublicKeyInfo PEM.');
  }

  let publicKey;
  try {
    publicKey = crypto.createPublicKey(publicKeyPem);
  } catch {
    fail('RELEASE_SIGNING_KEY_INVALID', 'The trusted release public key could not be read.');
  }
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    fail('RELEASE_SIGNING_KEY_INVALID', 'The trusted release public key must use Ed25519.');
  }

  let signatureValid = false;
  try {
    signatureValid = crypto.verify(null, manifest, publicKey, signature);
  } catch {
    fail('RELEASE_SIGNATURE_INVALID', 'The release manifest signature could not be verified.');
  }
  if (!signatureValid) {
    fail('RELEASE_SIGNATURE_INVALID', 'The release manifest signature does not match the exact manifest bytes.');
  }

  const parsedManifest = parseUtf8Json(
    manifest,
    'The signed release manifest',
    'RELEASE_MANIFEST_INVALID'
  );
  if (!isPlainObject(parsedManifest)) {
    fail('RELEASE_MANIFEST_INVALID', 'The signed release manifest root must be a JSON object.');
  }

  return Object.freeze({
    valid: true,
    keyId: envelope.keyId,
    sha256: crypto.createHash('sha256').update(manifest).digest('hex'),
    manifest: deepFreeze(parsedManifest)
  });
}

module.exports = {
  MAX_RELEASE_MANIFEST_BYTES,
  ReleaseManifestSignatureError,
  verifySignedManifest
};
