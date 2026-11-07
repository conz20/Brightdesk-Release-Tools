# Brightdesk Release Tools

Release engineering and verification tooling for the Brightdesk product family.

> **Status:** Repository bootstrap. The release-tooling implementation is not yet present.

## Purpose

Brightdesk Release Tools is intended to provide reusable, auditable tooling for preparing and verifying Brightdesk releases. It supports the Brightdesk Office Suite and the ten independently maintained product repositories without replacing their source code or taking ownership of product functionality.

## Product scope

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

Brightdesk Office Suite coordinates the ten products and owns the customer-facing suite release. Brightdesk Release Tools is engineering infrastructure, not an eleventh customer product.

## Planned responsibilities

- Release preparation and version-consistency checks across the Suite and ten products.
- Installer and archive inventory validation for Windows, macOS and Linux.
- Artifact filename, file-type, size and SHA-256 checksum verification.
- Release manifest generation with exact repository names, source commit SHAs, versions and platform targets.
- Validation that expected product installers and Suite installers are present before a release can be approved.
- Release evidence and audit-report generation.
- Safe, explicit approval gates before signing, publishing, tagging or promoting artifacts.
- Reusable release scripts and workflow integration through reviewed, versioned interfaces.

These are planned responsibilities. Their presence in this README does not mean that the scripts, workflows, packages or release services have been implemented.

## Platform targets

The intended package matrix is:

| Platform | Expected package formats |
|---|---|
| Windows x64 | NSIS installer (.exe) |
| macOS universal | DMG (.dmg), package installer (.pkg), archive (.zip) |
| Linux x64 | AppImage (.AppImage), Debian package (.deb) |

Configured package targets are not proof of a successful native build, installation or runtime test. Evidence must identify the exact source commit, operating system, architecture, artifact and test result.

## Architecture boundaries

- Product source, tests and product-specific release decisions remain in each product repository.
- Brightdesk Office Suite remains the source of truth for its customer-facing integrated experience and suite version.
- Brightdesk Release Tools may coordinate release validation; it must not copy product source or silently override product versions.
- All AI models, prompts, agents, provider integrations and AI-specific orchestration belong in private Brightdesk-AI. This repository must not become an AI runtime dependency.
- Shared native engine source and contracts are owned through the approved Brightdesk Engine architecture; release tooling consumes documented outputs rather than maintaining a competing engine.
- Reusable non-AI GitHub Actions belong in Brightdesk-Common-Actions when they are genuinely shared.

## Safety and cost requirements

- Keep this repository private.
- Preserve existing product source, languages, lockfiles and release history.
- Use reviewed feature branches and pull requests.
- Use existing no-cost private self-hosted runners; do not introduce paid runners, subscriptions, metered APIs or external paid release services.
- Pin third-party workflow actions to immutable commit SHAs.
- Never commit credentials, signing keys, tokens or private configuration.
- Do not publish releases, create public tags, sign installers or promote artifacts without the owner's explicit approval.
- A queued, skipped, stale, missing or inaccessible check is not a passing check.
- Never delete existing user data as part of package installation, repair or removal.

## Initial implementation sequence

1. Confirm the release manifest schema and ownership of version fields.
2. Add tests for the expected ten-product plus Suite artifact matrix.
3. Implement read-only artifact inventory and checksum verification.
4. Add deterministic release evidence reports tied to exact source SHAs.
5. Integrate the tooling with existing Suite/product workflows through reviewed changes.
6. Add explicit approval gates and verify that normal CI cannot publish accidentally.
7. Validate the release process on the available no-cost native runners.

## Acceptance criteria

This repository is not considered operational until it contains:

- Implemented source code and documented commands.
- Automated tests for valid, missing, unexpected and tampered artifacts.
- A versioned release manifest/schema with compatibility tests.
- Security checks for workflow permissions and publication boundaries.
- Successful current-head CI on the repository's pinned toolchain.
- At least one real consumer workflow using the tooling through a reviewed integration.
- Evidence from native Windows, macOS and Linux release verification before claiming full cross-platform support.

## Development

No executable release tooling is currently provided by this bootstrap. Add implementation in small reviewed changes, write regression tests before changing behavior, document the actual commands and update this README when verified capabilities change.

For the overall repository map, ownership boundaries and integration sequence, see the [Brightdesk Developer Ecosystem Architecture](https://github.com/connormolloy12/Brightdesk-suite/blob/main/docs/DEVELOPER_ECOSYSTEM_ARCHITECTURE.md) and the [Brightdesk master delivery tracker](https://github.com/connormolloy12/Brightdesk-suite/issues/92).
