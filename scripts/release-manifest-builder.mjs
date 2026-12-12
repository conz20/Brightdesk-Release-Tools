import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, realpath, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditReleaseManifest, EXPECTED_PROJECTS, REQUIRED_ARTIFACTS } from "./release-audit-core.mjs";
import { readManifestFile } from "./manifest-reader.mjs";

const PROJECT_SET = new Set(EXPECTED_PROJECTS);
const ARTIFACT_BY_PAIR = new Map(
  REQUIRED_ARTIFACTS.map((artifact) => [`${artifact.platform}/${artifact.format}`, artifact])
);
const MINIMUM_OS_VERSION = /^(0|[1-9]\\d*)(?:\\.(0|[1-9]\\d*)){0,3}$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const COMMIT_SHA = /^[a-f0-9]{40}$/i;
const BUILD_SOURCE_REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/;
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):(\d{2}))$/;

function requireObject(value, label, allowedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  const unknown = Object.keys(value).filter((key) => !allowedKeys.includes(key));
  if (unknown.length) {
    throw new Error(`${label} contains unsupported property: ${unknown.join(", ")}`);
  }
}

function isValidDateTime(value) {
  if (typeof value !== "string") return false;
  const match = ISO_DATE_TIME.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[9] === undefined ? 0 : Number(match[9]);
  const offsetMinute = match[10] === undefined ? 0 : Number(match[10]);
  if (year < 1 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHour > 23 || offsetMinute > 59) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day >= 1 && day <= daysInMonth && Number.isFinite(Date.parse(value));
}

function isReservedWindowsDeviceName(filename) {
  const stem = filename.split(".")[0].replace(/[ .]+$/g, "").toUpperCase();
  return ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "CLOCK$"].includes(stem) ||
    /^(COM|LPT)([1-9]|[¹²³])$/.test(stem);
}

