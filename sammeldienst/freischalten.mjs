/* Richtet den Sammeldienst bei Cloudflare ein:  node freischalten.mjs
   Die Anmeldung läuft im Browser. Es wird kein Schlüssel angelegt oder angezeigt. Mehrfach ausführen schadet nicht. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const hier = path.dirname(fileURLToPath(import.meta.url)), WR = "wrangler@4";
const ende = m => { console.error(`\n✗ ${m}\n`); process.exit(1); };
const npx = (args, { still = false, env = {} } = {}) => spawnSync("npx", ["--yes", WR, ...args], { cwd: hier, shell: process.platform === "win32", encoding: "utf-8", stdio: still ? ["ignore", "pipe", "pipe"] : "inherit", env: { ...process.env, WRANGLER_SEND_METRICS: "false", ...env } });
const schritt = (n, t) => console.log(`\n── Schritt ${n} von 3: ${t}`);

if (+process.versions.node.split(".")[0] < 22) ende(`Bitte Node.js 22 oder neuer installieren (hier läuft ${process.versions.node}): https://nodejs.org`);
schritt(1, "bei Cloudflare anmelden");
if (npx(["whoami", "--json"], { still: true }).status !== 0) { console.log("Gleich öffnet sich dein Browser. Dort anmelden und „Allow“ bzw. „Zulassen“ wählen."); if (npx(["login"]).status !== 0) ende("Die Anmeldung hat nicht geklappt. Bitte noch einmal starten."); }
console.log("✓ angemeldet");

schritt(2, "Dienst und Datenbank anlegen"); console.log("Fragt Cloudflare nach einem Namen für deine workers.dev-Adresse, wähle etwas ohne deinen Namen.");
const aus = path.join(os.tmpdir(), `focosm-deploy-${process.pid}.ndjson`); if (npx(["deploy"], { env: { WRANGLER_OUTPUT_FILE_PATH: aus } }).status !== 0) ende("Das Veröffentlichen hat nicht geklappt. Bitte noch einmal starten.");
let url; try { url = fs.readFileSync(aus, "utf-8").match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0]; fs.rmSync(aus, { force: true }); } catch { /* unten gemeldet */ }
if (!url) ende("Veröffentlicht, aber die Adresse wurde nicht erkannt. Schick mir bitte die Zeile oben, die auf workers.dev endet.");

schritt(3, "prüfen, ob der Dienst antwortet"); let ok = false;
for (let i = 0; i < 24 && !ok; i++) { try { const r = await fetch(`${url}/v1/export`, { signal: AbortSignal.timeout(8000) }); ok = r.ok && Array.isArray(await r.json()); } catch { /* neue Adressen brauchen etwas */ } if (!ok) await new Promise(r => setTimeout(r, +process.env.PAUSE || 5000)); }
console.log(`${ok ? "✓ Der Dienst läuft." : "⚠ Der Dienst antwortet noch nicht. Neue Adressen brauchen manchmal ein paar Minuten."}\n\n   Diese Adresse bitte an Claude schicken:\n\n   ${url}\n`);
