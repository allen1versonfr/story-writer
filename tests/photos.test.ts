import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { findJson } from "../src/lib/ai.ts";
import { findPictures, writeNextPart } from "../src/lib/generate.ts";
import { importState, isImporting, startImport, stopImport } from "../src/lib/photo-import.ts";
import { closeOllama, unloadModels } from "../src/lib/ollama.ts";
import { labelState, startLabels } from "../src/lib/labels.ts";
import { lookAt, readLooks, settleOn, unanswered } from "../src/lib/looks.ts";
import { requestsIn } from "../src/lib/requests.ts";
import { validPicks } from "../src/lib/pictures.ts";
import { shortlist } from "../src/lib/shortlist.ts";
import { pickPhotos } from "../src/lib/cost.ts";
import { addPhoto, analyzePhotos, readPhoto, removeCharacter, removePhotos, shrink } from "../src/lib/photos.ts";
import * as store from "../src/lib/store.ts";
import { fakeMega } from "./fake-mega.ts";
import { fakeAi, type Seen } from "./fake-ai.ts";

const dir = mkdtempSync(path.join(tmpdir(), "story-writer-"));
process.env.STORY_DATA_DIR = dir;
const seen: Seen[] = [];
const server = fakeAi(seen);
const picture = (format: "webp" | "png", width: number, background: string) =>
  sharp({ create: { width, height: 900, channels: 3, background } }).toFormat(format).toBuffer();
const person = (name: string) => store.saveCharacter(null, { name, description: "", personality: "", appearance: "" });

// Data saved by the first version, before photos existed.
const old = new DatabaseSync(path.join(dir, "stories.db"));
old.exec(`CREATE TABLE characters (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  description TEXT NOT NULL, personality TEXT NOT NULL);
  INSERT INTO characters (name, description, personality) VALUES ('Old friend', 'd', 'p')`);
old.close();

