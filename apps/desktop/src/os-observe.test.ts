import { describe, expect, it } from "vitest";
import {
  interpretWindowTitle,
  observeFrontWindow,
  siteFromTitle,
  type ExecFileFn,
} from "./os-observe.js";

describe("siteFromTitle", () => {
  it("extracts a host from a Chrome title", () => {
    expect(
      siteFromTitle("s-hiraoku/shift-log · github.com - Google Chrome", "Google Chrome"),
    ).toBe("github.com");
  });

  it("extracts a URL host", () => {
    expect(siteFromTitle("https://learn.chatgpt.com/docs - Safari", "Safari")).toBe(
      "learn.chatgpt.com",
    );
  });

  it("ignores non-browser apps", () => {
    expect(siteFromTitle("github.com is mentioned", "Code")).toBeUndefined();
  });
});

describe("interpretWindowTitle", () => {
  it("reads VS Code and Cursor documented project — file titles", () => {
    expect(interpretWindowTitle("Code", "shift-log — collector.ts")).toEqual({
      project: "shift-log",
      file: "collector.ts",
    });
    expect(interpretWindowTitle("Cursor", "shift-log — collector.ts")).toEqual({
      project: "shift-log",
      file: "collector.ts",
    });
  });

  it("reads file — project titles when the file side has an extension", () => {
    expect(interpretWindowTitle("Visual Studio Code", "collector.ts — shift-log")).toEqual({
      file: "collector.ts",
      project: "shift-log",
    });
  });

  it("strips a trailing app name from an editor title", () => {
    expect(interpretWindowTitle("Cursor", "shift-log — Cursor")).toEqual({
      project: "shift-log",
    });
  });

  it("reads ghostty / iTerm2 / Terminal cwd (branch) titles from the docs", () => {
    expect(interpretWindowTitle("ghostty", "~/src/shift-log (main)")).toEqual({
      cwd: "~/src/shift-log",
      branch: "main",
    });
    expect(interpretWindowTitle("iTerm2", "~/src/shift-log (main) — pnpm install")).toEqual({
      cwd: "~/src/shift-log",
      branch: "main",
    });
    expect(interpretWindowTitle("Terminal", "~/src/shift-log (main)")).toEqual({
      cwd: "~/src/shift-log",
      branch: "main",
    });
    expect(interpretWindowTitle("WezTerm", "~/src/shift-log")).toEqual({
      cwd: "~/src/shift-log",
    });
  });

  it("reads host: name and repo [branch] terminal titles as projects", () => {
    expect(interpretWindowTitle("ghostty", "PC-05481.local: misc-ui-v2")).toEqual({
      project: "misc-ui-v2",
    });
    expect(interpretWindowTitle("ghostty", "🔔 PC-05481.local: misc-ui-v2")).toEqual({
      project: "misc-ui-v2",
    });
    expect(interpretWindowTitle("ghostty", "shift-log [main]")).toEqual({
      project: "shift-log",
      branch: "main",
    });
    expect(interpretWindowTitle("ghostty", "nvim: notes.md")).toBeUndefined();
  });

  it("leaves username-only and command-only terminal titles unstructured", () => {
    expect(interpretWindowTitle("ghostty", "hiraoku.shinichi")).toBeUndefined();
    expect(interpretWindowTitle("ghostty", "pnpm install")).toBeUndefined();
  });

  it("does not interpret browser titles", () => {
    expect(
      interpretWindowTitle("Google Chrome", "s-hiraoku/shift-log · github.com - Google Chrome"),
    ).toBeUndefined();
  });
});

