import { describe, expect, it } from "vitest";
import { readPositiveInt } from "./env.js";

describe("readPositiveInt", () => {
  it("keeps a positive integer and floors a larger finite value", () => {
    expect(readPositiveInt("512000", 512_000)).toBe(512_000);
    expect(readPositiveInt("100.9", 14)).toBe(100);
    expect(readPositiveInt(undefined, 60)).toBe(60);
    expect(readPositiveInt("", 14)).toBe(14);
  });

  it("falls back instead of returning NaN or a non-positive value", () => {
    expect(readPositiveInt("nope", 512_000)).toBe(512_000);
    expect(readPositiveInt("NaN", 512_000)).toBe(512_000);
    expect(readPositiveInt("0", 8787)).toBe(8787);
    expect(readPositiveInt("-3", 8791)).toBe(8791);
    expect(readPositiveInt("Infinity", 60)).toBe(60);
  });

  it("rejects a fallback that is not a positive integer", () => {
    expect(() => readPositiveInt(undefined, Number.NaN)).toThrow(/positive integer/);
  });
});
