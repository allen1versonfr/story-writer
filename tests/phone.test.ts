import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
process.env.STORY_PHONE_PORT = "7399";
const { phoneState, resumePhone, setPhoneCode, switchPhone } = await import("../src/lib/phone.ts");
const store = await import("../src/lib/store.ts");

const door = "http://127.0.0.1:7399";
const seen: http.IncomingMessage[] = [];
const app = http.createServer((request, response) => {
  seen.push(request);
  request.pipe(response.writeHead(200, { "Content-Type": "text/plain" }));
  if (request.method === "GET") response.end("the app");
});
let port = 0;
before(async () => {
  await new Promise<void>((resolve) => void app.listen(0, "127.0.0.1", resolve));
  port = (app.address() as AddressInfo).port;
});
after(async () => {
  await switchPhone(false, port);
  app.close();
  app.closeAllConnections();
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const enter = (code: string, origin = door) =>
  fetch(`${door}/link`, { method: "POST", redirect: "manual", headers: { origin }, body: new URLSearchParams({ code }) });
const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0];

test("the door stays shut until a decent code is chosen", async () => {
  await resumePhone(port);
  await assert.rejects(fetch(door));
  for (const code of ["", "12345", "123456", "aaaaaaa", "987654"]) await assert.rejects(setPhoneCode(code, port), /characters|easy/);
  assert.equal((await phoneState()).on, false);
});

test("only a phone that entered the code gets through, and the code is not stored", async () => {
  await setPhoneCode("lantern-42", port);
  assert.doesNotMatch(JSON.stringify(store.readPhoneAccess()), /lantern/);
  const stranger = await fetch(`${door}/stories/1`);
  assert.equal(stranger.status, 401);
  assert.doesNotMatch(await stranger.text(), /the app/);
  assert.equal((await fetch(door, { headers: { cookie: "story_phone=guess" } })).status, 401);
  assert.equal(seen.length, 0);

  const response = await enter(" lantern-42 ");
  assert.equal(response.status, 303);
  assert.match(response.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
  const cookie = cookieOf(response);
  assert.equal(await (await fetch(door, { headers: { cookie } })).text(), "the app");
  assert.equal(seen.at(-1)!.headers.host, `127.0.0.1:${port}`);
  assert.equal(seen.at(-1)!.headers["x-story-phone"], "1");
  assert.equal((await phoneState()).phones, 1);

  const post = (origin: string) => fetch(`${door}/api/write`, { method: "POST", headers: { cookie, origin }, body: "hello" });
  assert.equal(await (await post(door)).text(), "hello");
  assert.equal(seen.at(-1)!.headers.origin, `http://127.0.0.1:${port}`);
  assert.equal((await post("http://evil.example")).status, 403);
  // The app's own route refuses anything carrying this mark, and a phone can't remove or change it.
  await fetch(`${door}/api/phone`, { headers: { cookie, "x-story-phone": "" } });
  assert.equal(seen.at(-1)!.headers["x-story-phone"], "1");

  await switchPhone(false, port);
  await assert.rejects(fetch(door, { headers: { cookie } }));
  await switchPhone(true, port);
  assert.equal((await fetch(door, { headers: { cookie } })).status, 200);
  await setPhoneCode("another-code", port);
  assert.equal((await fetch(door, { headers: { cookie } })).status, 401);
});

test("guessing is cut off, even once the right code comes up", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await enter(`wrong-${i}`)).status, 401);
  const response = await enter("another-code");
  assert.equal(response.status, 401);
  assert.match(await response.text(), /Too many wrong codes/);
  assert.equal((await enter("another-code", "http://evil.example")).status, 403);
});
