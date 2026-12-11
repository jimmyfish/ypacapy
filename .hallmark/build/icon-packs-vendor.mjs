// Writes icon-packs-data.json: for each proposed pack, the drawing of every Lucide name the preview's sprite carries,
// read from the Iconify JSON packages (@iconify-json/mingcute, @iconify-json/ph, @iconify-json/solar).
// Usage: node .hallmark/build/icon-packs-vendor.mjs <folder holding mingcute/, ph/ and solar/, each the unpacked package>
import fs from "node:fs";
import { ICON_NAMES } from "./kit.mjs";
import { PACKS, MAP } from "./icon-packs.mjs";

const dir = process.argv[2];
if (!dir) throw new Error("usage: node icon-packs-vendor.mjs <folder with the unpacked @iconify-json packages>");
const out = {};
for (const [k, p] of Object.entries(PACKS)) {
  const base = fs.existsSync(`${dir}/${k}/package`) ? `${dir}/${k}/package` : `${dir}/${k}`;
  const set = JSON.parse(fs.readFileSync(`${base}/icons.json`, "utf8"));
  const version = JSON.parse(fs.readFileSync(`${base}/package.json`, "utf8")).version;
  const look = (n) => set.icons[n] ?? set.icons[set.aliases?.[n]?.parent];
  const icons = {};
  const missing = [];
  for (const name of ICON_NAMES) {
    const ic = look((MAP[k][name] ?? name) + p.suffix);
    if (ic) icons[name] = ic.body; else missing.push(name);
  }
  out[k] = { source: `@iconify-json/${k}@${version}`, width: set.width ?? 16, height: set.height ?? 16, icons };
  console.log(k, Object.keys(icons).length, "drawn", missing.length ? `Lucide stays for: ${missing.join(" ")}` : "");
}
fs.writeFileSync(new URL("./icon-packs-data.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
