// Writes latest.json (what the in-app updater reads) next to the built installer. Run after `tauri build`:
//   node tools/make-latest.mjs "What changed"
// Upload latest.json AND the installer to the GitHub release v<version>, marked as the latest release.
import { readFileSync, renameSync, existsSync, writeFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const dir = "src-tauri/target/release/bundle/nsis/";
// GitHub turns spaces in file names into dots, so use the final name from the start.
const built = `${dir}Desktop Studio_${version}_x64-setup.exe`, name = `Desktop.Studio_${version}_x64-setup.exe`;
for (const ext of ["", ".sig"]) if (existsSync(built + ext)) renameSync(built + ext, dir + name + ext);
writeFileSync(dir + "latest.json", JSON.stringify({
  version, notes: process.argv[2] ?? "", pub_date: new Date().toISOString(),
  platforms: { "windows-x86_64": {
    signature: readFileSync(dir + name + ".sig", "utf8"),
    url: `https://github.com/izagreus/desktop-studio/releases/download/v${version}/${name}`,
  } },
}, null, 2));
console.log(dir + "latest.json");
