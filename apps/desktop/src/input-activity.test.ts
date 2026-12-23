import { describe, expect, it } from "vitest";
import { createInputSampler } from "./input-activity.js";

function probe(keyboard: number, pointer: number) {
  return { stdout: `${JSON.stringify({ keyboard, pointer })}\n`, stderr: "" };
}

describe("createInputSampler", () => {
  it("compares the idle time with the time since the previous sample", async () => {
    let clock = 100_000;
    let idle = probe(2, 60);
    const sample = createInputSampler({
      tickMs: 5_000,
      platform: "darwin",
      now: () => clock,
      exec: async () => idle,
    });
    expect(await sample()).toEqual({ keyboard: true, pointer: false, intervalSeconds: 5 });

    clock += 7_000;
    idle = probe(8, 6);
    expect(await sample()).toEqual({ keyboard: false, pointer: true, intervalSeconds: 7 });
  });

  it("caps the period after a sleep", async () => {
    let clock = 0;
    const sample = createInputSampler({
      tickMs: 5_000,
      platform: "darwin",
      now: () => clock,
      exec: async () => probe(30, 30),
    });
    await sample();
    clock += 3_600_000;
    expect(await sample()).toEqual({ keyboard: false, pointer: false, intervalSeconds: 10 });
  });

  it("returns null when it cannot measure", async () => {
    const failing = createInputSampler({
      tickMs: 5_000,
      platform: "darwin",
      exec: async () => {
        throw new Error("osascript failed");
      },
    });
    const linux = createInputSampler({
      tickMs: 5_000,
      platform: "linux",
      exec: async () => probe(0, 0),
    });
    expect(await failing()).toBeNull();
    expect(await linux()).toBeNull();
  });
});
