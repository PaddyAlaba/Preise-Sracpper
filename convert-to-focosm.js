/**
 * convert-to-focosm.js
 * ─────────────────────────────────────────────────────────────────────
 * Wandelt markt-produkte.json (Ergebnis von scrape-markets.js, alle
 * Märkte) in das Format um, das du in FoCoSm's App.jsx unter RAW_OFFERS
 * ergänzen kannst.
 *
 * AUSFÜHRUNG:
 *   node convert-to-focosm.js
 *
 * Ergebnis: focosm-snippet.txt – den Inhalt kannst du in App.jsx in das
 * RAW_OFFERS-Array einfügen (siehe Anleitung in README.md).
 * ─────────────────────────────────────────────────────────────────────
 */

const fs = require("fs");

const raw = JSON.parse(fs.readFileSync("markt-produkte.json", "utf-8"));

function parsePrice(priceStr) {
  if (!priceStr) return null;
  const m = priceStr.replace(",", ".").match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}

function guessEmoji(title) {
  const t = (title || "").toLowerCase();
  // Reihenfolge: spezifische vor allgemeinen Treffern
  if (/gouda|käse|kaese|camembert|mozzarella|feta|emmentaler/.test(t)) return "🧀";
  if (/milch|sahne|joghurt|quark|kefir/.test(t)) return "🥛";
  if (/hähnchen|haehnchen|hühner|huhn|pute|geflügel/.test(t)) return "🍗";
  if (/fleisch|wurst|schinken|salami|hack|steak|rind|schwein/.test(t)) return "🥩";
  if (/fisch|lachs|thunfisch|forelle|hering/.test(t)) return "🐟";
  if (/brot|brötchen|broetchen|toast|baguette/.test(t)) return "🍞";
  if (/banane/.test(t)) return "🍌";
  if (/apfel|äpfel|aepfel/.test(t)) return "🍎";
  if (/tomate/.test(t)) return "🍅";
  if (/kartoffel|erdapfel/.test(t)) return "🥔";
  if (/ei\b|eier/.test(t)) return "🥚";
  if (/butter|margarine/.test(t)) return "🧈";
  if (/nudel|pasta|spaghetti/.test(t)) return "🍝";
  if (/reis/.test(t)) return "🍚";
  if (/schokolade|schoko|praline/.test(t)) return "🍫";
  if (/kaffee/.test(t)) return "☕";
  if (/bier/.test(t)) return "🍺";
  if (/wein/.test(t)) return "🍷";
  if (/wasser|saft|limo|cola/.test(t)) return "🧃";
  if (/obst|frucht/.test(t)) return "🍓";
  if (/gemüse|gemuese|salat|möhre|moehre|karotte/.test(t)) return "🥕";
  return "🛒";
}

const lines = [];
let skippedNoPrice = 0, skippedError = 0;

for (const p of raw) {
  if (p.error) {
    console.warn(`⚠️  Übersprungen (Fehler beim Scrapen): [${p.store}] ${p.url} – ${p.error}`);
    skippedError++;
    continue;
  }
  const price = parsePrice(p.price);
  if (price == null) {
    console.warn(`⚠️  Kein Preis erkannt für "${p.title}" bei ${p.store} – bitte Selektoren in stores.config.js prüfen: ${p.url}`);
    skippedNoPrice++;
    continue;
  }
  const emoji = guessEmoji(p.title);
  const variants = p.variants && p.variants.length ? p.variants : [p.title];
  for (const variant of variants) {
    // Redundanz vermeiden: wenn die "Variante" gleich dem Titel ist,
    // nur den Titel nehmen statt "Titel – Titel".
    const same = !variant || variant.trim().toLowerCase() === (p.title || "").trim().toLowerCase();
    const name = (same ? (p.title || "Produkt") : `${p.title || "Produkt"} – ${variant}`).replace(/"/g, "'");
    lines.push(
      `  {store:"${p.store}",storeId:"${p.storeId}",name:"${name}",brand:"",emoji:"${emoji}",` +
      `cat:"Sonstiges",oldP:${price},newP:${price},disc:0,unit:""},`
    );
  }
}

const snippet =
  `// Automatisch erzeugt aus markt-produkte.json am ${new Date().toISOString()}\n` +
  `// Manuell in RAW_OFFERS (App.jsx) einfügen – Kategorie/Emoji ggf. anpassen.\n` +
  lines.join("\n") + "\n";

fs.writeFileSync("focosm-snippet.txt", snippet, "utf-8");
console.log(`\n✅ ${lines.length} Einträge erzeugt → focosm-snippet.txt`);
console.log(`   Übersprungen: ${skippedNoPrice} ohne erkannten Preis, ${skippedError} mit Fehler.`);
console.log("   Öffne die Datei, prüfe die Werte und füge sie manuell in RAW_OFFERS ein.");
