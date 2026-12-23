/** Another personality for the same character, picked per chat. */
export type Alternate = { id: number; name: string; notes: string };
export type Character = {
  id: number;
  name: string;
  description: string;
  personality: string;
  appearance: string;
  /** 1 for someone who is in every story without being picked. */
  everywhere: number;
  alternates: Alternate[];
};
/** looks and note come from the vision model and are empty until it has seen the photo. */
export type Photo = { id: number; characterId: number; file: string; name: string; looks: string; note: string };
/** A photo shown beside a paragraph, counted from 0. */
export type Picture = { photoId: number; paragraph: number };
/** Something about the story's world. keys are the words that bring it up, separated by commas. */
export type Fact = { id: number; name: string; keys: string; body: string };
export type MasterPrompt = { id: number; title: string; body: string };
/** How stories should be written, learned from ones the reader likes. passages are short stretches of those. */
export type Style = { id: number; name: string; guide: string; passages: string[]; /** 1 to also show the writer a few passages. */ examples: number };
/** styleId is the style being added to, or the one just made. */
export type StyleState = { running: boolean; text: string; error: string; styleId: number | null; cost: number };
/** A story opening kept in the vault, with the characters it is for. */
export type StoryPrompt = { id: number; title: string; body: string; characterIds: number[] };
/** What the writer is told about the reader in every chat. learned is filled in by the app, oldest first. */
export type Taste = { rules: string; /** How characters are described from photos. */ looks?: string; learned: string[]; learning: boolean };
export type LabelState = { running: boolean; text: string; error: string; left: number };
/** costExact is 1 when the provider reported the cost itself, 0 when it is worked out from the prices in Settings. */
export type Part = { id: number; instruction: string; text: string; cost: number; costExact: number; pictures: Picture[] };
export type StorySummary = { id: number; title: string; promptTitle: string | null; characterNames: string | null; partCount: number };
export type Story = {
  id: number;
  title: string;
  promptId: number | null;
  styleId: number | null;
  draftInstruction: string;
  replyWords: number;
  /** 1 to place matching photos in new parts. */
  showPictures: number;
  /** From 1, steady, to 5, surprising. */
  creativity: number;
  /** Dollars spent on this story, including parts deleted since. */
  spent: number;
  characterIds: number[];
  /** The alternate personality picked for a character, by character id. */
  personalities: Record<number, number>;
  /** Notes on the parts up to and including memoryUpto, sent when those no longer fit. */
  memory: string;
  memoryUpto: number;
  /** edited: changed by hand. stale: changed by hand, and a part they cover was changed or deleted afterwards. */
  memoryState: "" | "edited" | "stale";
  parts: Part[];
};
/** A chat found by searching, with the words around the match and the part it is in. */
export type Found = { id: number; title: string; partId: number | null; snippet: string };
/** folder is empty for the app's own data folder. error is why the latest backup failed. */
export type BackupPlan = { folder: string; error: string };
/** chats is null for a backup that can't be read. */
export type BackupState = BackupPlan & { home: string; backups: { name: string; at: number; chats: number | null }[] };

/** ollama: Ollama's own API. server: a local OpenAI-style server such as llama.cpp. online: a paid service. */
export type Service = "ollama" | "server" | "online";
export type Role = "writing" | "vision";
export type ModelSettings = {
  service: Service;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Ollama only: used when the main model isn't installed. */
  fallback: string;
  /** How many tokens the model can hold: everything sent plus the reply. */
  context: number;
  /** Online only. Sent as reasoning_effort; empty means leave it to the model. */
  reasoning: string;
  /** Online only. Dollars per million tokens. */
  priceIn: number;
  priceOut: number;
};
export type AiSettings = Record<Role, ModelSettings>;
/** What the browser may see: never the key itself. */
export type PublicModel = Omit<ModelSettings, "apiKey"> & { hasKey: boolean };
export type ModelStatus = {
  /** The model that would answer now, or null when none can. */
  active: string | null;
  running: boolean;
  problem: string;
  installed: string[];
  /** Models that Ollama could download. */
  missing: string[];
};
export type SetupState = {
  running: boolean;
  text: string;
  /** Progress from 0 to 1, when known. */
  share?: number;
  error: string;
  needs: { name: string; gb: number | null }[];
};
export type PhoneState = { on: boolean; running: boolean; hasCode: boolean; phones: number; address: string | null };
export type ImportState = {
  running: boolean;
  text: string;
  /** The character being filled. Null until a new one has its first photo. */
  characterId: number | null;
  name: string;
  note: string;
  error: string;
};

export type UpdateState = {
  current: string;
  step: "idle" | "checking" | "downloading" | "installing";
  available: boolean;
  latest: string;
  notes: string;
  /** The release on GitHub. */
  page: string;
  size: number;
  /** From 0 to 1, while downloading. */
  progress: number;
  /** When GitHub was last asked, or 0. */
  checked: number;
  error: string;
  /** Whether it checks on its own. */
  auto: boolean;
  /** False for a copy that Setup didn't install, or a release without an installer. */
  canInstall: boolean;
};
