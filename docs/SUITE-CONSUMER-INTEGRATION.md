# First consumer integration: Brightdesk Suite

**Status:** integration design and acceptance contract only; the Suite has not yet adopted the Release-Tools generator or auditor.  
**Reviewed:** 14 December 2026  
**Intended consumer:** conz20/Brightdesk-suite  
**Purpose:** define the safe first use of the Release-Tools manifest generator and read-only artifact auditor in the Suite installer collector.

This document does not claim that a real release bundle has passed the auditor, or that any installer has been built, signed, installed or published. It records the current main-branch hand-off and the remaining consumer work.

## Current implementation on both repositories

### Release-Tools

Release-Tools PR [#12](https://github.com/conz20/Brightdesk-Release-Tools/pull/12) merged on 10 December 2026 as commit [9c4ee0501516880953549472b04ae966deda4431](https://github.com/conz20/Brightdesk-Release-Tools/commit/9c4ee0501516880953549472b04ae966deda4431). Main now includes:

- Release Manifest v1 schema and input schema.
- An exact 11-target release matrix and six required artifact formats per target.
- The manifest:create command, which calculates file sizes and SHA-256 digests from the actual files supplied.
- The read-only auditor, which validates the manifest and supplied artifact directory.
- Regression tests for complete and invalid bundles, provenance metadata and filesystem safety.

The exact feature head 5fed6c36d1e541fdfc4a7b8e3713c550e064cde7 passed 41 tests in the independent public-runner validation [Brightdesk-Assets run #48052647332](https://github.com/conz20/Brightdesk-Assets/actions/runs/48052647332). The Release-Tools native run [#48052588607](https://github.com/conz20/Brightdesk-Release-Tools/actions/runs/48052588607) failed before recording any job steps; do not describe that native check as passed or as a source-test failure.

### Brightdesk Suite

Suite PR [#179](https://github.com/conz20/Brightdesk-suite/pull/179) merged on 8 December 2026 as commit [488aafca47db8fab6d66b465aa26cc171f18e777](https://github.com/conz20/Brightdesk-suite/commit/488aafca47db8fab6d66b465aa26cc171f18e777). The current main workflow is [.github/workflows/build-release.yml](https://github.com/conz20/Brightdesk-suite/blob/main/.github/workflows/build-release.yml). It:

- Runs only by explicit owner-triggered workflow_dispatch from main.
- Builds the Suite and ten embedded product installers on their matching GitHub-hosted platform runners.
- Verifies the Suite and product installers for each platform.
- Moves the generated release/apps directory under the matching release/Linux, release/Windows or release/macOS folder before uploading platform artifacts.
- Collects the three platform artifacts on GitHub-hosted Linux.
- Keeps GitHub Release publication in a separate owner-only job, with publish_release defaulting to false.

The current workflow file at the time of this review has blob SHA 0925dc4192582ab5e4a4f269dd8857fe25338825. Its collect job does not yet check out Release-Tools, call manifest:create, stage the 66 required files into the builder's required flat directory, or run the Release-Tools auditor.

## Recommended integration point

Integrate Release-Tools in the Suite workflow's collect job, after all three platform artifacts have been downloaded and before the combined installer bundle is uploaded. A failed, missing or incomplete manifest/audit must fail collection and prevent the combined-bundle upload. The downstream publishing job must remain gated by the existing explicit owner input.

The auditor is a verification step only. Keep platform build, native engine verification, installer checks, signing configuration and release publishing in the Suite repository. Do not turn Release-Tools into a builder, signer, notarisation service, installer test harness or publisher.

## Required release evidence

The Release-Tools v1 schema expects exactly 11 named release records:

- Brightdesk Suite
- Pages, Sheets, Decks, Notes and Database
- Forms, Lists, Planner, To Do and Workspace

Each target record must contain the installer version, a buildSource object identifying the actual repository checkout and exact 40-character commit that produced the installers, and exactly six artifact records. A complete bundle therefore contains **66 installer files**:

| Platform | Required file types |
| --- | --- |
| Windows x64 | NSIS .exe |
| macOS universal | .dmg, .pkg and .zip |
| Linux x64 | .AppImage and .deb |

Each artifact entry must describe the real file: safe filename, positive byte size and SHA-256 digest. Do not create records from expected filenames or fixtures when an actual file is missing.

### Build-source provenance

The Suite release workflow builds the Suite and ten embedded product workspaces from one exact Suite checkout. Therefore all 11 release-target records must use:

- buildSource.repository = conz20/Brightdesk-suite
- buildSource.commit = the exact github.sha checked out by that workflow run
- version = the shared releaseVersion read from the Suite root package.json

Do not substitute a standalone product repository's latest SHA: that repository tip did not produce these embedded-workspace installer files. The provenance field records the actual build source; it does not prove that embedded workspaces are byte-identical to the latest standalone product repositories.

### Flat staging requirement

The current Suite collector downloads the platform artifacts into separate release/Linux, release/Windows and release/macOS folders and places package-lock.json under release/build-metadata. This complete tree is not a valid input directory for the Release-Tools builder. The builder requires exactly 66 regular installer files in one flat directory and rejects folders, symbolic links, missing files, extra files and duplicate or unsafe filenames.

The consumer change must:

1. Read the real files from all three platform artifacts.
2. Identify exactly one real artifact for each of the 11 targets and six required formats.
3. Copy those 66 files into a dedicated flat staging directory using unique, safe filenames.
4. Keep the JSON input and output manifest outside that flat directory.
5. Run manifest:create against the completed flat staging directory.
6. Run the read-only auditor against the generated manifest and those same real files.
7. Only after success, place the manifest in release/build-metadata and upload the combined bundle.

Do not weaken the 66-file requirement, add placeholders or point the builder at the whole nested release directory.

## Private repository access

Release-Tools is private and the Suite repository is public. The Suite collector must use a narrowly scoped, short-lived GitHub App token to read a reviewed, immutable Release-Tools commit.

- The App installation must have Contents: Read access to Brightdesk-Release-Tools only for this operation.
- Create the token only in the trusted collect job after platform builds and downloads are complete.
- Pin the checkout to the merged Release-Tools revision 9c4ee0501516880953549472b04ae966deda4431 or a later reviewed immutable commit.
- Use checkout without persisted credentials.
- Do not pass the token to build steps, tests, product scripts, artifacts or logs.
- Do not use a long-lived personal access token, widen permissions or expose private-key material to pull-request code.

The availability of the needed App installation and Suite repository-level secret configuration has not been verified. Resolve this through the owner's normal GitHub settings process; never copy secret values into source files or chat.

## Consumer workflow acceptance checks

A Suite integration pull request is ready for owner review only when:

1. It is based on the merged owner-gated Suite release workflow and changes only the necessary collector, tests and documentation.
2. All 11 provenance records use the exact Suite checkout SHA and root release version.
3. The generator produces one valid record for every target and six real artifact formats per target.
4. The 66 artifact entries contain sizes and SHA-256 digests calculated from the final collected files.
5. The Release-Tools checkout is pinned and uses short-lived read-only App access confined to the collect job.
6. The audit runs after collection and before combined-bundle upload; any failure blocks upload and downstream publishing.
7. Tests cover missing/duplicate targets and formats, incorrect versions/commits, missing/empty files, incorrect hashes, unsafe paths and a complete 66-file fixture.
8. Exact-head CI passes. A queued, skipped, inaccessible, cancelled or zero-step check is not a pass.
9. PR tests do not dispatch a real release. Publishing remains manual, owner-only, on main and disabled by default.

## Current prerequisites and boundaries

- Release-Tools PR #12 is merged; do not describe its generator/auditor as an unmerged proposal.
- Suite PR #179 is merged; do not duplicate its artifact-folder transfer correction.
- The consumer integration itself is not implemented. The current Suite collect job still uploads the combined platform bundle without invoking Release-Tools.
- No real 66-file Suite-plus-ten candidate bundle has been generated and audited.
- No native Windows/macOS/Linux installation, upgrade, repair, uninstall, signing or notarisation acceptance is claimed by this document.
- The current Release-Tools CI runtime remains Node.js 26.13.1. PR [#10](https://github.com/conz20/Brightdesk-Release-Tools/pull/10) proposes Node.js 26.14.0 LTS but remains open and unmerged. Keep runtime alignment as a separate reviewed change.
- The owner has confirmed the account's included GitHub Actions compute is exhausted. Do not enable paid overage or upgrade plans. Repository-owned private checks must not be bypassed; revalidate the updated PR head when included compute becomes available.

Keep the Suite-plus-ten product boundary exact. Keep customer applications local-first and free forever. Do not add customer accounts, cloud sync, telemetry, remote AI, customer-content uploads, paid services, additional products, broader release permissions or automatic publication as part of this integration.
