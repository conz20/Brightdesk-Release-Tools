# First consumer integration: Brightdesk Suite

**Status:** Suite runtime and owner-gated collector integration are implemented in draft PR #185; real release execution and owner credentials remain acceptance gates.  
**Reviewed:** 12 December 2026  
**Intended consumer:** `conz20/Brightdesk-suite`  
**Purpose:** prepare a safe, evidence-backed first use of the Release Tools auditor in the Suite installer workflow

This document does not claim that a release bundle has passed the auditor or that any installer has been built, signed, installed or published. Suite PR #185 now contains draft collector wiring for the Release Tools v1 builder/auditor and signer, along with the main-process signed-catalogue consumer and persistent anti-replay state. The collector has not been run against a real 66-installer build.

## Recommended integration point

The first consumer is the Brightdesk Suite release workflow. Suite PR #179 was merged on 8 December 2026. It restricts the full Suite-plus-ten installer build matrix to a manual owner-triggered dispatch from main, restricts publication to a separate owner-approved dispatch, and fixes the product installer output transfer path. Its current workflow is on main; it is not an open prerequisite.

The current main workflow still builds the ten product variants from the Suite repository's embedded product workspaces. The release collector must therefore use the actual Suite workflow commit as the build source for all 11 outputs until that implementation changes.

The separate Suite PR #143 remains an open draft. It proposes changing the release source model so that each product is built from its own owning repository at one exact resolved commit, with the Suite built from its own exact workflow commit. That is the intended source-of-truth model, but PR #143 is not yet accepted. It is older than current main and introduces a flat packages[] manifest that conflicts with the canonical hierarchical Release Tools v1 schema. Rebase and reconcile it before depending on it; do not combine it wholesale with the merged PR #179 workflow.

The Suite draft collector downloads the three platform bundles, creates a short-lived GitHub App token scoped to the private Release Tools repository with `contents:read`, and checks out immutable Release Tools revision `a76d206f73fdf63823e96333f32668e134c04cdb` with `persist-credentials: false`. The latest PR #16 branch head is `ec78a02251b511dd816833d1f2f30ec98b70c88f`; the manifest builder, signer, signing CLI, signature schema, package manifest, and vendored Common-Libs verifier have identical Git blob SHAs at both revisions, so the Suite's pinned code dependency remains byte-for-byte aligned with the newer draft head. It runs the pinned Release Tools tests, selects exactly one real installer for each of the 11 targets and six required formats, and copies them into a temporary flat directory of exactly 66 files. The input records the exact checked-out Suite `github.sha` for all 11 records because the current build uses embedded workspaces.

The collector runs the Release Tools v1 builder/auditor on those 66 actual files. Only after that succeeds does it invoke the detached Ed25519 signer from PR #16. The Suite then verifies the exact manifest signature using its own pinned Common-Libs verifier and bundled public-key allow-list, rechecks all installer sizes and SHA-256 values against the signed manifest, and writes a combined `SHA256SUMS.txt` for the 66 installers, manifest and detached signature. Any failed stage blocks the combined bundle upload and therefore the separate publication job.

A complete public release therefore contains at least 69 required assets: 66 installers, the release manifest, SHA256SUMS.txt and the detached manifest signature. This count does not include any additional legal or release notes assets.

The auditor and signer are release-integrity tools. The Suite repository remains responsible for native builds, installation acceptance and customer lifecycle UI. Release Tools must not be turned into a product builder, installer test harness or publisher. The signing command only creates a detached signature after verified inputs are available; it does not build, upload, tag or publish releases.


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

