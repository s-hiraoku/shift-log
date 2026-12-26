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

const markerOnSkipOnly = `
          already_requested=$(jq -r --arg sha "$HEAD_SHA" '
            [
              .[]
              | select((.body // "") | test("(^|\\\\s)@codex\\\\s+review(\\\\s|$)"; "i"))
              | select((.body // "") | test("<!--\\\\s*codex-review-request:v1\\\\s+" + $sha + "\\\\s*-->"))
            ] | length > 0
          ' <<<"$comments")
          request_body='@codex review'
          gh api -X POST "repos/$REPO/issues/$PR/comments" -f body="$request_body" --silent
`;

const markerWithoutMention = `
          already_requested=$(jq -r --arg sha "$HEAD_SHA" '
            [
              .[]
              | select((.body // "") | test("<!--\\\\s*codex-review-request:v1\\\\s+" + $sha + "\\\\s*-->"))
            ] | length > 0
          ' <<<"$comments")
          request_body=$(printf '@codex review\\n<!-- codex-review-request:v1 %s -->' "$HEAD_SHA")
          gh api -X POST "repos/$REPO/issues/$PR/comments" -f body="$request_body" --silent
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
  return /gh api\s+-X POST[\s\S]{0,240}(?:@codex review|\$request_body)/i.test(text);
}

function postedBodyHasHeadMarker(text) {
  const printed = text.match(
    /request_body=\$\(printf\s+'([^']*)'\s+"\$HEAD_SHA"\)/,
  );
  if (printed) {
    return (
      /@codex review/.test(printed[1]) &&
      /codex-review-request:v1/.test(printed[1])
    );
  }
  return /(?:^|[\s"'=])body=['"][^'"]*@codex review[^'"]*codex-review-request:v1[^'"]*['"]/m.test(
    text,
  );
}

function skipRequiresMentionAndMarker(text) {
  const skip = text.match(/already_requested=\$\(jq[\s\S]*?<<<"\$comments"\)/);
  if (!skip) return false;
  return (
    /@codex\\+s\+review/.test(skip[0]) &&
    /codex-review-request:v1/.test(skip[0]) &&
    /--arg sha "\$HEAD_SHA"/.test(skip[0])
  );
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
    const bareVar = /request_body=['"]@codex review['"]/.test(text);
    if (barePost || bareVar || !postedBodyHasHeadMarker(text)) {
      hits.push(`${label}:codex-review-body`);
    }
    if (!skipRequiresMentionAndMarker(text)) {
      hits.push(`${label}:codex-review-skip`);
    }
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

  it("rejects a posted request_body that drops the HEAD SHA marker", () => {
    const hits = reviewRequestViolations("marker-on-skip-only", markerOnSkipOnly);
    assert.ok(
      hits.some((hit) => hit.endsWith(":codex-review-body")),
      "skip-side marker text must not hide a posted body without the HEAD SHA",
    );
  });

  it("rejects skip logic that treats a marker-only comment as a request", () => {
    const hits = reviewRequestViolations("marker-without-mention", markerWithoutMention);
    assert.ok(
      hits.some((hit) => hit.endsWith(":codex-review-skip")),
      "a marker without @codex review must not count as an existing request",
    );
  });

  it("does not use commit dates to decide a review was already requested", () => {
    const hits = [];
    for (const path of workflowFiles()) {
      hits.push(...reviewRequestViolations(rel(path), readFileSync(path, "utf8")));
    }
    assert.deepEqual(hits, [], [hint, ...hits].join("\n"));
  });
});
