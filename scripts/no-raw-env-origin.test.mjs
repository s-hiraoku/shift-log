import { readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const skipDirs = new Set([
  "node_modules",
  "dist",
  ".git",
  ".next",
  ".turbo",
  ".vercel",
  "coverage",
  "data",
  ".tmp",
  "out",
  ".expo",
  ".vitest",
]);

const sourceExt = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"]);

const hint = "readHttpOrigin を使う (@shift-log/schema)";

// Whitespace is allowed so a line break between the call and the env read still fails.
const directRead =
  /(?:process\.)?env(?:\?\.)?\.SHIFTLOG_API_ORIGIN\b|process\.env(?:\?\.)?\[\s*['"]SHIFTLOG_API_ORIGIN['"]\s*\]/g;

function walk(dir, files) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".next")) continue;
    if (skipDirs.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(path, files);
      continue;
    }
    if (!entry.isFile() || !sourceExt.has(extname(entry.name))) continue;
    files.push(path);
  }
}

function rel(path) {
  return relative(root, path).split(sep).join("/");
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function isTestFile(path) {
  return /\.test\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/.test(path);
}

/** Index ranges of readHttpOrigin( ... ), so a read used as its argument is allowed. */
function helperSpans(text) {
  const spans = [];
  const call = /readHttpOrigin\s*\(/g;
  let match;
  while ((match = call.exec(text)) !== null) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          spans.push([open, i]);
          break;
        }
      }
    }
  }
  return spans;
}

function insideHelper(spans, index) {
  return spans.some(([start, end]) => index > start && index < end);
}

function isWrite(text, index, length) {
  const before = text.slice(Math.max(0, index - 16), index);
  if (/delete\s+$/.test(before)) return true;
  const after = text.slice(index + length);
  if (/^\s*==/.test(after)) return false;
  return /^\s*(?:\?\?=|[+\-*/%]?=)/.test(after);
}

describe("API origin env parsing", () => {
  it("does not read SHIFTLOG_API_ORIGIN except as a readHttpOrigin argument", () => {
    const files = [];
    walk(root, files);
    const hits = [];
    for (const path of files) {
      // Tests stash the raw string to restore the process. They do not interpret it.
      if (isTestFile(path)) continue;
      const text = readFileSync(path, "utf8");
      const spans = helperSpans(text);
      directRead.lastIndex = 0;
      let match;
      while ((match = directRead.exec(text)) !== null) {
        if (insideHelper(spans, match.index)) continue;
        if (isWrite(text, match.index, match[0].length)) continue;
        hits.push(`${rel(path)}:${lineOf(text, match.index)}`);
      }
    }
    assert.deepEqual(hits, [], [hint, ...hits].join("\n"));
  });

  it("keeps the shell and example defaults on readHttpOrigin's origin", async () => {
    const { DEFAULT_API_ORIGIN } = await import("../packages/schema/http-origin.mjs");
    const example = readFileSync(join(root, ".env.example"), "utf8");
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const escaped = DEFAULT_API_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(example, new RegExp(`^SHIFTLOG_API_ORIGIN=${escaped}$`, "m"), hint);
    assert.match(pkg.scripts.seed, new RegExp(`SHIFTLOG_API_ORIGIN:-${escaped}`), hint);
  });
});