1. Use a Suite revision where the verifier scans the same `release/apps/<appId>/` path that electron-builder creates, and the workflow moves that folder to `release/$BRIGHTDESK_PLATFORM/apps/` before the `release/<platform>/**` upload. The latest Suite PR #179 head proposes this correction; first require its exact-head tests to pass and the change to be accepted, then verify the actual uploaded platform artifacts contain all ten product folders.
2. After downloads, select exactly one real file for each of the 11 targets and six required formats, and copy those 66 files into a dedicated flat staging directory. Preserve each real artifact's identity and use unique, safe filenames; do not synthesize placeholder files or invent missing formats.
3. Keep the input JSON and output manifest outside that flat staging directory. The staging directory must contain no folders, legal notices, helper scripts, lockfiles, checksums or other extra files when the builder runs.
4. Run the manifest builder against the flat staging directory. Only after it succeeds, place the generated manifest in the separate `release/build-metadata/` area for inclusion in the combined bundle.

This staging step keeps the auditor's strict 66-file boundary separate from the wider release bundle. The final combined upload should occur only after the complete installer set has been collected and the generated manifest has passed the read-only audit.

### Build-source provenance rule

The source metadata must identify the checkout that actually produced each installer. The current main workflow checks out one exact Suite commit (github.sha) and runs the root Suite and embedded-product build scripts from that checkout. For artifacts built by that current workflow, all 11 records must therefore identify conz20/Brightdesk-suite and the exact Suite github.sha. All target versions must equal the Suite root package version used by that run.

The target source-of-truth model proposed by Suite PR #143 is different: the Suite record will identify the exact Suite workflow commit, while each of the ten product records will identify its own product repository and the exact resolved product commit reused across that product's three platform builds. This is not active on main yet. Never populate a manifest using a source commit that did not produce the package, and never substitute the latest repository tip after building.

The canonical Release Tools v1 schema supports actual source repository/commit provenance for each target. The Suite lifecycle validator must align with that v1 schema rather than introducing a competing packages[] format. The auditor validates the metadata shape; the trusted build workflow must supply the actual checked-out SHA.


### Manifest builder integration in the Suite draft collector

Release Tools PR #12 was merged. The main branch now contains the v1 manifest builder and read-only 66-file artifact audit. The builder accepts explicit target versions, buildSource.repository and buildSource.commit values, plus six artifact filenames per target. It calculates byte sizes and SHA-256 digests from the actual files, then runs the read-only auditor against the generated manifest before writing it.

Suite PR #185 now wires the builder into its owner-gated collector. The collector stages exactly 66 actual installer files into the required flat directory, supplies the exact Suite `github.sha` for all 11 embedded-workspace outputs, and passes those inputs to the canonical builder. The PR tests cover missing/duplicate/unsafe input files and the 11/66 source-provenance contract. This wiring has not yet been run against a real 66-installer build. The builder itself remains a data/manifest utility; it does not build installers, test native installation, sign, upload, create tags or publish releases.

### Signature authenticity and runtime verification

Draft Release Tools PR #16 adds the detached Ed25519 signer. It must run only after the 66 real installer files have passed the artifact audit and the manifest has been generated. Its private key input is limited to a protected GitHub Actions secret and must never be logged, uploaded or included in customer software.

Draft Common-Libs PR #23 adds the reusable exact-byte Ed25519 verifier. Draft Suite PR #185 vendors the pinned verifier, validates the signed hierarchical Release Tools v1 manifest in a trusted main-process module, and adds a main-process client that checks the official latest Suite GitHub Release for the manifest and detached signature assets. These PRs are not merged or production-approved. The Suite's bundled public-key allow-list is deliberately empty; the Suite client returns not-configured without making a network request until the owner approves and pins a public key. The private key belongs only in the protected release workflow.

The runtime must verify the signature over the exact manifest bytes before trusting any fields, then validate the 11 repository / 66 artifact structure and compare the signed release version with its installed and previously accepted stable version. Suite PR #185 now adds a bounded persistent store in the per-user application-data directory: it atomically saves the highest accepted stable version and fails closed on malformed, oversized, non-regular or symbolic-link state. A valid signature alone does not prove freshness or prevent replay of an older signed catalogue. Any deliberate downgrade requires a separate, explicit customer action and an accepted recovery path.

