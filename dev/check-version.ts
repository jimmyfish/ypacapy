// Fails when package.json, src-tauri/Cargo.toml and src-tauri/tauri.conf.json name
// different versions. Run from the repo root: bun dev/check-version.ts

const root = new URL("..", import.meta.url);
const read = (path: string) => Bun.file(new URL(path, root)).text();

// The [package] table's version, not a dependency's
const cargo = (await read("src-tauri/Cargo.toml")).match(/^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m)?.[1];

const versions = {
  "package.json": JSON.parse(await read("package.json")).version as string | undefined,
  "src-tauri/Cargo.toml": cargo,
  "src-tauri/tauri.conf.json": JSON.parse(await read("src-tauri/tauri.conf.json")).version as string | undefined,
};

const seen = new Set(Object.values(versions));
if (seen.size !== 1 || seen.has(undefined)) {
  console.error("Versions don't agree:");
  for (const [file, v] of Object.entries(versions)) console.error(`  ${file}: ${v ?? "(none found)"}`);
  process.exit(1);
}
console.log(`All three at ${versions["package.json"]}`);
