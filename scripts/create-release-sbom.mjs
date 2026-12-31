#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants, createWriteStream } from "node:fs";
import { lstat, mkdir, readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { readManifestFile } from "./manifest-reader.mjs";
import { auditReleaseManifest } from "./release-audit-core.mjs";

export const SYFT_VERSION = "1.58.0";
export const SYFT_RELEASE_URL = "https://github.com/anchore/syft/releases/tag/v1.58.0";
export const SBOM_FORMATS = Object.freeze([
  Object.freeze({ format: "spdx-json", fileSuffix: ".spdx.json", documentType: "SPDX" }),
  Object.freeze({ format: "cyclonedx-json", fileSuffix: ".cdx.json", documentType: "CycloneDX" })
]);

function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort()
      .map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function isWithin(parent, child) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + (process.platform === "win32" ? "\\" : "/")) && !isAbsolute(rel));
}

async function assertSafeOutputLocation(artifactsDirectory, outputDirectory) {
  const artifactRoot = resolve(artifactsDirectory);
  const outputRoot = resolve(outputDirectory);
  if (isWithin(artifactRoot, outputRoot)) {
    throw new Error("SBOM output directory must be outside the release artifact directory.");
  }
  if (isWithin(outputRoot, artifactRoot)) {
    throw new Error("SBOM output directory must not be an ancestor of the release artifact directory.");
  }

  const parentPath = dirname(outputRoot);
  const parentStat = await lstat(parentPath);
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
    throw new Error("SBOM output parent must be a real directory, not a symbolic link.");
  }
  const resolvedParent = await realpath(parentPath);
  if (resolvedParent !== parentPath) {
    throw new Error("SBOM output parent must not traverse symbolic-link directories.");
  }

  try {
    await lstat(outputRoot);
    throw new Error("SBOM output directory already exists; refusing to overwrite existing evidence.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function captureProcess(binary, args, spawnProcess) {
  return new Promise((resolvePromise, rejectPromise) => {
    let child;
    try {
      child = spawnProcess(binary, args, {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
    } catch (error) {
      rejectPromise(error);
      return;
    }
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { if (stdout.length < 16 * 1024) stdout += chunk; });
    child.stderr.on("data", chunk => { if (stderr.length < 16 * 1024) stderr += chunk; });
    child.once("error", rejectPromise);
    child.once("close", (code, signal) => {
      if (code !== 0) {
        rejectPromise(new Error("Syft command failed (" + (signal || code) + "): " + stderr.trim().slice(0, 4000)));
      } else {
        resolvePromise(stdout);
      }
    });
  });
}

async function assertSyftVersion(syftBinary, spawnProcess) {
  const output = await captureProcess(syftBinary, ["version"], spawnProcess);
  if (!new RegExp("\\b" + SYFT_VERSION.replaceAll(".", "\\.") + "\\b").test(output)) {
    throw new Error("Syft " + SYFT_VERSION + " is required; received: " + output.trim().slice(0, 1000));
  }
}

async function writeSyftOutput({ syftBinary, artifactsDirectory, format, destination, spawnProcess }) {
  const child = spawnProcess(syftBinary, ["scan", "dir:" + artifactsDirectory, "-o", format], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => { if (stderr.length < 16 * 1024) stderr += chunk; });

  const output = createWriteStream(destination, { flags: "wx", mode: 0o600 });
  const streamResult = pipeline(child.stdout, output);
  const processResult = new Promise((resolvePromise, rejectPromise) => {
    child.once("error", rejectPromise);
    child.once("close", (code, signal) => {
      if (code !== 0) {
        rejectPromise(new Error("Syft " + format + " scan failed (" + (signal || code) + "): " + stderr.trim().slice(0, 4000)));
      } else {
        resolvePromise();
      }
    });
  });
  await Promise.all([streamResult, processResult]);

  const bytes = await readFile(destination);
  const document = JSON.parse(bytes.toString("utf8"));
  if (format === "spdx-json" && !/^SPDX-2\./.test(document.spdxVersion || "")) {
    throw new Error("Syft output is not a recognised SPDX JSON document.");
  }
  if (format === "cyclonedx-json" && document.bomFormat !== "CycloneDX") {
    throw new Error("Syft output is not a recognised CycloneDX document.");
  }
  return {
    format,
    file: basename(destination),
    sizeBytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex")
  };
}

/**
 * Validate a complete candidate release, then create SPDX and CycloneDX SBOMs
 * and an unsigned provenance record. Source artefacts are read only.
 */
export async function createReleaseSboms({
  manifestPath,
  artifactsDirectory,
  outputDirectory,
  syftBinary = process.env.SYFT_BINARY || "syft",
  spawnProcess = spawn,
  readManifest = readManifestFile,
  auditManifest = auditReleaseManifest
} = {}) {
  if (typeof manifestPath !== "string" || manifestPath.length === 0) {
    throw new Error("Release manifest path is required.");
  }
  if (typeof artifactsDirectory !== "string" || artifactsDirectory.length === 0) {
    throw new Error("Release artifact directory is required.");
  }
  if (typeof outputDirectory !== "string" || outputDirectory.length === 0) {
    throw new Error("SBOM output directory is required.");
  }
  if (typeof syftBinary !== "string" || syftBinary.length === 0) {
    throw new Error("Syft executable path is required.");
  }

  const manifestFile = resolve(manifestPath);
  const artifactRoot = resolve(artifactsDirectory);
  const outputRoot = resolve(outputDirectory);
  const manifest = await readManifest(manifestFile);
  const audit = await auditManifest(manifest, { artifactsDirectory: artifactRoot });
  if (!audit.ok || audit.projectCount !== 11 || audit.expectedArtifactCount !== 66 ||
      audit.verifiedArtifactCount !== 66) {
    throw new Error("Release artefacts must pass the complete 11-repository/66-file integrity audit before SBOM generation: " + (audit.errors || []).join("; "));
  }

  await assertSafeOutputLocation(artifactRoot, outputRoot);
  await assertSyftVersion(syftBinary, spawnProcess);
  await mkdir(outputRoot, { recursive: false, mode: 0o700 });

  try {
    const releaseVersion = manifest.releaseVersion;
    const safeVersion = releaseVersion.replace(/[^A-Za-z0-9.-]/g, "_");
    const sbomRecords = [];

    for (const item of SBOM_FORMATS) {
      const destination = resolve(outputRoot, "brightdesk-release-" + safeVersion + item.fileSuffix);
      sbomRecords.push(await writeSyftOutput({
        syftBinary,
        artifactsDirectory: artifactRoot,
        format: item.format,
        destination,
        spawnProcess
      }));
    }

    const sourceRepositories = manifest.repositories.map(repository => ({
      name: repository.name,
      version: repository.version,
      sourceRepository: repository.buildSource.repository,
      sourceCommit: repository.buildSource.commit
    })).sort((a, b) => a.name.localeCompare(b.name));
    const artifacts = manifest.repositories.flatMap(repository => repository.artifacts.map(artifact => ({
      repository: repository.name,
      platform: artifact.platform,
      format: artifact.format,
      file: artifact.file,
      sizeBytes: artifact.sizeBytes,
      sha256: artifact.sha256,
      sourceCommit: repository.buildSource.commit
    }))).sort((a, b) => a.file.localeCompare(b.file));

    const canonicalManifest = Buffer.from(stableJson(manifest), "utf8");
    const provenance = {
      schemaVersion: 1,
      kind: "BrightdeskReleaseProvenance",
      signed: false,
      published: false,
      createdAt: new Date().toISOString(),
      releaseVersion,
      manifest: {
        file: basename(manifestFile),
        canonicalSha256: createHash("sha256").update(canonicalManifest).digest("hex")
      },
      audit: {
        repositoryCount: audit.projectCount,
        expectedArtifactCount: audit.expectedArtifactCount,
        verifiedArtifactCount: audit.verifiedArtifactCount
      },
      tool: { name: "Syft", version: SYFT_VERSION, release: SYFT_RELEASE_URL },
      sourceRepositories,
      artifacts,
      sboms: sbomRecords
    };
    const provenanceBytes = Buffer.from(JSON.stringify(provenance, null, 2) + "\n", "utf8");
    const provenanceFile = "brightdesk-release-" + safeVersion + ".provenance.json";
    const provenancePath = resolve(outputRoot, provenanceFile);
    const handle = await import("node:fs/promises").then(module => module.open(provenancePath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o600));
    try {
      await handle.writeFile(provenanceBytes);
      await handle.sync();
    } finally {
      await handle.close();
    }

    return {
      outputDirectory: outputRoot,
      releaseVersion,
      repositoryCount: audit.projectCount,
      artifactCount: audit.verifiedArtifactCount,
      sboms: sbomRecords,
      provenance: {
        file: provenanceFile,
        sizeBytes: provenanceBytes.byteLength,
        sha256: createHash("sha256").update(provenanceBytes).digest("hex")
      }
    };
  } catch (error) {
    await rm(outputRoot, { recursive: true, force: true });
    throw error;
  }
}

function parseArguments(args) {
  const values = new Map();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!["--manifest", "--artifacts", "--output", "--syft"].includes(key) ||
        typeof value !== "string" || value.length === 0 || values.has(key)) {
      throw new Error("Usage: node scripts/create-release-sbom.mjs --manifest <file> --artifacts <directory> --output <new-directory> [--syft <executable>]");
    }
    values.set(key, value);
  }
  return values;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  try {
    const args = parseArguments(process.argv.slice(2));
    const result = await createReleaseSboms({
      manifestPath: args.get("--manifest"),
      artifactsDirectory: args.get("--artifacts"),
      outputDirectory: args.get("--output"),
      syftBinary: args.get("--syft") || undefined
    });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (error) {
    process.stderr.write("Release SBOM generation failed: " + error.message + "\n");
    process.exitCode = 1;
  }
}
