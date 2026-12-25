import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

// #171 skipped "@codex review" for a new HEAD when an older request comment
// existed. It compared comment time to the commit date, and a failed date
// lookup treated every historical request as covering the current HEAD.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const workflowDir = join(root, ".github/workflows");

const hint =
  "レビュー依頼済みの判定にコミット日時を使わない。投稿コメントに HEAD SHA を残し、同じ SHA の依頼だけを省略する。";

const dateDedupe = [
  /commit\.committer\.date/,
  /commit\.author\.date/,
  /fromdateiso8601/,
  /\$since_ts\s*==\s*null/,
];

const pastMistake = `
          # Skip if someone already commented "@codex review" at or after the current HEAD commit.
          commit_date=$(gh api "repos/$REPO/commits/$HEAD_SHA" --jq '.commit.committer.date // ""' 2>/dev/null || true)
          already_requested=$(jq -r --arg since "$since_epoch" '
            (($since | tonumber?) // null) as $since_ts
            | [
                .[]
                | select((.body // "") | test("(^|\\\\s)@codex\\\\s+review(\\\\s|$)"; "i"))
                | select(
                    $since_ts == null
                    or (((.created_at // "" | fromdateiso8601?) // null) as $ts | $ts != null and $ts >= $since_ts)
                  )
              ] | length > 0
          ' <<<"$comments")
          gh api -X POST "repos/$REPO/issues/$PR/comments" -f body='@codex review' --silent
`;

const barePost = `
          already_requested=$(jq -r --arg sha "$HEAD_SHA" '
            [ .[] | select((.body // "") | test("<!--\\\\s*codex-review-request:v1\\\\s+" + $sha + "\\\\s*-->")) ] | length > 0
          ' <<<"$comments")
          gh api -X POST "repos/$REPO/issues/$PR/comments" -f body='@codex review' --silent
`;

function rel(path) {
  return relative(root, path).split(sep).join("/");
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function isReviewTrigger(text) {
  return /@codex\s+review/i.test(text) || /@coderabbitai\s+review/i.test(text);
}

function postsCodexReview(text) {
  return /gh api\s+-X POST[\s\S]{0,200}@codex review/i.test(text);
}

function reviewRequestViolations(label, text) {
  if (!isReviewTrigger(text)) return [];
  const hits = [];
  for (const pattern of dateDedupe) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    if (match) hits.push(`${label}:${lineOf(text, match.index)}`);
  }
  if (postsCodexReview(text)) {
    const barePost = /(?:^|[\s"'=])body=['"]@codex review['"]/m.test(text);
    const keyed =
      /codex-review-request:v1/.test(text) &&
      /HEAD_SHA/.test(text) &&
      /--arg sha "\$HEAD_SHA"/.test(text);
    if (barePost || !keyed) hits.push(`${label}:codex-review-body`);
  }
  return hits;
}

function workflowFiles() {
  return readdirSync(workflowDir)
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .sort()
    .map((name) => join(workflowDir, name));
}

describe("review trigger workflows key requests by HEAD SHA", () => {
  it("rejects the #171 timestamp dedupe", () => {
    const hits = reviewRequestViolations("past-mistake", pastMistake);
    assert.ok(hits.length > 0, "the #171 snippet must fail this check");
  });

  it("rejects a Codex review request that does not record the HEAD SHA", () => {
    const hits = reviewRequestViolations("bare-post", barePost);
    assert.ok(hits.length > 0, "a request without the HEAD SHA marker must fail this check");
  });

  it("does not use commit dates to decide a review was already requested", () => {
    const hits = [];
    for (const path of workflowFiles()) {
      hits.push(...reviewRequestViolations(rel(path), readFileSync(path, "utf8")));
    }
    assert.deepEqual(hits, [], [hint, ...hits].join("\n"));
  });
});
