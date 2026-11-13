import { constants as fsConstants } from "node:fs";
import { lstat, open } from "node:fs/promises";

/**
 * Read and parse a regular JSON manifest.
 *
 * The injectable opener keeps the filesystem boundary testable without
 * requiring a real race between lstat() and open().
 */
export async function readManifestFile(path, { openManifest = open } = {}) {
  const metadata = await lstat(path);
  if (metadata.isSymbolicLink()) {
    throw new Error("Manifest file must not be a symbolic link.");
  }
  if (!metadata.isFile()) {
    throw new Error("Manifest path must be a regular file.");
  }

  let fileHandle;
  try {
    fileHandle = await openManifest(path, fsConstants.O_RDONLY);
    return JSON.parse(await fileHandle.readFile({ encoding: "utf8" }));
  } finally {
    if (fileHandle) await fileHandle.close();
  }
}
