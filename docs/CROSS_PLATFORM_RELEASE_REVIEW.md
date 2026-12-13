# Cross-platform release review: external creative desktop source

**Source snapshot:** `storytold/artcraft`, tag `artcraft-v0.41.1`, commit `07ebde1454d4bc99f0d9add90618fb4d871f6b1d`.

## Brightdesk release boundary

Brightdesk-Release-Tools owns the source-controlled release manifest, expected artifact inventory and read-only validation of build outputs for the Suite plus the ten approved customer applications. The upstream ArtCraft release is not a Brightdesk release, and its signed release assets, tag, build process or update channel are not evidence about Brightdesk installers.

## Reuse decision

No ArtCraft release workflow, binary, signing identity, notarisation credential, installer, auto-updater, distribution manifest or update endpoint has been copied into this repository.

The useful general principles—pin an immutable source commit, identify each artifact explicitly, verify size and SHA-256, reject missing/unexpected/duplicate outputs and distinguish a completed build from a published release—are already represented in Brightdesk's own release manifest and artifact-audit implementation. Keep those Brightdesk-owned definitions authoritative.

## Required platform evidence

For a Brightdesk release, retain independent evidence for each supported platform and artifact type. Do not infer Windows, macOS or Linux support from a single build or from upstream ArtCraft binaries. Exact source commit, toolchain versions, package identity, installer/uninstaller behaviour, artifact size/hash and platform test outcome must refer to the same candidate release.

## Exclusions

Do not reuse upstream signing keys, certificates, release credentials, provider service configuration, automatic update hosts, download URLs or build outputs. Do not introduce upstream branding into Brightdesk installer metadata, package identifiers, application icons or release notes.

## Status

This is a source and process review only. Brightdesk's existing 11-target/66-artifact release acceptance model remains unchanged; no target is newly marked built, tested, signed, published or released by this document.