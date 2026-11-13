# Brightdesk Release Tools

Brightdesk Release Tools is private engineering infrastructure for reproducible release verification. It supports Brightdesk Suite and the ten product repositories; it is not an eleventh customer product.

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

Brightdesk Suite coordinates those ten products and owns the customer-facing suite release. Product source, product versions and product-specific release decisions remain in their owning repositories.

## Intended release artifact matrix

The release target is six artifacts for each of the Suite and ten products: 11 repositories and 66 artifacts in total.

| Platform | Required formats |
|---|---|
| Windows x64 | NSIS installer (.exe) |
| macOS universal | DMG (.dmg), package installer (.pkg), archive (.zip) |
| Linux x64 | AppImage (.AppImage), Debian package (.deb) |

Configured formats and synthetic test fixtures are not proof that real installers have been built, signed, installed or tested.

## Current status

The `main` branch currently contains this repository scope document only. The separate draft implementation is in [PR #1](https://github.com/conz20/Brightdesk-Release-Tools/pull/1).

That draft adds:

- A versioned release-manifest JSON Schema.
- A read-only audit CLI for exactly the Suite plus ten approved products.
- Checks for repository identity, semantic versions, exact 40-character source commit SHAs and RFC 3339 timestamps.
- Validation of the six expected platform/format combinations per repository.
- Safe filenames, positive file sizes and SHA-256 checks.
- Rejection of missing, unexpected, duplicate, unsafe, symbolic-link and non-regular artifacts.
- Machine-readable audit output and non-zero exit codes for invalid or incomplete bundles.

The current draft implementation has passed its exact-head macOS ARM64 CI run, including its regression tests and schema checks. It has not been merged into `main`.

## What the tool does not do

The audit is read-only. It does not:

- Build or modify installers.
- Compare manifest source SHAs or versions against live repository state.
- Sign, notarise or install artifacts.
- Test native Windows, macOS or Linux installation, upgrade, repair or uninstall behaviour.
- Upload, tag, publish, deploy or promote releases.

The test fixtures are synthetic. No real Brightdesk installer bundle has yet been audited by this tool, and at least one reviewed consumer-workflow integration remains outstanding.

## Safety, privacy and cost boundaries

- Keep this repository private.
- Use existing no-cost private runners; do not introduce paid runners, subscriptions, metered APIs or external paid release services.
- Pin third-party workflow actions to immutable commit SHAs.
- Never commit credentials, signing keys, tokens or private configuration.
- Do not publish releases, create public tags, sign installers or promote artifacts without explicit owner approval.
- A queued, skipped, stale, missing or inaccessible check is not a passing check.
- Never delete existing user data during installation, repair or removal.

All AI models, prompts, agents, provider integrations and AI-specific orchestration remain in private Brightdesk-AI. This repository must not become an AI runtime dependency.

## Development

The implementation branch uses Node.js 24.22.2 and documents:

~~~sh
npm test
npm run audit -- <release-manifest.json> <artifact-directory>
~~~

These commands apply to the implementation branch, not to the current `main` branch until that implementation is reviewed and merged.

Use feature branches and pull requests. Keep audit results tied to exact source commits, verify the native installer matrix independently, and retain explicit approval gates before any release publication or promotion.
