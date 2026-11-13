import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readManifestFile } from "../scripts/manifest-reader.mjs";

test("rejects oversized release manifests before reading and parsing their contents", async t => {
  const directory = await mkdtemp(join(tmpdir(), "brightdesk-release-manifest-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const manifestPath = join(directory, "release-manifest.json");
  const oversized = '{"payload":"' + "x".repeat(256 * 1024) + '"}';
  await writeFile(manifestPath, oversized, "utf8");

  await assert.rejects(
    readManifestFile(manifestPath),
    /release manifest must be no larger than 256 KiB/i
  );
});
