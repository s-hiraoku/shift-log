import { describe, expect, it } from "vitest";
import { DEFAULT_API_ORIGIN, EnvParseError, readHttpOrigin, readPositiveInt } from "./env.js";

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

describe("readHttpOrigin", () => {
  it("uses the loopback default when the value is blank", () => {
    expect(DEFAULT_API_ORIGIN).toBe("http://127.0.0.1:8787");
    expect(readHttpOrigin(undefined)).toBe(DEFAULT_API_ORIGIN);
    expect(readHttpOrigin("")).toBe(DEFAULT_API_ORIGIN);
    expect(readHttpOrigin(undefined, "https://example.test")).toBe("https://example.test");
  });

  it("returns URL.origin and drops a trailing slash, query, or hash", () => {
    expect(readHttpOrigin("http://localhost:8787/")).toBe("http://localhost:8787");
    expect(readHttpOrigin("https://example.test:443")).toBe("https://example.test");
    expect(readHttpOrigin("http://127.0.0.1:8787?x=1")).toBe("http://127.0.0.1:8787");
    expect(readHttpOrigin("http://127.0.0.1:8787#frag")).toBe("http://127.0.0.1:8787");
  });

  it("rejects a non-url, the wrong protocol, credentials, and a path", () => {
    expect(() => readHttpOrigin(" ")).toThrow(EnvParseError);
    expect(() => readHttpOrigin("not a url")).toThrow(EnvParseError);
    expect(() => readHttpOrigin("not a url")).toThrow(/http\(s\) URL/);
    expect(() => readHttpOrigin("ftp://127.0.0.1:8787")).toThrow(/http or https/);
    expect(() => readHttpOrigin("http://user:secret@127.0.0.1:8787")).toThrow(/credentials/);
    expect(() => readHttpOrigin("http://127.0.0.1:8787/v1")).toThrow(/path/);
  });
});
