import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";

export const EXPECTED_PROJECTS = Object.freeze([
  "Brightdesk-suite",
  "Brightdesk-Pages",
  "Brightdesk-Sheets",
  "Brightdesk-Decks",
  "Brightdesk-Notes",
  "Brightdesk-Database",
  "Brightdesk-Forms",
  "Brightdesk-Lists",
  "Brightdesk-Planner",
  "Brightdesk-To-Do",
  "Brightdesk-Workspace"
]);

export const REQUIRED_ARTIFACTS = Object.freeze([
  Object.freeze({ platform: "windows-x64", format: "nsis", extension: ".exe" }),
  Object.freeze({ platform: "macos-universal", format: "dmg", extension: ".dmg" }),
  Object.freeze({ platform: "macos-universal", format: "pkg", extension: ".pkg" }),
  Object.freeze({ platform: "macos-universal", format: "zip", extension: ".zip" }),
  Object.freeze({ platform: "linux-x64", format: "appimage", extension: ".AppImage" }),
  Object.freeze({ platform: "linux-x64", format: "deb", extension: ".deb" })
]);

const PROJECT_SET = new Set(EXPECTED_PROJECTS);
const ARTIFACT_BY_PAIR = new Map(
  REQUIRED_ARTIFACTS.map((item) => [`${item.platform}/${item.format}`, item])
);
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const COMMIT_SHA = /^[a-f0-9]{40}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const MINIMUM_OS_VERSION = /^(0|[1-9]\d*)(?:\.(0|[1-9]\d*)){0,3}$/;

const MANIFEST_KEYS = new Set(["schemaVersion", "releaseVersion", "createdAt", "repositories"]);
const REPOSITORY_KEYS = new Set(["name", "version", "buildSource", "artifacts"]);
const BUILD_SOURCE_KEYS = new Set(["repository", "commit"]);
const BUILD_SOURCE_REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/;
const ARTIFACT_KEYS = new Set(["platform", "format", "file", "sizeBytes", "sha256", "minimumOsVersion"]);

function rejectUnsupportedProperties(value, allowed, label, errors) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) errors.push(`${label} contains unsupported property: ${key}`);
  }
}

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):(\d{2}))$/;

