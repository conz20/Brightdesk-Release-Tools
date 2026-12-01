import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

test("release audit CI runs on GitHub-hosted Ubuntu", () => {
  assert.match(workflow, /^\\s*runs-on: ubuntu-latest\\s*$/m);
  assert.doesNotMatch(workflow, /self-hosted/);
});

test("release audit CI uses the repository owner gate instead of a stale username", () => {
  assert.match(workflow, /if:\\s*github\\.actor\\s*==\\s*github\\.repository_owner/);
  assert.doesNotMatch(workflow, /connormolloy12/);
});

test("release audit CI uses read-only permissions and does not publish", () => {
  assert.match(workflow, /permissions:\\s*\\n\\s+contents:\\s*read/);
  assert.doesNotMatch(workflow, /workflow_dispatch|gh release create|npm publish|git push/);
});
