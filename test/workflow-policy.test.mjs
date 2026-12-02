import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

test("release audit CI runs on GitHub-hosted Ubuntu", () => {
  assert.ok(workflow.includes("runs-on: ubuntu-latest"));
  assert.doesNotMatch(workflow, /self-hosted/);
});

test("release audit CI uses the repository owner gate instead of a stale username", () => {
  assert.ok(workflow.includes("github.actor == github.repository_owner"));
  assert.doesNotMatch(workflow, /connormolloy12/);
});

test("release audit CI uses read-only permissions and does not publish", () => {
  assert.ok(workflow.includes("contents: read"));
  assert.doesNotMatch(workflow, /workflow_dispatch|gh release create|npm publish|git push/);
});

const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("package metadata and CI use the current Node.js 26.14.0 LTS baseline", () => {
  assert.equal(packageJson.engines.node, "26.14.0");
  assert.ok(workflow.includes("Set up Node.js 26.14.0"));
  assert.ok(workflow.includes('node-version: "26.14.0"'));
  assert.ok(workflow.includes('test "$(node --version)" = "v26.14.0"'));
});
