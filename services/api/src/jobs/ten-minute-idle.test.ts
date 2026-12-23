import type { InteractionEvent, WindowUpload } from "@shift-log/schema";
import { describe, expect, it } from "vitest";
import { aggregateTenMinuteWindow } from "./ten-minute.js";

const at = (minute: number) => new Date(Date.UTC(2026, 8, 12, 0, 0, minute * 60)).toISOString();

function event(type: InteractionEvent["type"], minute: number, app?: string): InteractionEvent {
  return { id: `${type}_${minute}`, type, ts: at(minute), device: "desk", ...(app ? { app } : {}) };
}

function aggregate(events: InteractionEvent[]) {
  const upload: WindowUpload = {
    metadata: {
      window_id: "w",
      window_start: at(0),
      window_end: at(10),
      devices: ["desk"],
      dual_lane: false,
      event_count: events.length,
      paused: false,
      schema_version: "1",
    },
    events,
  };
  return aggregateTenMinuteWindow(upload);
}

describe("idle time in the ten minute aggregate", () => {
  it("does not count the time after the user left", () => {
    const result = aggregate([
      event("app_switch", 0, "Slack"),
      event("app_switch", 1.5, "Code"),
      event("idle_start", 5),
    ]);
    expect(result.apps_dwell).toEqual({ Slack: 90, Code: 210 });
    expect(result.active_seconds).toBe(300);
    expect(result.spans[1]?.end).toBe(at(5));
  });

  it("removes only the away part of a span", () => {
    const result = aggregate([
      event("app_switch", 0, "Code"),
      event("idle_start", 2),
      event("idle_end", 6),
      event("front_window_summary", 6, "Code"),
    ]);
    expect(result.apps_dwell).toEqual({ Code: 360 });
    expect(result.spans[0]?.end).toBe(at(10));
  });

  it("handles a period from an earlier window, and pause", () => {
    expect(aggregate([event("idle_end", 4), event("app_switch", 3, "Code")]).active_seconds).toBe(
      360,
    );
    expect(
      aggregate([event("app_switch", 0, "Code"), event("idle_start", 2), event("pause", 4)])
        .active_seconds,
    ).toBe(480);
  });

  it("keeps the work before an absence when a second idle_end follows", () => {
    // The user came back, paused at once, and resumed later.
    expect(
      aggregate([
        event("app_switch", 0, "Code"),
        event("idle_start", 2),
        event("pause", 5),
        event("resume", 7),
        event("idle_end", 7),
      ]).active_seconds,
    ).toBe(420);
  });

  it("ends an absence from an earlier window at the first pause", () => {
    expect(
      aggregate([event("pause", 3), event("resume", 5), event("idle_end", 5), event("app_switch", 0, "Code")])
        .active_seconds,
    ).toBe(420);
  });

  it("drops an app that was in front only while the user was away", () => {
    const result = aggregate([
      event("app_switch", 0, "Code"),
      event("idle_start", 2),
      event("app_switch", 2.5, "Updater"),
    ]);
    expect(result.apps_dwell).toEqual({ Code: 120 });
    expect(result.top_app).toBe("Code");
  });
});
