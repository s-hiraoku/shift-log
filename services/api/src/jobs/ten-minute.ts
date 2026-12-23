import type { InteractionEvent, WindowUpload } from "@shift-log/schema";

export type FocusSpan = {
  app: string;
  site?: string;
  /** Distinct titles in the span, ordered by last sighting. Never empty. */
  titles: string[];
  start: string;
  end: string;
  dwell_seconds: number;
};

export type TenMinuteAggregate = {
  apps_dwell: Record<string, number>;
  sites: string[];
  projects: string[];
  branches: string[];
  top_app?: string;
  spans: FocusSpan[];
  active_seconds: number;
  /**
   * Part of apps_dwell with keyboard or pointer input; the rest was only viewed.
   * Absent when the collector did not measure input.
   */
  apps_input_seconds?: Record<string, number>;
};

function clock(iso: string): string {
  return iso.slice(11, 16);
}

function secondsBetween(start: string, end: string): number {
  return Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 1000));
}

const MAX_SPAN_TITLES = 10;

/** Event types whose summary is a window, page, or screen title. */
const TITLE_EVENT_TYPES = new Set<InteractionEvent["type"]>([
  "front_window_summary",
  "browser_navigation",
  "screen_enter",
]);

function spanTitles(events: InteractionEvent[], app: string): string[] {
  const titled = events.filter((e) => TITLE_EVENT_TYPES.has(e.type) && e.summary);
  if (titled.length === 0) {
    const summaries = events.filter((e) => e.summary).map((e) => e.summary!);
    return [summaries[summaries.length - 1] ?? app];
  }
  const seen = new Set<string>();
  for (const event of titled) {
    // Re-insert so the cap drops the titles left longest ago.
    seen.delete(event.summary!);
    seen.add(event.summary!);
  }
  return [...seen].slice(-MAX_SPAN_TITLES);
}

function lastSite(events: InteractionEvent[]): string | undefined {
  const sites = events.map((e) => e.site).filter((s): s is string => Boolean(s));
  return sites[sites.length - 1];
}

function projectFromMeta(meta: InteractionEvent["meta"]): string | undefined {
  if (!meta) return undefined;
  if (typeof meta.project === "string" && meta.project.trim()) return meta.project.trim();
  if (typeof meta.cwd === "string" && meta.cwd.trim()) {
    const parts = meta.cwd.replace(/\/+$/, "").split("/");
    const last = parts[parts.length - 1];
    if (last && last !== "~") return last;
  }
  return undefined;
}

function uniqueProjects(events: InteractionEvent[]): string[] {
  const seen = new Set<string>();
  const projects: string[] = [];
  for (const event of events) {
    const project = projectFromMeta(event.meta);
    if (!project || seen.has(project)) continue;
    seen.add(project);
    projects.push(project);
  }
  return projects;
}

type Interval = { start: number; end: number };

/**
 * Periods the user was away, clipped to the window. Pause and resume need the user,
 * so they end an absence. An idle_end continues from an earlier window only if no
 * idle event comes before it in this one.
 */
function idleIntervals({ metadata, events }: WindowUpload): Interval[] {
  const windowStart = Date.parse(metadata.window_start);
  const windowEnd = Date.parse(metadata.window_end);
  const intervals: Interval[] = [];
  let since: number | undefined;
  let idleSeen = false;
  /** The first pause or resume: the user was there. */
  let firstPresent: number | undefined;
  const close = (start: number, end: number) => {
    const clipped = { start: Math.max(start, windowStart), end: Math.min(end, windowEnd) };
    if (clipped.end > clipped.start) intervals.push(clipped);
  };
  for (const event of [...events].sort((a, b) => a.ts.localeCompare(b.ts))) {
    const at = Date.parse(event.ts);
    if (event.type === "idle_start") {
      since ??= at;
      idleSeen = true;
    } else if (event.type === "idle_end") {
      if (since !== undefined) close(since, at);
      else if (!idleSeen) close(windowStart, firstPresent ?? at);
      since = undefined;
      idleSeen = true;
    } else if (event.type === "pause" || event.type === "resume") {
      if (since !== undefined) close(since, at);
      since = undefined;
      firstPresent ??= at;
    }
  }
  if (since !== undefined) close(since, windowEnd);
  return intervals;
}

