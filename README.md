# Brightdesk Release Tools

Private engineering infrastructure for read-only release-manifest and installer-artifact verification across Brightdesk Suite and its ten approved products. This is not an eleventh customer product.

> **Current status — 14 November 2026:** The release-manifest schema, audit engine, manifest reader, CLI, security checks, regression tests and CI workflow are committed to `main` through [PR #1](https://github.com/conz20/Brightdesk-Release-Tools/pull/1) (merge commit [`5d713aa2796097255232edf88f58224dd2241e0c`](https://github.com/conz20/Brightdesk-Release-Tools/commit/5d713aa2796097255232edf88f58224dd2241e0c)). Repository identity and scope documentation were merged through [PR #2](https://github.com/conz20/Brightdesk-Release-Tools/pull/2). The latest recorded `main` CI run at this update is [run #43429222814](https://github.com/conz20/Brightdesk-Release-Tools/actions/runs/43429222814) on commit [`3ce32f73d4dc52879eeb6029166a9eb8c8a76e51`](https://github.com/conz20/Brightdesk-Release-Tools/commit/3ce32f73d4dc52879eeb6029166a9eb8c8a76e51): Node.js 24.22.2 verification, JavaScript syntax, schema parsing and **23 tests passed, 0 failed** on the private macOS ARM64 runner. This is the saved implementation on `main`; future reviewed work can continue to be committed there. Check the [live Actions workflow](https://github.com/conz20/Brightdesk-Release-Tools/actions/workflows/ci.yml) for newer results.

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
- Validation of source commit SHA shape (40 hexadecimal characters) and RFC 3339 timestamps with an explicit timezone.
- Platform/format pairing, filename-extension checks, portable filename restrictions and Windows-reserved device-name rejection.
- Streaming SHA-256 and byte-size verification for every supplied artifact.
- Detection of missing, unexpected and duplicate repositories and artifacts.
- Safe manifest reading with a 256 KiB size limit, symbolic-link rejection, `O_NOFOLLOW` where supported, and checks that the opened file remains the same regular file inspected before parsing.
- Artifact-directory root checks; rejection of symbolic links, directories and other non-regular entries; and no-follow file opens with device/inode/type/size checks to detect replacement during verification.
- Machine-readable JSON output with project, artifact and verification counts plus actionable errors.
- A read-only command-line audit. It does not create or modify release artifacts, build installers, sign, notarise, upload, tag, publish, deploy or promote releases.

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
- `releaseVersion`: the Suite release version, using valid SemVer.
- `createdAt`: a real RFC 3339 date-time with an explicit timezone.
- `repositories`: exactly one entry for the Suite and each of the ten approved products.
- Each repository entry contains its name, own version, exact 40-character source commit SHA and artifact records.
- Each artifact record contains its platform, format, safe filename, positive byte size and SHA-256 digest.

The runtime auditor performs its own validation; a manifest passing JSON parsing alone is not sufficient.

## Install and run

Use **Node.js 24.22.2**. The package is private and is not published to npm.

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

[CI workflow](.github/workflows/ci.yml) runs on the existing private `self-hosted, macOS, ARM64` runner. It:

- Verifies Node.js is exactly `24.22.2`.
- Checks JavaScript syntax.
- Parses the release-manifest schema JSON.
- Runs the automated test suite with `npm test`.

The workflow uses read-only `contents: read` permissions, immutable third-party action pins and checkout without persisted credentials. It does not use paid GitHub-hosted runners or add publishing steps.

### Latest recorded evidence

[Main-branch run #43429222814](https://github.com/conz20/Brightdesk-Release-Tools/actions/runs/43429222814) passed on `main` commit `3ce32f73d4dc52879eeb6029166a9eb8c8a76e51` on 13 November 2026:

- Node.js 24.22.2 check: passed.
- JavaScript syntax checks: passed.
- Schema JSON parsing: passed.
- Release-audit automated suite: **23 passed, 0 failed**.

This run verifies the complete implementation on `main` before the README-only update that records it. The update triggers a fresh main-branch CI run. The exact implementation-head evidence is also retained below for traceability.

[Implementation PR-head run #43414630736](https://github.com/conz20/Brightdesk-Release-Tools/actions/runs/43414630736) passed on the exact implementation PR head `9b3ec4f8f67d801e065a7e26971b8e99ac3e2b14`:

- Node.js 24.22.2 check: passed.
- JavaScript syntax checks: passed.
- Schema JSON parsing: passed.
- Release-audit automated suite: **23 passed, 0 failed, 0 skipped**.
- Workflow cleanup steps: passed.

This is exact-head evidence for the merged implementation branch, not a claim that a later README commit has already passed CI. Check the live Actions page for the current `main` SHA and result.

The tests use synthetic fixture artifacts. They prove the audit logic against those fixtures; they do **not** mean that a real Brightdesk installer bundle has been audited.

## Boundaries and work still required

This first increment is a verification tool, not a complete release pipeline.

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
2. Confirm manifest repository versions and source commits against the selected release source state.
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
