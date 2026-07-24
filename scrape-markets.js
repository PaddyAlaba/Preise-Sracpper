/**
 * scrape-markets.js
 * ─────────────────────────────────────────────────────────────────────
 * Generalisierte Version von scrape-aldi.js – liest Produktseiten von
 * BELIEBIGEN, in stores.config.js konfigurierten Märkten aus, statt nur
 * von ALDI Nord.
 *
 * ⚠️ WICHTIG: Für 17 der 18 Märkte konnte ich (Claude) die tatsächliche
 * Website-Struktur NICHT einsehen. Die Selektoren in stores.config.js
 * sind unverifizierte Platzhalter. Erwarte, dass die meisten Märkte beim
 * ersten Versuch leere Felder liefern – das ist normal und kein Fehler
 * im Skript, sondern ein Hinweis, dass die Selektoren für DIESEN Markt
 * noch angepasst werden müssen (siehe stores.config.js und README.md).
 *
 * Manche Märkte sind in stores.config.js mit type:"unclear" markiert –
 * dafür gibt es begründete Zweifel, ob ein klassisches Scraping
 * überhaupt funktioniert (z.B. weil Angebote nur als Prospekt-Bild/PDF
 * gezeigt werden, oder weil die Kette dezentral organisiert ist wie
 * EDEKA/REWE). Diese werden trotzdem versucht, aber mit einer Warnung
 * im Ergebnis markiert.
 *
 * INSTALLATION (einmalig):
 *   npm init -y
 *   npm install playwright
 *   npx playwright install chromium
 *
 * AUSFÜHRUNG:
 *   node scrape-markets.js
 *
 * Ergebnis: markt-produkte.json
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const STORES = require("./stores.config.js");

// ── Hier die Produkt-URLs eintragen: jeweils mit dem passenden Markt-
//    Schlüssel aus stores.config.js (z.B. "aldi", "edeka", "rewe", ...) ──
const PRODUCTS_TO_SCRAPE_MANUAL = [
  { store: "aldi", url: "https://www.aldi-nord.de/produkt/oesterreichische-kaesespezialitaet-9319.html" },
  // Weitere Produkte hier ergänzen, z.B.:
  // { store: "kaufland", url: "https://www.kaufland.de/produkt/....html" },
  // { store: "rewe", url: "https://shop.rewe.de/p/....html" },
];

// Zusätzlich automatisch entdeckte Produkt-URLs einlesen, falls vorhanden
// (siehe discover-products.js). Manuell eingetragene und automatisch
// entdeckte URLs werden zusammengeführt und dedupliziert.
function loadDiscoveredProducts() {
  try {
    const raw = fs.readFileSync("product-urls.json", "utf-8");
    const list = JSON.parse(raw);
    console.log(`ℹ️  ${list.length} automatisch entdeckte Produkt-URL(s) aus product-urls.json geladen.`);
    return list;
  } catch {
    return []; // Datei existiert nicht oder ist ungültig – einfach ignorieren
  }
}
const discovered = loadDiscoveredProducts();
const seenUrls = new Set();
const mergedProducts = [...PRODUCTS_TO_SCRAPE_MANUAL, ...discovered].filter(p => {
  if (seenUrls.has(p.url)) return false;
  seenUrls.add(p.url);
  return true;
});

// Feste Obergrenze: verhindert, dass ein einzelner Lauf zu viele Produkte
// abarbeitet und dadurch das Zeitlimit des GitHub-Actions-Jobs sprengt.
// Erhöht auf Basis eines echten Laufs (2:52 Min. Gesamtdauer statt der
// vorsichtig kalkulierten ~18 Min.) – die meisten Seiten laden in der
// Praxis in wenigen Sekunden, nicht im Worst-Case-Zeitlimit von 20s.
// Sicherheitsrechnung für den ungünstigsten Fall (alle Seiten scheitern
// am vollen Zeitlimit): 50 × (20s Zeitlimit + 3s DELAY_MS) ≈ 19 Min. –
// passt sicher in das angepasste 22-Minuten-Zeitlimit unten (scrape.yml).
// DELAY_MS (Wartezeit ZWISCHEN Anfragen) bleibt bewusst unverändert – das
// ist eine Frage der Rücksicht gegenüber dem Server, keine Frage der
// Geschwindigkeit unseres Skripts. Die Auswahl, WELCHE Produkte pro Lauf
// drankommen (neue zuerst), passiert in main().
const MAX_PRODUCTS_PER_RUN = 50;

const DELAY_MS = 3000; // Wartezeit zwischen Abrufen – schont die Server

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Generische Fallback-Selektoren, falls die mar
