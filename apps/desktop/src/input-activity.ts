import { defaultExec, type ExecFileFn } from "./os-observe.js";

export type InputSample = {
  keyboard: boolean;
  pointer: boolean;
  /** Length of the period the two flags cover. */
  intervalSeconds: number;
};

// CGEventSourceSecondsSinceLastEventType returns only an elapsed time, so no key
// codes or typed text are ever read. No event tap is installed.
// 0 = combined session state. 10 = keyDown.
// Pointer: mouse down (1, 3, 25), move (5), drag (6, 7, 27), scroll (22).
const IDLE_SCRIPT = [
  'ObjC.import("CoreGraphics");',
  "const since = (type) => $.CGEventSourceSecondsSinceLastEventType(0, type);",
  "JSON.stringify({ keyboard: since(10), pointer: Math.min(...[1, 3, 25, 5, 6, 7, 27, 22].map(since)) });",
].join("\n");

/**
 * Returns a function that reports whether there was input since its previous call.
 * Resolves to null where this cannot be measured (non-macOS, or the probe failed).
 */
export function createInputSampler(opts: {
  tickMs: number;
  platform?: NodeJS.Platform;
  exec?: ExecFileFn;
  now?: () => number;
}): () => Promise<InputSample | null> {
  const platform = opts.platform ?? process.platform;
  const exec = opts.exec ?? defaultExec;
  const now = opts.now ?? Date.now;
  let previous: number | undefined;

  return async () => {
    if (platform !== "darwin") return null;
    try {
      const { stdout } = await exec("osascript", ["-l", "JavaScript", "-e", IDLE_SCRIPT]);
      const idle = JSON.parse(stdout) as { keyboard?: unknown; pointer?: unknown };
      if (typeof idle.keyboard !== "number" || typeof idle.pointer !== "number") return null;
      const at = now();
      // Capped so that a sleep or a stalled tick is not counted as one long period.
      const elapsedMs = Math.min(at - (previous ?? at - opts.tickMs), opts.tickMs * 2);
      previous = at;
      return {
        keyboard: idle.keyboard * 1000 < elapsedMs,
        pointer: idle.pointer * 1000 < elapsedMs,
        intervalSeconds: Math.max(0, Math.round(elapsedMs / 1000)),
      };
    } catch {
      return null;
    }
  };
}
