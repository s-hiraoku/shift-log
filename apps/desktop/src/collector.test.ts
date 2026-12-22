import { describe, expect, it } from "vitest";
import { PermissionsConfigSchema } from "@shift-log/schema";
import { DesktopCollector, emitOsTick } from "./collector.js";

describe("DesktopCollector", () => {
  it("does not collect when default-off", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({}),
      "http://localhost:8787",
      "dev-token",
    );
    collector.observe({
      id: "1",
      type: "click",
      ts: new Date().toISOString(),
      app: "Code",
    });
    const window = collector.drainWindow(new Date());
    expect(window.events).toHaveLength(0);
  });

  it("drops private browsing and strips keyText", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    collector.observe({
      id: "p",
      type: "browser_navigation",
      ts: new Date().toISOString(),
      app: "Safari",
      site: "secret.example",
      meta: { privateBrowsing: true },
    });
    collector.observe({
      id: "t",
      type: "typing_presence",
      ts: new Date().toISOString(),
      app: "Code",
      typing: { active: true, approxChars: 3 },
      meta: { keyText: "password", other: true },
    });
    const window = collector.drainWindow(new Date());
    expect(window.events).toHaveLength(1);
    expect(window.events[0]?.meta?.keyText).toBeUndefined();
    expect(window.events[0]?.meta?.other).toBe(true);
  });

  it("records Slack dwell without title when title_policy is app_only", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        title_policy: { Slack: "app_only" },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    collector.observe({
      id: "slack-channel",
      type: "front_window_summary",
      ts: "2026-09-13T01:00:00.000Z",
      app: "Slack",
      site: "app.slack.com",
      summary: "team_frontend-pr-n10n（チャンネル）",
      meta: { channel: "team_frontend-pr-n10n" },
    });
    collector.observe({
      id: "code-full",
      type: "front_window_summary",
      ts: "2026-09-13T01:01:00.000Z",
      app: "Code",
      summary: "collector.ts",
    });
    const window = collector.drainWindow(new Date("2026-09-13T01:00:00.000Z"));
    expect(window.events).toEqual([
      {
        id: "slack-channel",
        type: "front_window_summary",
        ts: "2026-09-13T01:00:00.000Z",
        device: "desk",
        app: "Slack",
      },
      {
        id: "code-full",
        type: "front_window_summary",
        ts: "2026-09-13T01:01:00.000Z",
        device: "desk",
        app: "Code",
        summary: "collector.ts",
      },
    ]);
    expect(JSON.stringify(window.events)).not.toContain("team_frontend-pr-n10n");
  });

  it("still drops excluded Slack even when title_policy is app_only", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        apps: { mode: "exclude_listed", exclude: ["Slack"], include_only: [] },
        title_policy: { Slack: "app_only" },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    collector.observe({
      id: "slack-excluded",
      type: "front_window_summary",
      ts: "2026-09-13T01:00:00.000Z",
      app: "Slack",
      summary: "team_frontend-pr-n10n（チャンネル）",
    });
    const window = collector.drainWindow(new Date("2026-09-13T01:00:00.000Z"));
    expect(window.events).toEqual([]);
  });

  it("strips Slack titles from OS ticks when title_policy is app_only", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        title_policy: { slack: "app_only" },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(
      collector,
      { app: "Slack", title: "alice（DM）" },
      null,
    );
    const window = collector.drainWindow(new Date());
    expect(window.events.map((e) => e.app)).toEqual(["Slack", "Slack"]);
    expect(window.events.every((e) => e.summary === undefined)).toBe(true);
    expect(JSON.stringify(window.events)).not.toContain("alice");
  });

  it("redacts secrets and personal data from window titles", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({ enabled: true, memories_enabled: true }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(
      collector,
      {
        app: "ghostty",
        title: "~/src/app (main) — export OPENAI_API_KEY=sk-proj-abcdefghijklmnop1234",
      },
      null,
    );
    emitOsTick(collector, { app: "Mail", title: "Re: 見積 — taro@example.co.jp" }, null);
    const text = JSON.stringify(collector.drainWindow(new Date()).events);
    expect(text).not.toContain("sk-proj-");
    expect(text).not.toContain("taro@example.co.jp");
    expect(text).toContain("~/src/app (main)");
  });

  it("drops private browser windows and password manager titles", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({ enabled: true, memories_enabled: true }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(collector, { app: "Google Chrome", title: "", privateBrowsing: true }, null);
    collector.observe({
      id: "incog",
      type: "front_window_summary",
      ts: new Date().toISOString(),
      app: "Microsoft Edge",
      summary: "Bank - [InPrivate] - Microsoft Edge",
    });
    emitOsTick(collector, { app: "1Password", title: "GitHub — alice personal vault" }, null);
    const events = collector.drainWindow(new Date()).events;
    expect(events.every((e) => e.app === "1Password")).toBe(true);
    expect(JSON.stringify(events)).not.toContain("vault");
  });

  it("respects pause from menu bar", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    collector.pause();
    collector.observe({
      id: "x",
      type: "click",
      ts: new Date().toISOString(),
      app: "Code",
    });
    const window = collector.drainWindow(new Date());
    expect(window.events.every((e) => e.type === "pause")).toBe(true);
  });

  it("emits app_switch and front_window_summary from an OS observation", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(collector, { app: "Cursor", title: "shift-log" }, null);
    emitOsTick(
      collector,
      { app: "Google Chrome", title: "github.com — Pull request", site: "github.com" },
      { app: "Cursor", title: "shift-log" },
    );
    const window = collector.drainWindow(new Date());
    expect(window.events.map((e) => e.type)).toEqual([
      "app_switch",
      "front_window_summary",
      "app_switch",
      "browser_navigation",
    ]);
    expect(window.events.some((e) => e.type === "typing_presence")).toBe(false);
  });

  it("records input presence for the front app, only when there was input", async () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        title_policy: { Slack: "app_only" },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    const front = { app: "Slack", title: "alice（DM）" };
    const last = emitOsTick(collector, front, null, {
      keyboard: true,
      pointer: false,
      intervalSeconds: 5,
    });
    emitOsTick(collector, front, last, { keyboard: false, pointer: false, intervalSeconds: 5 });
    collector.upload = async () => new Response("api down", { status: 503 });
    await collector.flushWindow(new Date());
    const window = collector.drainWindow(new Date());
    expect(window.metadata.input_sampled).toBe(true);
    const typing = window.events.filter((event) => event.type === "typing_presence");
    expect(typing).toHaveLength(1);
    expect(typing[0]).toMatchObject({
      app: "Slack",
      typing: { active: true, pointerActive: false, intervalSeconds: 5 },
    });
    expect(collector.drainWindow(new Date()).metadata.input_sampled).toBeUndefined();
  });

  it("does not mark a window as input sampled when any probe in it failed", async () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({ enabled: true, memories_enabled: true }),
      "http://localhost:8787",
      "dev-token",
    );
    const input = { keyboard: true, pointer: false, intervalSeconds: 5 };
    const code = { app: "Code", title: "shift-log" };
    const preview = { app: "Preview", title: "doc.pdf" };

    const last = emitOsTick(collector, code, null, input);
    emitOsTick(collector, preview, last, null);
    collector.upload = async () => new Response("api down", { status: 503 });
    await collector.flushWindow(new Date());
    // The retried window still contains the unmeasured period.
    emitOsTick(collector, code, preview, input);
    const partial = collector.drainWindow(new Date());
    expect(partial.metadata.input_sampled).toBeUndefined();
    expect(partial.events.some((event) => event.app === "Preview")).toBe(true);

    emitOsTick(collector, code, null, input);
    expect(collector.drainWindow(new Date()).metadata.input_sampled).toBe(true);
  });

  it("records no input presence while paused, in private windows, or on excluded sites", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        sites: { mode: "exclude_listed", exclude: ["github.com"], include_only: [] },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    const input = { keyboard: true, pointer: true, intervalSeconds: 5 };
    emitOsTick(collector, { app: "Google Chrome", title: "", privateBrowsing: true }, null, input);
    emitOsTick(collector, { app: "Google Chrome", title: "PR", site: "github.com" }, null, input);
    const events = collector.drainWindow(new Date()).events;
    expect(events.filter((event) => event.type === "typing_presence")).toEqual([]);

    collector.pause();
    emitOsTick(collector, { app: "Code", title: "shift-log" }, null, input);
    const paused = collector.drainWindow(new Date());
    expect(paused.events.map((event) => event.type)).toEqual(["pause"]);
    expect(paused.metadata.input_sampled).toBeUndefined();
  });

  it("records no events for an incognito window", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(
      collector,
      {
        app: "Google Chrome",
        title: "New Tab",
        site: "github.com",
        urlPath: "/settings/permissions",
        privateBrowsing: true,
      },
      null,
    );
    expect(collector.drainWindow(new Date()).events).toEqual([]);
  });

  it("keeps a normal Chrome path and omits a path when privacy is unknown", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(
      collector,
      {
        app: "Google Chrome",
        title: "shift-log/pull/98",
        site: "github.com",
        urlPath: "/s-hiraoku/shift-log/pull/98",
      },
      null,
    );
    emitOsTick(
      collector,
      {
        app: "Safari",
        title: "Permissions",
        site: "github.com",
        urlPath: "/settings/permissions",
        privateBrowsingUnknown: true,
      },
      { app: "Google Chrome", title: "shift-log/pull/98" },
    );
    const events = collector.drainWindow(new Date()).events;
    const chrome = events.find((event) => event.type === "browser_navigation" && event.app === "Google Chrome");
    const safari = events.find((event) => event.type === "browser_navigation" && event.app === "Safari");
    expect(chrome?.urlPath).toBe("/s-hiraoku/shift-log/pull/98");
    expect(safari?.urlPath).toBeUndefined();
    expect(safari?.meta).toEqual({ privateBrowsingUnknown: true });
    expect(JSON.stringify(events)).not.toContain("/settings/permissions");
  });

  it("copies urlPath onto browser_navigation only", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(
      collector,
      {
        app: "Google Chrome",
        title: "shift-log/pull/98",
        site: "github.com",
        urlPath: "/s-hiraoku/shift-log/pull/98",
      },
      null,
    );
    const window = collector.drainWindow(new Date());
    const nav = window.events.find((event) => event.type === "browser_navigation");
    const appSwitch = window.events.find((event) => event.type === "app_switch");
    expect(nav?.urlPath).toBe("/s-hiraoku/shift-log/pull/98");
    expect(appSwitch).toMatchObject({ type: "app_switch", app: "Google Chrome" });
    expect(appSwitch).not.toHaveProperty("urlPath");
  });

  it("drops navigation urlPath, summary, and site when title_policy is app_only", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        title_policy: { "Google Chrome": "app_only" },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(
      collector,
      {
        app: "Google Chrome",
        title: "shift-log/pull/98",
        site: "github.com",
        urlPath: "/s-hiraoku/shift-log/pull/98",
      },
      null,
    );
    const nav = collector.drainWindow(new Date()).events.find((event) => event.type === "browser_navigation");
    expect(nav).toEqual({
      id: expect.any(String),
      ts: expect.any(String),
      type: "browser_navigation",
      device: "desk",
      app: "Google Chrome",
    });
  });

  it("drops the navigation event when the site is excluded", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
        sites: { mode: "exclude_listed", exclude: ["github.com"], include_only: [] },
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(collector, { app: "Cursor", title: "shift-log" }, null);
    emitOsTick(
      collector,
      {
        app: "Google Chrome",
        title: "shift-log/pull/98",
        site: "github.com",
        urlPath: "/s-hiraoku/shift-log/pull/98",
      },
      { app: "Cursor", title: "shift-log" },
    );
    const window = collector.drainWindow(new Date());
    expect(window.events.map((event) => event.type)).toEqual(["app_switch", "front_window_summary"]);
    expect(window.events.map((event) => event.app)).toEqual(["Cursor", "Cursor"]);
    expect(window.events.some((event) => event.type === "browser_navigation")).toBe(false);
    expect(JSON.stringify(window.events)).not.toContain("/s-hiraoku/shift-log/pull/98");
  });

  it("copies interpreted editor and terminal title meta onto events", () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://localhost:8787",
      "dev-token",
    );
    emitOsTick(collector, { app: "Cursor", title: "shift-log — collector.ts" }, null);
    emitOsTick(
      collector,
      { app: "ghostty", title: "~/src/shift-log (main)" },
      { app: "Cursor", title: "shift-log — collector.ts" },
    );
    const window = collector.drainWindow(new Date());
    const cursor = window.events.find((e) => e.app === "Cursor");
    const ghostty = window.events.find((e) => e.app === "ghostty" && e.type === "front_window_summary");
    expect(cursor?.meta).toEqual({ project: "shift-log", file: "collector.ts" });
    expect(ghostty?.meta).toEqual({ cwd: "~/src/shift-log", branch: "main" });
  });

  it("keeps buffered events when upload rejects", async () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://127.0.0.1:1",
      "dev-token",
    );
    collector.observe({
      id: "keep-me",
      type: "app_switch",
      ts: "2026-09-12T00:00:00.000Z",
      app: "Code",
    });
    collector.upload = async () => {
      throw new Error("ECONNREFUSED");
    };

    const first = await collector.flushWindow(new Date("2026-09-12T00:00:00.000Z"));
    expect(first).toEqual({
      uploaded: false,
      retained: 1,
      windowId: "desk_2026-09-12T00:00:00.000Z",
    });
    expect(collector.pendingEventCount()).toBe(1);
    expect(collector.lastUploadError()).toBe("ECONNREFUSED");

    const retry = collector.drainWindow(new Date("2026-09-12T00:00:00.000Z"));
    expect(retry.events.map((e) => e.id)).toEqual(["keep-me"]);
  });

  it("keeps buffered events when upload returns HTTP 503", async () => {
    const collector = new DesktopCollector(
      PermissionsConfigSchema.parse({
        enabled: true,
        memories_enabled: true,
      }),
      "http://127.0.0.1:1",
      "dev-token",
    );
    collector.observe({
      id: "keep-503",
      type: "front_window_summary",
      ts: "2026-09-12T00:10:00.000Z",
      app: "Chrome",
    });
    collector.upload = async () => new Response("api down", { status: 503 });

    const first = await collector.flushWindow(new Date("2026-09-12T00:10:00.000Z"));
    expect(first.uploaded).toBe(false);
    expect(first.status).toBe(503);
    expect(first.retained).toBe(1);
    expect(collector.lastUploadError()).toBe("upload 503");

    collector.upload = async () => new Response("ok", { status: 200 });
    const second = await collector.flushWindow(new Date("2026-09-12T00:10:00.000Z"));
    expect(second).toEqual({
      uploaded: true,
      status: 200,
      retained: 0,
      windowId: "desk_2026-09-12T00:10:00.000Z",
    });
    expect(collector.pendingEventCount()).toBe(0);
    expect(collector.lastUploadError()).toBeUndefined();
  });
});
