import { createCipheriv, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { encrypt } from "megajs";

const b64 = (bytes: Buffer) => bytes.toString("base64url");

function aes(mode: "ecb" | "cbc", key: Buffer, data: Buffer) {
  const cipher = createCipheriv(`aes-128-${mode}`, key, mode === "ecb" ? null : Buffer.alloc(16)).setAutoPadding(false);
  return Buffer.concat([cipher.update(data), cipher.final()]);
}

function sealedName(name: string, key: Buffer) {
  const plain = Buffer.from(`MEGA${JSON.stringify({ n: name })}`);
  // Files have a 32-byte key whose halves are combined to seal the name.
  const half = key.length === 32 ? Buffer.from(key.subarray(0, 16).map((byte, i) => byte ^ key[16 + i])) : key;
  return b64(aes("cbc", half, Buffer.concat([plain, Buffer.alloc(16 - (plain.length % 16))])));
}

async function sealedFile(bytes: Buffer) {
  const stream = encrypt(undefined as never) as ReturnType<typeof encrypt> & { key: Buffer };
  const chunks: Buffer[] = [];
  stream.end(bytes);
  for await (const chunk of stream) chunks.push(chunk);
  return { data: Buffer.concat(chunks), key: Buffer.from(stream.key) };
}

/** A stand-in for MEGA holding one shared folder, encrypted the way MEGA does it. Paths may have one subfolder. */
export async function fakeMega(name: string, files: Record<string, Buffer>, port = 0) {
  const master = randomBytes(16);
  const nodes: object[] = [{ h: "ROOT", p: "", t: 1, a: sealedName(name, master), k: `ROOT:${b64(aes("ecb", master, master))}` }];
  const stored = new Map<string, Buffer>();
  const folders = new Map<string, string>();
  for (const [i, [file, bytes]] of Object.entries(files).entries()) {
    const [folder, leaf] = file.includes("/") ? file.split("/") : ["", file];
    if (folder && !folders.has(folder)) {
      const key = randomBytes(16);
      folders.set(folder, `DIR${folders.size}`);
      nodes.push({ h: folders.get(folder), p: "ROOT", t: 1, a: sealedName(folder, key), k: `ROOT:${b64(aes("ecb", master, key))}` });
    }
    const { data, key } = await sealedFile(bytes);
    stored.set(`FILE${i}`, data);
    nodes.push({ h: `FILE${i}`, p: folders.get(folder) ?? "ROOT", t: 0, s: data.length, a: sealedName(leaf, key), k: `ROOT:${b64(aes("ecb", master, key))}` });
  }
  const server = createServer(async (request, response) => {
    const [, kind, handle, range] = request.url!.split("/");
    if (kind === "dl") {
      const [from, to] = range.split("-").map(Number);
      return response.end(stored.get(handle)!.subarray(from, to + 1));
    }
    let body = "";
    for await (const chunk of request) body += chunk;
    const [ask] = JSON.parse(body);
    const known = new URL(request.url!, "http://x").searchParams.get("n") === "SHARED01";
    const own = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const answer = !known ? -9 : ask.a === "f" ? { f: nodes } : { g: `${own}/dl/${ask.n}`, s: stored.get(ask.n)!.length };
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify([answer]));
  });
  await new Promise<void>((resolve) => void server.listen(port, "127.0.0.1", resolve));
  return { server, gateway: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, link: `https://mega.nz/folder/SHARED01#${b64(master)}` };
}
