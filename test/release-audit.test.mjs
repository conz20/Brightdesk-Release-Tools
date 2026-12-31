import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, open, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXPECTED_PROJECTS,
  REQUIRED_ARTIFACTS,
  auditReleaseManifest
} from "../scripts/release-audit-core.mjs";

const SOURCE_COMMIT = "a".repeat(40);
const MINIMUM_OS_VERSIONS = Object.freeze({
  "windows-x64": "10.0.19045",
  "macos-universal": "13.0.0",
  "linux-x64": "6.1.0"
});


function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function createValidFixture() {
  const root = await mkdtemp(join(tmpdir(), "brightdesk-release-audit-"));
  const artifactsDirectory = join(root, "artifacts");
  await mkdir(artifactsDirectory);

  const repositories = [];
  for (const project of EXPECTED_PROJECTS) {
    const artifacts = [];
    for (const spec of REQUIRED_ARTIFACTS) {
      const file = `${project.toLowerCase()}-${spec.platform}${spec.extension}`;
      const content = Buffer.from(`${project}:${spec.platform}:${spec.format}:fixture`);
      await writeFile(join(artifactsDirectory, file), content);
      artifacts.push({
        platform: spec.platform,
        format: spec.format,
        file,
        sizeBytes: content.byteLength,
        sha256: sha256(content),
        minimumOsVersion: MINIMUM_OS_VERSIONS[spec.platform]
      });
    }
    repositories.push({
      name: project,
      version: "0.1.0",
      buildSource: { repository: "conz20/Brightdesk-suite", commit: SOURCE_COMMIT },
      artifacts
    });
  }

  return {
    root,
    artifactsDirectory,
    manifest: {
      schemaVersion: 1,
      releaseVersion: "0.1.0",
      createdAt: "2026-11-07T00:00:00.000Z",
      repositories
    }
  };
}

async function withFixture(run) {
  const fixture = await createValidFixture();
  try {
    await run(fixture);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
}

test("accepts all ten products plus the Suite with the full expected artifact matrix", async () => {
  await withFixture(async ({ manifest, artifactsDirectory }) => {
    const report = await auditReleaseManifest(manifest, { artifactsDirectory });

    assert.equal(report.ok, true, report.errors.join("\n"));
    assert.equal(report.projectCount, 11);
    assert.equal(report.expectedArtifactCount, 66);
    assert.equal(report.verifiedArtifactCount, 66);
    assert.deepEqual(report.errors, []);
  });
});

test("rejects missing or malformed build-source metadata", async () => {
  await withFixture(async ({ manifest }) => {
    delete manifest.repositories[0].buildSource;
    let report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some(message => message.includes("buildSource must be a JSON object")));

    manifest.repositories[0].buildSource = { repository: "not-a-repository", commit: SOURCE_COMMIT };
    report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some(message => message.includes("buildSource.repository")));

    manifest.repositories[0].buildSource = { repository: "conz20/Brightdesk-suite", commit: "bad" };
    report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some(message => message.includes("buildSource.commit")));
  });
});

test("does not report success when the artifact directory is omitted", async () => {
  await withFixture(async ({ manifest }) => {
    const report = await auditReleaseManifest(manifest);

    assert.equal(report.ok, false);
    assert.equal(report.verifiedArtifactCount, 0);
    assert.ok(report.errors.some(message => message.includes("Artifact directory is required for file verification")));
  });
});

test("reports missing projects and missing platform artifacts", async () => {
  await withFixture(async ({ manifest, artifactsDirectory }) => {
    manifest.repositories = manifest.repositories.filter((item) => item.name !== "Brightdesk-Forms");
    manifest.repositories[0].artifacts = manifest.repositories[0].artifacts.filter(
      (item) => !(item.platform === "linux-x64" && item.format === "deb")
    );

    const report = await auditReleaseManifest(manifest, { artifactsDirectory });

    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) => message.includes("Brightdesk-Forms")));
    assert.ok(report.errors.some((message) => message.includes("linux-x64/deb")));
  });
});

test("rejects unknown projects, duplicate repositories, invalid source commits and unsupported formats", async () => {
  await withFixture(async ({ manifest }) => {
    manifest.repositories[0].buildSource.commit = "not-a-commit";
    manifest.repositories[1].name = "Brightdesk-Unknown";
    manifest.repositories.push({ ...manifest.repositories[2] });
    manifest.repositories[3].artifacts[0].format = "portable-executable";

    const report = await auditReleaseManifest(manifest);

    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) => message.includes("buildSource.commit")));
    assert.ok(report.errors.some((message) => message.includes("Brightdesk-Unknown")));
    assert.ok(report.errors.some((message) => message.toLowerCase().includes("duplicate repository")));
    assert.ok(report.errors.some((message) => message.includes("unsupported artifact")));
  });
});

