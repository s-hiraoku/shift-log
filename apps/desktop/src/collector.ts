import {
  canCollect,
  isBrowserApp,
  isSensitiveApp,
  isSourceAllowed,
  omitRestrictedFields,
  omitTitleFields,
  redactEvent,
  redactSensitiveText,
  readHttpOrigin,
  readPositiveInt,
  titleLooksPrivate,
  type InteractionEvent,
  type PermissionsConfig,
  type WindowUpload,
  WINDOW_DURATION_MINUTES,
} from "@shift-log/schema";
import {
  interpretWindowTitle,
  observeFrontWindow,
  type FrontWindow,
} from "./os-observe.js";
import { createInputSampler, type InputSample } from "./input-activity.js";
import { createIdleProbe, type IdleSample } from "./idle.js";
import { getApiToken } from "./credentials.js";
import { startControlServer, type ControlState } from "./control-server.js";

/**
 * Desktop collector (v1 stub).
 * - Menu bar pause/resume is represented by permissions.paused
 * - Never captures screenshots, mic, system audio, or full keylogs
 * - Private browsing is permanently excluded
 * - Emits desk-lane events into 10-minute windows
 */
export class DesktopCollector {
  private buffer: InteractionEvent[] = [];
  private pausedLocal = false;
  private uploadError: string | undefined;
  private inputSampled = false;
  private inputMissed = false;
  /** Set while the user is away: the time of the last input before leaving. */
  private awaySince: number | undefined;
  /** The time of the latest idle_end. A new absence cannot start before it. */
  private backSince: number | undefined;

  constructor(
    private permissions: PermissionsConfig,
    private apiBase: string,
    private token: string,
  ) {}

  pendingEventCount(): number {
    return this.buffer.length;
  }

  lastUploadError(): string | undefined {
    return this.uploadError;
  }

  setPermissions(permissions: PermissionsConfig): void {
    this.permissions = permissions;
  }

  isPaused(): boolean {
    return this.pausedLocal || this.permissions.paused;
  }

  /** Menu bar: Pause */
  pause(): void {
    this.pausedLocal = true;
    this.buffer.push({
      id: `pause_${Date.now()}`,
      type: "pause",
      ts: new Date().toISOString(),
      device: "desk",
      summary: "Collection paused from menu bar",
    });
  }

  /** Menu bar: Resume */
  resume(): void {
    this.pausedLocal = false;
    this.buffer.push({
      id: `resume_${Date.now()}`,
      type: "resume",
      ts: new Date().toISOString(),
      device: "desk",
      summary: "Collection resumed from menu bar",
    });
  }

  /**
   * Emits idle_start / idle_end when the user leaves or comes back. Both are
   * dated at the last input, so the wait for the threshold is not counted.
   * A null sample (cannot be measured) counts as present.
   */
  trackIdle(sample: IdleSample | null): { away: boolean; returned: boolean } {
    // Nothing can be recorded now, so keep the state until it can.
    if (!canCollect(this.permissions) || this.isPaused()) {
      return { away: false, returned: false };
    }
    const away = sample?.away ?? false;
    if (away === (this.awaySince !== undefined)) return { away, returned: false };

    const lastInput = Date.now() - (sample?.idleSeconds ?? 0) * 1000;
    // A failed measurement ends an absence without any input, so the last input
    // can be older than the latest idle_end.
    const at = Math.max(lastInput, (away ? this.backSince : this.awaySince) ?? lastInput);
    this.awaySince = away ? at : undefined;
    if (!away) this.backSince = at;
    const type = away ? "idle_start" : "idle_end";
    this.observe({ id: `${type}_${Date.now()}`, type, ts: new Date(at).toISOString() });
    return { away, returned: !away };
  }

  /** Marks the current window as one where input presence was measured. */
  markInputSampled(): void {
    if (canCollect(this.permissions) && !this.isPaused()) this.inputSampled = true;
  }

