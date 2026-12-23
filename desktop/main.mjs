import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { app, BrowserWindow, dialog, Menu, powerSaveBlocker, shell, utilityProcess } from "electron";

app.setPath("userData", process.env.STORY_USER_DATA || path.join(app.getPath("appData"), "Story Writer"));
// Outside the program's folder, so updating or uninstalling the app leaves the stories alone.
const dataDir = path.join(app.getPath("userData"), "data");

let window;
let server;
let origin;
let quitting = false;
// Setup puts its uninstaller beside the program. Without one, this copy can't be updated in place.
const installed = existsSync(path.join(path.dirname(process.execPath), "Uninstall Story Writer.exe"));

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

function fail(message) {
  if (quitting) return;
  quitting = true;
  dialog.showErrorBox("Story Writer couldn't start", message);
  app.quit();
}

async function startServer() {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  mkdirSync(dataDir, { recursive: true });
  let log = "";
  server = utilityProcess.fork(path.join(process.resourcesPath, "server", "server.js"), [], {
    env: { ...process.env, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1", STORY_DATA_DIR: dataDir, STORY_VERSION: app.getVersion(), STORY_INSTALLED: installed ? "1" : "" },
    stdio: "pipe",
  });
  const keep = (chunk) => (log = (log + chunk).slice(-1500));
  server.stdout.on("data", keep);
  server.stderr.on("data", keep);
  server.on("message", ({ install }) => install && update(install));
  server.on("exit", () => fail(`Its local server stopped. Your saved stories are safe.\n\n${log}`));
  for (let tries = 0; tries < 150 && !quitting; tries++) {
    const up = await fetch(`${origin}/api/write`).then((r) => r.ok, () => false);
    if (up) {
      // Lets phones back in if the owner had that switched on.
      void fetch(`${origin}/api/phone`).catch(() => {});
      setInterval(stayAwake, 20_000);
      // Soon after opening, then hourly for an app that stays open for days. The server skips it until a day has passed.
      setTimeout(backUp, 30_000);
      setInterval(backUp, 3_600_000);
      setTimeout(lookForUpdate, 8000);
      setInterval(lookForUpdate, 6 * 3_600_000);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Its local server didn't answer within 30 seconds.");
}

const tell = (address, action) =>
  fetch(`${origin}${address}`, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  }).catch(() => {});
const backUp = () => tell("/api/backup", "daily");
const lookForUpdate = () => tell("/api/update", "routine");

let awake = null;
/** Keeps the computer from falling asleep during a reply or download, such as one started from a phone. */
async function stayAwake() {
  const { busy, installing } = await fetch(`${origin}/api/write`).then((r) => r.json(), () => ({}));
  if (Boolean(busy || installing) === (awake !== null)) return;
  if (awake === null) awake = powerSaveBlocker.start("prevent-app-suspension");
  else {
    powerSaveBlocker.stop(awake);
    awake = null;
  }
}

async function confirmClose(event) {
  if (quitting) return;
  event.preventDefault();
  // The time limit lets the window close even when the server hangs.
  const { busy, installing } = await fetch(`${origin}/api/write`, { signal: AbortSignal.timeout(3000) })
    .then((r) => r.json())
    .catch(() => ({ busy: false }));
  if (busy || installing) {
    const { response } = await dialog.showMessageBox(window, {
      type: "question",
      message: busy ? "The story is still being worked on." : "The models are still downloading.",
      detail: busy
        ? "Closing now throws away any part that isn't finished."
        : "Closing now pauses the download. You can carry on next time.",
      buttons: ["Keep open", "Close anyway"],
      defaultId: 0,
      cancelId: 0,
    });
    if (response === 0) return;
  }
  await closeEverything();
}

async function closeEverything(last) {
  quitting = true;
  window?.hide();
  // Ends Ollama, which hands the graphics memory back to other programs.
  const ended = await fetch(`${origin}/api/models?closing`, { method: "DELETE", headers: { origin }, signal: AbortSignal.timeout(8000) })
    .then((r) => r.ok, () => false);
  // A server that hangs can't end the Ollama it started, so both are ended from here.
  if (!ended && server?.pid && process.platform === "win32") {
    await new Promise((resolve) => execFile("taskkill", ["/F", "/T", "/PID", String(server.pid)], { windowsHide: true }, resolve));
  }
  await last?.();
  app.quit();
  // In case something still holds the app open.
  setTimeout(() => app.exit(), 4000);
}

/** Closes everything, then runs the new version's installer, which replaces this copy and opens it again. */
const update = (installer) =>
  quitting ||
  closeEverything(
    () =>
      new Promise((resolve) => {
        const setup = spawn(installer, ["--updated", "/S", "--force-run"], { detached: true, stdio: "ignore" });
        setup.once("spawn", () => resolve(setup.unref()));
        setup.once("error", () => {
          dialog.showErrorBox("Story Writer couldn't update", "Windows didn't start the installer. Open Story Writer and try again.");
          resolve();
        });
      }),
  );

function openWindow() {
  window = new BrowserWindow({ width: 1200, height: 860, minWidth: 380, minHeight: 500, backgroundColor: "#1a1613" });
  window.on("close", confirmClose);
  const ours = (url) => new URL(url).origin === origin;
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (ours(url)) return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => ours(event.url) || event.preventDefault());
  window.webContents.on("context-menu", (_event, { isEditable, selectionText }) => {
    const items = [
      ...(isEditable ? [{ role: "cut" }] : []),
      ...(selectionText ? [{ role: "copy" }] : []),
      ...(isEditable ? [{ role: "paste" }, { type: "separator" }, { role: "selectAll" }] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup({ window });
  });
  window.loadURL(origin);
}

Menu.setApplicationMenu(
  Menu.buildFromTemplate([
    {
      label: "File",
      submenu: [
        { label: "Open data folder", click: () => shell.openPath(dataDir) },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ]),
);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("will-quit", () => {
    quitting = true;
    server?.kill();
  });
  app.whenReady().then(startServer).then(openWindow).catch((error) => fail(error.message));
}
