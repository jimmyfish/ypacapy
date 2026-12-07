// Tests for the platform helpers (src/lib/platform.ts), written against its contract: OS detection from the
// webview's user agent, the "mod" key (Cmd on macOS, Ctrl elsewhere), shortcut labels and path splitting.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/
//
// The module computes OS at import from navigator.userAgent. Bun has a navigator ("Bun/x.y.z"), so the
// static import below is fine; the last block checks the import in a child bun without one.

import { describe, expect, test } from "bun:test";
import { basename, COPY, detectOs, dirname, isMac, isMod, isOtherMod, keyLabel, keyParts, OS, osCopy } from "../src/lib/platform";
import type { Os, OsCopy } from "../src/lib/platform";

// ---------- real user agents ----------

// Tauri's WKWebView on macOS: no Version/Safari tokens; Apple Silicon still says "Intel Mac OS X 10_15_7"
const UA_MAC_WKWEBVIEW = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const UA_MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

// WebView2 (Edge/Chromium). Windows 11 still reports "Windows NT 10.0", and since Chromium's UA reduction
// Windows on ARM64 reports "Win64; x64" too. Older/unreduced ARM builds sent "Windows NT 10.0; ARM64"
const UA_WIN10_WEBVIEW2 =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const UA_WIN11_WEBVIEW2 =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0";
const UA_WIN_ARM64_OLD =
  "Mozilla/5.0 (Windows NT 10.0; ARM64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/96.0.4664.110 Safari/537.36 Edg/96.0.1054.62";
const UA_WIN_32BIT = "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";

// WebKitGTK (Tauri on Linux). It reports "X11" even under a Wayland session; some builds add the distro
const UA_LINUX_WEBKITGTK_X11 = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const UA_LINUX_WEBKITGTK_SAFARI =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const UA_LINUX_WEBKITGTK_UBUNTU = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const UA_LINUX_WEBKITGTK_ARM = "Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/605.1.15 (KHTML, like Gecko)";
// a Wayland-flavoured platform token, in case a build ever sends one
const UA_LINUX_WAYLAND = "Mozilla/5.0 (Wayland; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)";

const OTHERS: Os[] = ["windows", "linux"];

// ---------- detectOs ----------

describe("detectOs", () => {
  test("macOS WKWebView and Safari are mac", () => {
    expect(detectOs(UA_MAC_WKWEBVIEW)).toBe("mac");
    expect(detectOs(UA_MAC_SAFARI)).toBe("mac");
  });

  test("WebView2 on Windows 10/11, x64, ARM64 and 32-bit is windows", () => {
    expect(detectOs(UA_WIN10_WEBVIEW2)).toBe("windows");
    expect(detectOs(UA_WIN11_WEBVIEW2)).toBe("windows");
    expect(detectOs(UA_WIN_ARM64_OLD)).toBe("windows");
    expect(detectOs(UA_WIN_32BIT)).toBe("windows");
  });

  test("WebKitGTK on X11, Wayland, distro-tagged and aarch64 is linux", () => {
    expect(detectOs(UA_LINUX_WEBKITGTK_X11)).toBe("linux");
    expect(detectOs(UA_LINUX_WEBKITGTK_SAFARI)).toBe("linux");
    expect(detectOs(UA_LINUX_WEBKITGTK_UBUNTU)).toBe("linux");
    expect(detectOs(UA_LINUX_WEBKITGTK_ARM)).toBe("linux");
    expect(detectOs(UA_LINUX_WAYLAND)).toBe("linux");
  });

  test("anything unknown falls back to linux", () => {
    expect(detectOs("")).toBe("linux");
    expect(detectOs("Bun/1.4.4")).toBe("linux");
    expect(detectOs("Mozilla/5.0 (X11; FreeBSD amd64)")).toBe("linux");
  });
});

// ---------- OS / isMac ----------

describe("OS and isMac", () => {
  test("OS is detected from this runtime's navigator", () => {
    const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
    expect(OS).toBe(detectOs(ua));
    expect(["mac", "windows", "linux"]).toContain(OS);
  });

  test("isMac follows OS", () => {
    expect(isMac).toBe(OS === "mac");
  });
});

