import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

test("release audit CI requires the private macOS ARM64 runner labels", () => {
  const match = workflow.match(/^\s*runs-on:\s*\[([^\]]+)\]\s*$/m);
  assert.ok(match, "release audit CI must declare an explicit runner label list");
  const labels = match[1].split(",").map((label) => label.trim());
  for (const required of ["self-hosted", "macOS", "ARM64"]) {
    assert.ok(labels.includes(required), `runner must include the ${required} label`);
  }
  assert.doesNotMatch(workflow, /ubuntu-latest|windows-latest|macos-latest/);
});

test("release audit CI uses the repository owner gate instead of a stale username", () => {
  assert.match(workflow, /if:\s*github\.actor\s*==\s*github\.repository_owner/);
  assert.doesNotMatch(workflow, /connormolloy12/);
});

test("release audit CI uses read-only permissions and does not publish", () => {
  assert.match(workflow, /permissions:\s*\n\s+contents:\s*read/);
  assert.doesNotMatch(workflow, /workflow_dispatch|gh release create|npm publish|git push/);
});
