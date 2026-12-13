/**
 * Colour schemes imported from Ghostty's theme files (and Slack's, from its brand palette), turned into the colour
 * tokens of tokens.css.
 * Any scheme can sit in either the light or the dark slot; nothing checks that a "light" pick is light.
 * Mirror: .hallmark/preview/themes.js. Keep the two in step.
 */

import { CONN_HEX_BY_ID } from "./connColors";

/** A Ghostty theme, verbatim: background, foreground and palette 0..15. */
interface Ghostty {
  bg: string;
  fg: string;
  p: string[];
}

export interface Scheme {
  id: string;
  name: string;
  family: string;
  /** a colour of its own for the window frame and the sidebar, with white text (sideCss) */
  side?: string;
  g: Ghostty;
}

const G = (bg: string, fg: string, p: string): Ghostty => ({ bg, fg, p: p.split(" ") });

export const SCHEMES: Scheme[] = [
  { id: "ayu", name: "Ayu", family: "Ayu", g: G("#0b0e14", "#bfbdb6", "#11151c #ea6c73 #7fd962 #f9af4f #53bdfa #cda1fa #90e1c6 #c7c7c7 #686868 #f07178 #aad94c #ffb454 #59c2ff #d2a6ff #95e6cb #ffffff") },
  { id: "ayu-light", name: "Ayu Light", family: "Ayu", g: G("#f8f9fa", "#5c6166", "#000000 #ea6c6d #6cbf43 #eca944 #3199e1 #9e75c7 #46ba94 #bababa #686868 #f07171 #86b300 #f2ae49 #399ee6 #a37acc #4cbf99 #d1d1d1") },
  { id: "ayu-mirage", name: "Ayu Mirage", family: "Ayu", g: G("#1f2430", "#cccac2", "#171b24 #ed8274 #87d96c #facc6e #6dcbfa #dabafa #90e1c6 #c7c7c7 #686868 #f28779 #d5ff80 #ffd173 #73d0ff #dfbfff #95e6cb #ffffff") },
  { id: "atom-one-light", name: "Atom One Light", family: "Atom", g: G("#f9f9f9", "#2a2c33", "#000000 #de3e35 #3f953a #d2b67c #2f5af3 #950095 #3f953a #bbbbbb #000000 #de3e35 #3f953a #d2b67c #2f5af3 #a00095 #3f953a #ffffff") },
  { id: "atom-one-dark", name: "Atom One Dark", family: "Atom", g: G("#21252b", "#abb2bf", "#21252b #e06c75 #98c379 #e5c07b #61afef #c678dd #56b6c2 #abb2bf #767676 #e06c75 #98c379 #e5c07b #61afef #c678dd #56b6c2 #abb2bf") },
  { id: "xcode-light", name: "Xcode Light", family: "Xcode", g: G("#ffffff", "#262626", "#b4d8fd #d12f1b #3e8087 #78492a #0f68a0 #ad3da4 #804fb8 #262626 #8a99a6 #d12f1b #23575c #78492a #0b4f79 #ad3da4 #4b21b0 #262626") },
  { id: "xcode-dark", name: "Xcode Dark", family: "Xcode", g: G("#292a30", "#dfdfe0", "#414453 #ff8170 #78c2b3 #d9c97c #4eb0cc #ff7ab2 #b281eb #dfdfe0 #7f8c98 #ff8170 #acf2e4 #ffa14f #6bdfff #ff7ab2 #dabaff #dfdfe0") },
  { id: "everforest-light-hard", name: "Everforest Light Hard", family: "Everforest", g: G("#f2efdf", "#5c6a72", "#7a8478 #e67e80 #9ab373 #ceaf72 #7fbbb3 #d699b6 #83c092 #b2af9f #a6b0a0 #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #fffbef") },
  { id: "everforest-light-medium", name: "Everforest Light Medium", family: "Everforest", g: G("#efebd4", "#5c6a72", "#7a8478 #e67e80 #9ab373 #c1a266 #7fbbb3 #d699b6 #83c092 #b2af9f #a6b0a0 #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #fffbef") },
  { id: "everforest-light-soft", name: "Everforest Light Soft", family: "Everforest", g: G("#e5dfc5", "#5c6a72", "#7a8478 #e67e80 #8da666 #c1a266 #72aea6 #c98ca9 #76b385 #a5a292 #99a393 #f85552 #8da101 #d29300 #3a94c5 #df69ba #35a77c #fffbef") },
  { id: "everforest-dark-hard", name: "Everforest Dark Hard", family: "Everforest", g: G("#1e2326", "#d3c6aa", "#7a8478 #e67e80 #a7c080 #dbbc7f #7fbbb3 #d699b6 #83c092 #f2efdf #a6b0a0 #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #fffbef") },
  { id: "everforest-dark-medium", name: "Everforest Dark Medium", family: "Everforest", g: G("#232a2e", "#d3c6aa", "#7a8478 #e67e80 #a7c080 #dbbc7f #7fbbb3 #d699b6 #83c092 #f2efdf #a6b0a0 #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #fffbef") },
  { id: "everforest-dark-soft", name: "Everforest Dark Soft", family: "Everforest", g: G("#293136", "#d3c6aa", "#7a8478 #e67e80 #a7c080 #dbbc7f #7fbbb3 #d699b6 #83c092 #f2efdf #a6b0a0 #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #fffbef") },
  { id: "gruvbox-light", name: "Gruvbox Light", family: "Gruvbox", g: G("#fbf1c7", "#3c3836", "#fbf1c7 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #7c6f64 #928374 #9d0006 #79740e #b57614 #076678 #8f3f71 #427b58 #3c3836") },
  { id: "gruvbox-material", name: "Gruvbox Material", family: "Gruvbox", g: G("#1d2021", "#d4be98", "#141617 #ea6926 #c1d041 #eecf75 #6da3ec #fd9bc1 #fe9d6e #ffffff #4c4c4c #d3573b #c1d041 #eecf75 #2c86ff #fd9bc1 #92a5df #ffffff") },
  { id: "gruvbox-dark", name: "Gruvbox Dark", family: "Gruvbox", g: G("#282828", "#ebdbb2", "#282828 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2") },
  { id: "monokai-pro-light", name: "Monokai Pro Light", family: "Monokai", g: G("#faf4f2", "#29242a", "#faf4f2 #e14775 #269d69 #cc7a0a #e16032 #7058be #1c8ca8 #29242a #a59fa0 #e14775 #269d69 #cc7a0a #e16032 #7058be #1c8ca8 #29242a") },
  { id: "monokai-pro-light-sun", name: "Monokai Pro Light Sun", family: "Monokai", g: G("#f8efe7", "#2c232e", "#f8efe7 #ce4770 #218871 #b16803 #d4572b #6851a2 #2473b6 #2c232e #a59c9c #ce4770 #218871 #b16803 #d4572b #6851a2 #2473b6 #2c232e") },
  { id: "monokai-classic", name: "Monokai Classic", family: "Monokai", g: G("#272822", "#fdfff1", "#272822 #f92672 #a6e22e #e6db74 #fd971f #ae81ff #66d9ef #fdfff1 #6e7066 #f92672 #a6e22e #e6db74 #fd971f #ae81ff #66d9ef #fdfff1") },
  { id: "monokai-pro", name: "Monokai Pro", family: "Monokai", g: G("#2d2a2e", "#fcfcfa", "#2d2a2e #ff6188 #a9dc76 #ffd866 #fc9867 #ab9df2 #78dce8 #fcfcfa #727072 #ff6188 #a9dc76 #ffd866 #fc9867 #ab9df2 #78dce8 #fcfcfa") },
  { id: "monokai-pro-machine", name: "Monokai Pro Machine", family: "Monokai", g: G("#273136", "#f2fffc", "#273136 #ff6d7e #a2e57b #ffed72 #ffb270 #baa0f8 #7cd5f1 #f2fffc #6b7678 #ff6d7e #a2e57b #ffed72 #ffb270 #baa0f8 #7cd5f1 #f2fffc") },
  { id: "monokai-pro-octagon", name: "Monokai Pro Octagon", family: "Monokai", g: G("#282a3a", "#eaf2f1", "#282a3a #ff657a #bad761 #ffd76d #ff9b5e #c39ac9 #9cd1bb #eaf2f1 #696d77 #ff657a #bad761 #ffd76d #ff9b5e #c39ac9 #9cd1bb #eaf2f1") },
  { id: "monokai-pro-ristretto", name: "Monokai Pro Ristretto", family: "Monokai", g: G("#2c2525", "#fff1f3", "#2c2525 #fd6883 #adda78 #f9cc6c #f38d70 #a8a9eb #85dacc #fff1f3 #72696a #fd6883 #adda78 #f9cc6c #f38d70 #a8a9eb #85dacc #fff1f3") },
  { id: "monokai-pro-spectrum", name: "Monokai Pro Spectrum", family: "Monokai", g: G("#222222", "#f7f1ff", "#222222 #fc618d #7bd88f #fce566 #fd9353 #948ae3 #5ad4e6 #f7f1ff #69676c #fc618d #7bd88f #fce566 #fd9353 #948ae3 #5ad4e6 #f7f1ff") },
  { id: "monokai-remastered", name: "Monokai Remastered", family: "Monokai", g: G("#0c0c0c", "#d9d9d9", "#1a1a1a #f4005f #98e024 #fd971f #9d65ff #f4005f #58d1eb #c4c5b5 #625e4c #f4005f #98e024 #e0d561 #9d65ff #f4005f #58d1eb #f6f6ef") },
  { id: "monokai-soda", name: "Monokai Soda", family: "Monokai", g: G("#1a1a1a", "#c4c5b5", "#1a1a1a #f4005f #98e024 #fa8419 #9d65ff #f4005f #58d1eb #c4c5b5 #625e4c #f4005f #98e024 #e0d561 #9d65ff #f4005f #58d1eb #f6f6ef") },
  { id: "monokai-sublimetext", name: "Monokai SublimeText", family: "Monokai", g: G("#272822", "#f8f8f2", "#333333 #c4265e #86b42b #b3b42b #6a7ec8 #8c6bc8 #56adbc #e3e3dd #666666 #f92672 #a6e22e #e2e22e #819aff #ae81ff #66d9ef #f8f8f2") },
  { id: "monokai-vivid", name: "Monokai Vivid", family: "Monokai", g: G("#121212", "#f9f9f9", "#121212 #fa2934 #98e123 #fff30a #0443ff #f800f8 #01b6ed #ffffff #838383 #f6669d #b1e05f #fff26d #0443ff #f200f6 #51ceff #ffffff") },
  { id: "dimmed-monokai", name: "Dimmed Monokai", family: "Monokai", g: G("#1f1f1f", "#b9bcba", "#3a3d43 #be3f48 #879a3b #c5a635 #4f76a1 #855c8d #578fa4 #b9bcba #888987 #fb001f #0f722f #c47033 #186de3 #fb0067 #2e706d #fdffb9") },
  { id: "dracula", name: "Dracula", family: "Dracula", g: G("#282a36", "#f8f8f2", "#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff") },
  { id: "dracula-plus", name: "Dracula+", family: "Dracula", g: G("#212121", "#f8f8f2", "#21222c #ff5555 #50fa7b #ffcb6b #82aaff #c792ea #8be9fd #f8f8f2 #545454 #ff6e6e #69ff94 #ffcb6b #d6acff #ff92df #a4ffff #f8f8f2") },
  { id: "jetbrains-darcula", name: "JetBrains Darcula", family: "Darcula", g: G("#202020", "#adadad", "#000000 #fa5355 #126e00 #c2c300 #4581eb #fa54ff #33c2c1 #adadad #555555 #fb7172 #67ff4f #ffff00 #6d9df1 #fb82ff #60d3d1 #eeeeee") },
  { id: "solarized-darcula", name: "Solarized Darcula", family: "Darcula", g: G("#3d3f41", "#d2d8d9", "#25292a #f24840 #629655 #b68800 #2075c7 #797fd4 #15968d #d2d8d9 #65696a #f24840 #629655 #b68800 #2075c7 #797fd4 #15968d #d2d8d9") },
  { id: "solarized-light", name: "Solarized Light", family: "Solarized", g: G("#fdf6e3", "#657b83", "#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #bbb5a2 #002b36 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3") },
  { id: "solarized-dark", name: "Solarized Dark", family: "Solarized", g: G("#002b36", "#839496", "#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #335e69 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3") },
  { id: "solarized-dark-higher-contrast", name: "Solarized Dark Higher Contrast", family: "Solarized", g: G("#001e27", "#9cc2c3", "#002831 #d11c24 #6cbe6c #a57706 #2176c7 #c61c6f #259286 #eae3cb #006488 #f5163b #51ef84 #b27e28 #178ec8 #e24d8e #00b39e #fcf4dc") },
  { id: "solarized-dark-patched", name: "Solarized Dark Patched", family: "Solarized", g: G("#001e27", "#708284", "#002831 #d11c24 #738a05 #a57706 #2176c7 #c61c6f #259286 #eae3cb #475b62 #bd3613 #475b62 #536870 #708284 #5956ba #819090 #fcf4dc") },
  { id: "solarized-osaka-night", name: "Solarized Osaka Night", family: "Solarized", g: G("#1a1b26", "#c0caf5", "#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #414868 #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #c0caf5") },
  // not from Ghostty: Slack's public brand palette (aubergine, red, green, yellow, blue) with its selection blue as the accent;
  // side: the window frame and the sidebar take Slack's aubergine, with white text (sideCss)
  { id: "slack-light", name: "Slack Light", family: "Slack", side: "#3f0e40", g: G("#ffffff", "#1d1c1d", "#1d1c1d #e01e5a #2eb67d #ecb22e #1164a3 #4a154b #36c5f0 #e8e8e8 #616061 #e01e5a #2eb67d #ecb22e #36c5f0 #4a154b #36c5f0 #ffffff") },
  { id: "slack-dark", name: "Slack Dark", family: "Slack", side: "#3f0e40", g: G("#1a1d21", "#d1d2d3", "#1a1d21 #e01e5a #2eb67d #ecb22e #1164a3 #4a154b #36c5f0 #d1d2d3 #616061 #e01e5a #2eb67d #ecb22e #36c5f0 #4a154b #36c5f0 #ffffff") },
];

