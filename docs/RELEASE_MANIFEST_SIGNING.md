# Brightdesk signed release manifests

## Purpose

The existing release builder and artifact auditor continue to own the Release Manifest v1 structure and the 66-artifact integrity checks. This addition signs the exact completed manifest bytes with Ed25519 so the customer application can authenticate the package catalogue before using it.

The signing implementation is separate from the read-only artifact auditor. It does not build, upload, tag or publish installers.

## Detached signature format

The sidecar file is named `brightdesk-release-manifest.json.sig` and follows `schemas/release-manifest-signature.schema.json`:

~~~json
{
  "schemaVersion": 1,
  "algorithm": "Ed25519",
  "keyId": "brightdesk-release-2026",
  "signature": "BASE64_OF_64_SIGNATURE_BYTES"
}
~~~

The signature covers the exact bytes of `brightdesk-release-manifest.json`. Do not parse and re-serialise the manifest before verification. Any byte change invalidates the signature.

## Signing from a protected release workflow

The workflow must provide these environment values only to the final signing step:

- `BRIGHTDESK_RELEASE_SIGNING_PRIVATE_KEY`: protected GitHub Actions secret containing the Ed25519 private key PEM.
- `BRIGHTDESK_RELEASE_SIGNING_KEY_ID`: non-secret identifier for the public key pinned in the customer application.

Run:

~~~sh
npm run manifest:sign -- release/output/brightdesk-release-manifest.json release/output/brightdesk-release-manifest.json.sig
~~~

The signing command:
- reads a bounded regular manifest file without following symlinks;
- accepts only an Ed25519 private key;
- signs the exact bytes and constructs the versioned signature envelope;
- derives the corresponding public key in memory and verifies the new signature before writing;
- creates the sidecar exclusively and refuses to overwrite an existing signature;
- does not print the private key, public key, signature or manifest contents.

Tests generate temporary Ed25519 keys in memory. A pull-request run does not read production signing secrets.

## Integration with Suite

The Suite release workflow must call the signing command only after all 66 artifacts and the unsigned manifest have passed the existing source, version, size, SHA-256 and public-download checks. It must upload the manifest and detached signature together. The customer Suite must verify the sidecar with its bundled public-key allow-list before parsing package entries.

The private key is never committed to any repository or added to a customer installer. The matching public key is not secret, but it must be reviewed and pinned in the Suite before release publication.

## Key rotation and freshness

The envelope's `keyId` selects a public key from the customer's bundled allow-list. To rotate keys, ship an application update trusting both old and new keys, move the release workflow to the new key, then remove the old key in a later application release.

A valid signature authenticates the document; it does not prove that it is the newest document. The Suite must compare the signed release version with the installed version and persist the highest accepted stable release version. Reject lower versions except through a separately reviewed, explicit downgrade path. Do not rely only on local wall-clock timestamps to prevent replay.

## Production readiness

No production private key is included by this PR, and no GitHub secret is created or modified. The signing and verification logic can be tested without one. A customer release remains blocked until the owner securely provisions the protected secret and the corresponding public key is added to the Suite's trusted key set.


## Minimum operating-system metadata

Every artifact in Release Manifest v1 carries a required `minimumOsVersion` string. The generator accepts only an explicit numeric dotted version with one to four components. All artifacts for a given platform must use the same value across all eleven release targets. Missing, empty, malformed or inconsistent values fail both generation and the read-only audit.

The Suite owner supplies the values separately for Windows, macOS and Linux kernel in the protected manual release dispatch. Linux's value is the minimum kernel version reported by the supported Electron host-version API; it is not a distribution marketing label. Release Tools does not invent or default these values.

The minimum OS value is included in the exact manifest bytes covered by the Ed25519 signature. A consumer must verify the signature before comparing it with its actual host OS version, and must fail closed if that comparison is unavailable or the host is below the declared minimum.
