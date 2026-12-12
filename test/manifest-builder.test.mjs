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
import { createReleaseManifest } from "../scripts/release-manifest-builder.mjs";

const SOURCE_COMMIT = "a".repeat(40);
const CREATED_AT = "2026-12-08T10:00:00Z";

function minimumOsFor(platform) {
  return ({
    "windows-x64": "10.0.19045",
    "macos-universal": "13.0.0",
    "linux-x64": "6.1.0"
  })[platform];
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function createValidInputFixture() {
  const root = await mkdtemp(join(tmpdir(), "brightdesk-manifest-builder-"));
  const artifactsDirectory = join(root, "artifacts");
  await mkdir(artifactsDirectory);

  const repositories = [];
  for (const project of EXPECTED_PROJECTS) {
    const artifacts = [];
    for (const specification of REQUIRED_ARTIFACTS) {
      const safeProject = project.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const file = `${safeProject}-${specification.format}${specification.extension}`;
      const content = Buffer.from(`${project}:${specification.platform}:${specification.format}:fixture`);
      await writeFile(join(artifactsDirectory, file), content);
      artifacts.push({
        platform: specification.platform,
        format: specification.format,
        file,
        minimumOsVersion: minimumOsFor(specification.platform)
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
    input: {
      schemaVersion: 1,
      releaseVersion: "0.1.0",
      createdAt: CREATED_AT,
      repositories
    }
  };
}

async function withFixture(run) {
  const fixture = await createValidInputFixture();
  try {
    await run(fixture);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
}

test("creates a complete 11-repository manifest from the actual 66 artifact files", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const manifest = await createReleaseManifest(input, { artifactsDirectory });
    const report = await auditReleaseManifest(manifest, { artifactsDirectory });

    assert.equal(report.ok, true, report.errors.join("\n"));
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.createdAt, CREATED_AT);
    assert.equal(report.projectCount, 11);
    assert.equal(report.expectedArtifactCount, 66);
    assert.equal(report.manifestArtifactCount, 66);
    assert.equal(report.verifiedArtifactCount, 66);

    assert.deepEqual(manifest.repositories[0].buildSource, {
      repository: "conz20/Brightdesk-suite",
      commit: SOURCE_COMMIT
    });
    assert.ok(manifest.repositories.every(repository => repository.buildSource.commit === SOURCE_COMMIT));

    const first = manifest.repositories[0].artifacts[0];
    assert.equal(first.minimumOsVersion, minimumOsFor(first.platform));
    const bytes = await readFile(join(artifactsDirectory, first.file));
    assert.equal(first.sizeBytes, bytes.byteLength);
    assert.equal(first.sha256, sha256(bytes));
  });
});

test("normalizes repository and artifact ordering to the canonical release matrix", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    input.repositories.reverse();
    for (const repository of input.repositories) repository.artifacts.reverse();

    const manifest = await createReleaseManifest(input, { artifactsDirectory });

    assert.deepEqual(manifest.repositories.map(repository => repository.name), EXPECTED_PROJECTS);
    for (const repository of manifest.repositories) {
      assert.deepEqual(
        repository.artifacts.map(artifact => `${artifact.platform}/${artifact.format}`),
        REQUIRED_ARTIFACTS.map(artifact => `${artifact.platform}/${artifact.format}`)
      );
    }
  });
});

test("rejects missing, duplicate and unknown repositories before creating a manifest", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const missing = structuredClone(input);
    missing.repositories.pop();
    await assert.rejects(
      createReleaseManifest(missing, { artifactsDirectory }),
      /exactly 11 repositories|missing required repository/i
    );

    const duplicate = structuredClone(input);
    duplicate.repositories[10].name = duplicate.repositories[0].name;
    await assert.rejects(
      createReleaseManifest(duplicate, { artifactsDirectory }),
      /duplicate repository/i
    );

    const unknown = structuredClone(input);
    unknown.repositories[0].name = "Brightdesk-Unknown";
    await assert.rejects(
      createReleaseManifest(unknown, { artifactsDirectory }),
      /unknown Brightdesk repository/i
    );
  });
});

test("input and output schemas enforce the same numeric minimum OS version contract", async () => {
  const inputSchema = JSON.parse(await readFile(
    new URL("../schemas/release-manifest-input.schema.json", import.meta.url),
    "utf8"
  ));
  const outputSchema = JSON.parse(await readFile(
    new URL("../schemas/release-manifest.schema.json", import.meta.url),
    "utf8"
  ));

  for (const schema of [inputSchema, outputSchema]) {
    const artifact = schema.$defs.artifact;
    assert.ok(artifact.required.includes("minimumOsVersion"));
    const pattern = new RegExp(artifact.properties.minimumOsVersion.pattern);
    for (const value of ["10", "10.0", "10.0.19045", "10.0.19045.4046"]) {
      assert.equal(pattern.test(value), true, value);
    }
    for (const value of ["Windows 10", "Ubuntu 22.04", "01.0", "10..0", "10.0.0.0.1", ""]) {
      assert.equal(pattern.test(value), false, value);
    }
  }

  assert.equal(
    inputSchema.$defs.artifact.properties.minimumOsVersion.pattern,
    outputSchema.$defs.artifact.properties.minimumOsVersion.pattern
  );
});

