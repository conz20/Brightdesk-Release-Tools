# First consumer integration: Brightdesk Suite

**Status:** integration design and acceptance contract only  
**Reviewed:** 8 December 2026  
**Intended consumer:** `conz20/Brightdesk-suite`  
**Purpose:** prepare a safe, evidence-backed first use of the Release Tools auditor in the Suite installer workflow

This document does not claim that the auditor has been integrated, that a release bundle has passed the auditor, or that any installer has been built, signed, installed or published. It records the verified integration point and the prerequisites that must be resolved before a consumer workflow is changed.

## Recommended integration point

The first consumer should be the Brightdesk Suite release workflow. The intended gate is its `collect` job, after the three platform builds have completed and before the combined bundle is uploaded. The current Suite PR #179 head (`1f4205e1e7714855aa51468fa2b5c42477340468`) has aligned the product builder and verifier under `release/apps/<appId>/`. However, the new placement command does not move those files into the platform upload folder: it runs `mv release/apps "$dest/apps"`, but `dest` was declared only inside a separate `node -e` process and is not a Bash variable. With the shell variable unset, the destination expands to `/apps`, not `release/$BRIGHTDESK_PLATFORM/apps`. The platform upload still selects only `release/${matrix.platform}/**`, so the ten product installers are still not included. The current workflow must not be described as producing a complete Suite-plus-ten bundle until the transfer command and its regression test are corrected.

Once the upload/collection paths include the Suite installer and all ten product installers, the Release Tools audit belongs in the `collect` job after all platform and product artifacts have been downloaded and before the combined bundle is uploaded. A failed, missing or incomplete audit must fail collection, prevent the combined bundle upload and therefore prevent the downstream publishing job from running.

The auditor is a verification step only. Keep the existing platform build and native verification stages in the Suite repository. Do not turn Release Tools into a builder, signer, notarisation service, installer test harness or publisher.

The Suite's current release workflow is also being hardened in [Suite PR #179](https://github.com/conz20/Brightdesk-suite/pull/179), which restricts installer builds and publishing to an owner-triggered workflow dispatch from `main`. Keep the integration separate from that change: base a later consumer PR on the approved owner-gated workflow, or wait until PR #179 is merged. Do not edit the same workflow concurrently on an unrelated base.

## Required release evidence

The current Release Tools v1 schema at `schemas/release-manifest.schema.json` expects exactly 11 named release records:

- Brightdesk Suite
- Pages, Sheets, Decks, Notes and Database
- Forms, Lists, Planner, To Do and Workspace

Each release-target record must contain its installer version, a `buildSource` object naming the actual GitHub repository and exact 40-character commit that produced it, and exactly six artifact records. In the current Suite workflow, all 11 installer versions must equal the shared `releaseVersion`. The full bundle therefore contains 66 required files:

| Platform | Required file types |
|---|---|
| Windows x64 | NSIS `.exe` |
| macOS universal | `.dmg`, `.pkg` and `.zip` |
| Linux x64 | `.AppImage` and `.deb` |

Each artifact record must describe the file that was actually produced: its filename, positive byte size and SHA-256 digest. The manifest covers 66 installer files; the wider release bundle may also contain legal notices, helper scripts and build metadata, which are not part of the 66 installer entries. The audit must run on the final collected files, not on synthetic fixtures or expected filenames alone.

### Collector layout and flat staging requirement

The current Suite workflow downloads platform artifacts into separate `release/Linux`, `release/Windows` and `release/macOS` folders and places the committed `package-lock.json` under `release/build-metadata/`. That complete release tree is **not** a valid input directory for the current Release Tools builder: PR #12 requires exactly 66 regular files in one flat directory, rejects nested folders and unlisted files, and records simple filenames rather than paths. Do not point the builder at the whole `release/` folder.

The later consumer change must therefore:

1. First align the product builder and verifier to one canonical output path. The builder currently writes to `release/apps/<appId>/`; after that path mismatch is fixed, ensure the platform upload artifacts include the product installer files (or upload the product files as separate, explicitly collected artifacts). The current `release/${matrix.platform}/**` upload path alone does not include them.
2. After downloads, select exactly one real file for each of the 11 targets and six required formats, and copy those 66 files into a dedicated flat staging directory. Preserve each real artifact's identity and use unique, safe filenames; do not synthesize placeholder files or invent missing formats.
3. Keep the input JSON and output manifest outside that flat staging directory. The staging directory must contain no folders, legal notices, helper scripts, lockfiles, checksums or other extra files when the builder runs.
4. Run the manifest builder against the flat staging directory. Only after it succeeds, place the generated manifest in the separate `release/build-metadata/` area for inclusion in the combined bundle.

