import {
  hostAndPath,
  isBrowserApp,
  isSensitiveApp,
  redactSensitiveText,
  titleLooksPrivate,
} from "@shift-log/schema";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type WindowTitleMeta = {
  file?: string;
  project?: string;
  cwd?: string;
  branch?: string;
};

export type FrontWindow = {
  app: string;
  title: string;
  site?: string;
  urlPath?: string;
  /** Positively a private or incognito window. The tick must not be recorded. */
  privateBrowsing?: boolean;
  /**
   * Privacy mode could not be classified. urlPath must stay unset.
   * Safari has no mode property, so a normal Safari window is also unknown.
   */
  privateBrowsingUnknown?: boolean;
  meta?: WindowTitleMeta;
};

const EDITOR_APPS = new Set(["code", "visual studio code", "vs code", "cursor"]);
const TERMINAL_APPS = new Set(["ghostty", "iterm2", "iterm", "terminal", "wezterm"]);

function looksLikeFile(part: string): boolean {
  return /\.[A-Za-z0-9]{1,8}$/.test(part);
}

function looksLikePath(part: string): boolean {
  return part.startsWith("~") || part.startsWith("/") || part.includes("/");
}

function titleSegments(title: string): string[] {
  return title
    .split(/\s+[—–-]\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function interpretEditorTitle(title: string, app: string): WindowTitleMeta | undefined {
  const parts = titleSegments(title).filter((part) => part.toLowerCase() !== app.toLowerCase());
  if (parts.length === 0) return undefined;
  if (parts.length === 1) {
    const only = parts[0]!;
    return looksLikeFile(only) ? { file: only } : { project: only };
  }
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  if (looksLikeFile(last) && !looksLikeFile(first)) {
    return { project: first, file: last };
  }
  if (looksLikeFile(first) && !looksLikeFile(last)) {
    return { file: first, project: last };
  }
  return { project: first, file: last };
}

function interpretLabel(label: string): WindowTitleMeta | undefined {
  const bracketed = label.match(/^(\S+)\s+\[([^\]]+)\]$/);
  if (bracketed) return { project: bracketed[1]!, branch: bracketed[2]! };
  return /^\S+$/.test(label) ? { project: label } : undefined;
}

function interpretTerminalTitle(title: string): WindowTitleMeta | undefined {
  const head = titleSegments(title)[0]?.replace(/^\p{Extended_Pictographic}\s*/u, "");
  if (!head) return undefined;
  // "host.local: name" 形式（herdr など）。ドット無しのホストは "nvim: file" と区別できないので読まない
  const hosted = head.match(/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+:\s*(.+)$/);
  if (hosted) return interpretLabel(hosted[1]!.trim());
  const bracketed = head.match(/^\S+\s+\[[^\]]+\]$/);
  if (bracketed) return interpretLabel(head);
  const branched = head.match(/^(.*)\s+\(([^)]+)\)\s*$/);
  if (branched) {
    const cwd = branched[1]!.trim();
    const branch = branched[2]!.trim();
    if (!cwd || (!looksLikePath(cwd) && cwd.includes("."))) return undefined;
    return { cwd, ...(branch ? { branch } : {}) };
  }
  if (looksLikePath(head)) return { cwd: head };
  return undefined;
}

export function interpretWindowTitle(app: string, title: string): WindowTitleMeta | undefined {
  const key = app.trim().toLowerCase();
  if (!title.trim()) return undefined;
  if (EDITOR_APPS.has(key)) return interpretEditorTitle(title, app);
  if (TERMINAL_APPS.has(key)) return interpretTerminalTitle(title);
  return undefined;
}

/**
 * AXDocument の file URL を、記録してよいパスにする。
 * ホーム以下は `~` にし、秘密情報は伏せる。ローカルファイル以外は読まない。
 */
function documentPath(raw: string, home: string): string | undefined {
  let path: string;
  try {
    path = fileURLToPath(raw, { windows: false });
  } catch {
    return undefined;
  }
  path = path.replace(/\/+$/, "");
  if (!path) return undefined;
  const root = home.replace(/\/+$/, "");
  if (root && (path === root || path.startsWith(`${root}/`))) {
    path = `~${path.slice(root.length)}`;
  }
  return redactSensitiveText(path);
}

