// Saves the SEC contact email to sites-app/.env, which git ignores.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const envPath = fileURLToPath(new URL("../sites-app/.env", import.meta.url));

export function withSecContact(env, email) {
  const line = `SEC_USER_AGENT="BullCase/0.2 ${email}"`;
  const kept = env.split(/\r?\n/).filter((entry) => entry.trim() && !entry.startsWith("SEC_USER_AGENT="));
  return `${[...kept, line].join("\n")}\n`;
}

export function isEmail(value) {
  return /^[^\s@"'\\]+@[^\s@"'\\]+\.[^\s@"'\\]+$/.test(value);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  console.log("The SEC asks apps for a contact email before it will send filing documents.");
  console.log("Yours is saved in sites-app/.env on this computer and sent only to sec.gov.\n");
  const email = (await prompt.question("Contact email: ")).trim();
  prompt.close();
  if (!isEmail(email)) {
    console.error("That doesn't look like an email address. Nothing was saved.");
    process.exitCode = 1;
  } else {
    writeFileSync(envPath, withSecContact(existsSync(envPath) ? readFileSync(envPath, "utf8") : "", email));
    console.log("\nSaved. Restart BullCase (npm run dev) to load risk factors from SEC filings.");
  }
}