This staging step keeps the auditor's strict 66-file boundary separate from the wider release bundle. The final combined upload should occur only after the complete installer set has been collected and the generated manifest has passed the read-only audit.

### Build-source provenance rule

The Suite workflow checks out one exact Suite commit (`github.sha`) and runs the root Suite and embedded-product build scripts from that checkout. `scripts/build-apps.js` builds all ten product targets by invoking `scripts/build-app.js`; the embedded workspaces and their shared build inputs therefore come from the same Suite source snapshot.

For this workflow, every one of the 11 release-target records must set `buildSource.repository` to `conz20/Brightdesk-suite` and `buildSource.commit` to the exact `github.sha` checked out for that run. All 11 `version` fields must equal `releaseVersion`, which is read from the Suite root `package.json`. The product builds run `electron-builder` from the Suite repository root; the product-specific builder config does not override the version, and the product artifact verifier checks filenames against the root package version. The `1.0.0` values in embedded `apps/*/package.json` are workspace package metadata, not the installer version. Do not substitute a standalone product repository's latest SHA: that separate repository tip did not produce these embedded-workspace installers. This rule records what the workflow actually builds; it does not claim that the embedded product files are identical to the latest standalone product repositories.

The Release Tools auditor validates the shape of the repository name and commit SHA but does not query GitHub to prove that a repository or commit exists. The trusted Suite collector must supply the exact workflow checkout SHA, not a floating branch tip.

### Manifest production is implemented but not integrated

Release Tools PR #12 adds `npm run manifest:create -- <input.json> <artifact-directory> <output-manifest.json>`. The builder accepts explicit target versions, `buildSource.repository` and `buildSource.commit` values, plus the six artifact filenames per target. It calculates byte sizes and SHA-256 digests from the actual files, then runs the read-only auditor against the generated manifest before writing it.

PR #12 remains draft and unmerged. The Suite consumer must not depend on it until the reviewed change is accepted. The collector integration should derive the shared build source from the exact Suite checkout (`conz20/Brightdesk-suite` plus `github.sha`) and every target version from the Suite root `package.json` version actually used by the current build. The current product verifier also compares product artifact filenames with that root version. It must not fill any field from guessed values or a floating repository tip.

## Blocking product transfer error in Suite PR #179

A source review of the current Suite PR #179 head (`1f4205e1e7714855aa51468fa2b5c42477340468`) found that the product builder/verifier directory mismatch has been corrected, but the product-to-platform transfer remains broken. The current build workflow adds the following shell command after a Node.js helper:

- `electron-builder.app.config.js` writes product output beneath `release/apps/<appId>`.
- `scripts/verify-product-artifacts.js` now searches beneath `release/apps/<applicationId>`, matching the configured output path; the latest `tests/product-release-artifacts.test.js` derives fixture paths from the builder config.
- The placement step computes `dest` inside a separate `node -e` process, then attempts `mv release/apps "$dest/apps"` in Bash. Variables created by the child Node.js process are not available to the parent shell. Since no Bash `dest` variable is declared, the quoted destination expands to `/apps`, not the platform directory.
- `.github/workflows/build-release.yml` still uploads only `release/<platform>/**`; the product directory must be moved to `release/$BRIGHTDESK_PLATFORM/apps` (or another explicit path under that platform directory) before upload.
- `tests/release-workflows.test.js` currently asserts the broken literal command `mv release/apps "$dest/apps"`, so that regression test endorses the wrong destination rather than catching it.

