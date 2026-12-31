import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReleaseSboms } from "../scripts/create-release-sbom.mjs";

const PROJECTS = [
  "Brightdesk-suite", "Brightdesk-Pages", "Brightdesk-Sheets", "Brightdesk-Decks",
  "Brightdesk-Notes", "Brightdesk-Database", "Brightdesk-Forms", "Brightdesk-Lists",
  "Brightdesk-Planner", "Brightdesk-To-Do", "Brightdesk-Workspace"
];
const SPECS = [
  ["windows-x64", "nsis", ".exe"],
  ["macos-universal", "dmg", ".dmg"],
  ["macos-universal", "pkg", ".pkg"],
  ["macos-universal", "zip", ".zip"],
  ["linux-x64", "appimage", ".AppImage"],
  ["linux-x64", "deb", ".deb"]
];

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "brightdesk-release-sbom-"));
  const artifactsDirectory = join(root, "artifacts");
  await mkdir(artifactsDirectory);
  const repositories = [];

  for (const project of PROJECTS) {
    const artifacts = [];
    for (const [platform, format, extension] of SPECS) {
      const file = project.toLowerCase() + "-" + platform + extension;
      const bytes = Buffer.from(project + ":" + platform + ":" + format + ":fixture");
      await writeFile(join(artifactsDirectory, file), bytes);
      artifacts.push({ platform, format, file, sizeBytes: bytes.byteLength, sha256: digest(bytes) });
    }
    repositories.push({
      name: project,
      version: "0.1.0",
      buildSource: { repository: "conz20/Brightdesk-suite", commit: "a".repeat(40) },
      artifacts
    });
  }

  const manifestPath = join(root, "release-manifest.json");
  await writeFile(manifestPath, JSON.stringify({
    schemaVersion: 1,
    releaseVersion: "0.1.0",
    createdAt: "2026-12-31T00:00:00Z",
    repositories
  }, null, 2));
  const outputDirectory = join(root, "sbom-output");
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, manifestPath, artifactsDirectory, outputDirectory };
}

function fakeSyft({ failFormat = null, version = "1.58.0" } = {}) {
  const calls = [];
  const spawnProcess = (binary, args, options) => {
    calls.push({ binary, args, options });
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();

    queueMicrotask(() => {
      if (args[0] === "version") {
        child.stdout.end("Application: syft\nVersion: " + version + "\n");
        child.stderr.end();
        child.emit("close", 0, null);
        return;
      }
      const format = args[args.indexOf("-o") + 1];
      if (format === failFormat) {
        child.stdout.end();
        child.stderr.end("synthetic Syft failure");
        child.emit("close", 2, null);
        return;
      }
      const document = format === "spdx-json"
        ? { spdxVersion: "SPDX-2.3", dataLicense: "CC0-1.0", SPDXID: "SPDXRef-DOCUMENT", name: "Brightdesk 0.1.0", documentNamespace: "https://example.invalid/brightdesk/0.1.0" }
        : { bomFormat: "CycloneDX", specVersion: "1.6", version: 1, components: [] };
      child.stdout.end(JSON.stringify(document));
      child.stderr.end();
      child.emit("close", 0, null);
    });
    return child;
  };
  return { spawnProcess, calls };
}