test("rejects a target version that differs from the Suite release version", async () => {
  await withFixture(async ({ manifest }) => {
    manifest.repositories[1].version = "1.0.0";
    const report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some(message =>
      message.includes("Brightdesk-Pages version must match releaseVersion 0.1.0")
    ));
  });
});

test("detects artifact size and SHA-256 mismatches and unlisted files", async () => {
  await withFixture(async ({ manifest, artifactsDirectory }) => {
    const artifact = manifest.repositories[0].artifacts[0];
    await writeFile(join(artifactsDirectory, artifact.file), "tampered");
    await writeFile(join(artifactsDirectory, "unlisted-extra.bin"), "extra");

    const report = await auditReleaseManifest(manifest, { artifactsDirectory });

    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) => message.includes("size mismatch")));
    assert.ok(report.errors.some((message) => message.includes("SHA-256 mismatch")));
    assert.ok(report.errors.some((message) => message.includes("unlisted-extra.bin")));
  });
});

test("rejects path traversal and symbolic-link artifacts", async () => {
  await withFixture(async ({ manifest, artifactsDirectory, root }) => {
    manifest.repositories[0].artifacts[0].file = "../outside.exe";
    const target = join(root, "outside.pkg");
    await writeFile(target, "outside");
    const linkedName = "linked-installer.pkg";
    await symlink(target, join(artifactsDirectory, linkedName));
    manifest.repositories[0].artifacts[1].file = linkedName;

    const report = await auditReleaseManifest(manifest, { artifactsDirectory });

    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) => message.includes("unsafe artifact filename")));
    assert.ok(report.errors.some((message) => message.includes("symbolic link")));
  });
});


test("requires an actual RFC 3339 date-time rather than any Date.parse-compatible string", async () => {
  await withFixture(async ({ manifest }) => {
    for (const value of [
      "November 7, 2026 00:00:00 UTC",
      "2026-02-30T00:00:00Z",
      "2026-11-07T25:00:00Z",
      "2026-11-07T00:00:00"
    ]) {
      manifest.createdAt = value;
      const report = await auditReleaseManifest(manifest);
      assert.ok(report.errors.some((message) => message.includes("RFC 3339")), value);
    }
  });
});

test("rejects Windows-reserved device names as artifact filenames on every platform", async () => {
  await withFixture(async ({ manifest }) => {
    for (const value of ["CON.exe", "nul.dmg", "COM1.zip", "LPT³.deb", "CLOCK$.pkg", "trailing."]) {
      manifest.repositories[0].artifacts[0].file = value;
      const report = await auditReleaseManifest(manifest);
      assert.ok(report.errors.some((message) => message.includes("unsafe artifact filename")), value);
    }
  });
});


test("rejects undeclared properties at manifest, repository and artifact levels", async () => {
  await withFixture(async ({ manifest }) => {
    manifest.unreviewed = true;
    let report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some((message) => message.includes("Manifest contains unsupported property: unreviewed")));

    delete manifest.unreviewed;
    manifest.repositories[0].unreviewed = true;
    report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some((message) => message.includes("Brightdesk-suite contains unsupported property: unreviewed")));

    delete manifest.repositories[0].unreviewed;
    manifest.repositories[0].buildSource.unreviewed = true;
    report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some((message) => message.includes("Brightdesk-suite buildSource contains unsupported property: unreviewed")));

    delete manifest.repositories[0].buildSource.unreviewed;
    manifest.repositories[0].artifacts[0].signature = { algorithm: "sha256" };
    report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some((message) => message.includes("Brightdesk-suite artifact contains unsupported property: signature")));
  });
});


test("rejects an artifact replaced by a symlink after metadata inspection", async (t) => {
  if (process.platform === "win32") return t.skip("Symlink replacement is covered on POSIX runners.");
  await withFixture(async ({ manifest, artifactsDirectory, root }) => {
    const artifact = manifest.repositories[0].artifacts[0];
    const artifactPath = join(artifactsDirectory, artifact.file);
    const outsidePath = join(root, "replacement-outside.bin");
    await writeFile(outsidePath, "replacement content with a different size");
    let replaced = false;

    const report = await auditReleaseManifest(manifest, {
      artifactsDirectory,
      openArtifact: async (filePath, flags) => {
        if (filePath === artifactPath && !replaced) {
          await unlink(filePath);
          await symlink(outsidePath, filePath);
          replaced = true;
        }
        return open(filePath, flags);
      }
    });

    assert.equal(replaced, true);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) =>
      message.includes("Could not read artifact") || message.includes("changed during verification")
    ));
  });
});