Until the production public key is reviewed and bundled, and the protected Actions secret is provisioned by the repository owner, no production release can be signed or trusted. Do not create or modify that secret as part of this consumer change.


### Customer-side verified installer downloads

Suite PR #185 also adds a guarded customer download path in the Suite's trusted main process. After a successful signed-catalogue check, the Suite resolves the package from the verified manifest rather than accepting a URL, filename, version, size or digest from the renderer. The initial platform choices are:

- Windows x64: NSIS EXE
- macOS x64/ARM64: universal PKG
- Linux x64: DEB

The download helper rebuilds the official Brightdesk release URL from the signed version and filename, allows redirects only to the approved GitHub asset hosts, streams to a temporary file, checks the exact signed byte size and SHA-256, and then saves the completed package under Downloads/Brightdesk Verified Installers. Existing files are reused only if they independently pass the same size/hash check; mismatched files and symbolic links are rejected.

This is a verified download plus a separate customer-confirmed installer hand-off. The Apps screen exposes Open installer only after the download has completed and been verified. The trusted main process re-verifies the saved file's size and SHA-256, displays a confirmation dialog with Cancel as the default, and only then passes it to the operating system. Cancellation leaves the saved verified file in place. Brightdesk does not open installers automatically, elevate privileges itself, or mark the product installed merely because the installer opened. The Apps Install/Remove controls still manage Suite workspace membership, not OS installation. The production public-key allow-list is empty, so these customer download/open actions are not active until an owner-approved key is provisioned and pinned. Native install-state detection, update/repair/uninstall, rollback and user-data-preservation acceptance remain separate gates.

## Product transfer correction merged in Suite PR #179

Suite PR #179 was merged on 8 December 2026 (merge commit 488aafca47db8fab6d66b465aa26cc171f18e777). It restricts installer builds and publication to owner-triggered workflow dispatches from main, separates build approval from publication approval, and fixes the product installer output transfer path.

The merged correction:
- Makes the verifier scan release/apps/<appId>/, matching electron-builder's configured output.
- Derives product fixture paths from electron-builder.app.config.js.
- Requires release/apps/ to exist and moves it to the explicit shell destination release/$BRIGHTDESK_PLATFORM/apps/.
- Tests the exact transfer command and confirms that platform uploads retain nested product installer folders.
- Keeps the complete release workflow owner-gated and publication disabled by default.

The PR's five listed exact-head workflow checks passed: Suite CI, quality gate, Rust Node-API, macOS installer verification and README freshness. Pull-request checks did not run the owner-only main-branch 66-installer build and publication workflow. This validates the workflow/transfer correction, not a completed 66-package release.

The merged main workflow still builds from embedded workspaces in the Suite checkout. The separate source-of-truth change in Suite PR #143 is still an open draft; it must be reconciled with the canonical Release Tools v1 schema before any consumer logic switches to product-repository source commits.

The collector must continue to stage exactly 66 actual installer files into the required flat directory for Release Tools. Do not weaken the file-count requirement, make missing formats optional, or create entries from expected names.


## Private repository access

Release Tools is a private repository and the Suite repository is public. The Suite collector must therefore use a narrowly scoped, short-lived GitHub App installation token to read the approved Release Tools revision.

Requirements:

- The App installation must be granted `contents: read` access to `Brightdesk-Release-Tools` only for this operation.
- Create the token only in the trusted collector job, after the platform builds and downloads have completed.
- Pin the Release Tools checkout to a reviewed commit or immutable tag. Do not check out an unreviewed branch or `main` floating reference for release verification.
- Set checkout to not persist credentials; do not pass the token to build steps, tests, scripts, artifacts or logs.
- Do not use a long-lived personal access token, widen repository permissions, or expose App private-key material to pull-request code.
- Never put token values or private-key contents into this repository, workflow output, manifests or release artifacts.

