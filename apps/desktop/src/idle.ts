import { defaultExec, type ExecFileFn } from "./os-observe.js";

export type IdleSample = {
  /** The screen is locked, or there was no input for the threshold or longer. */
  away: boolean;
  /** Time since the last keyboard or pointer input. */
  idleSeconds: number;
};

async function idleSecondsOn(platform: NodeJS.Platform, exec: ExecFileFn): Promise<number | null> {
  if (platform === "darwin") {
    // HIDIdleTime is in nanoseconds.
    const { stdout } = await exec("ioreg", ["-c", "IOHIDSystem"]);
    const match = stdout.match(/"HIDIdleTime"\s*=\s*(\d+)/);
    return match ? Number(match[1]) / 1e9 : null;
  }
  if (platform === "linux") {
    // xprintidle is optional and prints milliseconds.
    const { stdout } = await exec("xprintidle", []);
    const ms = stdout.trim();
    return /^\d+$/.test(ms) ? Number(ms) / 1000 : null;
  }
  return null;
}

async function screenLocked(platform: NodeJS.Platform, exec: ExecFileFn): Promise<boolean> {
  if (platform !== "darwin") return false;
  try {
    // The key is only present while the screen is locked.
    const { stdout } = await exec("ioreg", ["-n", "Root", "-d1"]);
    return /"CGSSessionScreenIsLocked"\s*=\s*Yes/.test(stdout);
  } catch {
    return false;
  }
}

/** The returned function resolves to null where idle time cannot be measured. */
export function createIdleProbe(opts: {
  thresholdSeconds: number;
  platform?: NodeJS.Platform;
  exec?: ExecFileFn;
}): () => Promise<IdleSample | null> {
  const platform = opts.platform ?? process.platform;
  const exec = opts.exec ?? defaultExec;

  return async () => {
    try {
      const [idleSeconds, locked] = await Promise.all([
        idleSecondsOn(platform, exec),
        screenLocked(platform, exec),
      ]);
      if (idleSeconds === null) return null;
      return { away: locked || idleSeconds >= opts.thresholdSeconds, idleSeconds };
    } catch {
      return null;
    }
  };
}
