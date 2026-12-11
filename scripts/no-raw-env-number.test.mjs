import { readdirSync, readFileSync } from "node:fs";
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

/**
 * Env vars that must be interpreted with readPositiveInt.
 * MCP port stays out of this list: it rejects bad values instead of falling back.
 */
const numericEnv = [
  "PORT",
  "SHIFTLOG_CONTROL_PORT",
  "SHIFTLOG_MAX_UPLOAD_BYTES",
  "SHIFTLOG_RETENTION_SWEEP_MS",
  "SHIFTLOG_TICK_MS",
  "SHIFTLOG_FLUSH_MS",
  "SHIFTLOG_RATE_LIMIT_PER_MIN",
  "SHIFTLOG_TEN_MINUTE_RETENTION_DAYS",
];

const hint = "readPositiveInt を使う (@shift-log/schema)";

// Whitespace is allowed so a line break between the call and the env read still fails.
const numberCall = /Number\s*\(\s*process\.env\./g;
const nameAlt = numericEnv.join("|");
const directRead = new RegExp(
  String.raw`process\.env(?:\?\.)?\.(?:${nameAlt})\b|process\.env(?:\?\.)?\[\s*['"](?:${nameAlt})['"]\s*\]`,
  "g",
);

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

/** Index ranges of readPositiveInt( ... ), so a read used as its argument is allowed. */
function helperSpans(text) {
  const spans = [];
  const call = /readPositiveInt\s*\(/g;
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

describe("numeric env parsing", () => {
  it("does not call Number on process.env directly", () => {
    const files = [];
    walk(root, files);
    const hits = [];
    for (const path of files) {
      const text = readFileSync(path, "utf8");
      numberCall.lastIndex = 0;
      let match;
      while ((match = numberCall.exec(text)) !== null) {
        hits.push(`${rel(path)}:${lineOf(text, match.index)}`);
      }
    }
    assert.deepEqual(hits, [], [hint, ...hits].join("\n"));
  });

  it("does not read known numeric env vars except as readPositiveInt arguments", () => {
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
});