test("generates SPDX, CycloneDX and source-linked provenance only after the complete 66-file audit", async t => {
  const f = await fixture(t);
  const fake = fakeSyft();
  const result = await createReleaseSboms({
    manifestPath: f.manifestPath,
    artifactsDirectory: f.artifactsDirectory,
    outputDirectory: f.outputDirectory,
    spawnProcess: fake.spawnProcess
  });

  assert.equal(result.releaseVersion, "0.1.0");
  assert.equal(result.repositoryCount, 11);
  assert.equal(result.artifactCount, 66);
  assert.deepEqual(result.sboms.map(item => item.format), ["spdx-json", "cyclonedx-json"]);
  assert.equal(fake.calls.length, 3);
  assert.deepEqual(fake.calls[0].args, ["version"]);
  assert.ok(fake.calls.slice(1).every(call => call.args[0] === "scan" && call.args[1] === "dir:" + f.artifactsDirectory));
  assert.ok(fake.calls.every(call => call.binary === "syft"));
  assert.deepEqual((await readdir(f.outputDirectory)).sort(), [
    "brightdesk-release-0.1.0.cdx.json",
    "brightdesk-release-0.1.0.provenance.json",
    "brightdesk-release-0.1.0.spdx.json"
  ]);
  const spdx = JSON.parse(await readFile(join(f.outputDirectory, result.sboms[0].file), "utf8"));
  const cdx = JSON.parse(await readFile(join(f.outputDirectory, result.sboms[1].file), "utf8"));
  const provenance = JSON.parse(await readFile(join(f.outputDirectory, result.provenance.file), "utf8"));
  assert.equal(spdx.spdxVersion, "SPDX-2.3");
  assert.equal(cdx.bomFormat, "CycloneDX");
  assert.equal(provenance.signed, false);
  assert.equal(provenance.published, false);
  assert.equal(provenance.sourceRepositories.length, 11);
  assert.equal(provenance.artifacts.length, 66);
  assert.equal(provenance.sboms.length, 2);
  assert.equal(provenance.audit.verifiedArtifactCount, 66);
});

test("refuses SBOM generation when one release artifact is missing", async t => {
  const f = await fixture(t);
  const { spawnProcess, calls } = fakeSyft();
  const files = await readdir(f.artifactsDirectory);
  const { unlink } = await import("node:fs/promises");
  await unlink(join(f.artifactsDirectory, files[0]));

  await assert.rejects(
    createReleaseSboms({
      manifestPath: f.manifestPath,
      artifactsDirectory: f.artifactsDirectory,
      outputDirectory: f.outputDirectory,
      spawnProcess
    }),
    /complete 11-repository\/66-file integrity audit/
  );
  assert.equal(calls.length, 0);
});

test("refuses to overwrite an existing output directory or write inside the artifact source", async t => {
  const f = await fixture(t);
  const fake = fakeSyft();
  await mkdir(f.outputDirectory);
  await assert.rejects(
    createReleaseSboms({
      manifestPath: f.manifestPath,
      artifactsDirectory: f.artifactsDirectory,
      outputDirectory: f.outputDirectory,
      spawnProcess: fake.spawnProcess
    }),
    /already exists/
  );
  await assert.rejects(
    createReleaseSboms({
      manifestPath: f.manifestPath,
      artifactsDirectory: f.artifactsDirectory,
      outputDirectory: join(f.artifactsDirectory, "sbom-output"),
      spawnProcess: fake.spawnProcess
    }),
    /outside the release artifact directory/
  );
  assert.equal(fake.calls.length, 0);
});

test("requires the exact approved Syft version", async t => {
  const f = await fixture(t);
  const fake = fakeSyft({ version: "1.57.0" });
  await assert.rejects(
    createReleaseSboms({
      manifestPath: f.manifestPath,
      artifactsDirectory: f.artifactsDirectory,
      outputDirectory: f.outputDirectory,
      spawnProcess: fake.spawnProcess
    }),
    /Syft 1.58.0 is required/
  );
  assert.equal(fake.calls.length, 1);
});

test("removes partial output when a Syft format scan fails", async t => {
  const f = await fixture(t);
  const fake = fakeSyft({ failFormat: "cyclonedx-json" });
  await assert.rejects(
    createReleaseSboms({
      manifestPath: f.manifestPath,
      artifactsDirectory: f.artifactsDirectory,
      outputDirectory: f.outputDirectory,
      spawnProcess: fake.spawnProcess
    }),
    /cyclonedx-json scan failed/i
  );
  await assert.rejects(readFile(f.outputDirectory), { code: "ENOENT" });
});