test("requires explicit consistent minimum OS metadata for all platform artifacts", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const missing = structuredClone(input);
    delete missing.repositories[0].artifacts[0].minimumOsVersion;
    await assert.rejects(
      createReleaseManifest(missing, { artifactsDirectory }),
      /minimumOsVersion must be a numeric dotted OS version/i
    );

    const empty = structuredClone(input);
    empty.repositories[0].artifacts[0].minimumOsVersion = "  ";
    await assert.rejects(
      createReleaseManifest(empty, { artifactsDirectory }),
      /minimumOsVersion must be a numeric dotted OS version/i
    );

    const inconsistent = structuredClone(input);
    inconsistent.repositories[0].artifacts[1].minimumOsVersion = "13.1.0";
    await assert.rejects(
      createReleaseManifest(inconsistent, { artifactsDirectory }),
      /same minimumOsVersion/i
    );
  });
});

test("rejects missing, duplicate and unsupported artifact formats", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const missing = structuredClone(input);
    missing.repositories[0].artifacts.pop();
    await assert.rejects(
      createReleaseManifest(missing, { artifactsDirectory }),
      /exactly 6 artifacts|missing required artifact/i
    );

    const duplicate = structuredClone(input);
    duplicate.repositories[0].artifacts[5] = structuredClone(duplicate.repositories[0].artifacts[0]);
    await assert.rejects(
      createReleaseManifest(duplicate, { artifactsDirectory }),
      /duplicate artifact/i
    );

    const unsupported = structuredClone(input);
    unsupported.repositories[0].artifacts[0].format = "portable-executable";
    await assert.rejects(
      createReleaseManifest(unsupported, { artifactsDirectory }),
      /unsupported artifact/i
    );
  });
});

test("rejects malformed source metadata and undeclared properties", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const badCommit = structuredClone(input);
    badCommit.repositories[0].buildSource.commit = "not-a-commit";
    await assert.rejects(
      createReleaseManifest(badCommit, { artifactsDirectory }),
      /buildSource.commit must be a 40-character Git commit SHA/i
    );

    const badSourceRepository = structuredClone(input);
    badSourceRepository.repositories[0].buildSource.repository = "missing-owner";
    await assert.rejects(
      createReleaseManifest(badSourceRepository, { artifactsDirectory }),
      /buildSource.repository must be a GitHub owner\/repository name/i
    );

    const missingBuildSource = structuredClone(input);
    delete missingBuildSource.repositories[0].buildSource;
    await assert.rejects(
      createReleaseManifest(missingBuildSource, { artifactsDirectory }),
      /buildSource must be a JSON object/i
    );

    const badVersion = structuredClone(input);
    badVersion.repositories[0].version = "01.0.0";
    await assert.rejects(
      createReleaseManifest(badVersion, { artifactsDirectory }),
      /valid semantic version/i
    );

    const extra = structuredClone(input);
    extra.repositories[0].unreviewed = true;
    await assert.rejects(
      createReleaseManifest(extra, { artifactsDirectory }),
      /unsupported property/i
    );
  });
});

test("rejects a target installer version that differs from releaseVersion", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    input.repositories[1].version = "1.0.0";
    await assert.rejects(
      createReleaseManifest(input, { artifactsDirectory }),
      /Brightdesk-Pages version must match releaseVersion 0.1.0/i
    );
  });
});

test("rejects unsafe artifact paths and incorrect filename extensions", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    for (const filename of ["../outside.exe", "nested/file.exe", "CON.exe", "bad:name.exe", "trailing."]) {
      const invalid = structuredClone(input);
      invalid.repositories[0].artifacts[0].file = filename;
      await assert.rejects(
        createReleaseManifest(invalid, { artifactsDirectory }),
        /unsafe artifact filename|unsafe artifact path/i,
        filename
      );
    }

    const wrongExtension = structuredClone(input);
    wrongExtension.repositories[0].artifacts[0].file = "wrong.pkg";
    await assert.rejects(
      createReleaseManifest(wrongExtension, { artifactsDirectory }),
      /must end with \.exe/i
    );
  });
});

test("rejects a missing artifact file", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const missing = structuredClone(input);
    const missingName = missing.repositories[0].artifacts[0].file;
    await unlink(join(artifactsDirectory, missingName));
    await assert.rejects(
      createReleaseManifest(missing, { artifactsDirectory }),
      /missing artifact file/i
    );
  });
});

