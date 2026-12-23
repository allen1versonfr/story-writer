import { mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { branchTitle } from "./chat-title.ts";
import { USUAL } from "./creativity.ts";
import { DEFAULT_MODELS, ONLINE_EXTRAS } from "./models.ts";
import { NO_TASTE } from "./taste.ts";
import type { AiSettings, Alternate, BackupPlan, Character, Fact, Found, MasterPrompt, Part, Photo, Picture, Story, StoryPrompt, StorySummary, Style, Taste } from "./types.ts";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    personality TEXT NOT NULL,
    appearance TEXT NOT NULL DEFAULT '',
    appearance_before TEXT,
    everywhere INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    file TEXT NOT NULL,
    name TEXT NOT NULL,
    looks TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    UNIQUE (character_id, file)
  );
  CREATE TABLE IF NOT EXISTS prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS styles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    guide TEXT NOT NULL,
    passages TEXT NOT NULL,
    examples INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS story_prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS story_prompt_characters (
    story_prompt_id INTEGER NOT NULL REFERENCES story_prompts(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    PRIMARY KEY (story_prompt_id, character_id)
  );
  CREATE TABLE IF NOT EXISTS stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    prompt_id INTEGER REFERENCES prompts(id) ON DELETE SET NULL,
    draft_instruction TEXT NOT NULL DEFAULT '',
    reply_words INTEGER NOT NULL DEFAULT 1000,
    spent REAL NOT NULL DEFAULT 0,
    show_pictures INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS story_characters (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    PRIMARY KEY (story_id, character_id)
  );
  CREATE TABLE IF NOT EXISTS personalities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    notes TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS story_personalities (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    personality_id INTEGER NOT NULL REFERENCES personalities(id) ON DELETE CASCADE,
    PRIMARY KEY (story_id, character_id)
  );
  CREATE TABLE IF NOT EXISTS facts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    keys TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    instruction TEXT NOT NULL,
    text TEXT NOT NULL,
    cost REAL NOT NULL,
    cost_exact INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pictures (
    part_id INTEGER NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
    photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
    paragraph INTEGER NOT NULL,
    PRIMARY KEY (part_id, photo_id)
  );
  CREATE TABLE IF NOT EXISTS taste (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS backup_plan (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS phone_access (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL
  );
`;

const ADDED_COLUMNS = [
  ["characters", "appearance", "TEXT NOT NULL DEFAULT ''"],
  ["characters", "appearance_before", "TEXT"],
  ["characters", "everywhere", "INTEGER NOT NULL DEFAULT 0"],
  // Null until one is picked: then the first photo stands for the character.
  ["characters", "portrait_id", "INTEGER REFERENCES photos(id) ON DELETE SET NULL"],
  ["photos", "looks", "TEXT NOT NULL DEFAULT ''"],
  ["photos", "note", "TEXT NOT NULL DEFAULT ''"],
  // From printOf, for spotting copies. Null until it is first needed.
  ["photos", "print", "TEXT"],
  // The reply as the AI wrote it, kept after an edit until the app has learned from the difference.
  ["parts", "text_before", "TEXT"],
  ["stories", "show_pictures", "INTEGER NOT NULL DEFAULT 1"],
  ["stories", "style_id", "INTEGER REFERENCES styles(id) ON DELETE SET NULL"],
  ["stories", "creativity", "INTEGER NOT NULL DEFAULT 3"],
  ["stories", "memory", "TEXT NOT NULL DEFAULT ''"],
  ["stories", "memory_upto", "INTEGER NOT NULL DEFAULT 0"],
  ["stories", "memory_state", "TEXT NOT NULL DEFAULT ''"],
];

// Next.js reloads modules while developing, so the open connection lives on globalThis.
const shared = globalThis as typeof globalThis & { storyDb?: DatabaseSync };

export const dataDir = () => path.resolve(/* turbopackIgnore: true */ process.env.STORY_DATA_DIR || "data");

function db(): DatabaseSync {
  if (!shared.storyDb) {
    const dir = dataDir();
    mkdirSync(dir, { recursive: true });
    const database = new DatabaseSync(path.join(dir, "stories.db"));
    database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    database.exec(SCHEMA);
    // Add columns that data from earlier versions lacks.
    for (const [table, column, type] of ADDED_COLUMNS) {
      const has = database.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
      if (!has) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
    shared.storyDb = database;
  }
  return shared.storyDb;
}

export function closeDb() {
  shared.storyDb?.close();
  shared.storyDb = undefined;
}

function transaction<T>(work: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db().exec("COMMIT");
    return result;
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
}

// node:sqlite rows have no prototype, which React refuses to pass to client components.
const rows = <T>(found: unknown[]) => found.map((row) => ({ ...(row as T) }));

export function listCharacters(): Character[] {
  const alternates = rows<Alternate & { owner: number }>(db().prepare("SELECT id, character_id AS owner, name, notes FROM personalities ORDER BY id").all());
  return rows<Omit<Character, "alternates">>(
    db().prepare("SELECT id, name, description, personality, appearance, everywhere FROM characters ORDER BY name COLLATE NOCASE, id").all(),
  ).map((c) => ({
    ...c,
    alternates: alternates.filter((a) => a.owner === c.id).map(({ id, name, notes }) => ({ id, name, notes })),
  }));
}

/** Makes these a character's alternate personalities. Ones without an id are new, and ones left out are deleted. */
export function saveAlternates(characterId: number, alternates: (Omit<Alternate, "id"> & { id: number | null })[]) {
  transaction(() => {
    const kept = new Set(alternates.map((a) => a.id));
    for (const { id } of db().prepare("SELECT id FROM personalities WHERE character_id = ?").all(characterId)) {
      if (!kept.has(Number(id))) db().prepare("DELETE FROM personalities WHERE id = ?").run(id);
    }
    for (const { id, name, notes } of alternates) {
      if (id === null) db().prepare("INSERT INTO personalities (character_id, name, notes) VALUES (?, ?, ?)").run(characterId, name, notes);
      else db().prepare("UPDATE personalities SET name = ?, notes = ? WHERE id = ? AND character_id = ?").run(name, notes, id, characterId);
    }
  });
}

export function saveCharacter(id: number | null, c: Omit<Character, "id" | "everywhere" | "alternates"> & { everywhere?: number }): number {
  if (id === null) {
    const added = db()
      .prepare("INSERT INTO characters (name, description, personality, appearance, everywhere) VALUES (?, ?, ?, ?, ?)")
      .run(c.name, c.description, c.personality, c.appearance, c.everywhere ?? 0);
    return Number(added.lastInsertRowid);
  }
  const changed = db()
    .prepare("UPDATE characters SET name = ?, description = ?, personality = ?, appearance = ?, everywhere = ? WHERE id = ?")
    .run(c.name, c.description, c.personality, c.appearance, c.everywhere ?? 0, id);
  if (!changed.changes) throw new Error("This character no longer exists.");
  return id;
}

export const deleteCharacter = (id: number) => void db().prepare("DELETE FROM characters WHERE id = ?").run(id);

const PHOTO = "SELECT id, character_id AS characterId, file, name, looks, note FROM photos";

export const listPhotos = (characterId: number) =>
  rows<Photo>(db().prepare(`${PHOTO} WHERE character_id = ? ORDER BY id`).all(characterId));

export const getPhoto = (id: number) => db().prepare(`${PHOTO} WHERE id = ?`).get(id) as Photo | undefined;

/** The photo that stands for each character who has any, by character id. */
export const listPortraits = () =>
  new Map(
    db()
      .prepare("SELECT c.id, coalesce(c.portrait_id, (SELECT min(id) FROM photos WHERE character_id = c.id)) AS photo FROM characters c")
      .all()
      .filter((row) => row.photo !== null)
      .map((row) => [Number(row.id), Number(row.photo)]),
  );

/** Makes a photo stand for the character it belongs to. */
export function setPortrait(photoId: number) {
  const changed = db().prepare("UPDATE characters SET portrait_id = ? WHERE id = (SELECT character_id FROM photos WHERE id = ?)").run(photoId, photoId);
  if (!changed.changes) throw new Error("This photo no longer exists.");
}

/** Returns false when this character already has the same picture. */
export function addPhoto(characterId: number, file: string, name: string, print: string | null = null): boolean {
  const added = db()
    .prepare("INSERT INTO photos (character_id, file, name, print) VALUES (?, ?, ?, ?) ON CONFLICT (character_id, file) DO NOTHING")
    .run(characterId, file, name, print);
  return Number(added.changes) > 0;
}

/** What each photo of a character looks like, by id. */
export const listPrints = (characterId: number) =>
  new Map(db().prepare("SELECT id, print FROM photos WHERE character_id = ? AND print IS NOT NULL").all(characterId).map((row) => [Number(row.id), String(row.print)]));

export const savePrint = (id: number, print: string) => void db().prepare("UPDATE photos SET print = ? WHERE id = ?").run(print, id);

export const labelPhoto = (id: number, looks: string, note: string) =>
  void db().prepare("UPDATE photos SET looks = ?, note = ? WHERE id = ?").run(looks, note, id);

export const deletePhoto = (id: number) => void db().prepare("DELETE FROM photos WHERE id = ?").run(id);

export const listPrompts = () =>
  rows<MasterPrompt>(db().prepare("SELECT * FROM prompts ORDER BY title COLLATE NOCASE, id").all());

export function savePrompt(id: number | null, p: Omit<MasterPrompt, "id">): number {
  if (id === null) {
    return Number(db().prepare("INSERT INTO prompts (title, body) VALUES (?, ?)").run(p.title, p.body).lastInsertRowid);
  }
  const changed = db().prepare("UPDATE prompts SET title = ?, body = ? WHERE id = ?").run(p.title, p.body, id);
  if (!changed.changes) throw new Error("This master prompt no longer exists.");
  return id;
}

export const deletePrompt = (id: number) => void db().prepare("DELETE FROM prompts WHERE id = ?").run(id);

export const listStyles = (): Style[] =>
  rows<Omit<Style, "passages"> & { passages: string }>(db().prepare("SELECT id, name, guide, passages, examples FROM styles ORDER BY name COLLATE NOCASE, id").all()).map(
    (style) => ({ ...style, passages: JSON.parse(style.passages) }),
  );

export const getStyle = (id: number | null) => listStyles().find((style) => style.id === id);

export function saveStyle(id: number | null, s: Omit<Style, "id">): number {
  const values = [s.name, s.guide, JSON.stringify(s.passages), s.examples];
  if (id === null) {
    return Number(db().prepare("INSERT INTO styles (name, guide, passages, examples) VALUES (?, ?, ?, ?)").run(...values).lastInsertRowid);
  }
  const changed = db().prepare("UPDATE styles SET name = ?, guide = ?, passages = ?, examples = ? WHERE id = ?").run(...values, id);
  if (!changed.changes) throw new Error("This style no longer exists.");
  return id;
}

export const deleteStyle = (id: number) => void db().prepare("DELETE FROM styles WHERE id = ?").run(id);

export function listStoryPrompts(): StoryPrompt[] {
  const links = db().prepare("SELECT story_prompt_id AS id, character_id AS characterId FROM story_prompt_characters").all();
  return rows<Omit<StoryPrompt, "characterIds">>(
    db().prepare("SELECT id, title, body FROM story_prompts ORDER BY title COLLATE NOCASE, id").all(),
  ).map((p) => ({ ...p, characterIds: links.filter((l) => l.id === p.id).map((l) => Number(l.characterId)) }));
}

export function saveStoryPrompt(id: number | null, p: Omit<StoryPrompt, "id">): number {
  return transaction(() => {
    let promptId = id;
    if (promptId === null) {
      const added = db().prepare("INSERT INTO story_prompts (title, body) VALUES (?, ?)").run(p.title, p.body);
      promptId = Number(added.lastInsertRowid);
    } else {
      const changed = db().prepare("UPDATE story_prompts SET title = ?, body = ? WHERE id = ?").run(p.title, p.body, promptId);
      if (!changed.changes) throw new Error("This story prompt no longer exists.");
      db().prepare("DELETE FROM story_prompt_characters WHERE story_prompt_id = ?").run(promptId);
    }
    const link = db().prepare("INSERT INTO story_prompt_characters (story_prompt_id, character_id) VALUES (?, ?)");
    for (const characterId of new Set(p.characterIds)) link.run(promptId, characterId);
    return promptId;
  });
}

export const deleteStoryPrompt = (id: number) => void db().prepare("DELETE FROM story_prompts WHERE id = ?").run(id);

export const listFacts = () => rows<Fact>(db().prepare("SELECT id, name, keys, body FROM facts ORDER BY name COLLATE NOCASE, id").all());

export function saveFact(id: number | null, f: Omit<Fact, "id">): number {
  if (id === null) {
    return Number(db().prepare("INSERT INTO facts (name, keys, body) VALUES (?, ?, ?)").run(f.name, f.keys, f.body).lastInsertRowid);
  }
  const changed = db().prepare("UPDATE facts SET name = ?, keys = ?, body = ? WHERE id = ?").run(f.name, f.keys, f.body, id);
  if (!changed.changes) throw new Error("This world fact no longer exists.");
  return id;
}

export const deleteFact = (id: number) => void db().prepare("DELETE FROM facts WHERE id = ?").run(id);

export const listStories = () =>
  rows<StorySummary>(
    db()
      .prepare(
        `SELECT s.id, s.title, p.title AS promptTitle,
           (SELECT group_concat(c.name, ', ') FROM story_characters sc
              JOIN characters c ON c.id = sc.character_id WHERE sc.story_id = s.id) AS characterNames,
           (SELECT count(*) FROM parts WHERE story_id = s.id) AS partCount
         FROM stories s LEFT JOIN prompts p ON p.id = s.prompt_id
         ORDER BY s.updated_at DESC, s.id DESC`,
      )
      .all(),
  );

export function getStory(id: number): Story | null {
  const story = db()
    .prepare(
      `SELECT id, title, prompt_id AS promptId, style_id AS styleId, draft_instruction AS draftInstruction, reply_words AS replyWords, spent,
         show_pictures AS showPictures, creativity, memory, memory_upto AS memoryUpto, memory_state AS memoryState
       FROM stories WHERE id = ?`,
    )
    .get(id) as Omit<Story, "characterIds" | "personalities" | "parts"> | undefined;
  if (!story) return null;
  const characterIds = db().prepare("SELECT character_id AS id FROM story_characters WHERE story_id = ?").all(id);
  const picked = db().prepare("SELECT character_id AS id, personality_id AS choice FROM story_personalities WHERE story_id = ?").all(id);
  const parts = db()
    .prepare("SELECT id, instruction, text, cost, cost_exact AS costExact FROM parts WHERE story_id = ? ORDER BY id")
    .all(id);
  const pictures = rows<Picture & { partId: number }>(
    db()
      .prepare(
        `SELECT part_id AS partId, photo_id AS photoId, paragraph FROM pictures
         WHERE part_id IN (SELECT id FROM parts WHERE story_id = ?) ORDER BY paragraph`,
      )
      .all(id),
  );
  return {
    ...story,
    characterIds: characterIds.map((row) => Number(row.id)),
    personalities: Object.fromEntries(picked.map((row) => [Number(row.id), Number(row.choice)])),
    parts: rows<Omit<Part, "pictures">>(parts).map((part) => ({
      ...part,
      pictures: pictures
        .filter((p) => p.partId === part.id)
        .map(({ photoId, paragraph }) => ({ photoId, paragraph })),
    })),
  };
}

export function saveStory(id: number | null, s: Pick<Story, "title" | "promptId" | "characterIds" | "showPictures"> & Partial<Pick<Story, "personalities" | "creativity" | "styleId">>): number {
  return transaction(() => {
    let storyId = id;
    if (storyId === null) {
      const added = db()
        .prepare("INSERT INTO stories (title, prompt_id, show_pictures, creativity, updated_at) VALUES (?, ?, ?, ?, ?)")
        .run(s.title, s.promptId, s.showPictures, s.creativity ?? USUAL, Date.now());
      storyId = Number(added.lastInsertRowid);
    } else {
      const changed = db()
        .prepare("UPDATE stories SET title = ?, prompt_id = ?, show_pictures = ?, creativity = coalesce(?, creativity), updated_at = ? WHERE id = ?")
        .run(s.title, s.promptId, s.showPictures, s.creativity ?? null, Date.now(), storyId);
      if (!changed.changes) throw new Error("This story no longer exists.");
      db().prepare("DELETE FROM story_characters WHERE story_id = ?").run(storyId);
      db().prepare("DELETE FROM story_personalities WHERE story_id = ?").run(storyId);
    }
    if (s.styleId !== undefined) db().prepare("UPDATE stories SET style_id = ? WHERE id = ?").run(s.styleId, storyId);
    const link = db().prepare("INSERT INTO story_characters (story_id, character_id) VALUES (?, ?)");
    for (const characterId of new Set(s.characterIds)) link.run(storyId, characterId);
    // Only a character's own personalities count, and one deleted in the meantime is passed over.
    const pick = db().prepare(
      "INSERT INTO story_personalities (story_id, character_id, personality_id) SELECT ?, character_id, id FROM personalities WHERE id = ? AND character_id = ?",
    );
    for (const [characterId, choice] of Object.entries(s.personalities ?? {})) pick.run(storyId, choice, Number(characterId));
    return storyId;
  });
}

/**
 * Copies a chat up to and including this part into a new one, and returns its id. What the parts cost stays with the
 * first chat. Notes come along only if they don't tell of anything later.
 */
export function branchStory(partId: number): number {
  const from = getPart(partId)?.storyId;
  if (from === undefined) throw new Error("This message no longer exists.");
  return transaction(() => {
    const titles = db().prepare("SELECT title FROM stories").all().map((row) => String(row.title));
    const title = branchTitle(String(db().prepare("SELECT title FROM stories WHERE id = ?").get(from)!.title), titles);
    const added = db()
      .prepare(
        `INSERT INTO stories (title, prompt_id, style_id, reply_words, show_pictures, creativity, updated_at)
         SELECT ?, prompt_id, style_id, reply_words, show_pictures, creativity, ? FROM stories WHERE id = ?`,
      )
      .run(title, Date.now(), from);
    const to = Number(added.lastInsertRowid);
    db().prepare("INSERT INTO story_characters SELECT ?, character_id FROM story_characters WHERE story_id = ?").run(to, from);
    db().prepare("INSERT INTO story_personalities SELECT ?, character_id, personality_id FROM story_personalities WHERE story_id = ?").run(to, from);
    const copyPart = db().prepare("INSERT INTO parts (story_id, instruction, text, cost, cost_exact) SELECT ?, instruction, text, 0, 1 FROM parts WHERE id = ?");
    const copyPictures = db().prepare("INSERT INTO pictures SELECT ?, photo_id, paragraph FROM pictures WHERE part_id = ?");
    const copyNotes = db().prepare(
      "UPDATE stories SET (memory, memory_upto, memory_state) = (SELECT memory, ?, memory_state FROM stories WHERE id = ?) WHERE id = ?",
    );
    const { upto } = db().prepare("SELECT memory_upto AS upto FROM stories WHERE id = ?").get(from) as { upto: number };
    for (const { id } of db().prepare("SELECT id FROM parts WHERE story_id = ? AND id <= ? ORDER BY id").all(from, partId)) {
      const copy = Number(copyPart.run(to, id).lastInsertRowid);
      copyPictures.run(copy, id);
      if (id === upto) copyNotes.run(copy, from, to);
    }
    return to;
  });
}

export const deleteStory = (id: number) => void db().prepare("DELETE FROM stories WHERE id = ?").run(id);

export const saveDraft = (storyId: number, instruction: string, words: number) =>
  void db()
    .prepare("UPDATE stories SET draft_instruction = ?, reply_words = ? WHERE id = ?")
    .run(instruction, words, storyId);

export function addPart(storyId: number, part: Omit<Part, "id" | "pictures">): number {
  return transaction(() => {
    const added = db()
      .prepare("INSERT INTO parts (story_id, instruction, text, cost, cost_exact) VALUES (?, ?, ?, ?, ?)")
      .run(storyId, part.instruction, part.text, part.cost, part.costExact);
    db()
      .prepare("UPDATE stories SET draft_instruction = '', spent = spent + ?, updated_at = ? WHERE id = ?")
      .run(part.cost, Date.now(), storyId);
    return Number(added.lastInsertRowid);
  });
}

/**
 * Call before a part changes or goes. Notes that cover it are dropped, to be written again from what is left, unless
 * the reader has edited them: then they are kept and marked as out of date.
 */
const outdateNotes = (partId: number) =>
  void db()
    .prepare(
      `UPDATE stories SET
         memory = CASE memory_state WHEN '' THEN '' ELSE memory END,
         memory_upto = CASE memory_state WHEN '' THEN 0 ELSE memory_upto END,
         memory_state = CASE memory_state WHEN '' THEN '' ELSE 'stale' END
       WHERE id = (SELECT story_id FROM parts WHERE id = ?) AND memory_upto >= ?`,
    )
    .run(partId, partId);

/** Notes from the app. Whether the reader has edited them stays as it is. */
export const saveNotes = (storyId: number, text: string, upto: number) =>
  void db().prepare("UPDATE stories SET memory = ?, memory_upto = ? WHERE id = ?").run(text, upto, storyId);

/** Notes from the reader. Empty ones start over. */
export const editNotes = (storyId: number, text: string) =>
  void (text
    ? db().prepare("UPDATE stories SET memory = ?, memory_state = 'edited' WHERE id = ?").run(text, storyId)
    : db().prepare("UPDATE stories SET memory = '', memory_upto = 0, memory_state = '' WHERE id = ?").run(storyId));

/** Chats with these words in their title, characters or text, newest first, one result each. */
export function searchChats(words: string): Found[] {
  const like = `%${words.replace(/[\\%_]/g, "\\$&")}%`;
  const found = db()
    .prepare(
      `SELECT s.id, s.title, p.id AS partId, coalesce(p.text, '') AS text, coalesce(p.instruction, '') AS instruction
       FROM stories s
       LEFT JOIN parts p ON p.id = (
         SELECT id FROM parts WHERE story_id = s.id AND (text LIKE ?1 ESCAPE '\\' OR instruction LIKE ?1 ESCAPE '\\')
         ORDER BY id LIMIT 1)
       WHERE p.id IS NOT NULL OR s.title LIKE ?1 ESCAPE '\\' OR EXISTS (
         SELECT 1 FROM story_characters sc JOIN characters c ON c.id = sc.character_id
         WHERE sc.story_id = s.id AND c.name LIKE ?1 ESCAPE '\\')
       ORDER BY s.updated_at DESC, s.id DESC LIMIT 50`,
    )
    .all(like) as { id: number; title: string; partId: number | null; text: string; instruction: string }[];
  return found.map(({ id, title, partId, text, instruction }) => {
    const source = [text, instruction].find((t) => t.toLowerCase().includes(words.toLowerCase())) ?? "";
    const at = source.toLowerCase().indexOf(words.toLowerCase());
    const start = Math.max(0, at - 40);
    const end = at + words.length + 60;
    const snippet = source && `${start > 0 ? "..." : ""}${source.slice(start, end).replace(/\s+/g, " ").trim()}${end < source.length ? "..." : ""}`;
    return { id, title, partId, snippet };
  });
}

export function updatePart(id: number, text: string) {
  outdateNotes(id);
  const changed = db().prepare("UPDATE parts SET text_before = coalesce(text_before, text), text = ? WHERE id = ?").run(text, id);
  if (!changed.changes) throw new Error("This part no longer exists.");
}

export const getPart = (id: number) =>
  db().prepare("SELECT id, story_id AS storyId, instruction, text FROM parts WHERE id = ?").get(id) as
    | { id: number; storyId: number; instruction: string; text: string }
    | undefined;

/** The newest edit made before this part in its story. It is handed out once. */
export function takeEdit(partId: number): { before: string; after: string } | null {
  const edit = db()
    .prepare(
      `SELECT id, text_before AS before, text AS after FROM parts
       WHERE text_before IS NOT NULL AND id < ? AND story_id = (SELECT story_id FROM parts WHERE id = ?)
       ORDER BY id DESC LIMIT 1`,
    )
    .get(partId, partId) as { id: number; before: string; after: string } | undefined;
  if (!edit) return null;
  db().prepare("UPDATE parts SET text_before = NULL WHERE id = ?").run(edit.id);
  return { before: edit.before, after: edit.after };
}

/** Adds what a question about a part cost, to the part and its story. */
export function addCost(partId: number, spent: { cost: number; costExact: number }) {
  if (spent.cost === 0) return;
  transaction(() => {
    db()
      .prepare("UPDATE parts SET cost = cost + ?, cost_exact = min(cost_exact, ?) WHERE id = ?")
      .run(spent.cost, spent.costExact, partId);
    db()
      .prepare("UPDATE stories SET spent = spent + ? WHERE id = (SELECT story_id FROM parts WHERE id = ?)")
      .run(spent.cost, partId);
  });
}

/** Places photos in a part. */
export function addPictures(partId: number, pictures: Picture[]) {
  const place = db().prepare("INSERT OR REPLACE INTO pictures (part_id, photo_id, paragraph) VALUES (?, ?, ?)");
  transaction(() => pictures.forEach(({ photoId, paragraph }) => place.run(partId, photoId, paragraph)));
}

export const removePicture = (partId: number, photoId: number) =>
  void db().prepare("DELETE FROM pictures WHERE part_id = ? AND photo_id = ?").run(partId, photoId);

export const swapPicture = (partId: number, oldPhoto: number, newPhoto: number) =>
  void db()
    .prepare("UPDATE OR REPLACE pictures SET photo_id = ? WHERE part_id = ? AND photo_id = ?")
    .run(newPhoto, partId, oldPhoto);

export function deletePart(id: number) {
  outdateNotes(id);
  db().prepare("DELETE FROM parts WHERE id = ?").run(id);
}

export function getTaste(): Taste {
  const saved = db().prepare("SELECT value FROM taste WHERE id = 1").get();
  return { ...NO_TASTE, ...(saved && JSON.parse(String(saved.value))) };
}

export const saveTaste = (taste: Taste) =>
  void db().prepare("INSERT OR REPLACE INTO taste (id, value) VALUES (1, ?)").run(JSON.stringify(taste));

export function getSettings(): AiSettings {
  const row = db().prepare("SELECT value FROM settings WHERE id = 1").get();
  const saved = row ? JSON.parse(String(row.value)) : {};
  // The first version saved one online model for writing.
  if (saved.baseUrl) return { ...DEFAULT_MODELS, writing: { ...DEFAULT_MODELS.writing, ...saved, ...ONLINE_EXTRAS } };
  return { ...DEFAULT_MODELS, ...saved };
}

export const saveSettings = (settings: AiSettings) =>
  void db().prepare("INSERT OR REPLACE INTO settings (id, value) VALUES (1, ?)").run(JSON.stringify(settings));

/** Saves a new appearance and keeps the one it replaces, so it can be undone. */
export function replaceAppearance(id: number, current: string, next: string) {
  const changed = db()
    .prepare("UPDATE characters SET appearance = ?, appearance_before = ? WHERE id = ?")
    .run(next, current, id);
  if (!changed.changes) throw new Error("This character no longer exists.");
}

export const appearanceBefore = (id: number) =>
  (db().prepare("SELECT appearance_before AS text FROM characters WHERE id = ?").get(id)?.text ?? null) as string | null;

/** The code and each linked phone's cookie are kept only as hashes. */
export type PhoneAccess = { on: boolean; code: string; salt: string; tokens: string[] };

export function readPhoneAccess(): PhoneAccess {
  const row = db().prepare("SELECT value FROM phone_access").get();
  return row ? JSON.parse(String(row.value)) : { on: false, code: "", salt: "", tokens: [] };
}

export const savePhoneAccess = (access: PhoneAccess) =>
  void db().prepare("INSERT OR REPLACE INTO phone_access (id, value) VALUES (1, ?)").run(JSON.stringify(access));

export function getBackupPlan(): BackupPlan {
  const row = db().prepare("SELECT value FROM backup_plan").get();
  return { folder: "", error: "", ...(row && JSON.parse(String(row.value))) };
}

export const saveBackupPlan = (plan: BackupPlan) =>
  void db().prepare("INSERT OR REPLACE INTO backup_plan (id, value) VALUES (1, ?)").run(JSON.stringify(plan));

/** Writes a copy of everything but photos to a new file. API keys stay behind, since backups may go to a cloud folder. */
export function copyDatabase(file: string) {
  db().prepare("VACUUM INTO ?").run(file);
  const copy = new DatabaseSync(file);
  try {
    // Overwrites deleted text instead of leaving it readable in the file.
    copy.exec("PRAGMA secure_delete = ON; DELETE FROM phone_access;");
    const row = copy.prepare("SELECT value FROM settings").get();
    if (row) {
      const settings = JSON.parse(String(row.value), (name, value) => (name === "apiKey" ? "" : value));
      copy.prepare("UPDATE settings SET value = ?").run(JSON.stringify(settings));
    }
  } finally {
    copy.close();
  }
}

/** Swaps in another database file. Settings, linked phones and the backup folder belong to this computer, so they stay. */
export function replaceDatabase(file: string) {
  const mine = ["settings", "phone_access", "backup_plan"].map((table) => [table, db().prepare(`SELECT value FROM ${table}`).get()?.value] as const);
  const next = new DatabaseSync(file);
  try {
    next.exec(SCHEMA);
    for (const [table, value] of mine) {
      if (value !== undefined) next.prepare(`INSERT OR REPLACE INTO ${table} (id, value) VALUES (1, ?)`).run(value);
    }
  } finally {
    next.close();
  }
  closeDb();
  renameSync(file, path.join(dataDir(), "stories.db"));
}
