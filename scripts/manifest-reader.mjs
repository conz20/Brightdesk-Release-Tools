import { constants as fsConstants } from "node:fs";
import { lstat, open } from "node:fs/promises";

const MAX_MANIFEST_BYTES = 256 * 1024;

/**
 * Read and parse a regular JSON manifest without following a path swapped
 * for a symlink between the initial metadata check and opening the file.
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
  if (metadata.size > MAX_MANIFEST_BYTES) {
    throw new Error("Release manifest must be no larger than 256 KiB.");
  }

  let fileHandle;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    fileHandle = await openManifest(path, flags);

    const openedMetadata = await fileHandle.stat();
    if (!openedMetadata.isFile() ||
        openedMetadata.size > MAX_MANIFEST_BYTES ||
        openedMetadata.dev !== metadata.dev ||
        openedMetadata.ino !== metadata.ino ||
        openedMetadata.size !== metadata.size) {
      throw new Error("Manifest changed during verification.");
    }

    return JSON.parse(await fileHandle.readFile({ encoding: "utf8" }));
  } finally {
    if (fileHandle) await fileHandle.close();
  }
}