This finding is tracked in [Suite issue #180](https://github.com/conz20/Brightdesk-suite/issues/180). A review comment is also attached to the exact current line in [Suite PR #179](https://github.com/conz20/Brightdesk-suite/pull/179#pullrequestreview-6239865572).

Before adding the Release Tools manifest gate, the Suite release workflow must:

1. Move product files into the platform artifact folder using a shell variable that is actually set in the current shell, such as `mv release/apps "release/$BRIGHTDESK_PLATFORM/apps"`.
2. Change `tests/release-workflows.test.js` to assert the correct platform-relative destination and reject the unset-`dest` form.
3. Verify all ten products and all six formats against real files on each platform, then confirm the assembled collector bundle contains exactly the 66 installer files plus separately handled metadata.
4. Run the updated Suite workflow regression tests and exact-head GitHub-hosted CI. The latest run for head `1f4205e1e7714855aa51468fa2b5c42477340468` was still queued or in progress when this document was reviewed; no passing result is claimed for that head.

Do not work around this by weakening the 66-file requirement, treating missing files as optional, or generating manifest entries from expected filenames. Keep the manifest check after the complete real bundle is assembled and before it is uploaded.

## Private repository access

Release Tools is a private repository and the Suite repository is public. The Suite collector must therefore use a narrowly scoped, short-lived GitHub App installation token to read the approved Release Tools revision.

Requirements:

- The App installation must be granted `contents: read` access to `Brightdesk-Release-Tools` only for this operation.
- Create the token only in the trusted collector job, after the platform builds and downloads have completed.
- Pin the Release Tools checkout to a reviewed commit or immutable tag. Do not check out an unreviewed branch or `main` floating reference for release verification.
- Set checkout to not persist credentials; do not pass the token to build steps, tests, scripts, artifacts or logs.
- Do not use a long-lived personal access token, widen repository permissions, or expose App private-key material to pull-request code.
- Never put token values or private-key contents into this repository, workflow output, manifests or release artifacts.

The existing Assets monitor demonstrates the use of a GitHub App for read-only private-repository checkouts. The current Suite release workflow does not reference those App credential names, so their availability in the Suite repository is not established by the workflow source. Confirm the required App installation and repository-level secret configuration through the owner's normal GitHub settings process; secret values must never be copied into source files or shared in chat.

## Consumer workflow acceptance checks

A later Suite integration pull request is ready for review only when all of the following are true:

1. It is based on the approved owner-gated Suite release workflow and changes only the required consumer integration files and tests.
2. Each of the 11 records uses `buildSource.repository = conz20/Brightdesk-suite`, the exact checked-out `github.sha`, and the same installer version as the Suite root `package.json` / `releaseVersion`.
3. Manifest production emits one valid v1 record for each of the 11 approved deliverables and six distinct required artifact formats for each record.
4. The generated manifest's 66 artifact entries point to the final collected files and contain sizes and SHA-256 digests calculated from those files.
5. The Release Tools checkout uses a pinned reviewed revision and short-lived, read-only App access confined to the collector job.
6. The audit runs after collection and before combined-bundle upload. Any manifest or artifact error blocks upload and all downstream publishing.
7. Tests cover missing and duplicate repositories, missing and duplicate formats, incorrect versions or commits, missing and empty files, incorrect hashes, unsafe paths and a complete 66-file fixture bundle.
8. Exact-head GitHub-hosted CI passes on the consumer PR. A skipped, queued, inaccessible or zero-step check is not a passing check.
9. No real release is dispatched as part of the pull-request tests. Publishing stays manual, owner-only, on `main`, and disabled by default unless separately approved.

## Current prerequisites and boundaries

- Release Tools PR #10 proposes Node.js 26.14.0 and has separate exact-head validation evidence, but remains draft and unmerged. Its own repository Actions job failed before runner allocation, with no steps recorded. Do not describe that failed job as a source-test failure or claim the PR has been merged. Use an accepted Release Tools revision for production integration.
- Suite PR #179 is the active owner-gating change for the release workflow. Avoid overlapping edits until its status is resolved.
- The build-source provenance rule is established from the inspected workflow. The required generator is in Release Tools PR #12, which remains draft and unmerged; the consumer must wait for an accepted revision.
- The Suite collector's private App access is not yet confirmed.
- The current platform upload path omits the nested `release/apps/**` product installer outputs, and the builder requires a separate flat 66-file staging directory. Both artifact transfer and staging must be implemented and tested before the first consumer integration can pass.
- No actual 66-file release bundle has been audited by this tool, and no platform install, upgrade, repair, uninstall, signature or notarisation acceptance is claimed here.

Keep the Suite-plus-ten product boundary exact. Keep all customer applications local-first and free forever. Do not add external customer-content processing, telemetry, accounts, paid services, new products, release permissions or publication behaviour as part of this integration.