function isIsoDateTime(value) {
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

function safeFilename(value) {
  return typeof value === "string" && value.length > 0 &&
    value !== "." && value !== ".." && basename(value) === value &&
    !value.includes("/") && !value.includes("\\") && !/[<>:"|?*\u0000-\u001f]/.test(value) &&
    !/[. ]$/.test(value) && !isReservedWindowsDeviceName(value);
}

function isWithinDirectory(directory, filename) {
  const root = resolve(directory);
  const candidate = resolve(root, filename);
  const relativePath = relative(root, candidate);
  return relativePath !== "" && relativePath !== ".." &&
    !relativePath.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
    !isAbsolute(relativePath);
}

async function verifyArtifactFile(artifact, directory, errors, openArtifact = open) {
  const path = resolve(directory, artifact.file);
  let metadata;
  try {
    metadata = await lstat(path);
  } catch (error) {
    errors.push(`Missing artifact file: ${artifact.file} (${error.code ?? "read error"})`);
    return false;
  }
  if (metadata.isSymbolicLink()) {
    errors.push(`Artifact must not be a symbolic link: ${artifact.file}`);
    return false;
  }
  if (!metadata.isFile()) {
    errors.push(`Artifact is not a regular file: ${artifact.file}`);
    return false;
  }
  if (metadata.size !== artifact.sizeBytes) {
    errors.push(`Artifact size mismatch for ${artifact.file}: expected ${artifact.sizeBytes}, found ${metadata.size}`);
  }

  let fileHandle;
  let digest;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    fileHandle = await openArtifact(path, flags);
    const openedMetadata = await fileHandle.stat();
    if (!openedMetadata.isFile() ||
        openedMetadata.dev !== metadata.dev ||
        openedMetadata.ino !== metadata.ino ||
        openedMetadata.size !== metadata.size) {
      errors.push(`Artifact changed during verification: ${artifact.file}`);
      return false;
    }

    const hash = createHash("sha256");
    for await (const chunk of fileHandle.createReadStream({ autoClose: false })) hash.update(chunk);
    digest = hash.digest("hex");
  } catch (error) {
    errors.push(`Could not read artifact ${artifact.file}: ${error.code ?? "read error"}`);
    return false;
  } finally {
    if (fileHandle) {
      try { await fileHandle.close(); } catch {}
    }
  }

  if (digest.toLowerCase() !== artifact.sha256.toLowerCase()) {
    errors.push(`Artifact SHA-256 mismatch for ${artifact.file}`);
  }
  return metadata.size === artifact.sizeBytes && digest.toLowerCase() === artifact.sha256.toLowerCase();
}

/** Read-only manifest and artifact verification. It never signs, uploads, tags or publishes. */
export async function auditReleaseManifest(manifest, { artifactsDirectory, openArtifact = open } = {}) {
  const errors = [];
  let artifactDirectorySafe = false;
  if (typeof artifactsDirectory !== "string" || artifactsDirectory.length === 0) {
    errors.push("Artifact directory is required for file verification");
  } else {
    try {
      const metadata = await lstat(artifactsDirectory);
      if (metadata.isSymbolicLink()) {
        errors.push("Artifact directory must not be a symbolic link");
      } else if (!metadata.isDirectory()) {
        errors.push("Artifact path is not a directory");
      } else {
        artifactDirectorySafe = true;
      }
    } catch (error) {
      errors.push(`Could not read artifact directory: ${error.code ?? "read error"}`);
    }
  }

  const seenProjects = new Set();
  const artifactNames = new Set();
  const minimumOsByPlatform = new Map();
  const repositories = Array.isArray(manifest?.repositories) ? manifest.repositories : [];
  let manifestArtifactCount = 0;
  let verifiedArtifactCount = 0;

  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    errors.push("Manifest must be a JSON object");
  } else {
    rejectUnsupportedProperties(manifest, MANIFEST_KEYS, "Manifest", errors);
  }
  if (manifest?.schemaVersion !== 1) errors.push("schemaVersion must be 1");
  if (typeof manifest?.releaseVersion !== "string" || !SEMVER.test(manifest.releaseVersion)) {
    errors.push("releaseVersion must be a valid semantic version");
  }
  if (!isIsoDateTime(manifest?.createdAt)) {
    errors.push("createdAt must be a valid RFC 3339 date-time with an explicit timezone");
  }
  if (!Array.isArray(manifest?.repositories)) errors.push("repositories must be an array");

  for (const repository of repositories) {
    if (!repository || typeof repository !== "object" || Array.isArray(repository)) {
      errors.push("Repository entry must be a JSON object");
      continue;
    }
    rejectUnsupportedProperties(repository, REPOSITORY_KEYS, String(repository.name ?? "Repository"), errors);
    const name = repository.name;
    if (typeof name !== "string" || !PROJECT_SET.has(name)) {
      errors.push(`Unknown Brightdesk repository: ${String(name)}`);
      continue;
    }
    if (seenProjects.has(name)) {
      errors.push(`Duplicate repository: ${name}`);
      continue;
    }
    seenProjects.add(name);

    if (typeof repository.version !== "string" || !SEMVER.test(repository.version)) {
      errors.push(`${name} version must be a valid semantic version`);
    } else if (typeof manifest?.releaseVersion === "string" && repository.version !== manifest.releaseVersion) {
      errors.push(`${name} version must match releaseVersion ${manifest.releaseVersion}`);
    }
    const buildSource = repository.buildSource;
    if (!buildSource || typeof buildSource !== "object" || Array.isArray(buildSource)) {
      errors.push(`${name} buildSource must be a JSON object`);
    } else {
      rejectUnsupportedProperties(buildSource, BUILD_SOURCE_KEYS, `${name} buildSource`, errors);
      if (typeof buildSource.repository !== "string" || !BUILD_SOURCE_REPOSITORY.test(buildSource.repository)) {
        errors.push(`${name} buildSource.repository must be a GitHub owner/repository name`);
      }
      if (typeof buildSource.commit !== "string" || !COMMIT_SHA.test(buildSource.commit)) {
        errors.push(`${name} buildSource.commit must be a 40-character Git commit SHA`);
      }
    }
    if (!Array.isArray(repository.artifacts)) {
      errors.push(`${name} artifacts must be an array`);
      continue;
    }

    const seenPairs = new Set();
    for (const artifact of repository.artifacts) {
      if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
        errors.push(`${name} artifact entry must be a JSON object`);
        continue;
      }
      rejectUnsupportedProperties(artifact, ARTIFACT_KEYS, `${name} artifact`, errors);
      manifestArtifactCount += 1;
      const pair = `${String(artifact?.platform)}/${String(artifact?.format)}`;
      const specification = ARTIFACT_BY_PAIR.get(pair);
      if (!specification) errors.push(`${name} has unsupported artifact ${pair}`);
      if (seenPairs.has(pair)) errors.push(`${name} has duplicate artifact entry ${pair}`);
      seenPairs.add(pair);

      if (!safeFilename(artifact?.file) || !isWithinDirectory(artifactsDirectory ?? ".", artifact.file)) {
        errors.push(`${name} has unsafe artifact filename: ${String(artifact?.file)}`);
        continue;
      }
      if (specification && !artifact.file.endsWith(specification.extension)) {
        errors.push(`${name} ${pair} file must end with ${specification.extension}`);
      }
      if (artifactNames.has(artifact.file)) errors.push(`Duplicate artifact filename: ${artifact.file}`);
      artifactNames.add(artifact.file);
      if (!Number.isSafeInteger(artifact?.sizeBytes) || artifact.sizeBytes <= 0) {
        errors.push(`${name} ${pair} sizeBytes must be a positive safe integer`);
      }
      if (typeof artifact?.sha256 !== "string" || !SHA256.test(artifact.sha256)) {
        errors.push(name + " " + pair + " sha256 must be a 64-character hexadecimal digest");
      }
      if (typeof artifact?.minimumOsVersion !== "string"
        || artifact.minimumOsVersion.trim().length > 80
        || !MINIMUM_OS_VERSION.test(artifact.minimumOsVersion.trim())) {
        errors.push(name + " " + pair + " minimumOsVersion must be a numeric dotted OS version");
      } else {

        const minimumOsVersion = artifact.minimumOsVersion.trim();
        const previousMinimum = minimumOsByPlatform.get(artifact.platform);
        if (previousMinimum && previousMinimum !== minimumOsVersion) {
          errors.push("All " + artifact.platform + " artifacts must use the same minimumOsVersion");
        }
        minimumOsByPlatform.set(artifact.platform, minimumOsVersion);
      }

      if (artifactDirectorySafe && specification && Number.isSafeInteger(artifact.sizeBytes) && artifact.sizeBytes > 0 &&
          typeof artifact.sha256 === "string" && SHA256.test(artifact.sha256)) {
        if (await verifyArtifactFile(artifact, artifactsDirectory, errors, openArtifact)) verifiedArtifactCount += 1;
      }
    }

    for (const required of REQUIRED_ARTIFACTS) {
      const pair = `${required.platform}/${required.format}`;
      if (!seenPairs.has(pair)) errors.push(`${name} is missing required artifact ${pair}`);
    }
  }

  for (const expected of EXPECTED_PROJECTS) {
    if (!seenProjects.has(expected)) errors.push(`Missing required repository: ${expected}`);
  }
  if (repositories.length !== EXPECTED_PROJECTS.length) {
    errors.push(`Expected exactly ${EXPECTED_PROJECTS.length} repositories, found ${repositories.length}`);
  }

  if (artifactDirectorySafe) {
    try {
      const entries = await readdir(artifactsDirectory, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isSymbolicLink()) {
          errors.push(`Unexpected symbolic link in artifact directory: ${entry.name}`);
        } else if (entry.isDirectory()) {
          errors.push(`Unexpected directory in artifact directory: ${entry.name}`);
        } else if (entry.isFile()) {
          if (!artifactNames.has(entry.name)) errors.push(`Unlisted artifact file: ${entry.name}`);
        } else {
          errors.push(`Unexpected non-regular entry in artifact directory: ${entry.name}`);
        }
      }
    } catch (error) {
      errors.push(`Could not read artifact directory: ${error.code ?? "read error"}`);
    }
  }

  return {
    ok: errors.length === 0,
    schemaVersion: manifest?.schemaVersion ?? null,
    releaseVersion: manifest?.releaseVersion ?? null,
    projectCount: seenProjects.size,
    expectedArtifactCount: EXPECTED_PROJECTS.length * REQUIRED_ARTIFACTS.length,
    manifestArtifactCount,
    verifiedArtifactCount,
    artifactFilesChecked: artifactDirectorySafe ? verifiedArtifactCount : 0,
    errors
  };
}
