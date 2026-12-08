import { constants as fsConstants } from "node:fs";
import { lstat, open } from "node:fs/promises";

const MAX_MANIFEST_BYTES = 256 * 1024;

function hasSameFileState(before, after) {
  return after.isFile() &&
    after.dev === before.dev &&
    after.ino === before.ino &&
    after.size === before.size &&
    after.mtimeNs === before.mtimeNs &&
    after.ctimeNs === before.ctimeNs;
}

/**
 * Read and parse a regular JSON manifest without following a path swapped
 * for a symlink or modified between metadata inspection and parsing.
 *
 * The injectable opener keeps the filesystem boundary testable without
 * requiring a real race between lstat() and open().
 */
export async function readManifestFile(path, { openManifest = open } = {}) {
  const metadata = await lstat(path, { bigint: true });
  if (metadata.isSymbolicLink()) {
    throw new Error("Manifest file must not be a symbolic link.");
  }
  if (!metadata.isFile()) {
    throw new Error("Manifest path must be a regular file.");
  }
  if (metadata.size > BigInt(MAX_MANIFEST_BYTES)) {
    throw new Error("Release manifest must be no larger than 256 KiB.");
  }

  let fileHandle;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    fileHandle = await openManifest(path, flags);

    const openedMetadata = await fileHandle.stat({ bigint: true });
    if (!hasSameFileState(metadata, openedMetadata)) {
      throw new Error("Manifest changed during verification.");
    }

    const contents = await fileHandle.readFile({ encoding: "utf8" });
    const finalMetadata = await fileHandle.stat({ bigint: true });
    if (!hasSameFileState(openedMetadata, finalMetadata)) {
      throw new Error("Manifest changed during verification.");
    }

    return JSON.parse(contents);
  } finally {
    if (fileHandle) await fileHandle.close();
  }
}
