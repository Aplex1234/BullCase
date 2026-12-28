// Used by the "Start BullCase" files: installs what's missing, starts the app and opens the browser.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { askForContact, hasSavedContact } from "./setup.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const stamp = join(root, "node_modules", ".bullcase-installed");
const noBrowser = process.argv.includes("--no-open");

function openBrowser(url) {
  if (noBrowser) return;
  const [command, args] = process.platform === "win32"
    ? ["cmd", ["/c", "start", "", url]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

async function alreadyRunning(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    return (await response.text()).includes("<title>BullCase");
  } catch {
    return false;
  }
}

// Windows can't open files whose full path passes 260 characters, and the local database needs about 150 of them.
if (process.platform === "win32" && root.length > 105) {
  console.error("This folder is nested too deep for Windows. Move it somewhere shorter, like Downloads or Desktop, and start it again.");
  process.exit(1);
}

if (await alreadyRunning("http://localhost:3000/")) {
  console.log("BullCase is already running at http://localhost:3000");
  openBrowser("http://localhost:3000/");
  process.exit(0);
}

// Asked before the first install, so nobody has to come back to answer it.
if (process.stdin.isTTY && !hasSavedContact() && !existsSync(stamp)) {
  console.log("Optional: the Risks page needs a contact email, because the SEC asks apps for one.");
  console.log("It is saved on this computer and sent only to sec.gov.\n");
  let answer = await askForContact("Your email, or press Enter to skip: ");
  if (answer === "invalid") answer = await askForContact("That doesn't look like an email address. Try again, or press Enter to skip: ");
  console.log(answer === "saved" ? "Saved.\n" : "Skipped. You can add it later; the Risks page says how.\n");
}

// Reinstall only when the dependency list changed, such as after downloading a newer version.
const wanted = createHash("sha256").update(readFileSync(join(root, "package-lock.json"))).digest("hex");
if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== wanted) {
  console.log("Setting up. This happens once and takes a few minutes.\n");
  const install = spawnSync("npm ci --no-audit --no-fund --loglevel=error", { cwd: root, stdio: "inherit", shell: true });
  if (install.status !== 0) {
    console.error("\nSetup didn't finish. Check your internet connection and start BullCase again.");
    process.exit(1);
  }
  writeFileSync(stamp, wanted);
}

console.log("Starting BullCase. Keep this window open while you use it, and close it to stop.\n");
const app = spawn("npm run dev", { cwd: root, shell: true, stdio: ["inherit", "pipe", "inherit"] });
let opened = false;
let output = "";
app.stdout.on("data", (chunk) => {
  if (opened) return;
  output += chunk.toString().replace(/\u001b\[[0-9;]*m/g, "");
  const url = output.match(/http:\/\/localhost:\d+/)?.[0];
  if (!url) return;
  opened = true;
  console.log(`BullCase is running at ${url}`);
  openBrowser(url);
});
app.on("exit", (code) => process.exit(code ?? 0));