test("rejects an empty artifact file", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    const empty = structuredClone(input);
    const emptyName = empty.repositories[1].artifacts[0].file;
    await writeFile(join(artifactsDirectory, emptyName), "");
    await assert.rejects(
      createReleaseManifest(empty, { artifactsDirectory }),
      /empty artifact file/i
    );
  });
});

test("rejects symbolic links and files replaced after metadata inspection", async (t) => {
  if (process.platform === "win32") return t.skip("Symlink checks are covered on POSIX runners.");

  await withFixture(async ({ input, artifactsDirectory, root }) => {
    const linked = structuredClone(input);
    const name = linked.repositories[0].artifacts[0].file;
    const outside = join(root, "outside-installer.exe");
    await writeFile(outside, "outside");
    await unlink(join(artifactsDirectory, name));
    await symlink(outside, join(artifactsDirectory, name));

    await assert.rejects(
      createReleaseManifest(linked, { artifactsDirectory }),
      /symbolic link|could not open artifact/i
    );
  });

  await withFixture(async ({ input, artifactsDirectory, root }) => {
    const name = input.repositories[0].artifacts[0].file;
    const artifactPath = join(artifactsDirectory, name);
    const outside = join(root, "replacement.exe");
    await writeFile(outside, "replacement content");
    let replaced = false;

    await assert.rejects(
      createReleaseManifest(input, {
        artifactsDirectory,
        openArtifact: async (filePath, flags) => {
          if (!replaced && filePath === artifactPath) {
            await unlink(filePath);
            await symlink(outside, filePath);
            replaced = true;
          }
          return open(filePath, flags);
        }
      }),
      /symbolic link|could not open artifact|changed during/i
    );
    assert.equal(replaced, true);
  });
});

test("rejects directories and unlisted files in the artifact directory", async () => {
  await withFixture(async ({ input, artifactsDirectory }) => {
    await writeFile(join(artifactsDirectory, "unlisted.bin"), "extra");
    await assert.rejects(
      createReleaseManifest(input, { artifactsDirectory }),
      /unlisted artifact file/i
    );
  });

  await withFixture(async ({ input, artifactsDirectory }) => {
    await mkdir(join(artifactsDirectory, "unexpected-folder"));
    await assert.rejects(
      createReleaseManifest(input, { artifactsDirectory }),
      /unexpected directory/i
    );
  });
});

test("CLI creates a manifest file outside the audited artifact directory", async () => {
  await withFixture(async ({ input, artifactsDirectory, root }) => {
    const inputPath = join(root, "release-manifest-input.json");
    const outputPath = join(root, "release-manifest.json");
    await writeFile(inputPath, JSON.stringify(input, null, 2));

    const cliPath = fileURLToPath(new URL("../scripts/release-manifest-builder.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cliPath, inputPath, artifactsDirectory, outputPath], {
      encoding: "utf8"
    });

    assert.equal(result.status, 0, result.stderr);
    const manifest = JSON.parse(await readFile(outputPath, "utf8"));
    const report = await auditReleaseManifest(manifest, { artifactsDirectory });
    assert.equal(report.ok, true, report.errors.join("\n"));
    assert.equal(report.verifiedArtifactCount, 66);
  });
});

test("CLI refuses to write its generated manifest into the artifact directory", async () => {
  await withFixture(async ({ input, artifactsDirectory, root }) => {
    const inputPath = join(root, "release-manifest-input.json");
    await writeFile(inputPath, JSON.stringify(input, null, 2));

    const cliPath = fileURLToPath(new URL("../scripts/release-manifest-builder.mjs", import.meta.url));
    const result = spawnSync(
      process.execPath,
      [cliPath, inputPath, artifactsDirectory, join(artifactsDirectory, "release-manifest.json")],
      { encoding: "utf8" }
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /outside the artifact directory/i);
  });
});

test("CLI does not overwrite or delete an existing manifest output", async () => {
  await withFixture(async ({ input, artifactsDirectory, root }) => {
    const inputPath = join(root, "release-manifest-input.json");
    const outputPath = join(root, "release-manifest.json");
    const existingContent = '{"owner":"keep-this-file"}\n';
    await writeFile(inputPath, JSON.stringify(input, null, 2));
    await writeFile(outputPath, existingContent);

    const cliPath = fileURLToPath(new URL("../scripts/release-manifest-builder.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cliPath, inputPath, artifactsDirectory, outputPath], {
      encoding: "utf8"
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /already exists/i);
    assert.equal(await readFile(outputPath, "utf8"), existingContent);
  });
});

test("CLI reports usage and exits with status 2 when its arguments are missing", () => {
  const cliPath = fileURLToPath(new URL("../scripts/release-manifest-builder.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [cliPath], { encoding: "utf8" });

  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: npm run manifest:create/);
});
