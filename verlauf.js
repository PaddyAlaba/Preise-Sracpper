/**
 * verlauf.js – Preisverlauf je Produkt für die App (preisverlauf.json).
 * Aufbau: { "<Adresse ohne Parameter>": [["2026-12-27", 1.39], …] }. Ein neuer Punkt entsteht nur,
 * wenn sich der Preis ändert; bis dahin gilt der letzte weiter. So bleibt die Datei klein.
 */
const fs = require("node:fs");
const { sicherSchreiben } = require("./schreiben.js");
const { parseOfferPrice } = require("./preis.js");
const MAX_PUNKTE = 100;
const adresse = u => String(u).split(/[?#]/)[0];

function verlaufErgaenzen(alt, katalog) {
  const neu = {};
  for (const r of katalog) {
    const p = parseOfferPrice(r.price, r.title), tag = String(r.scrapedAt || "").slice(0, 10), k = adresse(r.url);
    const reihe = [...(alt?.[k] || [])]; // Produkte, die nicht mehr im Katalog stehen, fallen heraus
    if (p && /^\d{4}-\d\d-\d\d$/.test(tag)) {
      const l = reihe[reihe.length - 1];
      if (!l || (tag > l[0] && l[1] !== p)) reihe.push([tag, p]);
      else if (tag === l[0] && l[1] !== p) { reihe[reihe.length - 1] = [tag, p]; if (reihe.length > 1 && reihe[reihe.length - 2][1] === p) reihe.pop(); }
    }
    if (reihe.length) neu[k] = reihe.slice(-MAX_PUNKTE);
  }
  return neu;
}
function verlaufSpeichern(katalog, datei = "preisverlauf.json") {
  let alt = {};
  if (fs.existsSync(datei)) try { alt = JSON.parse(fs.readFileSync(datei, "utf-8")); if (!alt || typeof alt !== "object" || Array.isArray(alt)) throw new Error("unerwarteter Inhalt"); } catch (e) {
    console.log(`::warning::${datei} ist beschädigt (${e.message}) und bleibt unverändert. Bitte aus der Git-Historie wiederherstellen.`); return null; // nie mit leerer Historie überschreiben
  }
  const neu = verlaufErgaenzen(alt, katalog);
  sicherSchreiben(datei, `{\n${Object.entries(neu).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`);
  return neu;
}
module.exports = { verlaufErgaenzen, verlaufSpeichern };
