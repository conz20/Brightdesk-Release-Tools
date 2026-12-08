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

test("rejects a same-size manifest rewritten in place during its read", async () => {
  const root = await mkdtemp(join(tmpdir(), "brightdesk-manifest-race-"));
  const manifestPath = join(root, "release-manifest.json");
  let rewritten = false;

  try {
    const original = JSON.stringify({ source: "original" });
    const replacement = JSON.stringify({ source: "revised!" });
    assert.equal(replacement.length, original.length);
    await writeFile(manifestPath, original, "utf8");

    await assert.rejects(
      readManifestFile(manifestPath, {
        openManifest: async (path, flags) => {
          const handle = await open(path, flags);
          return {
            stat: (...args) => handle.stat(...args),
            readFile: async options => {
              const contents = await handle.readFile(options);
              await writeFile(path, replacement, "utf8");
              rewritten = true;
              return contents;
            },
            close: () => handle.close()
          };
        }
      }),
      /manifest changed during verification/i
    );

    assert.equal(rewritten, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