  /** Marks the current window as only partly measured. */
  markInputMissed(): void {
    if (canCollect(this.permissions) && !this.isPaused()) this.inputMissed = true;
  }

  observe(event: Omit<InteractionEvent, "device"> & { device?: "desk" }): void {
    if (!canCollect(this.permissions) || this.pausedLocal || this.permissions.paused) {
      return;
    }
    if (event.app && !isSourceAllowed(this.permissions, "apps", event.app)) {
      return;
    }
    if (event.site && !isSourceAllowed(this.permissions, "sites", event.site)) {
      return;
    }
    // Private browsing permanently excluded
    if (event.meta?.privateBrowsing === true) {
      return;
    }
    if (
      event.app &&
      isBrowserApp(event.app) &&
      typeof event.summary === "string" &&
      titleLooksPrivate(event.summary)
    ) {
      return;
    }
    event = omitRestrictedFields(event, this.permissions);
    if (event.app && isSensitiveApp(event.app)) {
      event = omitTitleFields(event);
    } else if ("meta" in event && event.meta && typeof event.meta.keyText === "string") {
      const { keyText: _removed, ...rest } = event.meta;
      event = { ...event, meta: rest };
    }

    this.buffer.push({
      ...redactEvent(event),
      device: "desk",
    });
  }

  drainWindow(windowStart: Date): WindowUpload {
    const window_end = new Date(
      windowStart.getTime() + WINDOW_DURATION_MINUTES * 60 * 1000,
    ).toISOString();
    const window_start = windowStart.toISOString();
    const events = this.buffer.splice(0, this.buffer.length);
    // A partly measured window would report unmeasured apps as zero input.
    const inputSampled = this.inputSampled && !this.inputMissed;
    this.inputSampled = false;
    this.inputMissed = false;
    return {
      metadata: {
        window_id: `desk_${window_start}`,
        window_start,
        window_end,
        devices: ["desk"],
        dual_lane: false,
        event_count: events.length,
        paused: this.pausedLocal || this.permissions.paused,
        schema_version: "1",
        ...(inputSampled ? { input_sampled: true } : {}),
      },
      events,
    };
  }

  async upload(window: WindowUpload): Promise<Response> {
    return fetch(`${this.apiBase}/v1/windows`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(window),
    });
  }

  private restoreWindow(window: WindowUpload, inputMissed: boolean): void {
    if (inputMissed) this.inputMissed = true;
    this.buffer.unshift(...window.events);
    if (window.metadata.input_sampled) this.inputSampled = true;
  }

  async flushWindow(windowStart: Date): Promise<{
    uploaded: boolean;
    status?: number;
    retained: number;
    windowId?: string;
  }> {
    const inputMissed = this.inputMissed;
    const snapshot = this.drainWindow(windowStart);
    // A window spent entirely away has nothing to remember. A later idle_end still
    // tells the server that the user was away from the start of its window.
    if (snapshot.events.every((e) => e.type === "idle_start" || e.type === "idle_end")) {
      return { uploaded: false, retained: 0 };
    }
    try {
      const res = await this.upload(snapshot);
      if (!res.ok) {
        this.restoreWindow(snapshot, inputMissed);
        this.uploadError = `upload ${res.status}`;
        return {
          uploaded: false,
          status: res.status,
          retained: this.buffer.length,
          windowId: snapshot.metadata.window_id,
        };
      }
      this.uploadError = undefined;
      return {
        uploaded: true,
        status: res.status,
        retained: 0,
        windowId: snapshot.metadata.window_id,
      };
    } catch (err) {
      this.restoreWindow(snapshot, inputMissed);
      this.uploadError = err instanceof Error ? err.message : String(err);
      return {
        uploaded: false,
        retained: this.buffer.length,
        windowId: snapshot.metadata.window_id,
      };
    }
  }
}

