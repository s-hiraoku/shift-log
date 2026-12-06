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

// Whitespace is allowed so a line break between the call and the env read still fails.
const pattern = /Number\s*\(\s*process\.env\./g;

function walk(dir, hits) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".next")) continue;
    if (skipDirs.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(path, hits);
      continue;
    }
    if (!entry.isFile() || !sourceExt.has(extname(entry.name))) continue;
    const text = readFileSync(path, "utf8");
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const line = text.slice(0, match.index).split("\n").length;
      hits.push(`${relative(root, path).split(sep).join("/")}:${line}`);
    }
  }
}

describe("numeric env parsing", () => {
  it("does not call Number on process.env directly", () => {
    const hits = [];
    walk(root, hits);
    const banned = ["Number", "(process.env."].join("");
    assert.deepEqual(
      hits,
      [],
      [`${banned} is not allowed.`, "Use readPositiveInt from @shift-log/schema.", ...hits].join(
        "\n",
      ),
    );
  });
});