// ---------- isMod / isOtherMod ----------

const NONE = { metaKey: false, ctrlKey: false };
const META = { metaKey: true, ctrlKey: false };
const CTRL = { metaKey: false, ctrlKey: true };
const BOTH = { metaKey: true, ctrlKey: true };

describe("isMod", () => {
  test("mac: the Cmd key (metaKey)", () => {
    expect(isMod(META, "mac")).toBe(true);
    expect(isMod(CTRL, "mac")).toBe(false);
    expect(isMod(NONE, "mac")).toBe(false);
    expect(isMod(BOTH, "mac")).toBe(true);
  });

  for (const os of OTHERS) {
    test(`${os}: the Ctrl key (ctrlKey)`, () => {
      expect(isMod(CTRL, os)).toBe(true);
      expect(isMod(META, os)).toBe(false);
      expect(isMod(NONE, os)).toBe(false);
      expect(isMod(BOTH, os)).toBe(true);
    });
  }

  test("without os it uses the detected OS", () => {
    for (const e of [NONE, META, CTRL, BOTH]) expect(isMod(e)).toBe(isMod(e, OS));
  });
});

describe("isOtherMod", () => {
  test("mac: the Control key (ctrlKey)", () => {
    expect(isOtherMod(CTRL, "mac")).toBe(true);
    expect(isOtherMod(META, "mac")).toBe(false);
    expect(isOtherMod(NONE, "mac")).toBe(false);
  });

  for (const os of OTHERS) {
    test(`${os}: the Windows/Super key (metaKey)`, () => {
      expect(isOtherMod(META, os)).toBe(true);
      expect(isOtherMod(CTRL, os)).toBe(false);
      expect(isOtherMod(NONE, os)).toBe(false);
    });
  }

  test("isMod and isOtherMod never both claim a single key", () => {
    for (const os of ["mac", ...OTHERS] as Os[]) {
      for (const e of [META, CTRL]) expect(isMod(e, os) && isOtherMod(e, os)).toBe(false);
    }
  });

  test("without os it uses the detected OS", () => {
    for (const e of [NONE, META, CTRL, BOTH]) expect(isOtherMod(e)).toBe(isOtherMod(e, OS));
  });
});

// ---------- keyLabel / keyParts ----------

// glyphs -> label off macOS (the contract's examples, plus reordering and single-modifier cases)
const LABELS: [string, string][] = [
  ["⇧⌘↵", "Ctrl+Shift+Enter"],
  ["⌥⌘A", "Ctrl+Alt+A"],
  ["⌘⌫", "Ctrl+Backspace"],
  ["⌘,", "Ctrl+,"],
  ["⌘\\", "Ctrl+\\"],
  ["⌘K", "Ctrl+K"],
  ["⌘↵", "Ctrl+Enter"],
  ["⌃↵", "Ctrl+Enter"],
  // order is always Ctrl, Alt, Shift, key, whatever order the glyphs come in
  ["⌘⇧Z", "Ctrl+Shift+Z"],
  ["⇧⌥⌘F", "Ctrl+Alt+Shift+F"],
  ["⌘⌥⇧F", "Ctrl+Alt+Shift+F"],
];

describe("keyLabel", () => {
  test("mac: glyphs unchanged", () => {
    for (const [g] of LABELS) expect(keyLabel(g, "mac")).toBe(g);
    expect(keyLabel("", "mac")).toBe("");
  });

  for (const os of OTHERS) {
    test(`${os}: words joined with +`, () => {
      for (const [g, want] of LABELS) expect([g, keyLabel(g, os)]).toEqual([g, want]);
    });
  }

  test("the backslash stays a single backslash", () => {
    expect(keyLabel("⌘\\", "windows")).toBe(`Ctrl+${String.fromCharCode(92)}`);
    expect(keyLabel("⌘\\", "windows").length).toBe(6);
  });

  test("without os it uses the detected OS", () => {
    for (const [g] of LABELS) expect(keyLabel(g)).toBe(keyLabel(g, OS));
  });
});

