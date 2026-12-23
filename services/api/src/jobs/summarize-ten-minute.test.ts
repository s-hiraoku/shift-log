import { describe, expect, it } from "vitest";
import type { InteractionEvent, WindowUpload } from "@shift-log/schema";
import { serializeMemoryMarkdown } from "@shift-log/schema";
import { MemoryStore } from "../lib/store.js";
import { deterministicTenMinuteBody, summarizeTenMinuteWindow } from "./summarize.js";

const WINDOW_START = "2026-09-11T06:39:00.000Z";
const WINDOW_END = "2026-09-11T06:49:00.000Z";

function event(
  id: string,
  ts: string,
  type: InteractionEvent["type"],
  app: string,
  summary: string,
  site?: string,
): InteractionEvent {
  return {
    id,
    type,
    ts,
    device: "desk",
    app,
    summary,
    ...(site ? { site } : {}),
  };
}

/** 15 events matching the 2026-09-11 ghostty ↔ Slack desk window in #34. */
export function ghosttySlackRoundTripUpload(): WindowUpload {
  return {
    metadata: {
      window_id: "w-2026-09-11-0639",
      window_start: WINDOW_START,
      window_end: WINDOW_END,
      devices: ["desk"],
      dual_lane: false,
      event_count: 15,
      paused: false,
      schema_version: "1",
    },
    events: [
      event("e01", "2026-09-11T06:39:00.000Z", "app_switch", "ghostty", "Focused ghostty"),
      event("e02", "2026-09-11T06:39:15.000Z", "front_window_summary", "ghostty", "hiraoku.shinichi"),
      event("e03", "2026-09-11T06:40:00.000Z", "app_switch", "Slack", "Focused Slack"),
      event(
        "e04",
        "2026-09-11T06:40:15.000Z",
        "front_window_summary",
        "Slack",
        "team_frontend-pr-n10n（チャンネル） - DietrichGebert/ponytail",
        "github.com",
      ),
      event("e05", "2026-09-11T06:41:00.000Z", "app_switch", "ghostty", "Focused ghostty"),
      event("e06", "2026-09-11T06:41:15.000Z", "front_window_summary", "ghostty", "hiraoku.shinichi"),
      event("e07", "2026-09-11T06:42:00.000Z", "app_switch", "Slack", "Focused Slack"),
      event(
        "e08",
        "2026-09-11T06:42:15.000Z",
        "front_window_summary",
        "Slack",
        "team_frontend-pr-n10n（チャンネル） - DietrichGebert/ponytail",
        "github.com",
      ),
      event("e09", "2026-09-11T06:43:00.000Z", "app_switch", "ghostty", "Focused ghostty"),
      event("e10", "2026-09-11T06:43:15.000Z", "front_window_summary", "ghostty", "hiraoku.shinichi"),
      event("e11", "2026-09-11T06:44:00.000Z", "app_switch", "Slack", "Focused Slack"),
      event(
        "e12",
        "2026-09-11T06:44:15.000Z",
        "front_window_summary",
        "Slack",
        "team_frontend-pr-n10n（チャンネル） - DietrichGebert/ponytail",
        "github.com",
      ),
      event("e13", "2026-09-11T06:45:00.000Z", "app_switch", "ghostty", "Focused ghostty"),
      event("e14", "2026-09-11T06:45:15.000Z", "front_window_summary", "ghostty", "hiraoku.shinichi"),
      event("e15", "2026-09-11T06:47:00.000Z", "front_window_summary", "ghostty", "hiraoku.shinichi"),
    ],
  };
}

const EXPECTED_BODY = [
  "## アプリ別滞在時間",
  "",
  "- 06:39 ghostty 420秒",
  "- 06:39 Slack 180秒",
  "",
  "## Focus span",
  "",
  "- 06:39-06:40 ghostty — hiraoku.shinichi",
  "- 06:40-06:41 Slack — team_frontend-pr-n10n（チャンネル） - DietrichGebert/ponytail",
  "- 06:41-06:42 ghostty — hiraoku.shinichi",
  "- 06:42-06:43 Slack — team_frontend-pr-n10n（チャンネル） - DietrichGebert/ponytail",
  "- 06:43-06:44 ghostty — hiraoku.shinichi",
  "- 06:44-06:45 Slack — team_frontend-pr-n10n（チャンネル） - DietrichGebert/ponytail",
  "- 06:45-06:49 ghostty — hiraoku.shinichi",
  "",
  "> skill_candidate: Repeated app switching within a narrow app set",
].join("\n");