The Suite draft workflow now reads `BRIGHTDESK_RELEASE_TOOLS_APP_ID` and `BRIGHTDESK_RELEASE_TOOLS_APP_PRIVATE_KEY` only in its token-minting step. Its helper requests an installation token scoped to the one private Release Tools repository with `contents:read`; the checkout uses that token and does not persist credentials. The workflow does not inspect or create these secrets. The owner must confirm the existing GitHub App installation and configure the two protected repository secrets through GitHub settings. Never copy secret values into source files, workflow output, manifests or chat.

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

- Suite PR #179 is merged. Its owner-gated release workflow and corrected product artifact transfer are on main. Its PR checks passed, but the manual 66-package build and public release remain unrun.
- Release Tools PR #12 is merged. The canonical Release Tools v1 manifest builder and read-only 66-file auditor are implemented on main.
- Release Tools PR #16 is a draft adding the Ed25519 signing command and signature envelope. Its first exact-head CI attempt failed before a runner was assigned (runner_id 0, no runner name and no steps); source tests were not run. PR #10 separately proposes the Node.js 26.14.0 upgrade, so the two drafts must be reconciled to avoid duplicate toolchain edits.
- Common-Libs PR #23 is a draft adding the exact-byte Ed25519 verifier. Its Actions attempt also failed before any steps ran because no runner was assigned. Its tests remain not verified.
- Standalone Linux desktop identity alignment is being reviewed in five product PRs. Pages now has one combined draft [PR #278](https://github.com/conz20/Brightdesk-Pages/pull/278) for `org.brightdesk.pages.desktop` and the duplicate `PRODUCT_SLUGS` import correction. Its exact head `ea801efcaca87d4d14332d11dfb15758710bf390` passed product tests (582 passed, 0 failed, 2 skipped), README freshness and archive validation; native installer build/publication were skipped by design. Predecessor drafts #276 and #277 are closed as superseded. Lists PR #41's three checks ended without step summaries/logs and remain unverified. Planner PR #47, To Do PR #46 and Workspace PR #46 passed quality, README freshness and native validation. Four product packaging paths are verified at PR-check level; Lists remains unverified. All product changes remain unmerged.
- Suite PR #185 is an open draft. Current documentation-updated head: `0b2bb1b3b5a217b3e55f15c851fa70d336428e49`. On this exact head, quality gate passed (429 Node tests, 0 failed, 4 skipped; 2 Vitest passed), README freshness passed, full Linux/macOS Suite CI passed, and Rust Node-API passed (workspace checks/build, Electron syntax, addon build and native bridge tests). The draft includes signed catalogue checks, owner-gated 66-installer staging/signing, verified downloads, confirmation-gated installer/AppImage hand-off, native installed-state checks and signed-version update availability. The production public-key allow-list remains empty; no signing/App credentials or secrets were provisioned. No real 66-installer bundle has been collected or published.
- Brightdesk-AI PR #78 adds internal release-integrity guidance only. It must never be included in customer apps or used as a runtime dependency.
- Suite PR #143 remains an open, older draft proposing product-repository source builds and an integrated lifecycle manager. It introduces a flat manifest shape that must be reconciled with Release Tools v1, and must be rebased/rebuilt on current main before it is considered.
- The current collector builds from Suite embedded workspaces, so its private GitHub App token is scoped only to `Brightdesk-Release-Tools`; it does not require private read access to each product repository. If PR #143's separate product-source pipeline is later accepted, the source checkout design and App scope must be reviewed independently.
- The release audit must receive exactly 66 real installer files in its dedicated flat staging directory. The PR now stages them from the collected platform bundles, but no real current-head bundle has been collected or audited.
- No production signature, public key approval, native install/update/repair/uninstall acceptance, rollback test or user-data-preservation evidence is claimed.

Keep the Suite-plus-ten product boundary exact. Keep all customer applications local-first and free forever. Do not add external customer-content processing, telemetry, accounts, paid services, new products, release permissions or publication behaviour as part of this integration.