describe("keyParts", () => {
  test("mac: one part per glyph", () => {
    expect(keyParts("⇧⌘↵", "mac")).toEqual(["⇧", "⌘", "↵"]);
    expect(keyParts("⌥⌘A", "mac")).toEqual(["⌥", "⌘", "A"]);
    expect(keyParts("⌘⌫", "mac")).toEqual(["⌘", "⌫"]);
    expect(keyParts("⌘,", "mac")).toEqual(["⌘", ","]);
    expect(keyParts("⌘\\", "mac")).toEqual(["⌘", "\\"]);
  });

  for (const os of OTHERS) {
    test(`${os}: one part per word, same order as keyLabel`, () => {
      expect(keyParts("⇧⌘↵", os)).toEqual(["Ctrl", "Shift", "Enter"]);
      expect(keyParts("⌥⌘A", os)).toEqual(["Ctrl", "Alt", "A"]);
      expect(keyParts("⌘⌫", os)).toEqual(["Ctrl", "Backspace"]);
      expect(keyParts("⌘,", os)).toEqual(["Ctrl", ","]);
      expect(keyParts("⌘\\", os)).toEqual(["Ctrl", "\\"]);
      expect(keyParts("⇧⌥⌘F", os)).toEqual(["Ctrl", "Alt", "Shift", "F"]);
      for (const [g, want] of LABELS) expect(keyParts(g, os).join("+")).toBe(want);
    });
  }

  test("parts always join back to the label", () => {
    for (const os of OTHERS) for (const [g] of LABELS) expect(keyParts(g, os).join("+")).toBe(keyLabel(g, os));
    for (const [g] of LABELS) expect(keyParts(g, "mac").join("")).toBe(keyLabel(g, "mac"));
  });

  test("without os it uses the detected OS", () => {
    for (const [g] of LABELS) expect(keyParts(g)).toEqual(keyParts(g, OS));
  });
});

// ---------- basename / dirname ----------

// [path, dirname, basename]
const PATHS: [string, string, string][] = [
  // POSIX
  ["/Users/capy/data/app.sqlite", "/Users/capy/data", "app.sqlite"],
  ["/home/capy/.local/share/x.duckdb", "/home/capy/.local/share", "x.duckdb"],
  ["data/x.db", "data", "x.db"],
  // Windows drive paths
  ["C:\\data\\x.sqlite", "C:\\data", "x.sqlite"],
  ["C:\\Users\\Capy Bara\\Documents\\my db.duckdb", "C:\\Users\\Capy Bara\\Documents", "my db.duckdb"],
  ["D:/forward/slashes.db", "D:/forward", "slashes.db"],
  // UNC share
  ["\\\\server\\share\\a.duckdb", "\\\\server\\share", "a.duckdb"],
  // mixed separators: split on whichever comes last
  ["C:\\data/sub\\x.db", "C:\\data/sub", "x.db"],
  ["C:/data\\sub/x.db", "C:/data\\sub", "x.db"],
  ["/mnt/c\\stuff\\y.sqlite", "/mnt/c\\stuff", "y.sqlite"],
  // name only: no separator at all
  ["x.duckdb", "", "x.duckdb"],
  ["README", "", "README"],
];

describe("basename", () => {
  test("last segment after / or \\", () => {
    for (const [p, , base] of PATHS) expect([p, basename(p)]).toEqual([p, base]);
  });
  test("empty path", () => {
    expect(basename("")).toBe("");
  });
});

describe("dirname", () => {
  test("everything before the last / or \\", () => {
    for (const [p, dir] of PATHS) expect([p, dirname(p)]).toEqual([p, dir]);
  });
  test("no separator gives empty", () => {
    expect(dirname("")).toBe("");
    expect(dirname("x.db")).toBe("");
  });
  test("dirname + separator + basename rebuilds the path", () => {
    for (const [p, dir, base] of PATHS) {
      if (dir === "") expect(base).toBe(p);
      else expect(p).toBe(dir + p[dir.length] + base);
    }
  });
});

