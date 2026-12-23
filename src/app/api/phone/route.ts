import QRCode from "qrcode";
import { fromThisApp, isLocalHost } from "@/lib/guard";
import { PHONE_HEADER, phoneState, resumePhone, setPhoneCode, switchPhone } from "@/lib/phone";

// The code and the switch are only managed on the computer, never through a linked phone.
const allowed = (request: Request, check: typeof isLocalHost) => check(request) && !request.headers.has(PHONE_HEADER);

const portOf = (request: Request) => Number(request.headers.get("host")!.split(":")[1]);

async function describe(error = "") {
  const state = await phoneState();
  const qr = state.address ? await QRCode.toString(state.address, { type: "svg", margin: 2 }) : null;
  return Response.json({ ...state, qr, error }, { headers: { "Cache-Control": "no-store" } });
}

const attempt = (work: Promise<void>) => work.then(() => describe(), (error: Error) => describe(error.message));

/** The desktop app also calls this on starting, which switches access back on if it was on before. */
export async function GET(request: Request) {
  if (!allowed(request, isLocalHost)) return new Response("Forbidden", { status: 403 });
  return attempt(resumePhone(portOf(request)));
}

export async function POST(request: Request) {
  if (!allowed(request, fromThisApp)) return new Response("Forbidden", { status: 403 });
  const { code, on } = await request.json();
  return attempt(typeof code === "string" ? setPhoneCode(code, portOf(request)) : switchPhone(on === true, portOf(request)));
}
