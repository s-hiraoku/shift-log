import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

// #174 sent garden-wake-implement then garden-wake-pr-care in a for-loop.
// GitHub Actions runs that script with bash -e, so the first failed POST
// skipped the second wake. The generator (hiraoku-software-garden #154)
// tries every event type, then exits non-zero if any send failed.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const workflowPath = join(root, ".github/workflows/garden-wake.yml");

const hint =
  "起床通知が複数あるときは、一方の送信が失敗しても残りを送り、どれかが失敗したらステップを失敗させる。garden hub wake-workflow が生成する failed=0 / || failed=1 / exit \"$failed\" に合わせる。";

const pastMistake = `
          if [ -z "$GH_TOKEN" ] || [ -z "$CONTROL_PLANE" ]; then
            echo "::warning::GARDEN_WAKE_TOKEN or the Control Plane is not set; the worker will pick this up on its schedule"
            exit 0
          fi
          if ! [[ "$CONTROL_PLANE" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ ]]; then
            echo "::error::Control Plane must be owner/repo"
            exit 1
          fi
          for event_type in $EVENT_TYPES; do
            gh api -X POST "repos/$CONTROL_PLANE/dispatches" -f "event_type=$event_type"
          done
`;

function wakeRunScript(text) {
  const match = text.match(/ {8}run: \|\n((?: {10}.*\n?)+)/);
  assert.ok(match, "garden-wake.yml に起床通知の run ブロックがない");
  return match[1].replace(/^ {10}/gm, "");
}

function runWake(script, { failEvent }) {
  const dir = mkdtempSync(join(tmpdir(), "garden-wake-"));
  const attemptsPath = join(dir, "attempts");
  const ghPath = join(dir, "gh");
  writeFileSync(attemptsPath, "");
  writeFileSync(
    ghPath,
    `#!/usr/bin/env bash
set -euo pipefail
event=""
for arg in "$@"; do
  case "$arg" in
    event_type=*) event="\${arg#event_type=}" ;;
  esac
done
printf '%s\\n' "$event" >> "$ATTEMPTS_FILE"
if [ -n "$FAIL_EVENT" ] && [ "$event" = "$FAIL_EVENT" ]; then
  exit 1
fi
`,
  );
  chmodSync(ghPath, 0o755);
  const result = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      GH_TOKEN: "test-token",
      CONTROL_PLANE: "owner/control-plane",
      EVENT_TYPES: "garden-wake-implement garden-wake-pr-care",
      ATTEMPTS_FILE: attemptsPath,
      FAIL_EVENT: failEvent ?? "",
    },
  });
  const attempts = readFileSync(attemptsPath, "utf8")
    .split("\n")
    .filter(Boolean);
  return { status: result.status, attempts, stderr: result.stderr };
}

describe("garden wake dispatches stay independent", () => {
  it("rejects the #174 loop that stops after the first failed send", () => {
    const firstFails = runWake(pastMistake, {
      failEvent: "garden-wake-implement",
    });
    assert.deepEqual(
      firstFails.attempts,
      ["garden-wake-implement"],
      "the #174 snippet must skip the second wake when the first send fails",
    );
    assert.notEqual(firstFails.status, 0);
  });

  it("sends the remaining wake when the first dispatch fails", () => {
    const script = wakeRunScript(readFileSync(workflowPath, "utf8"));
    const firstFails = runWake(script, {
      failEvent: "garden-wake-implement",
    });
    assert.deepEqual(
      firstFails.attempts,
      ["garden-wake-implement", "garden-wake-pr-care"],
      hint,
    );
    assert.notEqual(
      firstFails.status,
      0,
      "a failed wake must still fail the step after the other send is tried",
    );

    const secondFails = runWake(script, {
      failEvent: "garden-wake-pr-care",
    });
    assert.deepEqual(
      secondFails.attempts,
      ["garden-wake-implement", "garden-wake-pr-care"],
      hint,
    );
    assert.notEqual(secondFails.status, 0);

    const bothOk = runWake(script, { failEvent: "" });
    assert.deepEqual(bothOk.attempts, [
      "garden-wake-implement",
      "garden-wake-pr-care",
    ]);
    assert.equal(bothOk.status, 0, bothOk.stderr);
  });
});
