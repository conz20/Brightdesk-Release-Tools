#!/usr/bin/env node
import { constants as fsConstants } from "node:fs";
import { open, lstat, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { createReleaseSignatureDocument } from "./release-signature.mjs";

const MAX_MANIFEST_BYTES = 1024 * 1024;

async function readManifestBytes(path) {
  const metadata = await lstat(path, { bigint: true });
  if (metadata.isSymbolicLink() || !metadata.isFile()) {
    throw new Error("The release manifest must be a regular, non-symbolic-link file.");
  }
  if (metadata.size <= 0n || metadata.size > BigInt(MAX_MANIFEST_BYTES)) {
    throw new Error("The release manifest is empty or exceeds the 1 MiB limit.");
  }

  let handle;
  try {
    handle = await open(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile()
      || opened.dev !== metadata.dev
      || opened.ino !== metadata.ino
      || opened.size !== metadata.size
      || opened.mtimeNs !== metadata.mtimeNs
      || opened.ctimeNs !== metadata.ctimeNs) {
      throw new Error("The release manifest changed while it was being opened.");
    }
    const bytes = await handle.readFile();
    const final = await handle.stat({ bigint: true });
    if (bytes.length !== Number(metadata.size)
      || final.dev !== opened.dev
      || final.ino !== opened.ino
      || final.size !== opened.size
      || final.mtimeNs !== opened.mtimeNs
      || final.ctimeNs !== opened.ctimeNs) {
      throw new Error("The release manifest changed while it was being read.");
    }
    return bytes;
  } finally {
    if (handle) await handle.close();
  }
}

async function writeNewSignature(path, bytes) {
  let handle;
  let created = false;
  let writeError = null;
  try {
    handle = await open(path, "wx", 0o644);
    created = true;
    await handle.writeFile(bytes);
    await handle.sync();
  } catch (error) {
    writeError = error;
  } finally {
    if (handle) await handle.close();
  }

  if (writeError) {
    // Close the handle before cleanup so the same failure path works on Windows.
    if (created) {
      try { await unlink(path); } catch {}
    }
    if (writeError.code === "EEXIST") {
      throw new Error("Refusing to replace an existing release signature file.");
    }
    throw writeError;
  }
}

async function main() {
  const [manifestArgument, signatureArgument, ...extra] = process.argv.slice(2);
  if (!manifestArgument || !signatureArgument || extra.length || signatureArgument.endsWith(".") || !signatureArgument.endsWith(".sig")) {
    throw new Error("Usage: npm run manifest:sign -- <release-manifest.json> <release-manifest.json.sig>");
  }

  const privateKeyPem = process.env.BRIGHTDESK_RELEASE_SIGNING_PRIVATE_KEY;
  const keyId = process.env.BRIGHTDESK_RELEASE_SIGNING_KEY_ID;
  if (!privateKeyPem || !keyId) {
    throw new Error("BRIGHTDESK_RELEASE_SIGNING_PRIVATE_KEY and BRIGHTDESK_RELEASE_SIGNING_KEY_ID are required in the protected release environment.");
  }

  const manifestPath = resolve(manifestArgument);
  const signaturePath = resolve(signatureArgument);
  if (manifestPath === signaturePath) throw new Error("The signature output must be a different file from the manifest.");

  const manifestBytes = await readManifestBytes(manifestPath);
  const signatureBytes = createReleaseSignatureDocument({ manifestBytes, privateKeyPem, keyId });
  await writeNewSignature(signaturePath, signatureBytes);

  // Do not print key material, signatures or manifest contents.
  process.stdout.write("Created and self-verified the detached Brightdesk release signature.\n");
}

main().catch(error => {
  process.stderr.write((error.message || "Release manifest signing failed.") + "\n");
  process.exitCode = 1;
});
