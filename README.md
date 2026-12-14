# Brightdesk Release Tools

> **Portfolio contract:** This repository follows the [Brightdesk Portfolio Charter](https://github.com/conz20/Brightdesk-suite/blob/main/docs/architecture/BRIGHTDESK_PORTFOLIO_CHARTER.md) alongside its repository-specific requirements.


For the portfolio-level division of responsibility around local media, background work and shared resource boundaries, see the [Brightdesk repository hand-off map](https://github.com/conz20/Brightdesk-suite/blob/main/docs/architecture/REPOSITORY_HANDOFF_MAP.md). This repository retains the specific ownership and release rules described here.

Private engineering infrastructure for release-manifest generation and installer-artifact verification across Brightdesk Suite and its ten approved products. This is not an eleventh customer product.

> **Reviewed: 12 December 2026.** The release manifest generator and read-only artifact auditor remain on `main`. Draft [PR #16](https://github.com/conz20/Brightdesk-Release-Tools/pull/16) adds an Ed25519 detached-signature tool for the completed manifest. The separate [PR #10](https://github.com/conz20/Brightdesk-Release-Tools/pull/10) owns the Node.js 26.14.0 runtime upgrade. The signing implementation is not merged or production-approved until exact-head CI, the Common-Libs verifier dependency, Suite runtime verification and protected-key provisioning are complete. No release has been signed or published by this work.

## Customer product scope

The approved customer product lineup is exactly:

1. Pages
2. Sheets
3. Decks
4. Notes
5. Database
6. Forms
7. Lists
8. Planner
9. To Do
10. Workspace

Brightdesk Suite coordinates those ten products and owns the suite release. The release audit covers **11 repositories total**: the Suite plus the ten products. Product source, product versions and product-specific release decisions remain in their owning repositories.

## What is implemented

The current implementation provides:

- Release manifest v1 JSON Schema at `schemas/release-manifest.schema.json`.
- An exact 11-repository inventory and six required artifact formats per repository: **66 expected artifacts** for a complete portfolio release.
- Semantic Versioning validation for release and product versions, including strict prerelease/build identifier rules.
- Validation of build-source GitHub repository names, exact 40-character source commit SHAs and RFC 3339 timestamps with an explicit timezone.
- Platform/format pairing, filename-extension checks, portable filename restrictions and Windows-reserved device-name rejection.
- Streaming SHA-256 and byte-size verification for every supplied artifact.
- Detection of missing, unexpected and duplicate repositories and artifacts.
- Safe manifest reading with a 256 KiB size limit, symbolic-link rejection, `O_NOFOLLOW` where supported, and checks that the opened file remains the same regular file inspected before parsing.
- Artifact-directory root checks; rejection of symbolic links, directories and other non-regular entries; and no-follow file opens with device/inode/type/size checks to detect replacement during verification.
- Machine-readable JSON output with project, artifact and verification counts plus actionable errors.
- A read-only command-line audit. It does not create or modify release artifacts, build installers, sign, notarise, upload, tag, publish, deploy or promote releases.

## Ed25519 detached signing

Draft PR #16 adds a separate signing operation after the existing 66-artifact manifest and package audit:

- Sign the exact manifest bytes with Ed25519.
- Create a detached JSON envelope defined by `schemas/release-manifest-signature.schema.json`.
- Read the private key only from the protected `BRIGHTDESK_RELEASE_SIGNING_PRIVATE_KEY` Actions secret.
- Self-verify the signature using the pinned Common-Libs verifier.
- Refuse non-regular or changing manifest input, invalid keys, oversized files and existing signature outputs.
- Never print or commit key material.

The customer Suite will bundle only the public key. The release signature helper is tested with throwaway in-memory keys; it does not create or modify production secrets.

Signing is documented in [RELEASE_MANIFEST_SIGNING.md](docs/RELEASE_MANIFEST_SIGNING.md). It does not replace the existing read-only artifact audit and does not publish a release.

## Required artifact matrix

A complete manifest records these six formats for each of the 11 repositories:

| Platform | Required format | File extension |
|---|---|---|
| Windows x64 | NSIS installer | `.exe` |
| macOS universal | Disk image | `.dmg` |
| macOS universal | Package installer | `.pkg` |
| macOS universal | ZIP archive | `.zip` |
| Linux x64 | AppImage | `.AppImage` |
| Linux x64 | Debian package | `.deb` |

The audit checks the manifest and files supplied to it. The expected matrix does not prove that all 66 real installer files have been built, signed, installed or tested.

## Manifest structure

The canonical schema is `schemas/release-manifest.schema.json`.

A version-1 manifest contains:

- `schemaVersion`: `1`.
- `releaseVersion`: the Suite root package version, using valid SemVer. The current Suite workflow uses it for the Suite and all ten embedded product installers.
- `createdAt`: a real RFC 3339 date-time with an explicit timezone.
- `repositories`: exactly one entry for the Suite and each of the ten approved products.
- Each release-target entry contains its name, installer version, a `buildSource` repository and exact 40-character commit SHA, and artifact records. `buildSource` identifies the repository checkout that actually produced the files; it may differ from the target product repository. In the current Suite workflow, all 11 installer versions must equal `releaseVersion`.
- Each artifact record contains its platform, format, safe filename, positive byte size and SHA-256 digest.

The runtime auditor performs its own validation; a manifest passing JSON parsing alone is not sufficient.

## Create a release manifest

The manifest builder creates a Release Manifest v1 from explicit source metadata and the actual files in a completed artifact directory. It calculates each file's byte size and SHA-256 digest, then runs the read-only auditor over the generated manifest before writing it.

Prepare a JSON input file that follows [the release-manifest input schema](schemas/release-manifest-input.schema.json). It must identify the release version and timestamp, then provide exactly one record for the Suite and each approved product. Each record must contain the installer version (currently the same root Suite package version as `releaseVersion`), `buildSource.repository`, `buildSource.commit` for the exact checkout that produced the installer, and the six artifact filenames with their platform and format. Do not guess source commits or substitute current repository tips for the commits used to build the files.

The current `main` release workflow builds product variants from embedded Suite workspaces. That is the historical implementation, not the intended source-of-truth architecture. Draft [Brightdesk Suite PR #143](https://github.com/conz20/Brightdesk-suite/pull/143) proposes resolving each of the ten product repositories' exact approved source commit once and reusing it for the matching Windows, macOS and Linux builds; the Suite itself must use its exact workflow commit. This proposed path is not active until the PR is reconciled with this canonical manifest schema, reviewed, merged and verified. For every release, `buildSource.repository` and `buildSource.commit` must identify the checkout that actually produced that particular target. Never guess a commit or substitute a repository tip after the build.

All 11 installer versions must also equal the Suite root `package.json` version (`releaseVersion`). The product builds run `electron-builder` from the Suite repository root, and the app-specific builder config does not override `version`; the product artifact verifier also checks filenames against the root package version. The `1.0.0` values in embedded `apps/*/package.json` files are workspace package metadata, not the version used for these installers. The auditor and generator reject a target version that differs from `releaseVersion`.

Run the builder from the repository root:

```sh
npm run manifest:create -- ./release-manifest-input.json ./artifacts ./release-manifest.json
```

The artifact directory must contain exactly the 66 expected non-empty regular files, with no extra files, folders or symbolic links. Every listed filename must refer to a file in that directory. The input and output manifest paths must be outside the artifact directory; the output file must not already exist. The command fails rather than producing a partial or unverified manifest when source metadata, files, sizes, hashes or the required artifact matrix do not pass.

The builder does not discover or invent installer versions or build-source commits, build installers, sign or notarise files, test installation, upload artifacts, create tags or publish releases. The supplied build-source metadata must come from the actual release build process. A generated manifest proves the identity and integrity of the supplied files; it does not prove that the installers install or run correctly.


## Install and run

Use **Node.js 26.13.1** on the current main baseline. The separate PR #10 proposes the approved Node.js 26.14.0 LTS upgrade; this signing PR does not duplicate that toolchain change. The package is private and is not published to npm.

From the repository root:

```sh
npm test
```

Audit a manifest against a directory containing only the release artifacts:

```sh
npm run audit -- ./release-manifest.json ./artifacts
```

The command writes its JSON report to standard output and diagnostic messages to standard error.

### Exit codes

| Exit code | Meaning |
|---|---|
| `0` | The manifest is complete and all listed artifact files passed the size and SHA-256 checks. |
| `1` | Invalid or incomplete input, or the manifest/artifact directory could not be read safely. |
| `2` | The command was called without both required path arguments. |

### Audit report fields

- `ok`: whether the complete audit passed.
- `projectCount`: number of distinct recognised repositories found.
- `expectedArtifactCount`: always 66 for the Suite-plus-ten portfolio.
- `manifestArtifactCount`: number of artifact entries in the manifest.
- `verifiedArtifactCount` and `artifactFilesChecked`: files whose size and SHA-256 digest were verified.
- `errors`: validation and filesystem findings.

A successful report confirms only that the supplied manifest and files satisfy this repository's read-only audit contract. It does not certify an installer or a release.

## CI and verification

[CI workflow](.github/workflows/ci.yml) runs on GitHub-hosted Ubuntu. It:

- Verifies Node.js is exactly `26.13.1` on the current main baseline.
- Checks JavaScript syntax.
- Parses the release-manifest schema JSON.
- Runs the automated test suite with `npm test`.

The workflow uses read-only `contents: read` permissions, immutable third-party action pins and checkout without persisted credentials. It does not use paid GitHub-hosted runners or add publishing steps.

### Latest recorded evidence

[Main-branch run #43541694254](https://github.com/conz20/Brightdesk-Release-Tools/actions/runs/43541694254) passed on checkpoint commit `cc52244cbd0d1f47dbd06081276fe31129746d7f`:

- Node.js 26.13.1 check: passed.
- JavaScript syntax checks: passed.
- Schema JSON parsing: passed.
- Release-audit automated suite: **23 passed, 0 failed**.

The run is historical main-branch evidence only. It does not validate the unmerged changes in this draft PR; the exact-head feature validation is recorded in [PR #12](https://github.com/conz20/Brightdesk-Release-Tools/pull/12).

The tests use synthetic fixture artifacts. They prove the audit logic against those fixtures; they do **not** mean that a real Brightdesk installer bundle has been audited.

## Boundaries and work still required

This repository provides manifest generation and verification, not a complete release pipeline.

It does not:

- Compare manifest versions or commit SHAs against live remote repositories.
- Build, sign or notarise installers.
- Verify digital signatures or certificates.
- Install, launch, upgrade, repair or uninstall products.
- Establish Windows, macOS and Linux installer runtime acceptance.
- Upload, tag, publish, deploy or promote releases.
- Replace the existing Suite or product release workflows.

Remaining work:

1. Integrate the auditor into one real consumer release workflow through a separate reviewed change.
2. Derive each target version from its release package metadata and each `buildSource` repository/commit from the exact checkout used by the consumer workflow; the auditor checks metadata shape but does not query GitHub to prove the commit exists.
3. Audit an actual candidate release bundle containing real installer artifacts.
4. Complete native install/upgrade/repair/uninstall and signature verification independently on Windows, macOS and Linux.
5. Expand consumer adoption only after the first integration is reviewed and tested.

Until a consumer integration is approved, the existing Suite and product release workflows remain authoritative.

## Privacy, safety and ownership

- Keep this repository private.
- Keep all release decisions and product source under the owning repositories.
- Use existing no-cost private runners; do not add paid runners, subscriptions, metered APIs or external paid release services.
- Never commit credentials, signing keys, tokens or private configuration.
- Do not publish releases, create public tags, sign installers or promote artifacts without explicit owner approval.
- A queued, skipped, stale, missing or inaccessible check is not a passing check.
- Preserve product source, customer documents, settings and user data.
- All AI models, prompts, provider adapters, agents and orchestration remain in private Brightdesk-AI. This repository has no AI runtime dependency.


## Current development runtime

The current main baseline remains **Node.js 26.13.1** until PR #10 is accepted. The November 2026 CI result above used that same baseline and remains historical evidence only; it does not validate the unmerged signing changes in this PR. The active CI workflow runs on GitHub-hosted Ubuntu rather than a private Mac.


## Minimum operating-system requirements

Release Manifest v1 requires an explicit numeric minimum OS version on every installer artifact. The owner supplies separate Windows, macOS and Linux-kernel values in the protected release dispatch. The builder and auditor reject missing, invalid or inconsistent platform values. These values are included in the signed manifest; Release Tools does not guess them or provide defaults.