/** The two built-in schemes: tokens.css itself, light and dark. */
export const BUILTIN = {
  "ypacapy-light": { name: "ypacapy Light", dark: false, ink: "#0e2949", swatch: ["#ffffff", "#01804a", "#c74200", "#2e67e5", "#d00000"] },
  "ypacapy-dark": { name: "ypacapy Dark", dark: true, ink: "#e3e8f2", swatch: ["#161b25", "#01bf71", "#ff7a33", "#4f85fc", "#ff5c5c"] },
} as const;
export type BuiltinId = keyof typeof BUILTIN;
export const DEFAULT_SCHEME = { light: "ypacapy-light", dark: "ypacapy-dark" } as const;

export const findScheme = (id: string | undefined) => SCHEMES.find((s) => s.id === id);

type RGB = [number, number, number];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const hex = (c: number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
/** a weighted toward b by t (0..1), in sRGB */
const mix = (a: string, b: string, t: number) => {
  const y = rgb(b);
  return hex(rgb(a).map((v, i) => v + (y[i] - v) * t));
};
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** the scheme's own hue, pushed toward black or white only as far as it takes to read on bg */
const fit = (c: string, bg: string, min = 4.5) => {
  const to = lum(bg) > 0.18 ? "#000000" : "#ffffff";
  for (let t = 0; t <= 1; t += 0.04) {
    const x = mix(c, to, t);
    if (contrast(x, bg) >= min) return x;
  }
  return to;
};
/** of the normal and bright slot of one hue, the one that reads better on bg */
const pick = (p: string[], n: number, bg: string) => (contrast(p[n + 8], bg) > contrast(p[n], bg) ? p[n + 8] : p[n]);
const alpha = (h: string, a: number) => `rgb(${rgb(h).join(" ")} / ${a})`;

/** Whether a scheme renders dark (its background is darker than its text), whatever slot it sits in. */
export const isDark = (s: Scheme) => lum(s.g.bg) < lum(s.g.fg);

/** Every colour token tokens.css defines, derived from one Ghostty scheme. Text colours are fitted to 4.5:1. */
export function schemeTokens(s: Scheme): Record<string, string> {
  const { bg: B, fg: F, p } = s.g;
  const dark = isDark(s);
  const red = pick(p, 1, B), green = pick(p, 2, B), yellow = pick(p, 3, B), blue = pick(p, 4, B), magenta = pick(p, 5, B), cyan = pick(p, 6, B);
  // terminal palettes carry no orange; POST and numbers take the midpoint of the scheme's red and yellow
  const orange = mix(red, yellow, 0.5);
  const txt = (c: string) => fit(c, B);
  // light schemes keep white button text: their blue is darkened just enough for white to read (3:1)
  const accent = dark ? p[4] : fit(p[4], "#ffffff", 3);
  // white on the accent, as the built-in themes do; a dark ink only when the accent is too pale for white (under 3:1)
  const accentInk = contrast("#ffffff", accent) >= 3 ? "#ffffff" : [B, F, "#ffffff", "#000000"].reduce((best, c) => (contrast(c, accent) > contrast(best, accent) ? c : best));
  const muted = fit(mix(F, B, 0.35), B);
  const t: Record<string, string> = {
    "--color-canvas": dark ? mix(B, "#000000", 0.3) : mix(B, F, 0.05),
    "--color-paper": B,
    "--color-paper-2": mix(B, F, 0.08),
    "--color-paper-3": mix(B, F, 0.04),
    "--color-thumb": dark ? mix(B, F, 0.16) : B,
    "--color-ink": txt(F),
    "--color-ink-2": txt(mix(F, B, 0.15)),
    "--color-muted": muted,
    "--color-placeholder": fit(mix(F, B, 0.4), B),
    "--color-rule": mix(B, F, 0.1),
    "--color-edge-soft": mix(B, F, 0.16),
    "--color-edge-aa": fit(mix(F, B, 0.5), B, 3),
    "--color-gutter": fit(blue, B, 3),
    "--color-guide": mix(B, F, 0.25),
    "--color-accent": accent,
    "--color-accent-ink": accentInk,
    "--color-accent-soft": mix(B, accent, 0.14),
    "--color-link": txt(blue),
    "--color-focus": fit(blue, B, 3),
    "--color-ok": txt(green),
    "--color-redir": txt(cyan),
    "--color-error": txt(red),
    "--color-warn": txt(yellow),
    "--color-hit": alpha(yellow, dark ? 0.22 : 0.3),
    "--color-hit-cur": alpha(yellow, dark ? 0.5 : 0.6),
    "--color-hit-edge": fit(yellow, B, 3),
    "--color-overlay": dark ? "rgb(0 0 0 / 0.55)" : alpha(F, 0.32),
    "--color-shadow": dark ? "rgb(0 0 0 / 0.3)" : alpha(F, 0.08),
    "--m-get": txt(green),
    "--m-post": txt(orange),
    "--m-put": txt(blue),
    "--m-patch": txt(magenta),
    "--m-delete": txt(red),
    "--m-head": txt(yellow),
    "--j-key": txt(red),
    "--j-str": txt(green),
    "--j-num": txt(orange),
    "--j-bool": txt(magenta),
    "--j-punct": muted,
    "color-scheme": dark ? "dark" : "light",
  };
  // connection tiles keep the Flat UI convention hue in every scheme; only the tint and fit follow the background
  CONN_HEX_BY_ID.forEach((c, i) => {
    const bg = mix(B, c, dark ? 0.18 : 0.12);
    t[`--proj-${i + 1}-fg`] = fit(c, bg);
    t[`--proj-${i + 1}-bg`] = bg;
  });
  return t;
}

/** A scheme with a side colour: CSS that recolours the window frame (tab strip, rail, the gaps round the work card)
 *  and the sidebar from a second token set (that colour, white text, the scheme's palette), gives menus inside them
 *  the main set back, and marks the current row in the accent. "" for every other scheme. */
export function sideCss(s: Scheme | undefined): string {
  if (!s?.side) return "";
  const main = schemeTokens(s);
  const side = schemeTokens({ ...s, g: { bg: s.side, fg: "#ffffff", p: s.g.p } });
  const decl = (t: Record<string, string>) => Object.entries(t).filter(([k]) => k.startsWith("--")).map(([k, v]) => `${k}: ${v}`).join("; ");
  const mainSet = `${decl(main)}; color-scheme: ${main["color-scheme"]}; color: ${main["--color-ink"]};`;
  const sideSet = `${decl(side)}; color-scheme: dark; color: ${side["--color-ink"]};`;
  const on = side["--color-accent-ink"];
  const frame = ":is(.app-strip, .rail, .sidebar)";
  // Home: a dark scheme puts it on the frame (side set, connection cards keep the main one); a light scheme keeps it
  // all in the scheme's own colours (cards on paper over the canvas, as other themes), and the connection tabs in the strip keep the main set too
  const home = isDark(s)
    ? `.home { ${sideSet} }
.home .project-card:not(.project-card--new) { ${mainSet} }`
    : `.home { background: ${main["--color-canvas"]}; }
.app-strip .ptab--project { ${mainSet} }`;
  // the card is aubergine only as wide as its corner radius (under the sidebar), so its rounded corners show no paper rim
  return `${frame} { ${sideSet} }
body { background: ${side["--color-canvas"]}; }
.sidebar { background: ${side["--color-paper"]}; border-right-color: ${side["--color-canvas"]}; }
.panel:not(.no-side) { background: linear-gradient(90deg, ${side["--color-paper"]} var(--radius-card), ${main["--color-paper"]} var(--radius-card)); }
.sidebar .row[aria-current="page"] { background: ${side["--color-accent"]}; --color-ink: ${on}; --color-ink-2: ${on}; --color-muted: ${mix(on, side["--color-accent"], 0.25)}; }
${home}
:is(${frame}, .home) :is(.menu, .dialog) { ${mainSet} }`;
}

/** Five colours for the picker chip: the background, then green, yellow, blue, red. */
export function schemeSwatch(id: string): readonly string[] {
  if (id in BUILTIN) return BUILTIN[id as BuiltinId].swatch;
  const s = findScheme(id);
  if (!s) return BUILTIN["ypacapy-light"].swatch;
  return [s.g.bg, ...[2, 3, 4, 1].map((n) => pick(s.g.p, n, s.g.bg))];
}

/** The text colour for the picker chip: the scheme's foreground; the built-ins carry tokens.css's --color-ink. */
export function schemeInk(id: string): string {
  if (id in BUILTIN) return BUILTIN[id as BuiltinId].ink;
  return findScheme(id)?.g.fg ?? BUILTIN["ypacapy-light"].ink;
}

