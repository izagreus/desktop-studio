// Download numbers per version, from GitHub's public release data: node tools/downloads.mjs
const list = await (await fetch("https://api.github.com/repos/izagreus/desktop-studio/releases?per_page=100")).json();
let total = 0;
for (const r of list) {
  const exe = r.assets.filter((a) => a.name.endsWith("-setup.exe")).reduce((t, a) => t + a.download_count, 0);
  total += exe;
  console.log(`${r.tag_name.padEnd(9)} ${String(exe).padStart(6)}  ${r.published_at.slice(0, 10)}`);
}
console.log(`total     ${String(total).padStart(6)}  (installer downloads, app updates included)`);