before(() => new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve)));
after(() => {
  server.close();
  server.closeAllConnections();
  store.closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("data from before photos existed still opens", () => {
  assert.deepEqual(store.listCharacters()[0], { id: 1, name: "Old friend", description: "d", personality: "p", appearance: "", everywhere: 0, alternates: [] });
});

test("keeps originals, skips repeats, refuses files that aren't pictures", async () => {
  const id = person("Ana");
  const bytes = await picture("webp", 1600, "#884422");
  assert.equal(await addPhoto(id, "a.webp", bytes), true);
  assert.equal(await addPhoto(id, "copy.webp", bytes), false);
  await assert.rejects(addPhoto(id, "x.png", Buffer.from("not a picture")), /Not a JPG/);
  await assert.rejects(addPhoto(id, "x.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')), /Not a JPG/);
  await assert.rejects(addPhoto(9999, "a.webp", bytes), /no longer exists/);
  const [photo, ...rest] = store.listPhotos(id);
  assert.equal(rest.length, 0);
  assert.ok((await readPhoto(photo)).equals(bytes));
  const small = await sharp(await shrink(photo, 480)).metadata();
  assert.deepEqual([small.format, small.width], ["jpeg", 480]);
});

/** Something with edges and shades in it. right moves the subject. */
const scene = (right = 0, width = 1200) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="${width}" height="${width * 1.25}">
    <linearGradient id="g" x2="0" y2="1"><stop stop-color="#7fa3c7"/><stop offset="1" stop-color="#3c2f22"/></linearGradient>
    <rect width="400" height="500" fill="url(#g)"/><circle cx="${200 + right}" cy="170" r="70" fill="#d9a07a"/>
    <rect x="${120 + right}" y="250" width="160" height="250" fill="#a33"/><path d="M0 420L400 380" stroke="#eee" stroke-width="6"/></svg>`));

test("a resized or re-saved copy is a repeat, and the next shot isn't", async () => {
  const id = person("Dee");
  assert.equal(await addPhoto(id, "original.png", await scene().png().toBuffer()), true);
  // As if it had been added by an earlier version.
  const db = new DatabaseSync(path.join(dir, "stories.db"));
  db.exec("UPDATE photos SET print = NULL");
  db.close();
  assert.equal(await addPhoto(id, "sent.jpg", await scene(0, 480).jpeg({ quality: 55 }).toBuffer()), false);
  assert.equal(await addPhoto(id, "saved.webp", await scene().webp({ quality: 70 }).toBuffer()), false);
  assert.equal(await addPhoto(id, "next.jpg", await scene(9).jpeg().toBuffer()), true);
  assert.equal(await addPhoto(id, "crop.jpg", await scene().extract({ left: 0, top: 0, width: 1200, height: 1200 }).jpeg().toBuffer()), true);
  assert.equal(await addPhoto(person("Eli"), "original.png", await scene().png().toBuffer()), true, "someone else can have the same picture");
  assert.equal(store.listPhotos(id).length, 3);
});

test("analysis looks once at each of this character's photos, saves what it saw, and can be undone", async () => {
  const { vision, writing } = store.getSettings();
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  store.saveSettings({ writing: { ...writing, baseUrl, model: "writer" }, vision: { ...vision, baseUrl, model: "eyes:9b" } });
  const [mine, other] = [person("Ben"), person("Cy")];
  for (let i = 0; i < 3; i++) await addPhoto(mine, "p.png", await picture("png", 300, `#1111${i}0`));
  await addPhoto(other, "o.png", await picture("png", 300, "#333333"));
  const progress: string[] = [];
  const { signal } = new AbortController();
  const onProgress = (message: string) => progress.push(message);
  const result = await analyzePhotos(mine, [], "typed by hand", onProgress, signal);

  const images = seen.map(({ body }) => (body.messages as { images?: string[] }[])[0].images);
  assert.deepEqual(images.map((batch) => batch?.length), [1, 1, 1, undefined]);
  assert.equal((await sharp(Buffer.from(images[0]![0], "base64")).metadata()).format, "jpeg");
  assert.deepEqual(progress.slice(-2), ["Looking at photo 3 of 3", "Writing the appearance"]);
  assert.deepEqual([result.cost, result.photos, result.looked], [0, 3, 3]);
  // The vision model makes way for the writing model, and nothing else is stopped.
  const loaded = async () => (await (await fetch(`${baseUrl}/api/ps`)).json()).models.map((m: { name: string }) => m.name);
  assert.deepEqual(await loaded(), []);
  for (const model of ["writer", "someone-elses"]) await fetch(`${baseUrl}/api/chat`, { method: "POST", body: JSON.stringify({ model, messages: [{}] }) }).then((r) => r.text());
  await unloadModels(Object.values(store.getSettings()));
  assert.deepEqual(await loaded(), ["someone-elses"]);
  await closeOllama(Object.values(store.getSettings()));
  assert.deepEqual(await loaded(), ["someone-elses"], "closing the app leaves other programs' models alone");
  seen.splice(-2);
  const appearance = () => store.listCharacters().find((c) => c.id === mine)!.appearance;
  assert.equal(appearance(), "Hair: grey braid\nStyle: practical oilskins");
  assert.equal(store.appearanceBefore(mine), "typed by hand");
  assert.ok(store.listPhotos(mine).every((p) => p.looks === appearance() && p.note === "Stormy pier. Outdoors, night. Holding a lantern."));
  assert.equal(store.listPhotos(other)[0].note, "");

  await addPhoto(mine, "new.png", await picture("png", 300, "#abcdef"));
  assert.equal((await analyzePhotos(mine, [], "", () => {}, signal)).looked, 1);
  assert.equal((await analyzePhotos(mine, [store.listPhotos(mine)[0].id], "", () => {}, signal)).looked, 1);

  store.labelPhoto(store.listPhotos(mine)[0].id, "Hair: old note", "Old label.");
  store.saveTaste({ ...store.getTaste(), looks: "Compare them to an animal." });
  seen.length = 0;
  const updated = await analyzePhotos(mine, [], "old text", () => {}, signal, true);
  assert.ok(seen.every(({ body }) => /Compare them to an animal/.test(JSON.stringify(body.messages))), "description rules go with every question");
  assert.equal(updated.looked, 4, "an update looks at photos it has seen before");
  assert.deepEqual([appearance(), store.appearanceBefore(mine)], ["Hair: grey braid\nStyle: practical oilskins", "old text"]);
  assert.ok(store.listPhotos(mine).every((p) => p.looks === appearance()));

  const strangers = store.listPhotos(other).map((photo) => photo.id);
  await assert.rejects(analyzePhotos(mine, strangers, "", () => {}, signal), /Add photos first/);
  const before = appearance();
  await assert.rejects(analyzePhotos(mine, [], "", () => {}, AbortSignal.abort()));
  assert.equal(appearance(), before);
});

test("a finished part gets a fitting photo of its own cast, once, unless turned off", async () => {
  const [ben, cy] = ["Ben", "Cy"].map((name) => store.listCharacters().find((c) => c.name === name)!.id);
  const base = { title: "Pier", promptId: null, showPictures: 1 };
  const id = store.saveStory(null, { ...base, characterIds: [ben] });
  await writeNextPart(id, "", 500, () => {});
  const [first] = store.getStory(id)!.parts;
  assert.deepEqual(first.pictures, [{ photoId: store.listPhotos(ben)[0].id, paragraph: 0 }]);

  await writeNextPart(id, "", 500, () => {});
  const second = store.getStory(id)!.parts[1];
  assert.notEqual(second.pictures[0].photoId, first.pictures[0].photoId);
  store.swapPicture(second.id, second.pictures[0].photoId, store.listPhotos(ben)[3].id);
  assert.equal(store.getStory(id)!.parts[1].pictures[0].photoId, store.listPhotos(ben)[3].id);
  store.removePicture(second.id, store.listPhotos(ben)[3].id);
  assert.deepEqual(store.getStory(id)!.parts[1].pictures, []);
  assert.equal(await findPictures(second.id), 1);

  removePhotos([first.pictures[0].photoId]);
  assert.deepEqual(store.getStory(id)!.parts[0].pictures, []);

  const plain = store.saveStory(null, { ...base, showPictures: 0, characterIds: [ben] });
  await writeNextPart(plain, "", 500, () => {});
  assert.deepEqual(store.getStory(plain)!.parts[0].pictures, []);

  // Photos nobody has labeled are never guessed at.
  const cys = store.saveStory(null, { ...base, characterIds: [cy] });
  await writeNextPart(cys, "", 500, () => {});
  assert.deepEqual(store.getStory(cys)!.parts[0].pictures, []);
  startLabels(cy);
  while (labelState(cy).text !== "Paused while you write") await new Promise((resolve) => setTimeout(resolve, 5));
  // As if the minute of quiet had passed.
  (globalThis as { storyLastWriting?: number }).storyLastWriting = 0;
  while (labelState(cy).running) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual([labelState(cy).left, labelState(cy).error], [0, ""]);
  await writeNextPart(cys, "", 500, () => {});
  assert.equal(store.getStory(cys)!.parts[1].pictures.length, 1);
});

test("a MEGA link becomes a described character, and its photos can be added to another", async () => {
  const mega = await fakeMega("tess_gale", {
    "a.webp": await picture("webp", 1500, "#884422"),
    "beach/b.png": await picture("png", 300, "#2244cc"),
    "broken.jpg": Buffer.from("not a picture"),
    "phone.heic": Buffer.from("x"),
    "notes.txt": Buffer.from("x"),
  });
  process.env.STORY_MEGA_API = mega.gateway;
  const finish = async () => {
    while (isImporting()) await new Promise((resolve) => setTimeout(resolve, 20));
    return importState()!;
  };
  startImport(mega.link, null);
  assert.throws(() => startImport(mega.link, null), /still being added/);
  const made = await finish();
  assert.deepEqual([made.name, made.error], ["Tess Gale", ""]);
  assert.match(made.note, /Added 2 photos\. Skipped 1 photo in a format.*HEIC\. Couldn't add 1\. Not a JPG/);
  const tess = store.listCharacters().find((c) => c.id === made.characterId)!;
  assert.match(tess.appearance, /grey braid/);
  assert.ok(store.listPhotos(tess.id).every((p) => p.note));

  startImport(`${mega.link}/folder/DIR0`, person("Uma"));
  const uma = await finish();
  assert.match(uma.note, /Added 1 photo\./);
  assert.equal(store.listPhotos(uma.characterId!)[0].name, "b.png");

  const before = store.listCharacters().length;
  startImport("https://mega.nz/folder/MISSING1#AAAAAAAAAAAAAAAAAAAAAA", null);
  assert.match((await finish()).error, /can't find/);
  startImport(mega.link, null);
  stopImport();
  assert.equal((await finish()).error, "Stopped.");
  assert.equal(store.listCharacters().length, before);
  mega.server.close();
  mega.server.closeAllConnections();
});

test("finds the JSON a model wraps in chatter", () => {
  assert.deepEqual(findJson('Sure! {"looks":[]} Hope that helps.'), { looks: [] });
});

test("nonsense picks from a model are ignored", () => {
  assert.deepEqual(validPicks(null, 3, 3), []);
  assert.deepEqual(validPicks({ closest: "all" }, 3, 3), []);
  const at = (photo: number, paragraph: number, score = 9) => ({ photo, paragraph, score });
  assert.deepEqual(validPicks({ closest: [at(9, 1), at(1, 0), at(2, 3), at(2, 1), at(3, 3), null] }, 3, 3), [{ photo: 2, paragraph: 3 }]);
  assert.deepEqual(validPicks({ closest: [at(1, 1, 7), { photo: 2, paragraph: 2 }] }, 3, 3), []);
});

test("the shortlist puts labels that share the scene first", () => {
  const photo = (id: number, note: string) => ({ id, name: "Mara", note });
  const photos = [photo(1, "Kitchen. Morning. Holding a mug"), photo(2, "Pier. Night, thunderstorm"), photo(3, "Office. Daytime. At a desk")];
  assert.equal(shortlist("She ran as the lightning struck the harbor.", photos, 1)[0].id, 2);
  assert.equal(shortlist("Coffee steamed in the kitchen.", photos, 1)[0].id, 1);
});

test("a huge folder is sampled evenly", () => {
  const picked = pickPhotos(Array.from({ length: 240 }, (_, i) => i));
  assert.deepEqual([picked.length, picked[0], picked[1], picked.at(-1)], [24, 0, 10, 230]);
});

test("removing photos or a character removes the files", async () => {
  const id = person("Di");
  await addPhoto(id, "1.png", await picture("png", 100, "#101010"));
  await addPhoto(id, "2.png", await picture("png", 100, "#808080"));
  const folder = path.join(dir, "photos", String(id));
  removePhotos([store.listPhotos(id)[0].id]);
  assert.equal(readdirSync(folder).length, 1);
  removeCharacter(id);
  assert.equal(existsSync(folder), false);
  assert.equal(store.listPhotos(id).length, 0);
});

test("what the vision model couldn't see is left out of a description", () => {
  for (const age of ["apparent age cannot be determined", "can't be determined", "unable to tell", "Not clearly visible", "hard to judge from a drawing"])
    assert.equal(readLooks({ age, hair: "red" }), "Hair: red", age);
  const kept = "early thirties, not tall, clear grey eyes, hard to miss";
  assert.equal(readLooks({ age: kept }), `Age: ${kept}`);
  assert.equal(readLooks({ age: "indeterminate", build: "Overall build not discernible", eyes: "green, round; no brows or lashes depicted", hair: "red braid." }), "Hair: red braid\nEyes: green, round");
});

test("each request gets a required answer of its own, and the limits still come last", () => {
  const rules = "Hair length\n- finger length, shoe size\nguess in measurements the size of her hair\nBust size\nhair length";
  assert.deepEqual(requestsIn(rules).refused, ["Bust size"]);
  for (const ask of [lookAt, settleOn]) {
    assert.doesNotMatch(ask("  ").question, /best guess/);
    const { question, schema } = ask(rules);
    assert.deepEqual(schema.required.filter((key) => key.startsWith("asked")), ["asked_1_hair_length", "asked_2_finger_length", "asked_3_shoe_size", "asked_4"]);
    assert.ok(question.indexOf("best guess") < question.indexOf("Whatever is asked above"));
    assert.doesNotMatch(question, /bust/i);
  }
  const reply = { hair: "red", asked_1_hair_length: "about 20 inches (50 cm), down to the hips", asked_2_finger_length: "Finger length: about 3 inches", asked_3_shoe_size: "cannot be determined", asked_4: "hair volume: 4 inches wide" };
  assert.equal(readLooks(reply, rules), "Hair: red\nHair length: about 20 inches (50 cm), down to the hips\nFinger length: about 3 inches\nHair volume: 4 inches wide");
  assert.deepEqual(unanswered(reply, rules), ["shoe size"]);
  assert.deepEqual(requestsIn("Hair length\nHow tall they are\nEye shape").wanted.map((r) => r.size), [true, true, false]);
  assert.equal(readLooks({ asked_1: "a calm cat" }, "Which animal they remind you of"), "Which animal they remind you of: a calm cat");
  assert.equal(readLooks({ asked_1_measurements: "height 5 ft 6, bust 34 inches" }, "Measurements"), "Measurements: height 5 ft 6");
});

test("only private sizes are refused, not words that look like them", () => {
  const fine = ["Hip-length hair or shorter", "Bottom lip fullness", "Chest hair", "Chestnut tones in the hair", "Shoulder width", "Height", "Waist", "Assess their posture"];
  assert.deepEqual(requestsIn(fine.join("\n")).refused, []);
  const not = ["ass size", "How big her boobs are", "hips", "Chest measurement"];
  assert.deepEqual(requestsIn(not.join("\n")).refused, not);
});
