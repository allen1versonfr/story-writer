import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import dgram from "node:dgram";
import http from "node:http";
import { networkInterfaces } from "node:os";
import { phonePage } from "./phone-page.ts";
import { readPhoneAccess, savePhoneAccess } from "./store.ts";
import type { PhoneState } from "./types.ts";

/** Fixed, so an address saved on the phone keeps working. */
export const PHONE_PORT = Number(process.env.STORY_PHONE_PORT) || 7333;
export const PHONE_HEADER = "x-story-phone";
const COOKIE = "story_phone";
const YEAR = 31_536_000;
const LOCK_MS = 15 * 60_000;
const TRIES_EACH = 5;
const TRIES_ALL = 30;

type Gate = { server: http.Server; tries: Map<string, number>; since: number };
// Next.js can load this module more than once, so the server lives on globalThis.
const shared = globalThis as typeof globalThis & { storyPhone?: Gate };

const hash = (text: string, salt: string) => scryptSync(text.normalize("NFKC"), salt, 32).toString("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** This computer's address on the home network: the one it would use to reach the internet. Sends nothing. */
function homeAddress(): Promise<string | null> {
  const listed = Object.values(networkInterfaces()).flatMap((all) => all ?? []);
  const fallback = listed.find((entry) => entry.family === "IPv4" && !entry.internal)?.address ?? null;
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    const finish = (address: string | null) => {
      socket.close();
      resolve(address);
    };
    socket.once("error", () => finish(fallback));
    socket.connect(53, "192.0.2.1", () => finish(socket.address().address));
  });
}

export async function phoneState(): Promise<PhoneState> {
  const { code, on, tokens } = readPhoneAccess();
  const running = Boolean(shared.storyPhone?.server.listening);
  const address = on && running ? await homeAddress() : null;
  return { on, running, hasCode: Boolean(code), phones: tokens.length, address: address && `http://${address}:${PHONE_PORT}` };
}

const readBody = (request: http.IncomingMessage) =>
  new Promise<string>((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2000) request.destroy(new Error("Too long"));
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });

const linked = (request: http.IncomingMessage) => {
  const token = request.headers.cookie?.match(/(?:^|;\s*)story_phone=([\w-]+)/)?.[1];
  return Boolean(token) && readPhoneAccess().tokens.some((saved) => same(saved, hash(token!, "token")));
};

/** Checks a code typed on a phone. Returns a cookie value, or why not. */
function link(gate: Gate, from: string, typed: string): { token: string } | { error: string } {
  if (Date.now() - gate.since > LOCK_MS) {
    gate.tries.clear();
    gate.since = Date.now();
  }
  const mine = gate.tries.get(from) ?? 0;
  const all = [...gate.tries.values()].reduce((sum, n) => sum + n, 0);
  if (mine >= TRIES_EACH || all >= TRIES_ALL) return { error: "Too many wrong codes. Wait 15 minutes, then try again." };
  const access = readPhoneAccess();
  if (!access.code || !same(access.code, hash(typed.trim(), access.salt))) {
    gate.tries.set(from, mine + 1);
    return { error: "That code isn't right." };
  }
  gate.tries.delete(from);
  const token = randomBytes(32).toString("base64url");
  savePhoneAccess({ ...access, tokens: [...access.tokens, hash(token, "token")].slice(-20) });
  return { token };
}

async function answer(gate: Gate, target: number, request: http.IncomingMessage, response: http.ServerResponse) {
  const own = `http://${request.headers.host}`;
  const page = (status: number, error: string, headers = {}) => {
    response.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers });
    response.end(phonePage(error));
  };
  const reading = request.method === "GET" || request.method === "HEAD";
  // Another website open on the phone must not be able to act as the owner.
  if (!reading && request.headers.origin !== own) return page(403, "That request came from somewhere else.");
  if (request.url === "/link" && request.method === "POST") {
    const code = new URLSearchParams(await readBody(request)).get("code") ?? "";
    const result = link(gate, request.socket.remoteAddress ?? "", code);
    if ("error" in result) return page(401, result.error);
    const cookie = `${COOKIE}=${result.token}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax`;
    return void response.writeHead(303, { Location: "/", "Set-Cookie": cookie }).end();
  }
  if (!linked(request)) return page(401, "");

  const local = `127.0.0.1:${target}`;
  const headers: http.OutgoingHttpHeaders = { ...request.headers, host: local, [PHONE_HEADER]: "1" };
  if (headers.origin) headers.origin = `http://${local}`;
  for (const name of Object.keys(headers)) if (name.startsWith("x-forwarded") || name === "forwarded") delete headers[name];
  const onward = http.request({ agent: false, host: "127.0.0.1", port: target, path: request.url, method: request.method, headers }, (reply) => {
    const sent = { ...reply.headers };
    if (sent.location) sent.location = sent.location.replace(`http://${local}`, "");
    response.writeHead(reply.statusCode ?? 502, sent);
    reply.pipe(response);
  });
  onward.on("error", () => (response.headersSent ? response.destroy() : page(502, "Story Writer isn't answering.")));
  response.on("close", () => onward.destroy());
  request.pipe(onward);
}

/** Opens the door to phones if it's switched on. The target is the port this app itself runs on. */
export async function resumePhone(target: number) {
  if (!readPhoneAccess().on || shared.storyPhone?.server.listening) return;
  const gate: Gate = { server: http.createServer(), tries: new Map(), since: Date.now() };
  // Phones reuse connections. Node's own five seconds can close one just as the next tap uses it.
  gate.server.keepAliveTimeout = 75_000;
  gate.server.headersTimeout = 80_000;
  gate.server.on("request", (request, response) => {
    answer(gate, target, request, response).catch(() => response.destroy());
  });
  shared.storyPhone = gate;
  await new Promise<void>((resolve, reject) => {
    gate.server.once("error", reject);
    gate.server.listen(PHONE_PORT, "0.0.0.0", resolve);
  }).catch(() => {
    throw new Error(`Another program is using port ${PHONE_PORT}. Close it, or restart your computer, then try again.`);
  });
}

function close() {
  shared.storyPhone?.server.close();
  shared.storyPhone?.server.closeAllConnections();
  shared.storyPhone = undefined;
}

/** Sets the code and switches access on. A new code signs out every phone. */
export async function setPhoneCode(code: string, target: number) {
  const chosen = code.trim();
  if (chosen.length < 6) throw new Error("Use at least 6 characters.");
  if (chosen.length > 100) throw new Error("Use at most 100 characters.");
  if (/^(.)\1*$/.test(chosen) || "01234567890".includes(chosen) || "09876543210".includes(chosen)) {
    throw new Error("That code is too easy to guess.");
  }
  const salt = randomBytes(16).toString("hex");
  savePhoneAccess({ on: true, code: hash(chosen, salt), salt, tokens: [] });
  await resumePhone(target);
}

export async function switchPhone(on: boolean, target: number) {
  savePhoneAccess({ ...readPhoneAccess(), on });
  if (on) await resumePhone(target);
  else close();
}
