import assert from "node:assert/strict";
import { test } from "node:test";
import { nameFromFolder } from "../src/lib/folder-name.ts";
import { explainMega, readMegaLink } from "../src/lib/mega.ts";

test("finds the link in what a phone pastes, whichever address MEGA used", () => {
  const url = "https://mega.nz/folder/AbCd1234#k3y_-x";
  assert.deepEqual(readMegaLink(`Look at this: ${url} \n sent from my phone`), { url, subfolder: undefined });
  assert.equal(readMegaLink("https://mega.app/folder/AbCd1234#k3y_-x").url, url);
  assert.equal(readMegaLink("https://mega.nz/#F!AbCd1234!k3y").url, "https://mega.nz/#F!AbCd1234!k3y");
  assert.equal(readMegaLink("https://mega.nz/folder/AbCd1234#k3y/file/Ff12").url, "https://mega.nz/folder/AbCd1234#k3y/file/Ff12");
  assert.deepEqual(readMegaLink("https://mega.nz/folder/AbCd1234#k3y/folder/Sub1"), { url: "https://mega.nz/folder/AbCd1234#k3y", subfolder: "Sub1" });
});

test("refuses other addresses and links without a key", () => {
  for (const text of ["", "https://example.com/folder/a#b", "https://mega.nz.example.com/folder/a#b"]) assert.throws(() => readMegaLink(text), /mega\.nz/);
  assert.throws(() => readMegaLink("https://mega.nz/folder/AbCd1234"), /missing its key/);
  assert.throws(() => readMegaLink("https://mega.nz/collection/AbCd1234#k3y"), /Album/);
});

test("explains MEGA's errors and names characters after folders", () => {
  assert.match(explainMega(Error("Bandwidth limit reached: 3000 seconds until it resets")), /download limit/);
  assert.match(explainMega(Error("ENOENT (-9): Object (typically, node or user) not found")), /can't find/);
  assert.equal(nameFromFolder("mara_vane-photos"), "Mara Vane Photos");
  assert.equal(nameFromFolder("zoë.jpg"), "Zoë");
  assert.equal(nameFromFolder(" "), "New Character");
});