describe("deterministicTenMinuteBody", () => {
  it("builds dwell + HH:MM focus spans from a 15-event ghostty/Slack round trip", () => {
    const upload = ghosttySlackRoundTripUpload();
    const out = deterministicTenMinuteBody(upload);

    expect(out.body).toBe(EXPECTED_BODY);
    expect(out.aggregate.apps_dwell).toEqual({ ghostty: 420, Slack: 180 });
    expect(out.aggregate.active_seconds).toBe(600);
    expect(out.aggregate.active_seconds).toBe(
      Object.values(out.aggregate.apps_dwell).reduce((sum, n) => sum + n, 0),
    );
    expect(out.aggregate.top_app).toBe("ghostty");
    expect(out.aggregate.sites).toEqual(["github.com"]);
    expect(out.aggregate.projects).toEqual([]);
    expect(out.aggregate.spans).toHaveLength(7);

    const contentLines = out.body
      .split("\n")
      .filter((line) => line.startsWith("- ") || line.startsWith("> "));
    for (const line of contentLines.filter((line) => line.startsWith("- "))) {
      expect(line).toMatch(/\d{2}:\d{2}/);
    }
  });

  it("keeps Slack dwell and uses the app name when titles were omitted", () => {
    const upload: WindowUpload = {
      metadata: {
        window_id: "w-app-only",
        window_start: "2026-09-13T01:00:00.000Z",
        window_end: "2026-09-13T01:10:00.000Z",
        devices: ["desk"],
        dual_lane: false,
        event_count: 2,
        paused: false,
        schema_version: "1",
      },
      events: [
        {
          id: "s1",
          type: "app_switch",
          ts: "2026-09-13T01:00:00.000Z",
          device: "desk",
          app: "Slack",
        },
        {
          id: "s2",
          type: "front_window_summary",
          ts: "2026-09-13T01:00:15.000Z",
          device: "desk",
          app: "Slack",
        },
      ],
    };
    const out = deterministicTenMinuteBody(upload);
    expect(out.aggregate.apps_dwell).toEqual({ Slack: 600 });
    expect(out.body).toContain("- 01:00 Slack 600秒");
    expect(out.body).toContain("- 01:00-01:10 Slack — Slack");
    expect(out.body).not.toContain("チャンネル");
    expect(out.aggregate.sites).toEqual([]);
  });

  it("collects projects from editor and terminal title meta", () => {
    const upload = ghosttySlackRoundTripUpload();
    upload.events = [
      event("e01", "2026-09-11T06:39:00.000Z", "app_switch", "Cursor", "Focused Cursor"),
      {
        ...event(
          "e02",
          "2026-09-11T06:39:15.000Z",
          "front_window_summary",
          "Cursor",
          "shift-log — collector.ts",
        ),
        meta: { file: "collector.ts", project: "shift-log" },
      },
      event("e03", "2026-09-11T06:44:00.000Z", "app_switch", "ghostty", "Focused ghostty"),
      {
        ...event(
          "e04",
          "2026-09-11T06:44:15.000Z",
          "front_window_summary",
          "ghostty",
          "~/src/kaizen (main)",
        ),
        meta: { cwd: "~/src/kaizen", branch: "main" },
      },
    ];
    const out = deterministicTenMinuteBody(upload);
    expect(out.aggregate.projects).toEqual(["shift-log", "kaizen"]);
  });
});