test("CLI prints a machine-readable success report for a complete release bundle", async () => {
  await withFixture(async ({ manifest, artifactsDirectory, root }) => {
    const manifestPath = join(root, "release-manifest.json");
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    const cliPath = fileURLToPath(new URL("../scripts/release-audit.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cliPath, manifestPath, artifactsDirectory], { encoding: "utf8" });

    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.projectCount, 11);
    assert.equal(report.verifiedArtifactCount, 66);
  });
});

test("CLI exits non-zero and prints a failure report when a release artifact is tampered", async () => {
  await withFixture(async ({ manifest, artifactsDirectory, root }) => {
    const manifestPath = join(root, "release-manifest.json");
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    const artifact = manifest.repositories[0].artifacts[0];
    await writeFile(join(artifactsDirectory, artifact.file), "tampered release file");
    const cliPath = fileURLToPath(new URL("../scripts/release-audit.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cliPath, manifestPath, artifactsDirectory], { encoding: "utf8" });

    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) => message.includes("size mismatch")));
    assert.ok(report.errors.some((message) => message.includes("SHA-256 mismatch")));
  });
});

test("CLI reports usage and exits with status 2 when its arguments are missing", () => {
  const cliPath = fileURLToPath(new URL("../scripts/release-audit.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [cliPath], { encoding: "utf8" });

  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: npm run audit/);
});


test("accepts valid SemVer identifiers and rejects malformed prerelease/build identifiers", async () => {
  const schemaPath = fileURLToPath(new URL("../schemas/release-manifest.schema.json", import.meta.url));
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  const releaseVersionPattern = new RegExp(schema.properties.releaseVersion.pattern);
  const repositoryVersionPattern = new RegExp(schema.$defs.repository.properties.version.pattern);

  await withFixture(async ({ manifest, artifactsDirectory }) => {
    const invalidVersions = [
      "1.2.3-01",
      "1.2.3-0.01",
      "1.2.3-alpha..beta",
      "1.2.3+build..7"
    ];

    for (const version of invalidVersions) {
      manifest.releaseVersion = version;
      let report = await auditReleaseManifest(manifest);

      assert.ok(
        report.errors.some((message) => message.includes("releaseVersion must be a valid semantic version")),
        `audit accepted invalid release version: ${version}`
      );
      assert.equal(releaseVersionPattern.test(version), false, `schema accepted invalid release version: ${version}`);
      assert.equal(repositoryVersionPattern.test(version), false, `schema accepted invalid product version: ${version}`);

      manifest.releaseVersion = "0.1.0";
      manifest.repositories[0].version = version;
      report = await auditReleaseManifest(manifest);
      assert.ok(
        report.errors.some((message) => message.includes("Brightdesk-suite version must be a valid semantic version")),
        `audit accepted invalid repository version: ${version}`
      );
    }

    const validVersion = "1.2.3-alpha.1+build.007";
    manifest.releaseVersion = validVersion;
    for (const repository of manifest.repositories) repository.version = validVersion;
    assert.equal(releaseVersionPattern.test(validVersion), true);
    assert.equal(repositoryVersionPattern.test(validVersion), true);
    assert.equal((await auditReleaseManifest(manifest, { artifactsDirectory })).ok, true);
  });
});

test("rejects a symbolic-link artifact directory instead of auditing its target", async (t) => {
  if (process.platform === "win32") return t.skip("Directory symlink checks are covered on POSIX runners.");
  await withFixture(async ({ manifest, root, artifactsDirectory }) => {
    const alias = join(root, "artifacts-link");
    await symlink(artifactsDirectory, alias, "dir");

    const report = await auditReleaseManifest(manifest, { artifactsDirectory: alias });

    assert.equal(report.ok, false);
    assert.ok(report.errors.some((message) => message.includes("Artifact directory must not be a symbolic link")));
    assert.equal(report.verifiedArtifactCount, 0);
  });
});

test("CLI rejects a symbolic-link manifest before reading it", async (t) => {
  if (process.platform === "win32") return t.skip("File symlink checks are covered on POSIX runners.");
  await withFixture(async ({ manifest, root, artifactsDirectory }) => {
    const actualManifestPath = join(root, "actual-release-manifest.json");
    const manifestPath = join(root, "release-manifest.json");
    await writeFile(actualManifestPath, JSON.stringify(manifest, null, 2));
    await symlink(actualManifestPath, manifestPath, "file");

    const cliPath = fileURLToPath(new URL("../scripts/release-audit.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cliPath, manifestPath, artifactsDirectory], { encoding: "utf8" });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /manifest file must not be a symbolic link/i);
  });
});

test("release manifest filename schema rejects names the auditor considers unsafe", async () => {
  const schemaPath = fileURLToPath(new URL("../schemas/release-manifest.schema.json", import.meta.url));
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  const sourceRepositoryPattern = new RegExp(schema.$defs.repository.properties.buildSource.properties.repository.pattern);
  const sourceCommitPattern = new RegExp(schema.$defs.repository.properties.buildSource.properties.commit.pattern);
  assert.equal(sourceRepositoryPattern.test("conz20/Brightdesk-suite"), true);
  assert.equal(sourceRepositoryPattern.test("not-a-repository"), false);
  assert.equal(sourceCommitPattern.test(SOURCE_COMMIT), true);
  assert.equal(sourceCommitPattern.test("bad"), false);
  const filenamePattern = new RegExp(schema.$defs.artifact.properties.file.pattern);
  const invalidFilenames = [
    "CON.exe",
    "nul.dmg",
    "COM1.zip",
    "LPT³.deb",
    "CLOCK$.pkg",
    "trailing.",
    "trailing ",
    "bad:name.exe",
    "bad|name.exe",
    "bad?name.exe",
    "nested/file.exe",
    "nested\\\\file.exe"
  ];

  for (const filename of invalidFilenames) {
    assert.equal(filenamePattern.test(filename), false, `schema accepted unsafe filename: ${filename}`);
  }

  for (const filename of ["Brightdesk-suite-setup.exe", "Brightdesk Suite setup.exe"]) {
    assert.equal(filenamePattern.test(filename), true, `schema rejected safe filename: ${filename}`);
  }
});

test("auditor requires a valid minimum OS version on every signed artifact", async () => {
  await withFixture(async ({ manifest }) => {
    delete manifest.repositories[0].artifacts[0].minimumOsVersion;
    const missing = await auditReleaseManifest(manifest);
    assert.ok(missing.errors.some(message => message.includes("minimumOsVersion must be a valid numeric OS version")));

    for (const value of ["", "10.0.19045-beta", "01.2.3", "1.2.3.4.5"]) {
      manifest.repositories[0].artifacts[0].minimumOsVersion = value;
      const report = await auditReleaseManifest(manifest);
      assert.ok(report.errors.some(message => message.includes("minimumOsVersion must be a valid numeric OS version")), value);
    }
  });
});

test("auditor rejects inconsistent minimum OS versions across formats and release targets", async () => {
  await withFixture(async ({ manifest }) => {
    manifest.repositories[0].artifacts.find(artifact => artifact.platform === "macos-universal").minimumOsVersion = "14.0";
    let report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some(message => message.includes("minimumOsVersion must be consistent for platform macos-universal")));

    manifest.repositories[0].artifacts.find(artifact => artifact.platform === "macos-universal").minimumOsVersion = MINIMUM_OS_VERSIONS["macos-universal"];
    manifest.repositories.find(repository => repository.name === "Brightdesk-Pages").artifacts
      .find(artifact => artifact.platform === "windows-x64").minimumOsVersion = "10.0.22000";
    report = await auditReleaseManifest(manifest);
    assert.ok(report.errors.some(message => message.includes("minimumOsVersion must be consistent for platform windows-x64")));
  });
});

test("signed manifest schema requires a numeric minimum OS version on every artifact", async () => {
  const schemaPath = fileURLToPath(new URL("../schemas/release-manifest.schema.json", import.meta.url));
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  const artifact = schema.$defs.artifact;
  assert.ok(artifact.required.includes("minimumOsVersion"));
  const pattern = new RegExp(artifact.properties.minimumOsVersion.pattern);
  for (const valid of ["10.0.19045", "13.0.0", "6.1.0"]) assert.equal(pattern.test(valid), true, valid);
  for (const invalid of ["10.0.19045-beta", "01.2.3", "6.1.0-52-generic"]) assert.equal(pattern.test(invalid), false, invalid);
});
