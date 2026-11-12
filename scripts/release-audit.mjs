import { lstat, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { auditReleaseManifest } from "./release-audit-core.mjs";

const [manifestArgument, artifactsArgument] = process.argv.slice(2);

if (!manifestArgument || !artifactsArgument) {
  process.stderr.write(
    "Usage: npm run audit -- <release-manifest.json> <artifact-directory>\n"
  );
  process.exitCode = 2;
} else {
  try {
    const manifestPath = resolve(manifestArgument);
    const artifactsDirectory = resolve(artifactsArgument);
    const manifestMetadata = await lstat(manifestPath);
    if (manifestMetadata.isSymbolicLink()) {
      throw new Error("Manifest file must not be a symbolic link.");
    }
    if (!manifestMetadata.isFile()) {
      throw new Error("Manifest path must be a regular file.");
    }
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const report = await auditReleaseManifest(manifest, { artifactsDirectory });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`Release audit could not complete: ${error.message}\n`);
    process.exitCode = 1;
  }
}