describe("input presence", () => {
  function upload(sampled: boolean): WindowUpload {
    const typing = (id: string, ts: string, app: string, active: boolean, pointerActive: boolean) => ({
      id,
      ts,
      app,
      type: "typing_presence" as const,
      device: "desk" as const,
      typing: { active, pointerActive, intervalSeconds: 5 },
    });
    return {
      metadata: {
        window_id: "w-input",
        window_start: "2026-09-13T01:00:00.000Z",
        window_end: "2026-09-13T01:10:00.000Z",
        devices: ["desk"],
        dual_lane: false,
        event_count: 4,
        paused: false,
        ...(sampled ? { input_sampled: true } : {}),
        schema_version: "1",
      },
      events: [
        event("a", "2026-09-13T01:00:00.000Z", "app_switch", "Code", "Focused Code"),
        typing("b", "2026-09-13T01:00:05.000Z", "Code", true, false),
        typing("c", "2026-09-13T01:00:10.000Z", "Code", false, true),
        event("d", "2026-09-13T01:05:00.000Z", "app_switch", "Preview", "Focused Preview"),
      ],
    };
  }

  it("separates time with input from time spent only viewing", () => {
    const out = deterministicTenMinuteBody(upload(true));
    expect(out.aggregate.apps_input_seconds).toEqual({ Code: 10, Preview: 0 });
    expect(out.body).toContain("- 01:00 Code 300秒（入力あり 10秒）");
    expect(out.body).toContain("- 01:00 Preview 300秒（入力あり 0秒）");
  });

  it("says nothing about input when the collector did not measure it", () => {
    const out = deterministicTenMinuteBody(upload(false));
    expect(out.aggregate.apps_input_seconds).toBeUndefined();
    expect(out.body).not.toContain("入力あり");
  });
});

describe("titles, file and branch within a span (#148)", () => {
  const at = (minute: number) => `2026-09-11T06:4${minute}:00.000Z`;

  it("keeps every file and page in the body, and file and branch in the record", async () => {
    const code = (id: string, minute: number, file: string): InteractionEvent => ({
      ...event(id, at(minute), "front_window_summary", "Code", `${file} — shift-log`),
      meta: { file, project: "shift-log", branch: "main" },
    });
    const page = (id: string, minute: number, title: string): InteractionEvent =>
      event(id, at(minute), "browser_navigation", "Chrome", title, "example.com");
    const upload = ghosttySlackRoundTripUpload();
    upload.events = [
      code("a", 0, "collector.ts"),
      code("b", 1, "ten-minute.ts"),
      page("c", 2, "Page one"),
      page("d", 3, "Page two"),
      page("e", 4, "Page three"),
    ];
    const record = await summarizeTenMinuteWindow(new MemoryStore("span-titles"), upload);

    expect(record.body).toContain("Code — collector.ts — shift-log / ten-minute.ts — shift-log");
    expect(record.body).toContain("Chrome — Page one / Page two / Page three");
    expect(record.front_matter.entities).toEqual(
      expect.arrayContaining([
        { kind: "file", value: "collector.ts" },
        { kind: "file", value: "ten-minute.ts" },
      ]),
    );
    expect(record.front_matter.branches).toEqual(["main"]);
    expect(serializeMemoryMarkdown(record)).toContain('branches: ["main"]');
  });

  it("dedupes titles and drops the ones left longest ago past the cap", () => {
    const titles = [...Array.from({ length: 11 }, (_, i) => `t${i}`), "t0"];
    const upload = ghosttySlackRoundTripUpload();
    upload.events = titles.map((title, i) =>
      event(`e${String(i).padStart(2, "0")}`, at(0), "front_window_summary", "Code", title),
    );
    const { aggregate } = deterministicTenMinuteBody(upload);

    expect(aggregate.spans[0]!.titles).toEqual([...titles.slice(2, 11), "t0"]);
  });
});

describe("summarizeTenMinuteWindow projects", () => {
  it("writes projects onto memory front_matter", async () => {
    const store = new MemoryStore("projects-front-matter");
    const upload = ghosttySlackRoundTripUpload();
    upload.events = [
      {
        ...event(
          "e02",
          "2026-09-11T06:39:15.000Z",
          "front_window_summary",
          "Cursor",
          "shift-log — collector.ts",
        ),
        meta: { file: "collector.ts", project: "shift-log" },
      },
    ];
    const record = await summarizeTenMinuteWindow(store, upload);
    expect(record.front_matter.projects).toEqual(["shift-log"]);
    expect(serializeMemoryMarkdown(record)).toContain('projects: ["shift-log"]');
  });
});
