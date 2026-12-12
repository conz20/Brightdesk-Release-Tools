import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  EXPECTED_PROJECTS,
  REQUIRED_ARTIFACTS,
  auditReleaseManifest
} from "../scripts/release-audit-core.mjs";

function minimumOsFor(platform) {
  return ({
    "windows-x64": "TEST Windows 10",
    "macos-universal": "TEST macOS 12",
    "linux-x64": "TEST Linux 22.04"
  })[platform];
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

test("rejects unexpected non-regular entries in the artifact directory", async (t) => {
  if (process.platform === "win32") {
    return t.skip("Unix-domain socket entries are covered on POSIX runners.");
  }

  const root = await mkdtemp("/tmp/bd-");
  const artifactsDirectory = join(root, "artifacts");
  await mkdir(artifactsDirectory);
  const server = createServer();

  try {
    const repositories = [];
    for (const project of EXPECTED_PROJECTS) {
      const artifacts = [];
      for (const spec of REQUIRED_ARTIFACTS) {
        const file = `${project.toLowerCase()}-${spec.platform}${spec.extension}`;
        const bytes = Buffer.from(`${project}:${spec.platform}:${spec.format}:fixture`);
        await writeFile(join(artifactsDirectory, file), bytes);
        artifacts.push({
          platform: spec.platform,
          format: spec.format,
          file,
          sizeBytes: bytes.byteLength,
          sha256: sha256(bytes),
          minimumOsVersion: minimumOsFor(spec.platform)
        });
      }
      repositories.push({ name: project, version: "0.1.0", commit: "a".repeat(40), artifacts });
    }

    const socketPath = join(artifactsDirectory, "unexpected.sock");
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(socketPath, resolve);
    });

    const report = await auditReleaseManifest({
      schemaVersion: 1,
      releaseVersion: "0.1.0",
      createdAt: "2026-11-13T00:00:00.000Z",
      repositories
    }, { artifactsDirectory });

    assert.equal(report.ok, false);
    assert.ok(
      report.errors.some((message) =>
        message.includes("Unexpected non-regular entry in artifact directory: unexpected.sock")
      ),
      report.errors.join("\n")
    );
  } finally {
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
    await rm(root, { recursive: true, force: true });
  }
});