// エディタとターミナルはタイトルから読み、ブラウザはタブの確認だけを使う。
// パスワード管理アプリはアプリ名しか残さない。
function readsDocument(app: string): boolean {
  const key = app.trim().toLowerCase();
  return (
    !EDITOR_APPS.has(key) && !TERMINAL_APPS.has(key) && !isBrowserApp(app) && !isSensitiveApp(app)
  );
}

function withTitleMeta(front: FrontWindow): FrontWindow {
  if (front.privateBrowsing || (isBrowserApp(front.app) && titleLooksPrivate(front.title))) {
    return { app: front.app, title: "", privateBrowsing: true };
  }
  const meta = interpretWindowTitle(front.app, front.title);
  return meta ? { ...front, meta } : front;
}

export type ExecFileFn = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

export const defaultExec: ExecFileFn = async (file, args) => {
  const { stdout, stderr } = await execFileAsync(file, args, {
    timeout: 2500,
    // `ioreg -c IOHIDSystem` lists the whole registry tree.
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  return { stdout: String(stdout), stderr: String(stderr) };
};

function hostnameFromUrl(raw: string): string | undefined {
  const parsed = hostAndPath(raw);
  if (parsed?.kind !== "absolute") return undefined;
  return parsed.host;
}

/** Best-effort host from a browser window title (never treats the title as keystrokes). */
export function siteFromTitle(title: string, app: string): string | undefined {
  const lowerApp = app.toLowerCase();
  const isBrowser = /chrome|chromium|firefox|safari|edge|brave|vivaldi/.test(lowerApp);
  if (!isBrowser) return undefined;
  const urlMatch = title.match(/https?:\/\/[^\s]+/i);
  if (urlMatch) return hostnameFromUrl(urlMatch[0]);
  const hostMatch = title.match(/\b([a-z0-9-]+\.)+[a-z]{2,}\b/i);
  return hostMatch?.[0]?.toLowerCase();
}

async function observeMac(exec: ExecFileFn, home: string): Promise<FrontWindow | null> {
  const script = [
    // タイトルはタブを含みうるので、文書 URL は別の区切り文字で後ろに付ける
    "set docSep to ASCII character 30",
    'tell application "System Events"',
    "  set p to first application process whose frontmost is true",
    "  set n to name of p",
    '  set t to ""',
    "  try",
    "    set t to name of front window of p",
    "  end try",
    '  set d to ""',
    "  try",
    '    set d to value of attribute "AXDocument" of front window of p',
    '    if d is missing value then set d to ""',
    "  end try",
    "  return n & tab & t & docSep & d",
    "end tell",
  ].join("\n");
  const { stdout } = await exec("osascript", ["-e", script]);
  const [front = "", documentUrl = ""] = stdout.replace(/\r/g, "").trim().split("\x1e");
  const [appRaw, ...rest] = front.split("\t");
  const app = (appRaw ?? "").trim();
  if (!app) return null;
  let title = rest.join("\t").trim();
  let site = siteFromTitle(title, app);
  let urlPath: string | undefined;
  let privateBrowsing = false;
  let privateBrowsingUnknown = false;
  const chromium = /google chrome|chromium|brave browser|microsoft edge|vivaldi/i;
  try {
    if (/^safari$/i.test(app)) {
      const probe = await exec("osascript", ["-e", safariTabScript()]);
      const read = readTabProbe(probe.stdout);
      if (read.host) site = read.host;
      privateBrowsing = read.privacy === "private";
      privateBrowsingUnknown = read.privacy === "unknown";
      if (read.privacy === "normal") urlPath = read.path;
    } else if (chromium.test(app)) {
      const probe = await exec("osascript", ["-e", chromeTabScript(app)]);
      const read = readTabProbe(probe.stdout);
      if (read.host) site = read.host;
      privateBrowsing = read.privacy === "private";
      privateBrowsingUnknown = read.privacy === "unknown";
      if (read.privacy === "normal") {
        urlPath = read.path;
        // System Events は Chrome のウィンドウ名を空で返すため、タブタイトルで補う
        title ||= read.title ?? "";
      }
    }
  } catch {
    // Automation permission denied, or the browser has no mode property.
    if (/^safari$/i.test(app) || chromium.test(app)) {
      privateBrowsingUnknown = true;
    }
  }
  const observed = withTitleMeta({
    app,
    title,
    site,
    ...(urlPath ? { urlPath } : {}),
    ...(privateBrowsing ? { privateBrowsing: true } : {}),
    ...(privateBrowsingUnknown ? { privateBrowsingUnknown: true } : {}),
  });
  const file = readsDocument(app) ? documentPath(documentUrl.trim(), home) : undefined;
  return file ? { ...observed, meta: { ...observed.meta, file } } : observed;
}

// Inside `tell application`, `tab` is the browser tab, not the tab character.
function safariTabScript(): string {
  return [
    "set sep to ASCII character 9",
    'tell application "Safari"',
    '  set m to "unknown"',
    "  try",
    "    set m to mode of front window as string",
    "  end try",
    '  set u to ""',
    "  try",
    "    set u to URL of front document",
    "  end try",
    "  return m & sep & u",
    "end tell",
  ].join("\n");
}

function chromeTabScript(app: string): string {
  return [
    "set sep to ASCII character 9",
    `tell application "${app}" to return (mode of front window as string) & sep & (URL of active tab of front window) & sep & (title of active tab of front window)`,
  ].join("\n");
}

function readTabProbe(stdout: string): {
  privacy: "private" | "normal" | "unknown";
  host?: string;
  path?: string;
  title?: string;
} {
  const [modeRaw, urlRaw, ...titleParts] = stdout.replace(/\r/g, "").trim().split("\t");
  const mode = (modeRaw ?? "").trim().toLowerCase();
  const privacy =
    mode === "incognito" || mode === "private"
      ? "private"
      : mode === "normal"
        ? "normal"
        : "unknown";
  const title = titleParts.join("\t").trim() || undefined;
  const parsed = hostAndPath(urlRaw ?? "");
  if (parsed?.kind !== "absolute") return { privacy, title };
  return { privacy, host: parsed.host, path: parsed.path, title };
}

async function observeLinux(exec: ExecFileFn): Promise<FrontWindow | null> {
  try {
    const idOut = await exec("xdotool", ["getactivewindow"]);
    const id = idOut.stdout.trim();
    if (!id) return null;
    const [nameOut, classOut] = await Promise.all([
      exec("xdotool", ["getwindowname", id]).catch(() => ({ stdout: "", stderr: "" })),
      exec("xdotool", ["getwindowclassname", id]).catch(() => ({ stdout: "", stderr: "" })),
    ]);
    const title = nameOut.stdout.trim();
    const app = (classOut.stdout.trim() || title.split("—").pop() || title || "unknown").trim();
    if (!app && !title) return null;
    return withTitleMeta({
      app: app || "unknown",
      title,
      site: siteFromTitle(title, app),
    });
  } catch {
    // xdotool missing — try xprop
  }
  try {
    const root = await exec("xprop", ["-root", "_NET_ACTIVE_WINDOW"]);
    const idMatch = root.stdout.match(/0x[0-9a-f]+/i);
    if (!idMatch) return null;
    const props = await exec("xprop", ["-id", idMatch[0], "WM_CLASS", "WM_NAME"]);
    const classMatch = props.stdout.match(/WM_CLASS\(.*?\) = "([^"]+)", "([^"]+)"/);
    const nameMatch = props.stdout.match(/WM_NAME\(.*?\) = "([^"]*)"/);
    const app = (classMatch?.[2] || classMatch?.[1] || "unknown").trim();
    const title = (nameMatch?.[1] ?? "").trim();
    return withTitleMeta({ app, title, site: siteFromTitle(title, app) });
  } catch {
    return null;
  }
}

export async function observeFrontWindow(
  opts: { platform?: NodeJS.Platform; exec?: ExecFileFn; home?: string } = {},
): Promise<FrontWindow | null> {
  const platform = opts.platform ?? process.platform;
  const exec = opts.exec ?? defaultExec;
  try {
    if (platform === "darwin") return await observeMac(exec, opts.home ?? homedir());
    if (platform === "linux") return await observeLinux(exec);
    return null;
  } catch {
    return null;
  }
}
