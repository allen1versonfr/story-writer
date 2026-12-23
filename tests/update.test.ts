import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { closeDb } from "../src/lib/store.ts";
import { checkForUpdate, checksItself, installUpdate, isNewer, plainNotes, setChecksItself, updateState } from "../src/lib/update.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
Object.assign(process.env, { STORY_DATA_DIR: dir, STORY_VERSION: "0.8.0", STORY_INSTALLED: "1" });
const setup = Buffer.alloc(3_000_000, "MZ setup ");
const digest = `sha256:${createHash("sha256").update(setup).digest("hex")}`;
let release: Record<string, unknown> = {};
let status = 200;
let served = 0;
const github = createServer((request, response) => {
  if (request.url === "/latest") return void response.writeHead(status).end(JSON.stringify(release));
  served++;
  response.end(setup);
});
const messages: { install: string }[] = [];
const offer = (tag: string, asset: object = {}) => {
  const url = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;
  release = {
    tag_name: tag,
    body: "### Added\r\n- **Faster** `replies`\r\n\r\n---\r\nRun the installer",
    html_url: "https://github.com/allen1versonfr/story-writer/releases/tag/x",
    assets: [{ name: "other.zip" }, { name: "Story-Writer-Setup.exe", size: setup.length, digest, browser_download_url: `${url}/setup`, ...asset }],
  };
};

before(async () => {
  await new Promise<void>((resolve) => void github.listen(0, "127.0.0.1", resolve));
  process.env.STORY_UPDATE_API = `http://127.0.0.1:${(github.address() as AddressInfo).port}/latest`;
  Object.assign(process, { parentPort: { postMessage: (message: { install: string }) => messages.push(message) } });
});
after(() => {
  github.close();
  github.closeAllConnections();
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("compares versions by number and shows notes as plain text", () => {
  assert.deepEqual([isNewer("v0.10.0", "0.9.9"), isNewer("0.8.0", "v0.8.0"), isNewer("0.7.9", "0.8.0"), isNewer("latest", "0.8.0"), isNewer("1.0.0", "")], [true, false, false, false, false]);
  assert.equal(plainNotes("### Added\r\n- **Faster** `x`\r\n\r\n---\r\nfooter"), "Added\n- Faster x");
});

test("offers only newer releases, and explains what went wrong", async () => {
  offer("v0.8.0");
  await checkForUpdate();
  assert.deepEqual([updateState().available, updateState().error], [false, ""]);
  await assert.rejects(installUpdate(() => false), /can't update itself/);
  offer("nightly");
  await checkForUpdate();
  assert.match(updateState().error, /no version number/);
  status = 404;
  await checkForUpdate();
  assert.match(updateState().error, /no releases/);
  status = 403;
  await checkForUpdate();
  assert.match(updateState().error, /limiting/);
  status = 200;
  offer("v0.9.0");
  await checkForUpdate();
  const { available, latest, notes, canInstall, error } = updateState();
  assert.deepEqual([available, latest, notes, canInstall, error], [true, "0.9.0", "Added\n- Faster replies", true, ""]);
});

test("never installs a download that doesn't match, or while something is running", async () => {
  await assert.rejects(installUpdate(() => true), /still working/);
  for (const [asset, problem] of [[{ digest: `sha256:${"0".repeat(64)}` }, /didn't match/], [{ digest: null }, /no checksum/], [{ size: 100 }, /stopped/]] as const) {
    offer("v0.9.0", asset);
    await checkForUpdate();
    await installUpdate(() => false);
    assert.match(updateState().error, problem);
    assert.equal(updateState().step, "idle");
  }
  assert.equal(messages.length, 0);
});

test("downloads once, backs up, and hands the checked installer over", async () => {
  offer("v0.9.0");
  await checkForUpdate();
  served = 0;
  let asked = 0;
  // Something starts while it downloads.
  await installUpdate(() => ++asked > 1);
  assert.match(updateState().error, /still working/);
  await installUpdate(() => false);
  assert.equal(served, 1);
  assert.equal(updateState().step, "installing");
  assert.equal(messages.length, 1);
  assert.ok(readFileSync(messages[0].install).equals(setup));
  assert.ok(existsSync(path.join(dir, "backups")));
});

test("remembers whether to check on its own", () => {
  assert.equal(checksItself(), true);
  setChecksItself(false);
  assert.equal(checksItself(), false);
});
