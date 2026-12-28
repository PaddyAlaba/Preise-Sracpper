/**
 * daten-pruefen.js – kopiert nur einwandfreie Ergebnisdateien ins öffentliche Daten-Repo.
 *   node daten-pruefen.js <Quellordner> <Zielordner>
 * Beschädigte oder auffällig geschrumpfte Dateien bleiben draußen; veröffentlicht bleibt dann der letzte gute Stand.
 * Anlass: Am 27.12.2026 gelangten Git-Konfliktmarken in die Daten, die App konnte sie nicht mehr lesen.
 */
const fs = require("node:fs"), path = require("node:path");
const produkt = x => x && typeof x === "object" && x.storeId && x.title && x.price;
const liste = min => d => Array.isArray(d) && d.length >= min && d.filter(produkt).length >= d.length * 0.9;
const DATEIEN = {
  "markt-produkte.json": liste(1), "prospekt-angebote.json": liste(1),
  "mueller-prospekt-angebote.json": Array.isArray, "lidl-prospekt-angebote.json": Array.isArray, "edeka-prospekt-angebote.json": liste(1), "open-preise.json": liste(100), "nutzer-preise.json": Array.isArray,
  "filialen.json": d => ["kaufland", "globus"].every(k => d?.[k]?.liste?.length) && Object.values(d).every(m => !m?.liste || m.liste.every(f => Number.isFinite(f?.[0]) && Number.isFinite(f[1]))),
  "preisverlauf.json": d => !!d && typeof d === "object" && !Array.isArray(d) && Object.values(d).every(Array.isArray),
};
const SCHRUMPF = new Set(["markt-produkte.json", "prospekt-angebote.json", "preisverlauf.json"]);
const lesen = f => { try { return JSON.parse(fs.readFileSync(f, "utf-8")); } catch { return undefined; } };
// Verlauf: Preispunkte zählen, nicht Produkte. Sonst fiele eine verlorene Historie nicht auf
const groesse = d => (Array.isArray(d) ? d.length : Object.values(d || {}).reduce((n, l) => n + (l?.length || 1), 0));

/** null = in Ordnung, sonst der Grund für die Ablehnung */
function mangel(name, neu, alt) {
  if (neu === undefined) return "kein gültiges JSON";
  if (!DATEIEN[name](neu)) return "unerwarteter Inhalt";
  if (SCHRUMPF.has(name) && alt !== undefined && DATEIEN[name](alt) && groesse(alt) >= 100 && groesse(neu) < groesse(alt) * 0.2) return `nur noch ${groesse(neu)} statt ${groesse(alt)} Einträge`;
  return null;
}
function uebernehmen(quelle, ziel, log = console.log) {
  const ok = [];
  for (const name of Object.keys(DATEIEN)) {
    const von = path.join(quelle, name), nach = path.join(ziel, name);
    if (!fs.existsSync(von)) continue;
    const grund = mangel(name, lesen(von), fs.existsSync(nach) ? lesen(nach) : undefined);
    if (grund) { log(`::warning::${name} nicht veröffentlicht: ${grund}`); continue; }
    fs.copyFileSync(von, nach); ok.push(name); log(`✅ ${name}`);
  }
  return ok;
}
module.exports = { mangel, uebernehmen };
if (require.main === module) uebernehmen(process.argv[2], process.argv[3]);
