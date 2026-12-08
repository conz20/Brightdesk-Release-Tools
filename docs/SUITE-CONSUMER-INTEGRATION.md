# First consumer integration: Brightdesk Suite

**Status:** integration design and acceptance contract only  
**Reviewed:** 8 December 2026  
**Intended consumer:** `conz20/Brightdesk-suite`  
**Purpose:** prepare a safe, evidence-backed first use of the Release Tools auditor in the Suite installer workflow

This document does not claim that the auditor has been integrated, that a release bundle has passed the auditor, or that any installer has been built, signed, installed or published. It records the verified integration point and the prerequisites that must be resolved before a consumer workflow is changed.

## Recommended integration point

The first consumer should be the Brightdesk Suite release workflow, because that workflow already collects the Suite and the ten approved standalone product installers into one candidate bundle.

The appropriate gate is the Suite workflow's `collect` job, after all three platform artifacts have been downloaded into their separate folders and before the combined bundle is uploaded. The Release Tools audit should run against that complete, assembled directory. A failed, missing or incomplete audit must fail the collection job, prevent the combined bundle upload and therefore prevent the downstream publishing job from running.

The auditor is a verification step only. Keep the existing platform build and native verification stages in the Suite repository. Do not turn Release Tools into a builder, signer, notarisation service, installer test harness or publisher.

The Suite's current release workflow is also being hardened in [Suite PR #179](https://github.com/conz20/Brightdesk-suite/pull/179), which restricts installer builds and publishing to an owner-triggered workflow dispatch from `main`. Keep the integration separate from that change: base a later consumer PR on the approved owner-gated workflow, or wait until PR #179 is merged. Do not edit the same workflow concurrently on an unrelated base.

## Required release evidence

The current Release Tools v1 schema at `schemas/release-manifest.schema.json` expects exactly 11 named release records:

- Brightdesk Suite
- Pages, Sheets, Decks, Notes and Database
- Forms, Lists, Planner, To Do and Workspace

Each record must contain its actual version, its actual 40-character source commit SHA, and exactly six artifact records. The full bundle therefore contains 66 required files:

| Platform | Required file types |
|---|---|
| Windows x64 | NSIS `.exe` |
| macOS universal | `.dmg`, `.pkg` and `.zip` |
| Linux x64 | `.AppImage` and `.deb` |

Each artifact record must describe the file that was actually produced: its relative filename, positive byte size and SHA-256 digest. The audit must run on the final collected files, not on synthetic fixtures or expected filenames alone.

### Source-version and commit mapping is a prerequisite

The current Suite release workflow checks out one exact Suite commit and builds the ten product installers from the product copies contained in that Suite checkout. The product artifact verifier also derives product artifact filenames from the Suite root package version. This establishes which Suite source snapshot was built; it does not, by itself, establish the independent source commit and version of each standalone product repository.

Do not fill the ten product records with guessed repository-tip SHAs, stale README references, or unverified release versions. Before integration, the owner must approve a source-provenance rule that makes the manifest truthful. In particular, decide whether the manifest describes the exact Suite-contained source snapshot used for each embedded product, or whether the build must consume separately pinned product-repository commits. Record the exact input commit and version for every named record according to that decision. If the existing schema's meaning is not sufficient to represent the approved rule without ambiguity, revise and test the schema before consumer adoption.

### Manifest production is not implemented yet

The current Release Tools command `npm run audit -- <release-manifest.json> <artifact-directory>` reads and validates a supplied manifest and artifact directory. It does not create the manifest or discover the source commits and versions.

A consumer integration therefore needs a deliberate manifest-production step, or a reviewed input contract that supplies all 11 source records and the six artifact paths per record. The producer must calculate sizes and SHA-256 values from the completed bundle; it must not manufacture values from filenames, reuse an earlier release manifest, or silently substitute missing files. Keep manifest generation deterministic and test it using temporary fixture files before using it on a real candidate bundle.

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
2. The provenance rule for the Suite and all ten products is explicit, approved and backed by the exact source checkouts and versions used by the build.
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
- The source-provenance rule and manifest-production mechanism are not yet implemented or approved.
- The Suite collector's private App access is not yet confirmed.
- No actual 66-file release bundle has been audited by this tool, and no platform install, upgrade, repair, uninstall, signature or notarisation acceptance is claimed here.

Keep the Suite-plus-ten product boundary exact. Keep all customer applications local-first and free forever. Do not add external customer-content processing, telemetry, accounts, paid services, new products, release permissions or publication behaviour as part of this integration.
