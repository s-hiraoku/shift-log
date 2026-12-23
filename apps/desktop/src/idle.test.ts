import { PermissionsConfigSchema } from "@shift-log/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopCollector } from "./collector.js";
import { createIdleProbe } from "./idle.js";
import type { ExecFileFn } from "./os-observe.js";

function mac(idleNanos: number, locked: boolean): ExecFileFn {
  const lockKey = locked ? ',"CGSSessionScreenIsLocked"=Yes' : "";
  return async (_file, args) => ({
    stdout: args.includes("IOHIDSystem")
      ? `    |   "HIDIdleTime" = ${idleNanos}\n`
      : `"IOConsoleUsers" = ({"kCGSSessionOnConsoleKey"=Yes${lockKey}})`,
    stderr: "",
  });
}

const enabled = () =>
  new DesktopCollector(
    PermissionsConfigSchema.parse({ enabled: true, memories_enabled: true }),
    "http://localhost:8787",
    "dev-token",
  );

describe("createIdleProbe", () => {
  const probe = (platform: NodeJS.Platform, exec: ExecFileFn) =>
    createIdleProbe({ thresholdSeconds: 60, platform, exec })();

  it("is away after the threshold or while the screen is locked on macOS", async () => {
    expect(await probe("darwin", mac(59e9, false))).toEqual({ away: false, idleSeconds: 59 });
    expect(await probe("darwin", mac(60e9, false))).toEqual({ away: true, idleSeconds: 60 });
    expect(await probe("darwin", mac(1e9, true))).toEqual({ away: true, idleSeconds: 1 });
  });

  it("reads xprintidle on Linux and gives up when it is missing", async () => {
    expect(await probe("linux", async () => ({ stdout: "61000\n", stderr: "" }))).toEqual({
      away: true,
      idleSeconds: 61,
    });
    expect(
      await probe("linux", async () => {
        throw new Error("ENOENT");
      }),
    ).toBeNull();
  });
});

describe("DesktopCollector.trackIdle", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("emits one marker per change, dated at the last input", () => {
    vi.useFakeTimers({ now: new Date("2026-09-12T00:06:00.000Z") });
    const collector = enabled();
    collector.trackIdle({ away: true, idleSeconds: 60 });
    collector.trackIdle({ away: true, idleSeconds: 65 });
    vi.setSystemTime(new Date("2026-09-12T00:08:00.000Z"));
    expect(collector.trackIdle({ away: false, idleSeconds: 2 })).toEqual({
      away: false,
      returned: true,
    });
    expect(collector.drainWindow(new Date()).events.map((e) => [e.type, e.ts])).toEqual([
      ["idle_start", "2026-09-12T00:05:00.000Z"],
      ["idle_end", "2026-09-12T00:07:58.000Z"],
    ]);
  });

  it("does not start an absence before the failed measurement that ended the last one", () => {
    const collector = enabled();
    vi.useFakeTimers({ now: new Date("2026-09-12T00:04:00.000Z") });
    collector.trackIdle({ away: true, idleSeconds: 60 });
    vi.setSystemTime(new Date("2026-09-12T00:05:00.000Z"));
    collector.trackIdle(null);
    vi.setSystemTime(new Date("2026-09-12T00:05:05.000Z"));
    collector.trackIdle({ away: true, idleSeconds: 125 });
    vi.setSystemTime(new Date("2026-09-12T00:08:00.000Z"));
    collector.trackIdle({ away: false, idleSeconds: 0 });
    expect(collector.drainWindow(new Date()).events.map((e) => [e.type, e.ts])).toEqual([
      ["idle_start", "2026-09-12T00:03:00.000Z"],
      ["idle_end", "2026-09-12T00:05:00.000Z"],
      ["idle_start", "2026-09-12T00:05:00.000Z"],
      ["idle_end", "2026-09-12T00:08:00.000Z"],
    ]);
  });

  it("does not upload a window that only has an idle marker", async () => {
    const collector = enabled();
    collector.upload = vi.fn();
    collector.trackIdle({ away: true, idleSeconds: 60 });
    expect(await collector.flushWindow(new Date())).toEqual({ uploaded: false, retained: 0 });
    expect(collector.upload).not.toHaveBeenCalled();
  });
});
