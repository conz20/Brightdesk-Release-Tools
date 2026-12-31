# Release SBOM and provenance generation

This utility creates local software inventories for a **candidate release whose manifest and all 66 artifacts have already passed the read-only Release Tools audit**.

## Run

From the repository root:

```sh
node scripts/create-release-sbom.mjs \
  --manifest /absolute/path/to/release-manifest.json \
  --artifacts /absolute/path/to/release-artifacts \
  --output /absolute/path/to/new-sbom-output-directory
```

The output directory must be new and outside the artifact source tree. The utility refuses to overwrite existing evidence, refuse a symbolic-link output parent, or write into/above the artifact source directory.

The default executable is `syft`; an alternate executable path can be supplied with `--syft` or `SYFT_BINARY`. The executable must report the approved **Syft 1.58.0** version. The utility never downloads or installs Syft itself.

## Outputs

For release version `0.1.0`, the directory contains:

- `brightdesk-release-0.1.0.spdx.json` — SPDX JSON software inventory.
- `brightdesk-release-0.1.0.cdx.json` — CycloneDX JSON software inventory.
- `brightdesk-release-0.1.0.provenance.json` — an unsigned local record linking the two SBOM file hashes to the validated manifest, source repository commits and all 66 artifact file hashes/sizes.

The provenance file explicitly records `signed: false` and `published: false`. It is evidence for review, not a signature, attestation, publication or release approval.

## Safety and ownership

- The manifest is opened through the existing no-follow, regular-file, size-bounded reader.
- The manifest and artifact directory must pass the existing read-only release audit, including all 11 repositories, all 66 expected artifacts, file types, sizes and SHA-256 digests.
- Syft is invoked without a shell against the local artifact directory only. Source artifact files are read-only; SBOM output is written to the separately selected new output directory.
- SPDX and CycloneDX output formats are checked before the provenance record is written. A partial output directory is removed if generation fails.
- No customer application is changed or given a runtime dependency.
- This utility does not build installers, sign manifests, create attestations, upload files, create releases, tag Git refs, publish packages or promote releases.

The CI test uses a deterministic fake Syft process. Real Syft generation should be run only against the owner-approved exact candidate artifact directory, and the generated inventory should be reviewed before any separate signing or release decision.
