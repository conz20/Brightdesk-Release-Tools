# Brightdesk Release Tools

Read-only release manifest and installer-artifact verification for Brightdesk Office Suite and its ten products.

> **Current status:** The first read-only release-manifest and artifact-audit component is implemented on a review branch. It is not yet integrated into the Suite or any product release workflow. Only exact-head CI and an explicitly reviewed consumer integration can establish adoption.

## Scope

The release portfolio is the Suite plus exactly ten products: Pages, Sheets, Decks, Notes, Database, Forms, Lists, Planner, To Do and Workspace. The Suite is not an eleventh product.

## Implemented in this initial increment

- Versioned JSON Schema for release manifest v1.
- Exact 11-repository inventory and six required artifact formats per repository (66 expected artifacts for a complete portfolio release).
- Semantic-version and Git commit SHA checks.
- Platform/format and filename-extension checks.
- SHA-256 and byte-size verification using streaming file reads.
- Missing, unexpected and duplicate project/artifact detection.
- Path-traversal and portable filename rejection in both the JSON Schema and runtime auditor, including Windows-reserved device names, invalid filename characters and trailing spaces or dots.
- Symbolic-link rejection for the release manifest, artifact-directory root and individual artifact files, including a no-follow open check to guard against artifact replacement during verification.
- Manifest reads use `O_NOFOLLOW` where supported and compare the opened file's device, inode, type and size with the initial metadata before parsing, closing the manifest symlink-replacement window.
- Release manifests are capped at 256 KiB and rejected before JSON parsing if the initial or opened file exceeds that limit.
- Reject unexpected non-regular filesystem entries (such as Unix-domain sockets) in the artifact directory, as well as unexpected directories.
- JSON audit report with errors and verified-artifact counts.
- Read-only CLI: it does not build, sign, notarize, upload, publish, tag or promote artifacts.

## Artifact matrix

| Platform | Formats |
|---|---|
| Windows x64 | NSIS installer (`.exe`) |
| macOS universal | DMG (`.dmg`), package installer (`.pkg`), ZIP (`.zip`) |
| Linux x64 | AppImage (`.AppImage`), Debian package (`.deb`) |

A complete manifest contains one artifact for every format above for each of the 11 repositories. The audit verifies the files supplied to it; it does not prove that an installer installs or runs correctly.

## Manifest shape

The canonical schema is `schemas/release-manifest.schema.json`.

Each manifest contains:

- `schemaVersion`: currently `1`.
- `releaseVersion`: the Suite release version.
- `createdAt`: an ISO-compatible timestamp.
- `repositories`: one entry for the Suite and each of the ten products, with its own version, exact 40-character source commit SHA and artifact list.
- Each artifact records its platform, format, filename, byte size and SHA-256 digest.

## Commands

Requires the pinned Node.js version `24.22.2`.

Run tests:

~~~sh
npm test
~~~

Audit a release manifest against a directory containing only its release artifacts:

~~~sh
npm run audit -- ./release-manifest.json ./artifacts
~~~

The command prints a JSON report. It exits with code `0` only when the manifest is complete and every listed file matches its declared size and SHA-256 digest. Invalid or incomplete input exits non-zero.

The regression tests use synthetic fixture artifacts to exercise completeness, checksum mismatch, unsafe paths, symlink-root rejection, race-condition handling and unexpected non-regular directory entries. They do not verify real Brightdesk installers or certify any release bundle.

## Verification workflow

`.github/workflows/ci.yml` runs syntax checks, schema JSON parsing and tests on the existing private macOS ARM64 self-hosted runner using Node.js `24.22.2`. It does not invoke a GitHub-hosted runner or any publishing workflow.

## Boundaries and remaining work

- Product source, product versions and product-specific release decisions remain in their owning repositories.
- Existing Suite and product release workflows remain authoritative until a reviewed consumer integration is merged.
- All AI models, prompts, provider adapters, agents and orchestration remain in private Brightdesk-AI; this repository has no AI runtime dependency.
- This increment does not compare manifest versions against remote repository manifests, build installers, validate digital signatures, test installation/upgrade/uninstall, or publish releases.
- No release tag, signature or public artifact is created by this tooling.
- Native installer verification on Windows, macOS and Linux and at least one real consumer integration remain outstanding.

Keep this repository private. Use reviewed feature branches and pull requests, preserve product source and user data, and do not publish or promote artifacts without explicit owner approval.

## Understanding the audit result

The command writes its JSON report to standard output. Diagnostic messages are written to standard error. The process exit codes are:

| Exit code | Meaning |
|---|---|
| `0` | The manifest passed validation and every listed artifact matched its declared size and SHA-256 digest. |
| `1` | The audit ran but found invalid or incomplete input, or could not safely read the manifest or artifact directory. |
| `2` | The command was called without both required path arguments. |

The report includes:

- `ok`: whether the complete audit passed.
- `projectCount`: number of distinct recognised repositories found.
- `expectedArtifactCount`: always 66 for the defined Suite-plus-ten portfolio.
- `manifestArtifactCount`: number of artifact entries supplied by the manifest.
- `verifiedArtifactCount` and `artifactFilesChecked`: files whose size and SHA-256 digest were successfully verified.
- `errors`: actionable validation and filesystem findings.

A successful audit means only that the supplied manifest and files satisfy this repository's read-only audit contract. It does not establish that an installer launches, installs, upgrades, repairs or uninstalls correctly, nor that its signature is valid. Keep the JSON report with the release evidence and review every error before treating a bundle as eligible for further release checks.

