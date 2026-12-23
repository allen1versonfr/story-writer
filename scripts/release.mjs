// Publishes the version in package.json as a GitHub release, which installed copies then offer as an update.
// Needs a section for that version in CHANGELOG.md. Add --dry-run to stop before publishing.
import { execFileSync, execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const tag = `v${version}`;
const REPO = "allen1versonfr/story-writer";
const setup = "dist/Story-Writer-Setup.exe";
const read = (program, ...args) => execFileSync(program, args, { encoding: "utf8" }).trim();
const run = (command) => execSync(command, { stdio: "inherit" });
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const sections = readFileSync("CHANGELOG.md", "utf8").replaceAll("\r", "").split(/^## /m);
const notes = sections.find((section) => section.startsWith(`[${version}]`))?.split("\n").slice(1).join("\n").trim();
if (!notes) stop(`CHANGELOG.md has no section for ${version}.`);
if (read("git", "status", "--porcelain")) stop("There are changes that aren't committed.");
run("git fetch --quiet origin master --tags");
if (read("git", "rev-parse", "HEAD") !== read("git", "rev-parse", "origin/master")) stop("This version isn't on GitHub's master yet. Push it first.");
if (read("git", "tag", "--list", tag)) stop(`${tag} is already released. Raise the version in package.json.`);

run("npm run typecheck");
run("npm run lint");
run("npm test");
run("npm run exe");
if (process.argv.includes("--dry-run")) stop(`${tag} is ready, but nothing was published.\n\n${notes}`);

const footer = "\n\n---\nRun **Story-Writer-Setup.exe** to install. Copies from 0.8.0 on update themselves in **Settings > Updates**.";
execFileSync("gh", ["release", "create", tag, setup, "--repo", REPO, "--title", `Story Writer ${version}`, "--notes", notes + footer, "--target", "master", "--latest"], { stdio: "inherit" });
const [asset] = JSON.parse(read("gh", "release", "view", tag, "--repo", REPO, "--json", "assets")).assets;
const { createHash } = await import("node:crypto");
const digest = `sha256:${createHash("sha256").update(readFileSync(setup)).digest("hex")}`;
if (asset?.digest !== digest) stop("GitHub's copy of the installer doesn't match this one. Delete the release and try again.");
console.log(`Released ${tag}. Installed copies offer it within six hours, or at once with Check for updates.`);
