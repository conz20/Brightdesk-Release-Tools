# Brightdesk Security Policy

**Repository:** Brightdesk-Release-Tools  
**Owner model:** Owner-controlled; repository access requires explicit approval for this repository and task.

## Supported versions

The Brightdesk 0.1.0 release is in preparation. Security fixes are assessed against the default `main` branch and the exact affected commit. Every release-tool change must record the workflow and source revision it affects.

## Reporting a vulnerability

Do not publish vulnerability details, exploit steps, credentials, private data or unreleased security information in public issues, pull requests, discussions or commits.

- **Public repositories:** Use GitHub's **Security → Report a vulnerability** option only when it is visible and enabled. A `SECURITY.md` file alone does not enable private vulnerability reporting.
- **If private reporting is unavailable:** Request a private reporting route without technical details, exploit code, secrets or sensitive material.
- **Private repositories:** Use an owner-approved private channel. Never copy private build artifacts, signing material or release credentials to an unapproved external service.

No bug bounty or fixed response-time commitment is offered. Never attach personal information, tokens, signing keys or recovery codes.

## Scope and release integrity

This policy covers release orchestration, workflow permissions, build matrices, package manifests, checksums, software bills of materials, provenance, signature verification, release assets and update metadata.

- Build only from a recorded source commit and reviewed dependency lock.
- Generate and retain SHA-256 checksums and release provenance; do not describe either as a digital signature.
- Keep signing keys and certificates outside Git and outside Archives.
- Separate routine CI from publishing and signing. Require a deliberate owner-controlled release gate.
- Verify the actual artifact and signature before describing a package as signed or authentic.
- Never publish from an unreviewed or failing commit.

## Response and handling

- Treat reports as confidential and share details only with people explicitly approved by the project owner.
- Preserve the minimum non-sensitive evidence needed to investigate.
- Revoke or rotate exposed credentials; removing them from a later commit is not sufficient.
- Record the affected workflow, artifact, source commit, fix and verification.
- Coordinate public disclosure only after the issue and fix have been assessed.

## Repository access

A report, issue, pull request, fork or contribution does not grant repository access. CODEOWNERS requests review but does not enforce it unless a matching branch rule requires code-owner approval.

## Release controls

No signing credential or publishing permission may be embedded in source. No release should be marked complete until the exact-head gates, platform artifacts, checksums, licence notices, provenance and any applicable signature verification have passed.
