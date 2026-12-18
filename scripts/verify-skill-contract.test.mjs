import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

// 727af86 wrote the verify map against an older contract: a 400 body equal to
// {"error":"invalid_request"}, recent limit=200 still 200, no paging control,
// and a second timeline page titled Terminal after any demo seed.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const verifyRoot = join(root, ".cursor/skills/verify-shift-log");

const issuesHint =
  '400 の本文は error と issues を含む。{"error":"invalid_request"} との完全一致を書かない。error が invalid_request であることと、issues 配列があることを書く。';
const recentHint =
  "AgentRecentQuerySchema は上限を超える limit を 400 invalid_request で拒む。/v1/agent/recent?limit=200 を 200 や 36 件への切り詰めと書かない。";
const pagingHint =
  "タイムラインは next_cursor が文字列のとき「続きを読み込む」を出す。ページング操作がない、待つな、と書かない。";
const pageOrderHint =
  "2ページ目のタイトルは投入回数で変わる。Terminal / Slack を次ページと書くときは、空のインスタンスへ exactly one demo seed と前提を同じ行に書く。";

function rel(path) {
  return relative(root, path).split(sep).join("/");
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function verifyMarkdown() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (entry.isFile() && entry.name.endsWith(".md")) files.push(path);
    }
  };
  walk(verifyRoot);
  return files.map((path) => ({ path, rel: rel(path), text: readFileSync(path, "utf8") }));
}

function hits(files, pattern) {
  const found = [];
  for (const file of files) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(file.text)) !== null) {
      found.push(`${file.rel}:${lineOf(file.text, match.index)}`);
    }
  }
  return found;
}

describe("verify skill follows the handler", () => {
  const app = readFileSync(join(root, "services/api/src/app.ts"), "utf8");
  const schema = readFileSync(join(root, "packages/schema/src/api.ts"), "utf8");
  const timeline = readFileSync(join(root, "apps/web/lib/timeline.ts"), "utf8");
  const files = verifyMarkdown();

  it("does not treat a 400 invalid_request body as the error field alone", () => {
    assert.match(
      app,
      /error:\s*"invalid_request"\s*,\s*issues:\s*err\.issues/,
      'services/api/src/app.ts の ZodError は { error: "invalid_request", issues: err.issues } を返す',
    );
    assert.deepEqual(hits(files, /\{"error"\s*:\s*"invalid_request"\s*\}/g), [], issuesHint);
  });

  it("does not say recent limit=200 stays 200 or is capped", () => {
    const recentSchema = schema.match(
      /export const AgentRecentQuerySchema = z\.object\(\{[\s\S]*?\n\}\);/,
    );
    assert.ok(recentSchema, "AgentRecentQuerySchema が見つからない");
    const max = recentSchema[0].match(/\.max\((\d+)\)/);
    assert.ok(max, "AgentRecentQuerySchema の limit に .max がない");
    assert.ok(
      Number(max[1]) < 200,
      `recent の上限が 200 以上なら、この禁止文を見直す (max=${max[1]})`,
    );
    const route = app.match(/app\.get\("\/v1\/agent\/recent"[\s\S]*?\n  \}\);/);
    assert.ok(route, "/v1/agent/recent が見つからない");
    assert.match(route[0], /AgentRecentQuerySchema\.parse/, recentHint);
    assert.doesNotMatch(route[0], /Math\.min/, recentHint);

    const bad =
      /stays (?:HTTP )?200|capped at \d+|does not return that 400|instead of rejected|at most 36 memories/g;
    const found = [];
    for (const file of files) {
      const lines = file.text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("/v1/agent/recent")) continue;
        bad.lastIndex = 0;
        if (bad.test(line)) found.push(`${file.rel}:${i + 1}`);
      }
    }
    assert.deepEqual(found, [], [recentHint, ...found].join("\n"));
  });

  it("does not deny the timeline load-more control", () => {
    assert.match(
      timeline,
      /export const TIMELINE_LOAD_MORE_LABEL = "続きを読み込む"/,
      "apps/web/lib/timeline.ts のボタン文言が変わったら、検証手順の期待も同時に変える",
    );
    const found = [];
    const seen = new Set();
    const bad = /There is no paging control|Do not wait for a load-more button|renders `items` only/g;
    for (const file of files) {
      bad.lastIndex = 0;
      let match;
      while ((match = bad.exec(file.text)) !== null) {
        const key = `${file.rel}:${lineOf(file.text, match.index)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(key);
      }
    }
    assert.deepEqual(found, [], [pagingHint, ...found].join("\n"));
  });

  it("does not require Terminal as the second page unless the seed count is one", () => {
    const found = [];
    for (const file of files) {
      const lines = file.text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("Terminal / Slack — 10分サマリ")) continue;
        if (!/limit=1|next body/.test(line)) continue;
        if (line.includes("exactly one demo seed")) continue;
        found.push(`${file.rel}:${i + 1}`);
      }
    }
    assert.deepEqual(found, [], [pageOrderHint, ...found].join("\n"));
  });
});
