import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONTROL_PORT, readControlPort } from "./control-port.js";

describe("readControlPort", () => {
  const previous = process.env.SHIFTLOG_CONTROL_PORT;

  afterEach(() => {
    if (previous === undefined) delete process.env.SHIFTLOG_CONTROL_PORT;
    else process.env.SHIFTLOG_CONTROL_PORT = previous;
  });

  it("uses 8791 when the env is missing, 0, or not a positive integer", () => {
    delete process.env.SHIFTLOG_CONTROL_PORT;
    expect(readControlPort()).toBe(DEFAULT_CONTROL_PORT);
    expect(DEFAULT_CONTROL_PORT).toBe(8791);

    process.env.SHIFTLOG_CONTROL_PORT = "0";
    expect(readControlPort()).toBe(8791);

    process.env.SHIFTLOG_CONTROL_PORT = "nope";
    expect(readControlPort()).toBe(8791);
  });

  it("reads a positive integer port", () => {
    process.env.SHIFTLOG_CONTROL_PORT = "8800";
    expect(readControlPort()).toBe(8800);
    expect(readControlPort("8792")).toBe(8792);
  });
});