function isSafeFilename(filename) {
  return typeof filename === "string" && filename.length > 0 &&
    filename !== "." && filename !== ".." && basename(filename) === filename &&
    !filename.includes("/") && !filename.includes("\\") &&
    !filename.includes("/") && !filename.includes("\\") && !/[<>:"|?*\u0000-\u001f]/.test(filename) &&
    !/[. ]$/.test(filename) && !isReservedWindowsDeviceName(filename);
}

function isWithinDirectory(directory, candidate) {
  const root = resolve(directory);
  const relativePath = relative(root, resolve(candidate));
  return relativePath === "" ||
    (relativePath !== ".." &&
      !relativePath.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
      !isAbsolute(relativePath));
}

function validateInput(input) {
  requireObject(input, "Manifest input", ["schemaVersion", "releaseVersion", "createdAt", "repositories"]);
  if (input.schemaVersion !== 1) throw new Error("Manifest input schemaVersion must be 1.");
  if (typeof input.releaseVersion !== "string" || !SEMVER.test(input.releaseVersion)) {
    throw new Error("Manifest input releaseVersion must be a valid semantic version.");
  }
  if (!isValidDateTime(input.createdAt)) {
    throw new Error("Manifest input createdAt must be a valid RFC 3339 date-time with an explicit timezone.");
  }
  if (!Array.isArray(input.repositories) || input.repositories.length !== EXPECTED_PROJECTS.length) {
    throw new Error(`Manifest input must contain exactly ${EXPECTED_PROJECTS.length} repositories.`);
  }

  const repositories = new Map();
  const filenames = new Set();
  const minimumOsVersions = new Map();

  for (const repository of input.repositories) {
    requireObject(repository, "Repository input", ["name", "version", "buildSource", "artifacts"]);
    const { name, version, buildSource, artifacts } = repository;
    if (typeof name !== "string" || !PROJECT_SET.has(name)) {
      throw new Error(`Unknown Brightdesk repository: ${String(name)}`);
    }
    if (repositories.has(name)) throw new Error(`Duplicate repository: ${name}`);
    if (typeof version !== "string" || !SEMVER.test(version)) {
      throw new Error(`${name} version must be a valid semantic version.`);
    }
    if (version !== input.releaseVersion) {
      throw new Error(`${name} version must match releaseVersion ${input.releaseVersion}.`);
    }
    requireObject(buildSource, `${name} buildSource`, ["repository", "commit"]);
    if (typeof buildSource.repository !== "string" || !BUILD_SOURCE_REPOSITORY.test(buildSource.repository)) {
      throw new Error(`${name} buildSource.repository must be a GitHub owner/repository name.`);
    }
    if (typeof buildSource.commit !== "string" || !COMMIT_SHA.test(buildSource.commit)) {
      throw new Error(`${name} buildSource.commit must be a 40-character Git commit SHA.`);
    }
    if (!Array.isArray(artifacts) || artifacts.length !== REQUIRED_ARTIFACTS.length) {
      throw new Error(`${name} must contain exactly ${REQUIRED_ARTIFACTS.length} artifacts.`);
    }

    const artifactMap = new Map();
    for (const artifact of artifacts) {
      requireObject(artifact, `${name} artifact input`, ["platform", "format", "file", "minimumOsVersion"]);
      const pair = `${String(artifact.platform)}/${String(artifact.format)}`;
      const specification = ARTIFACT_BY_PAIR.get(pair);
      if (!specification) throw new Error(`${name} has unsupported artifact ${pair}.`);
      if (artifactMap.has(pair)) throw new Error(`${name} has duplicate artifact ${pair}.`);
      if (!Object.hasOwn(artifact, "minimumOsVersion")) {
        throw new Error(`${name} ${pair} minimumOsVersion is required.`);
      }
      if (typeof artifact.minimumOsVersion !== "string" || !MINIMUM_OS_VERSION.test(artifact.minimumOsVersion)) {
        throw new Error(`${name} ${pair} minimumOsVersion must be a valid numeric OS version.`);
      }
      if (minimumOsVersions.has(artifact.platform)
          && minimumOsVersions.get(artifact.platform) !== artifact.minimumOsVersion) {
        throw new Error(`minimumOsVersion must be consistent for platform ${artifact.platform} across all release artifacts.`);
      }
      minimumOsVersions.set(artifact.platform, artifact.minimumOsVersion);
      if (!isSafeFilename(artifact.file)) {
        throw new Error(`${name} has unsafe artifact filename: ${String(artifact.file)}`);
      }
      if (!artifact.file.endsWith(specification.extension)) {
        throw new Error(`${name} ${pair} file must end with ${specification.extension}.`);
      }
      if (filenames.has(artifact.file)) throw new Error(`Duplicate artifact filename: ${artifact.file}`);
      filenames.add(artifact.file);
      artifactMap.set(pair, { platform: artifact.platform, format: artifact.format, file: artifact.file, minimumOsVersion: artifact.minimumOsVersion });
    }

    for (const specification of REQUIRED_ARTIFACTS) {
      const pair = `${specification.platform}/${specification.format}`;
      if (!artifactMap.has(pair)) throw new Error(`${name} is missing required artifact ${pair}.`);
    }
    repositories.set(name, { name, version, buildSource: { repository: buildSource.repository, commit: buildSource.commit }, artifacts: artifactMap });
  }

  for (const name of EXPECTED_PROJECTS) {
    if (!repositories.has(name)) throw new Error(`Missing required repository: ${name}`);
  }
  return repositories;
}

async function readAndHashArtifact(file, artifactsDirectory, openArtifact = open) {
  const artifactPath = resolve(artifactsDirectory, file);
  let metadata;
  try {
    metadata = await lstat(artifactPath, { bigint: true });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`Missing artifact file: ${file}`);
    throw new Error(`Could not inspect artifact ${file}: ${error.code ?? "read error"}`);
  }

  if (metadata.isSymbolicLink()) throw new Error(`Artifact must not be a symbolic link: ${file}`);
  if (!metadata.isFile()) throw new Error(`Artifact is not a regular file: ${file}`);
  if (metadata.size === 0n) throw new Error(`Empty artifact file: ${file}`);
  if (metadata.size > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Artifact is too large to represent safely: ${file}`);
  }

  let fileHandle;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    try {
      fileHandle = await openArtifact(artifactPath, flags);
    } catch (error) {
      if (error.code === "ELOOP") throw new Error(`Artifact must not be a symbolic link: ${file}`);
      throw new Error(`Could not open artifact ${file}: ${error.code ?? "read error"}`);
    }

    const openedMetadata = await fileHandle.stat({ bigint: true });
    if (!openedMetadata.isFile() ||
        openedMetadata.dev !== metadata.dev ||
        openedMetadata.ino !== metadata.ino ||
        openedMetadata.size !== metadata.size ||
        openedMetadata.mtimeNs !== metadata.mtimeNs ||
        openedMetadata.ctimeNs !== metadata.ctimeNs) {
      throw new Error(`Artifact changed during verification: ${file}`);
    }

    const hash = createHash("sha256");
    let bytesRead = 0n;
    for await (const chunk of fileHandle.createReadStream({ autoClose: false })) {
      hash.update(chunk);
      bytesRead += BigInt(chunk.byteLength);
    }

    const finalMetadata = await fileHandle.stat({ bigint: true });
    if (bytesRead !== metadata.size ||
        finalMetadata.dev !== openedMetadata.dev ||
        finalMetadata.ino !== openedMetadata.ino ||
        finalMetadata.size !== openedMetadata.size ||
        finalMetadata.mtimeNs !== openedMetadata.mtimeNs ||
        finalMetadata.ctimeNs !== openedMetadata.ctimeNs) {
      throw new Error(`Artifact changed while it was being hashed: ${file}`);
    }

    return {
      sizeBytes: Number(bytesRead),
      sha256: hash.digest("hex")
    };
  } finally {
    if (fileHandle) {
      try { await fileHandle.close(); } catch {}
    }
  }
}

/**
 * Build manifest v1 from explicit source metadata and the actual files in the
 * release directory. The completed manifest is passed through the read-only
 * auditor before it is returned.
 */
export async function createReleaseManifest(input, { artifactsDirectory, openArtifact = open } = {}) {
  if (typeof artifactsDirectory !== "string" || artifactsDirectory.length === 0) {
    throw new Error("An artifact directory is required to generate a release manifest.");
  }

  const sourceRepositories = validateInput(input);
  const directory = resolve(artifactsDirectory);
  const directoryMetadata = await lstat(directory);
  if (directoryMetadata.isSymbolicLink()) throw new Error("Artifact directory must not be a symbolic link.");
  if (!directoryMetadata.isDirectory()) throw new Error("Artifact path is not a directory.");

  const repositories = [];
  for (const name of EXPECTED_PROJECTS) {
    const source = sourceRepositories.get(name);
    const artifacts = [];
    for (const specification of REQUIRED_ARTIFACTS) {
      const pair = `${specification.platform}/${specification.format}`;
      const sourceArtifact = source.artifacts.get(pair);
      if (!sourceArtifact || !isWithinDirectory(directory, resolve(directory, sourceArtifact.file))) {
        throw new Error(`${name} has an unsafe artifact path for ${pair}.`);
      }
      const digest = await readAndHashArtifact(sourceArtifact.file, directory, openArtifact);
      artifacts.push({
        platform: sourceArtifact.platform,
        format: sourceArtifact.format,
        file: sourceArtifact.file,
        sizeBytes: digest.sizeBytes,
        sha256: digest.sha256,
        minimumOsVersion: sourceArtifact.minimumOsVersion
      });
    }
    repositories.push({
      name: source.name,
      version: source.version,
      buildSource: source.buildSource,
      artifacts
    });
  }

  const manifest = {
    schemaVersion: 1,
    releaseVersion: input.releaseVersion,
    createdAt: input.createdAt,
    repositories
  };

  const report = await auditReleaseManifest(manifest, {
    artifactsDirectory: directory,
    openArtifact
  });
  if (!report.ok) {
    throw new Error(`Generated release manifest failed final verification:\n${report.errors.join("\n")}`);
  }
  return manifest;
}

function assertOutsideDirectory(directory, candidate, label) {
  const root = resolve(directory);
  const path = resolve(candidate);
  const relativePath = relative(root, path);
  if (relativePath === "" ||
      (relativePath !== ".." &&
        !relativePath.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
        !isAbsolute(relativePath))) {
    throw new Error(`${label} must be outside the artifact directory.`);
  }
}

async function createManifestOutput(outputPath, manifest) {
  const parent = dirname(outputPath);
  const parentMetadata = await lstat(parent);
  if (parentMetadata.isSymbolicLink() || !parentMetadata.isDirectory()) {
    throw new Error("Manifest output parent must be an existing regular directory.");
  }

  let fileHandle;
  try {
    const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL |
      (fsConstants.O_NOFOLLOW ?? 0);
    fileHandle = await open(outputPath, flags, 0o600);
    await fileHandle.writeFile(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  } catch (error) {
    if (fileHandle) {
      try { await fileHandle.close(); } catch {}
      try { await unlink(outputPath); } catch {}
    }
    if (error.code === "EEXIST") throw new Error("Manifest output already exists; choose a new output path.");
    throw new Error(`Could not create manifest output: ${error.message}`);
  } finally {
    if (fileHandle) {
      try { await fileHandle.close(); } catch {}
    }
  }
}

async function runCli() {
  const [inputArgument, artifactsArgument, outputArgument] = process.argv.slice(2);
  if (!inputArgument || !artifactsArgument || !outputArgument) {
    process.stderr.write(
      "Usage: npm run manifest:create -- <release-manifest-input.json> <artifact-directory> <output-manifest.json>\n"
    );
    process.exitCode = 2;
    return;
  }

  try {
    const inputPath = resolve(inputArgument);
    const artifactsDirectory = resolve(artifactsArgument);
    const outputPath = resolve(outputArgument);
    assertOutsideDirectory(artifactsDirectory, inputPath, "Manifest input");
    assertOutsideDirectory(artifactsDirectory, outputPath, "Manifest output");

    const input = await readManifestFile(inputPath);
    const manifest = await createReleaseManifest(input, { artifactsDirectory });

    const [realArtifactDirectory, realInputPath, realOutputParent] = await Promise.all([
      realpath(artifactsDirectory),
      realpath(inputPath),
      realpath(dirname(outputPath))
    ]);
    assertOutsideDirectory(realArtifactDirectory, realInputPath, "Manifest input");
    assertOutsideDirectory(realArtifactDirectory, resolve(realOutputParent, basename(outputPath)), "Manifest output");

    await createManifestOutput(outputPath, manifest);
    process.stdout.write(
      `Created and verified release manifest v${manifest.schemaVersion}: ${manifest.repositories.length} repositories, ${manifest.repositories.length * REQUIRED_ARTIFACTS.length} artifacts.\n`
    );
  } catch (error) {
    process.stderr.write(`Release manifest generation failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}

const isMainModule = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) await runCli();