function inputSeconds(
  events: InteractionEvent[],
  appsDwell: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(appsDwell).map(([app, dwell]) => {
      const seconds = events
        .filter((e) => e.app === app && (e.typing?.active || e.typing?.pointerActive))
        .reduce((sum, e) => sum + (e.typing?.intervalSeconds ?? 0), 0);
      // A period can start before the span does, so never exceed the dwell.
      return [app, Math.min(seconds, dwell)];
    }),
  );
}

export function aggregateTenMinuteWindow(upload: WindowUpload): TenMinuteAggregate {
  const { metadata, events } = upload;
  const focused = [...events]
    .filter((e) => Boolean(e.app))
    .sort((a, b) => a.ts.localeCompare(b.ts) || a.id.localeCompare(b.id));

  const sites = [...new Set(focused.map((e) => e.site).filter((s): s is string => Boolean(s)))];
  const projects = uniqueProjects(focused);
  const branches = [
    ...new Set(
      focused
        .map((e) => (typeof e.meta?.branch === "string" ? e.meta.branch.trim() : ""))
        .filter(Boolean),
    ),
  ];
  if (focused.length === 0) {
    return { apps_dwell: {}, sites, projects, branches, spans: [], active_seconds: 0 };
  }

  const groups: InteractionEvent[][] = [];
  for (const event of focused) {
    const current = groups[groups.length - 1];
    if (current && current[0]!.app === event.app) {
      current.push(event);
    } else {
      groups.push([event]);
    }
  }

  const starts = groups.map((group) => group[0]!.ts);
  const idle = idleIntervals(upload);
  const spans: FocusSpan[] = groups.flatMap((group, i) => {
    const app = group[0]!.app!;
    const start = starts[i]!;
    const until = starts[i + 1] ?? metadata.window_end;
    const from = Date.parse(start);
    const to = Date.parse(until);
    const awaySeconds = idle.reduce((sum, away) => {
      const overlap = Math.min(away.end, to) - Math.max(away.start, from);
      return sum + Math.max(0, Math.round(overlap / 1000));
    }, 0);
    const dwell = Math.max(0, secondsBetween(start, until) - awaySeconds);
    // In front only while nobody was there.
    if (awaySeconds > 0 && dwell === 0) return [];
    // A span the user walked away from ends when they left.
    const left = idle.find((away) => away.start < to && away.end >= to);
    const site = lastSite(group);
    return [
      {
        app,
        ...(site ? { site } : {}),
        titles: spanTitles(group, app),
        start,
        end: left ? new Date(Math.max(left.start, from)).toISOString() : until,
        dwell_seconds: dwell,
      },
    ];
  });

  const apps_dwell: Record<string, number> = {};
  for (const span of spans) {
    apps_dwell[span.app] = (apps_dwell[span.app] ?? 0) + span.dwell_seconds;
  }

  const active_seconds = Object.values(apps_dwell).reduce((sum, n) => sum + n, 0);
  const top_app = Object.entries(apps_dwell).reduce<string | undefined>((best, [app, dwell]) => {
    if (best === undefined) return app;
    return dwell > (apps_dwell[best] ?? 0) ? app : best;
  }, undefined);

  return {
    apps_dwell,
    sites,
    projects,
    branches,
    top_app,
    spans,
    active_seconds,
    ...(metadata.input_sampled ? { apps_input_seconds: inputSeconds(focused, apps_dwell) } : {}),
  };
}

export function renderTenMinuteBody(
  aggregate: TenMinuteAggregate,
  skill?: { skill_candidate: boolean; skill_candidate_reason?: string },
): string {
  const windowClock = aggregate.spans[0] ? clock(aggregate.spans[0].start) : undefined;
  const dwellLines =
    aggregate.spans.length === 0
      ? ["(なし)"]
      : Object.entries(aggregate.apps_dwell).map(
          ([app, seconds]) => {
            const input = aggregate.apps_input_seconds?.[app];
            const suffix = input === undefined ? "" : `（入力あり ${input}秒）`;
            return `- ${windowClock} ${app} ${seconds}秒${suffix}`;
          },
        );
  const spanLines =
    aggregate.spans.length === 0
      ? ["(なし)"]
      : aggregate.spans.map(
          (span) =>
            `- ${clock(span.start)}-${clock(span.end)} ${span.app} — ${span.titles.join(" / ")}`,
        );

  const lines = [
    "## アプリ別滞在時間",
    "",
    ...dwellLines,
    "",
    "## Focus span",
    "",
    ...spanLines,
  ];
  if (skill?.skill_candidate) {
    lines.push("", `> skill_candidate: ${skill.skill_candidate_reason}`);
  }
  return lines.join("\n");
}
