import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, open, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readManifestFile } from "../scripts/manifest-reader.mjs";

test("rejects a manifest replaced by a symbolic link after the initial lstat", async (t) => {
  if (process.platform === "win32") {
    return t.skip("The deterministic symbolic-link replacement test runs on the POSIX CI host.");
  }

  const root = await mkdtemp(join(tmpdir(), "brightdesk-manifest-race-"));
  const manifestPath = join(root, "release-manifest.json");
  const outsidePath = join(root, "outside.json");
  let replaced = false;

  try {
    await writeFile(manifestPath, JSON.stringify({ source: "original" }));
    await writeFile(outsidePath, JSON.stringify({ source: "outside" }));

    await assert.rejects(
      readManifestFile(manifestPath, {
        openManifest: async (path, flags) => {
          await unlink(path);
          await symlink(outsidePath, path);
          replaced = true;
          return open(path, flags);
        }
      }),
      /symbolic link|changed during verification|ELOOP/i
    );

    assert.equal(replaced, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
