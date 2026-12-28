/**
 * bericht.js – prüft am Ende eines Laufs, ob wirklich frische Daten da sind.
 * Vorher blieb ein Lauf grün, obwohl einzelne Schritte wochenlang nichts mehr lieferten (LIDL-PDF seit 5.11.2026).
 */
const fs = require("node:fs");
const ANGEBOTE = { aldi: "ALDI Nord", aldi_s: "ALDI Süd", kaufland: "Kaufland", lidl: "LIDL", norma: "Norma", penny: "PENNY", denns: "denns BioMarkt", rossmann: "Rossmann" };
const KATALOG = { aldi: "ALDI Nord", aldi_s: "ALDI Süd", globus: "Globus", lidl: "LIDL", rossmann: "Rossmann", dm: "dm" };

/** daten: {angebote, katalog, edeka}, schritte: {Name: outcome} → {zeilen, fehler} */
function pruefen({ angebote = [], katalog = [], edeka = [] }, schritte = {}, jetzt = Date.now()) {
  const fehler = Object.entries(schritte).filter(([, o]) => o && o !== "success" && o !== "skipped").map(([n]) => `Schritt „${n}“ ist gescheitert`), zeilen = [];
  const schau = (art, name, liste, stunden) => {
    const neu = liste.filter(o => jetzt - Date.parse(o.scrapedAt) < stunden * 36e5).length, ok = neu > 0;
    zeilen.push([ok ? "✅" : "❌", art, name, liste.length, neu]); if (!ok) fehler.push(`${name} (${art}): ${liste.length ? "nichts Frisches gelesen" : "keine Daten"}`);
  };
  for (const [id, n] of Object.entries(ANGEBOTE)) schau("Angebote", n, angebote.filter(o => o.storeId === id), 12);
  schau("Angebote", "EDEKA Hessenring", edeka, 12);
  for (const [id, n] of Object.entries(KATALOG)) schau("Katalog", n, katalog.filter(o => o.storeId === id), 48); // der Katalog wird reihum gelesen
  return { zeilen, fehler };
}
module.exports = { pruefen };
if (require.main === module) {
  const lies = f => { try { const d = JSON.parse(fs.readFileSync(f, "utf-8")); return Array.isArray(d) ? d : []; } catch { return []; } };
  const { zeilen, fehler } = pruefen({ angebote: lies("prospekt-angebote.json"), katalog: lies("markt-produkte.json"), edeka: lies("edeka-prospekt-angebote.json") }, JSON.parse(process.env.SCHRITTE || "{}"));
  const md = `## ${fehler.length ? "❌ Nicht alles in Ordnung" : "✅ Alle Märkte aktuell"}\n\n${fehler.map(f => `- ${f}\n`).join("")}\n| | Art | Markt | Einträge | davon frisch |\n|---|---|---|--:|--:|\n${zeilen.map(z => `| ${z.join(" | ")} |`).join("\n")}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  console.log(md); for (const f of fehler) console.log(`::error::${f}`);
  if (fehler.length) process.exit(1);
}
