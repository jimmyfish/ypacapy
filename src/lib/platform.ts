// The OS the app runs on, and the small differences that follow from it: the shortcut modifier
// (⌘ on macOS, Ctrl on Windows and Linux), how a shortcut is written, and path separators.

export type Os = "mac" | "windows" | "linux";

/** The OS from a user agent string: Mac → mac, Windows → windows, anything else → linux. */
export function detectOs(ua: string): Os {
  if (/Mac/.test(ua)) return "mac";
  if (/Windows/.test(ua)) return "windows";
  return "linux";
}

export const OS: Os = detectOs(typeof navigator === "undefined" ? "" : navigator.userAgent);
export const isMac: boolean = OS === "mac";

/** The primary shortcut modifier: ⌘ on macOS, Ctrl on Windows/Linux. */
export function isMod(e: { metaKey: boolean; ctrlKey: boolean }, os: Os = OS): boolean {
  return os === "mac" ? e.metaKey : e.ctrlKey;
}

/** The other one, for handlers that reject it: Ctrl on macOS, Meta(Win/Super) elsewhere. */
export function isOtherMod(e: { metaKey: boolean; ctrlKey: boolean }, os: Os = OS): boolean {
  return os === "mac" ? e.ctrlKey : e.metaKey;
}

const MODS: Record<string, "Ctrl" | "Alt" | "Shift"> = { "⌘": "Ctrl", "⌃": "Ctrl", "⌥": "Alt", "⇧": "Shift" };
const KEYS: Record<string, string> = { "↵": "Enter", "⌫": "Backspace" };
const ORDER = ["Ctrl", "Alt", "Shift"] as const;

/** Same as keyLabel, as parts for <kbd> rendering: mac → one part per char; else ["Ctrl","Shift","Enter"]. */
export function keyParts(glyphs: string, os: Os = OS): string[] {
  const chars = [...glyphs];
  if (os === "mac") return chars;
  const mods = new Set<string>();
  const keys: string[] = [];
  for (const c of chars) {
    if (MODS[c]) mods.add(MODS[c]);
    else keys.push(KEYS[c] ?? c);
  }
  return [...ORDER.filter((m) => mods.has(m)), ...keys];
}

/** Mac glyph label → platform label. mac: unchanged. else: "⇧⌘↵" → "Ctrl+Shift+Enter", "⌘," → "Ctrl+,". */
export function keyLabel(glyphs: string, os: Os = OS): string {
  return os === "mac" ? glyphs : keyParts(glyphs, os).join("+");
}

const lastSep = (path: string) => Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));

/** Last path segment, splitting on / and \ . */
export function basename(path: string): string {
  return path.slice(lastSep(path) + 1);
}

/** Everything before the last / or \ ("" if none). */
export function dirname(path: string): string {
  const i = lastSep(path);
  return i < 0 ? "" : path.slice(0, i);
}

/**
 * The words that name this OS's things, as the approved Windows and Linux preview (2026-12-07) reads them.
 * macOS keeps the app's existing words exactly.
 */
export type OsCopy = {
  /** "this Mac" in a sentence: "Everything stays on this Mac". */
  here: string;
  /** The Home section heading: "On this Mac". */
  onHere: string;
  /** Settings' nav item and its pane heading. Linux says "Local data": "Data on this computer" wraps in the nav. */
  dataNav: string;
  /** Where the data folder is, as shown to the user. */
  dataDir: string;
  /** A file in the data folder, with this OS's separator. */
  dataFile: (name: string) => string;
  /** The secret store in a sentence: "Passwords stay in the macOS login keychain". */
  store: string;
  /** The secret store as a value (Settings › Data › Passwords). */
  storeValue: string;
  /** The line under Passwords in Settings › Data. */
  storeNote: string;
  /** The store after "moves to" / "goes into": "the keychain". */
  storeShort: string;
  /** The button that opens the data folder in the file manager. */
  reveal: string;
  /** Set passphrase's note on forgetting it. */
  forgotHint: string;
  /** Off macOS, where "Forgot passphrase?" would be: no in-app reset, so where to remove it. Null on macOS. */
  forgotNote: string | null;
  /** The forgotNote's tooltip: the item's exact name. */
  forgotNoteTitle: string | null;
};

export function osCopy(os: Os = OS): OsCopy {
  if (os === "windows")
    return {
      here: "this PC",
      onHere: "On this PC",
      dataNav: "Data on this PC",
      dataDir: "%APPDATA%\\ypacapy",
      dataFile: (n) => `%APPDATA%\\ypacapy\\${n}`,
      store: "Windows Credential Manager",
      storeValue: "Windows Credential Manager",
      storeNote: "Kept on this PC, never roams",
      storeShort: "Credential Manager",
      reveal: "Show in Explorer",
      forgotHint: "If you forget it, remove ypacapy:app-passphrase in Credential Manager and set a new one.",
      forgotNote: "Forgot it? Remove it in Credential Manager, then set a new one.",
      forgotNoteTitle: "Windows Credentials › ypacapy:app-passphrase",
    };
  if (os === "linux")
    return {
      here: "this computer",
      onHere: "On this computer",
      dataNav: "Local data",
      dataDir: "~/.config/ypacapy",
      dataFile: (n) => `~/.config/ypacapy/${n}`,
      store: "your system keyring",
      storeValue: "System keyring (Secret Service)",
      storeNote: "GNOME Keyring, KWallet or KeePassXC",
      storeShort: "the keyring",
      reveal: "Show in folder",
      forgotHint: "If you forget it, remove ypacapy's app-passphrase from your keyring (Seahorse or KWallet) and set a new one.",
      forgotNote: "Forgot it? Remove it in your keyring app, then set a new one.",
      forgotNoteTitle: "The item named ypacapy: app-passphrase, in Seahorse or KWallet Manager",
    };
  return {
    here: "this Mac",
    onHere: "On this Mac",
    dataNav: "Data on this Mac",
    dataDir: "~/.config/ypacapy",
    dataFile: (n) => `~/.config/ypacapy/${n}`,
    store: "the macOS login keychain",
    storeValue: "macOS login keychain",
    storeNote: "Never synced to iCloud",
    storeShort: "the keychain",
    reveal: "Show in Finder",
    forgotHint: "If you forget it, reset it with Touch ID or your login password.",
    forgotNote: null,
    forgotNoteTitle: null,
  };
}

/** This OS's words, once. */
export const COPY: OsCopy = osCopy();