async function resolveToken(): Promise<string> {
  if (process.env.SHIFTLOG_API_TOKEN) return process.env.SHIFTLOG_API_TOKEN;
  const stored = await getApiToken();
  if (stored) return stored;
  if (process.env.SHIFTLOG_ALLOW_INSECURE_DEV === "1") return "dev-token";
  throw new Error(
    "SHIFTLOG_API_TOKEN is required (env or OS keychain). Run: pnpm --filter @shift-log/desktop credentials set <token>",
  );
}

function emitDemoTick(
  collector: DesktopCollector,
  apps: string[],
  appIdx: number,
): number {
  const app = apps[appIdx % apps.length]!;
  const now = new Date().toISOString();
  collector.observe({
    id: `tick_switch_${Date.now()}`,
    type: "app_switch",
    ts: now,
    app,
    summary: `Demo focus: ${app}`,
  });
  collector.observe({
    id: `tick_front_${Date.now()}`,
    type: "front_window_summary",
    ts: now,
    app,
    summary: `Demo window summary for ${app}`,
  });
  return appIdx + 1;
}

function titleMeta(observed: FrontWindow): FrontWindow["meta"] {
  return observed.meta ?? interpretWindowTitle(observed.app, observed.title);
}

function eventMeta(observed: FrontWindow): Record<string, unknown> | undefined {
  const meta = titleMeta(observed);
  if (!observed.privateBrowsingUnknown) return meta;
  return { ...meta, privateBrowsingUnknown: true };
}

export function emitOsTick(
  collector: DesktopCollector,
  observed: FrontWindow,
  last: { app: string; title: string } | null,
  input: InputSample | null = null,
): { app: string; title: string } {
  const now = new Date().toISOString();
  const meta = eventMeta(observed);
  if (observed.privateBrowsing) return last ?? { app: observed.app, title: observed.title };
  if (!last || last.app !== observed.app) {
    collector.observe({
      id: `os_switch_${Date.now()}`,
      type: "app_switch",
      ts: now,
      app: observed.app,
      site: observed.site,
      summary: `Focused ${observed.app}`,
      ...(meta ? { meta } : {}),
    });
  }
  if (observed.site && (!last || last.title !== observed.title)) {
    collector.observe({
      id: `os_nav_${Date.now()}`,
      type: "browser_navigation",
      ts: now,
      app: observed.app,
      site: observed.site,
      summary: observed.title.slice(0, 200) || observed.site,
      ...(observed.urlPath && !observed.privateBrowsingUnknown ? { urlPath: observed.urlPath } : {}),
      ...(meta ? { meta } : {}),
    });
  } else if (!last || last.title !== observed.title) {
    collector.observe({
      id: `os_front_${Date.now()}`,
      type: "front_window_summary",
      ts: now,
      app: observed.app,
      site: observed.site,
      summary: observed.title.slice(0, 200) || observed.app,
      ...(meta ? { meta } : {}),
    });
  }
  if (input) {
    collector.markInputSampled();
    if (input.keyboard || input.pointer) {
      collector.observe({
        id: `os_input_${Date.now()}`,
        type: "typing_presence",
        ts: now,
        app: observed.app,
        site: observed.site,
        typing: {
          active: input.keyboard,
          pointerActive: input.pointer,
          intervalSeconds: input.intervalSeconds,
        },
      });
    }
  } else {
    collector.markInputMissed();
  }
  return { app: observed.app, title: observed.title };
}

/**
 * Collector loop. Default: observe the real frontmost window (macOS / Linux).
 * `--demo` keeps the previous synthetic loop for CI / machines without OS hooks.
 * On macOS each tick also records whether there was keyboard or pointer input.
 * Nothing is observed while the user is idle or the screen is locked.
 * Never captures screenshots, mic, system audio, or keystroke text.
 */
