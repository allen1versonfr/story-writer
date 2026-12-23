// Builds dist/Story-Writer-Setup.exe. Extra arguments go to electron-builder ("--dir" skips the installer).
import { execSync, spawn } from "node:child_process";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const run = (command, env = {}) => execSync(command, { stdio: "inherit", env: { ...process.env, ...env } });
const out = path.resolve(".next/standalone");

for (const old of ["dist", out]) rmSync(old, { recursive: true, force: true });
run("npx next build", { STORY_STANDALONE: "1" });
cpSync(".next/static", path.join(out, ".next/static"), { recursive: true });

// Next.js misses the DLL files that sharp's Windows build loads at run time.
const sharpFiles = "node_modules/@img/sharp-win32-x64";
cpSync(sharpFiles, path.join(out, sharpFiles), { recursive: true });

// The video converter is a program that Next.js doesn't know about.
cpSync("node_modules/ffmpeg-static", path.join(out, "node_modules/ffmpeg-static"), { recursive: true });

// Next.js links renamed packages by absolute path, which only works on this computer. Use a small real module instead.
const aliases = path.join(out, ".next/node_modules");
for (const alias of readdirSync(aliases)) {
  const name = alias.replace(/-[0-9a-f]{16}$/, "");
  rmSync(path.join(aliases, alias), { recursive: true, force: true });
  mkdirSync(path.join(aliases, alias));
  writeFileSync(path.join(aliases, alias, "package.json"), JSON.stringify({ name: alias, main: "index.js" }));
  writeFileSync(path.join(aliases, alias, "index.js"), `module.exports = require(${JSON.stringify(name)});\n`);
}
const links = readdirSync(out, { recursive: true, encoding: "utf8" }).filter((file) =>
  lstatSync(path.join(out, file)).isSymbolicLink(),
);
if (links.length) throw new Error(`These links would break on another computer:\n${links.join("\n")}`);

// Next.js copies extra project files along. The installer may be shared, so keep only what the server runs,
// and never anyone's stories or API key.
const needed = new Set([".next", "node_modules", "package.json", "server.js"]);
for (const name of readdirSync(out)) if (!needed.has(name)) rmSync(path.join(out, name), { recursive: true, force: true });
const personal = readdirSync(out, { recursive: true, encoding: "utf8" }).filter((file) => /\.db(-|$)/.test(file));
if (personal.length) throw new Error(`Saved stories would end up in the installer:\n${personal.join("\n")}`);

const scratch = mkdtempSync(path.join(tmpdir(), "story-writer-build-"));
const server = spawn(process.execPath, [path.join(out, "server.js")], {
  stdio: "inherit",
  env: { ...process.env, PORT: "3198", HOSTNAME: "127.0.0.1", STORY_DATA_DIR: scratch },
});
const ask = (url) => fetch(`http://127.0.0.1:3198${url}`).then((r) => r.status, () => 0);
let page = 0;
for (let tries = 0; tries < 40 && page !== 200; tries++) {
  await new Promise((resolve) => setTimeout(resolve, 250));
  page = await ask("/characters");
}
// Loads the photo library, which saving depends on too. A photo that doesn't exist should be a plain 404.
const photo = await ask("/api/photos/0");
const stopped = new Promise((resolve) => server.once("exit", resolve));
server.kill();
await stopped;
rmSync(scratch, { recursive: true, force: true });
if (page !== 200 || photo !== 404) {
  throw new Error(`The bundled server doesn't work (page ${page}, photo ${photo}), so no installer was made.`);
}

run(`npx electron-builder --win --x64 --publish never ${process.argv.slice(2).join(" ")}`);