describe("observeFrontWindow", () => {
  it("reads the Linux front window via xdotool", async () => {
    const exec: ExecFileFn = async (file, args) => {
      if (file === "xdotool" && args[0] === "getactivewindow") {
        return { stdout: "12345\n", stderr: "" };
      }
      if (file === "xdotool" && args[0] === "getwindowname") {
        return { stdout: "shift-log — Cursor\n", stderr: "" };
      }
      if (file === "xdotool" && args[0] === "getwindowclassname") {
        return { stdout: "Cursor\n", stderr: "" };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "linux", exec });
    expect(front).toEqual({
      app: "Cursor",
      title: "shift-log — Cursor",
      site: undefined,
      meta: { project: "shift-log" },
    });
  });

  it("reads the macOS front app via osascript", async () => {
    const exec: ExecFileFn = async (file, args) => {
      if (file === "osascript" && args[1]?.includes("System Events")) {
        return { stdout: "Safari\tComputer History\n", stderr: "" };
      }
      if (file === "osascript" && args[1]?.includes("Safari")) {
        return {
          stdout: "unknown\thttps://learn.chatgpt.com/docs?token=secret#section\n",
          stderr: "",
        };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "darwin", exec });
    expect(front?.app).toBe("Safari");
    expect(front?.site).toBe("learn.chatgpt.com");
    expect(front?.urlPath).toBeUndefined();
    expect(front?.privateBrowsing).toBeUndefined();
    expect(front?.privateBrowsingUnknown).toBe(true);
  });

  it("reads a Chrome tab pathname without the query or fragment", async () => {
    const exec: ExecFileFn = async (file, args) => {
      if (file === "osascript" && args[1]?.includes("System Events")) {
        return { stdout: "Google Chrome\tPull request\n", stderr: "" };
      }
      if (file === "osascript" && args[1]?.includes("Google Chrome")) {
        return {
          stdout: "normal\thttps://github.com/s-hiraoku/shift-log/pull/98?token=secret#files\n",
          stderr: "",
        };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "darwin", exec });
    expect(front?.site).toBe("github.com");
    expect(front?.urlPath).toBe("/s-hiraoku/shift-log/pull/98");
    expect(front?.privateBrowsing).toBeUndefined();
    expect(front?.privateBrowsingUnknown).toBeUndefined();
  });

  it("fills an empty Chrome window name with the active tab title", async () => {
    const exec: ExecFileFn = async (file, args) => {
      if (file === "osascript" && args[1]?.includes("System Events")) {
        return { stdout: "Google Chrome\t\n", stderr: "" };
      }
      if (file === "osascript" && args[1]?.includes("Google Chrome")) {
        return {
          stdout: "normal\thttps://github.com/s-hiraoku/shift-log/pull/72\tPR #72 · s-hiraoku/shift-log\n",
          stderr: "",
        };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "darwin", exec });
    expect(front?.title).toBe("PR #72 · s-hiraoku/shift-log");
    expect(front?.site).toBe("github.com");
  });

  it("marks a Chrome incognito window and does not keep the tab path", async () => {
    const exec: ExecFileFn = async (file, args) => {
      if (file === "osascript" && args[1]?.includes("System Events")) {
        return { stdout: "Google Chrome\tNew Tab\n", stderr: "" };
      }
      if (file === "osascript" && args[1]?.includes("Google Chrome")) {
        return { stdout: "incognito\thttps://github.com/settings/permissions\n", stderr: "" };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "darwin", exec });
    expect(front).toEqual({ app: "Google Chrome", title: "", privateBrowsing: true });
  });

  it("builds the mode and URL separator outside the tell", async () => {
    const scripts: string[] = [];
    const exec: ExecFileFn = async (file, args) => {
      if (file === "osascript" && args[1]?.includes("System Events")) {
        const app = scripts.length === 0 ? "Google Chrome" : "Safari";
        return { stdout: `${app}\tExample\n`, stderr: "" };
      }
      if (file === "osascript") {
        scripts.push(args[1] ?? "");
        return { stdout: "normal\thttps://example.com/docs\n", stderr: "" };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    await observeFrontWindow({ platform: "darwin", exec });
    await observeFrontWindow({ platform: "darwin", exec });
    expect(scripts).toHaveLength(2);
    for (const script of scripts) {
      const tellAt = script.indexOf("tell application");
      expect(tellAt).toBeGreaterThan(0);
      expect(script.slice(0, tellAt)).toContain("ASCII character 9");
      expect(script.slice(tellAt)).not.toMatch(/&\s*tab\s*&/);
    }
    expect(scripts[0]).toContain('tell application "Google Chrome"');
    expect(scripts[1]).toContain('tell application "Safari"');
  });

  it("omits urlPath when the Chrome privacy probe fails", async () => {
    const exec: ExecFileFn = async (file, args) => {
      if (file === "osascript" && args[1]?.includes("System Events")) {
        return { stdout: "Google Chrome\tgithub.com\n", stderr: "" };
      }
      if (file === "osascript" && args[1]?.includes("Google Chrome")) {
        throw new Error("osascript failed");
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "darwin", exec });
    expect(front?.urlPath).toBeUndefined();
    expect(front?.privateBrowsing).toBeUndefined();
    expect(front?.privateBrowsingUnknown).toBe(true);
    expect(front?.site).toBe("github.com");
  });

  it("marks a Chrome incognito window private and drops its title", async () => {
    const calls: string[] = [];
    const exec: ExecFileFn = async (file, args) => {
      calls.push(args[1] ?? "");
      if (args[1]?.includes("System Events")) {
        return { stdout: "Google Chrome\tBank login - Google Chrome\n", stderr: "" };
      }
      if (args[1]?.includes("mode of front window")) {
        return { stdout: "incognito\n", stderr: "" };
      }
      throw new Error(`unexpected ${file} ${args.join(" ")}`);
    };
    const front = await observeFrontWindow({ platform: "darwin", exec });
    expect(front).toEqual({ app: "Google Chrome", title: "", privateBrowsing: true });
    const probe = calls.find((script) => script.includes("mode of front window"));
    expect(probe).toBeDefined();
    const tellAt = probe!.indexOf("tell application");
    expect(probe!.slice(0, tellAt)).toContain("ASCII character 9");
    expect(probe!.slice(tellAt)).not.toMatch(/&\s*tab\s*&/);
  });

  it("marks a Firefox private window from its title on Linux", async () => {
    const exec: ExecFileFn = async (_file, args) => {
      if (args[0] === "getactivewindow") return { stdout: "42\n", stderr: "" };
      if (args[0] === "getwindowname") {
        return { stdout: "Inbox — Mozilla Firefox Private Browsing\n", stderr: "" };
      }
      return { stdout: "firefox\n", stderr: "" };
    };
    const front = await observeFrontWindow({ platform: "linux", exec });
    expect(front?.privateBrowsing).toBe(true);
    expect(front?.title).toBe("");
  });
});

describe("observeFrontWindow AXDocument", () => {
  function observe(app: string, documentUrl: string) {
    const exec: ExecFileFn = async (_file, args) => {
      if (args[1]?.includes("System Events")) {
        return { stdout: `${app}\twindow\x1e${documentUrl}\n`, stderr: "" };
      }
      return { stdout: "normal\thttps://example.com/docs\n", stderr: "" };
    };
    return observeFrontWindow({ platform: "darwin", exec, home: "/Users/alice" });
  }

  it("asks System Events for the front window's AXDocument", async () => {
    const scripts: string[] = [];
    await observeFrontWindow({
      platform: "darwin",
      exec: async (_file, args) => {
        scripts.push(args[1] ?? "");
        return { stdout: "Preview\t\x1e\n", stderr: "" };
      },
    });
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toContain('value of attribute "AXDocument" of front window of p');
  });

  it("puts the document path in meta.file with the home directory as ~", async () => {
    const front = await observe(
      "Preview",
      "file:///Users/alice/Documents/%E8%A6%8B%E7%A9%8D%20v2.pdf",
    );
    expect(front?.title).toBe("window");
    expect(front?.meta).toEqual({ file: "~/Documents/見積 v2.pdf" });
  });

  it("drops the trailing slash of a package document", async () => {
    const front = await observe("Pages", "file:///Users/alice/Desktop/plan.pages/");
    expect(front?.meta).toEqual({ file: "~/Desktop/plan.pages" });
  });

  it("does not treat a sibling of the home directory as ~", async () => {
    const front = await observe("Preview", "file:///Users/alice2/a.pdf");
    expect(front?.meta).toEqual({ file: "/Users/alice2/a.pdf" });
  });

  it("redacts personal data in the path", async () => {
    const front = await observe("Preview", "file:///Users/alice/Mail/taro%40example.co.jp");
    expect(front?.meta).toEqual({ file: "~/Mail/[email]" });
  });

  it.each(["", "missing value", "https://example.com/a.pdf", "file://server/share/a.pdf"])(
    "keeps the title-only result for document %j",
    async (documentUrl) => {
      const front = await observe("Preview", documentUrl);
      expect(front).toEqual({ app: "Preview", title: "window", site: undefined });
    },
  );

  it.each(["1Password", "Safari", "Google Chrome", "Code", "Terminal"])(
    "does not read the document of %s",
    async (app) => {
      const front = await observe(app, "file:///Users/alice/secret.txt");
      expect(front?.meta?.file).toBeUndefined();
    },
  );
});