// ---------- osCopy / COPY ----------

// every field as a plain value; dataFile is sampled with one name so objects compare with toEqual
const plain = (c: OsCopy) => ({ ...c, dataFile: c.dataFile("settings.toml") });
const strings = (c: OsCopy) => Object.values(plain(c)).filter((v): v is string => typeof v === "string");

describe("osCopy", () => {
  test("mac: today's app strings, unchanged", () => {
    const c = osCopy("mac");
    expect(c.here).toBe("this Mac");
    expect(c.onHere).toBe("On this Mac");
    expect(c.dataNav).toBe("Data on this Mac");
    expect(c.dataDir).toBe("~/.config/ypacapy");
    expect(c.dataFile("settings.toml")).toBe("~/.config/ypacapy/settings.toml");
    expect(c.storeValue).toBe("macOS login keychain");
    expect(c.storeNote).toBe("Never synced to iCloud");
    expect(c.reveal).toBe("Show in Finder");
    expect(c.forgotHint).toBe("If you forget it, reset it with Touch ID or your login password.");
    expect(c.forgotNote).toBeNull();
    expect(c.forgotNoteTitle).toBeNull();
  });

  test("windows: PC, %APPDATA% with backslashes, Credential Manager, Explorer", () => {
    const c = osCopy("windows");
    expect(c.here).toBe("this PC");
    expect(c.dataNav).toBe("Data on this PC");
    expect(c.dataFile("ypacapy.db")).toBe("%APPDATA%\\ypacapy\\ypacapy.db");
    expect(c.dataFile("ypacapy.db")).not.toContain("/");
    expect(c.store).toBe("Windows Credential Manager");
    expect(c.storeValue).toBe("Windows Credential Manager");
    expect(c.reveal).toBe("Show in Explorer");
    expect(c.forgotNote).not.toBeNull();
    expect(c.forgotNote).toContain("Credential Manager");
    expect(c.forgotHint).not.toContain("Touch ID");
  });

  test("linux: this computer, ~/.config, Secret Service, no macOS words", () => {
    const c = osCopy("linux");
    expect(c.here).toBe("this computer");
    expect(c.dataNav).toBe("Local data");
    expect(c.dataFile("settings.toml")).toBe("~/.config/ypacapy/settings.toml");
    expect(c.storeValue).toContain("Secret Service");
    expect(c.reveal).toBe("Show in folder");
    expect(c.forgotNote).not.toBeNull();
    for (const s of strings(c)) {
      expect(s).not.toContain("Touch ID");
      expect(s).not.toContain("Mac");
      expect(s).not.toContain("Finder");
    }
  });

  for (const os of ["mac", ...OTHERS] as Os[]) {
    test(`${os}: every string field is non-empty`, () => {
      const c = plain(osCopy(os));
      for (const [k, v] of Object.entries(c)) {
        if (os === "mac" && (k === "forgotNote" || k === "forgotNoteTitle")) continue;
        expect([k, typeof v === "string" && v.length > 0]).toEqual([k, true]);
      }
    });
  }

  test("COPY is osCopy() for the detected OS", () => {
    expect(plain(COPY)).toEqual(plain(osCopy(OS)));
    expect(COPY.dataFile("ypacapy.db")).toBe(osCopy(OS).dataFile("ypacapy.db"));
  });
});

// ---------- import without navigator ----------

describe("import", () => {
  test("loads in a runtime with no navigator (falls back to linux)", () => {
    const url = new URL("../src/lib/platform.ts", import.meta.url).href;
    const src = `delete globalThis.navigator; const m = await import(${JSON.stringify(url)}); console.log(m.OS);`;
    const r = Bun.spawnSync([process.execPath, "-e", src], { stderr: "pipe", stdout: "pipe" });
    const out = r.stdout.toString().trim();
    const err = r.stderr.toString().trim();
    expect({ code: r.exitCode, err: err.split("\n").slice(0, 3).join("\n") }).toEqual({ code: 0, err: "" });
    expect(out).toBe("linux");
  });
});
