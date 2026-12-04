import { describe, expect, it } from "vitest";
import {
  TIMELINE_LOAD_MORE_LABEL,
  applyTimelinePage,
  timelineEmptyMessage,
  timelineListPath,
} from "./timeline";

describe("timelineEmptyMessage", () => {
  it("keeps the unseeded copy when the query is empty", () => {
    expect(timelineEmptyMessage("")).toBe(
      "まだ記憶がありません。収集を有効化して窓をアップロードしてください。",
    );
  });

  it("names the query when a search returns no hits", () => {
    expect(timelineEmptyMessage("Code")).toBe(
      "「Code」に一致する記憶はありません。",
    );
  });
});

describe("timeline pagination", () => {
  const cursor = "2026-12-01T00:00:00.000Z|mem_a";

  it("requests the first timeline page without a cursor", () => {
    expect(timelineListPath("", null)).toBe("/v1/timeline");
  });

  it("sends next_cursor back as the cursor query", () => {
    expect(timelineListPath("", cursor)).toBe(
      `/v1/timeline?cursor=${encodeURIComponent(cursor)}`,
    );
  });

  it("searches without carrying a timeline cursor", () => {
    expect(timelineListPath("Code / Chrome", cursor)).toBe(
      `/v1/search?q=${encodeURIComponent("Code / Chrome")}`,
    );
  });

  it("appends the next page and keeps a further cursor", () => {
    expect(
      applyTimelinePage([{ id: "a" }], { items: [{ id: "b" }], next_cursor: cursor }, "append"),
    ).toEqual({
      items: [{ id: "a" }, { id: "b" }],
      nextCursor: cursor,
    });
  });

  it("stops when the page has no next_cursor", () => {
    expect(
      applyTimelinePage([{ id: "a" }], { items: [{ id: "b" }], next_cursor: null }, "append"),
    ).toEqual({
      items: [{ id: "a" }, { id: "b" }],
      nextCursor: null,
    });
  });

  it("replaces the list on a new search", () => {
    expect(applyTimelinePage([{ id: "a" }, { id: "b" }], { items: [{ id: "q" }] }, "replace")).toEqual({
      items: [{ id: "q" }],
      nextCursor: null,
    });
  });

  it("labels the control that loads the next page", () => {
    expect(TIMELINE_LOAD_MORE_LABEL).toBe("続きを読み込む");
  });
});