export async function main(): Promise<void> {
  const apiBase = readHttpOrigin(process.env.SHIFTLOG_API_ORIGIN);
  const token = await resolveToken();
  const demo = process.argv.includes("--demo") || process.env.SHIFTLOG_DEMO === "1";
  const tickMs = readPositiveInt(process.env.SHIFTLOG_TICK_MS, demo ? 15_000 : 5_000);
  const flushMs = readPositiveInt(
    process.env.SHIFTLOG_FLUSH_MS,
    WINDOW_DURATION_MINUTES * 60 * 1000,
  );

  async function loadPermissions(): Promise<PermissionsConfig> {
    const res = await fetch(`${apiBase}/v1/permissions`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`permissions ${res.status}: ${await res.text()}`);
    }
    return (await res.json()) as PermissionsConfig;
  }

  let permissions = await loadPermissions();
  const collector = new DesktopCollector(permissions, apiBase, token);
  console.log(
    "[desktop] collector ready. captures=off, private_browsing=excluded, keylog=forbidden",
  );
  console.log(
    `[desktop] canCollect=${canCollect(permissions)} paused=${permissions.paused} demo=${demo}`,
  );
  console.log(`[desktop] tick=${tickMs}ms flush=${flushMs}ms`);

  const demoApps = ["Code", "Chrome", "Terminal", "Slack", "Notion"];
  let demoIdx = 0;
  let lastFront: { app: string; title: string } | null = null;
  let windowStart = new Date();
  const control: ControlState = { paused: collector.isPaused() };
  const sampleInput = createInputSampler({ tickMs });
  const probeIdle = createIdleProbe({
    thresholdSeconds: readPositiveInt(process.env.SHIFTLOG_IDLE_SECONDS, 60),
  });

  async function flush(): Promise<void> {
    try {
      try {
        permissions = await loadPermissions();
        collector.setPermissions(permissions);
      } catch (err) {
        console.warn("[desktop] permissions refresh failed:", err);
      }
      if (!canCollect(permissions)) {
        console.log("[desktop] collection disabled — enable ShiftLog + Memories in Settings");
        return;
      }
      const result = await collector.flushWindow(windowStart);
      if (result.uploaded) {
        windowStart = new Date();
        console.log(
          `[desktop] uploaded window ${result.windowId} status=${result.status}`,
        );
        return;
      }
      if (result.retained > 0) {
        console.warn(
          `[desktop] flush deferred retained=${result.retained} error=${collector.lastUploadError() ?? "unknown"}`,
        );
        return;
      }
      windowStart = new Date();
      console.log("[desktop] flush skipped (no events)");
    } catch (err) {
      console.warn("[desktop] flush failed:", err);
    }
  }

  async function tick(): Promise<void> {
    if (!canCollect(permissions) && !demo) return;
    if (demo) {
      demoIdx = emitDemoTick(collector, demoApps, demoIdx);
      return;
    }
    const { away, returned } = collector.trackIdle(await probeIdle());
    if (away) return;
    // Record the front window again, so that the time after coming back is counted
    // even if nothing changed. The app is kept to avoid an extra app_switch.
    if (returned && lastFront) lastFront = { app: lastFront.app, title: "\0" };
    const [observed, input] = await Promise.all([observeFrontWindow(), sampleInput()]);
    if (!observed) {
      if (!input) collector.markInputMissed();
      console.warn("[desktop] front window unavailable (need Accessibility / xdotool)");
      return;
    }
    lastFront = emitOsTick(collector, observed, lastFront, input);
    control.lastApp = observed.app;
    control.lastObserveAt = new Date().toISOString();
    console.log(
      process.env.SHIFTLOG_DEBUG_TITLES === "1"
        ? `[desktop] observed app=${observed.app} title=${redactSensitiveText(observed.title).slice(0, 80)}`
        : `[desktop] observed app=${observed.app} title_chars=${observed.title.length}`,
    );
  }

  if (process.env.SHIFTLOG_ONCE !== "1") {
    startControlServer(collector, control);
  }

  await tick();

  if (!demo && process.env.SHIFTLOG_ONCE === "1") {
    await flush();
    return;
  }

  setInterval(() => {
    void tick().then(() => {
      control.paused = collector.isPaused();
    });
  }, tickMs);
  setInterval(() => {
    void flush();
  }, flushMs);

  await new Promise(() => {});
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
