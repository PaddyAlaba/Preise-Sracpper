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
const PRODUCTS_TO_SCRAPE = [...PRODUCTS_TO_SCRAPE_MANUAL, ...discovered].filter(p => {
  if (seenUrls.has(p.url)) return false;
  seenUrls.add(p.url);
  return true;
});

const DELAY_MS = 3000; // Wartezeit zwischen Abrufen – schont die Server

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Generische Fallback-Selektoren, falls die marktspezifischen aus
// stores.config.js nichts finden (letzter Versuch, bevor "nicht gefunden")
const GENERIC_FALLBACK = {
  price: [".price", "[class*='price']", "[data-testid*='price']"],
  image: ["main img", ".product-image img", "picture img"],
  variants: ["li"],
  storage: [],
};

/**
 * Versucht eine Liste von CSS-Selektoren der Reihe nach im Browser-Kontext.
 * (Läuft INNERHALB von page.evaluate, siehe scrapeProduct.)
 */
function buildExtractorScript() {
  // Diese Funktion wird als String an page.evaluate übergeben (siehe unten),
  // da sie im Browser-Kontext läuft, nicht in Node.js.
  return function extract(selectors, fallback) {
    const text = (el) => (el ? el.textContent.trim().replace(/\s+/g, " ") : null);

    function firstMatch(list) {
      for (const sel of list) {
        try {
          const el = document.querySelector(sel);
          if (el) return el;
        } catch { /* ungültiger Selektor überspringen */ }
      }
      return null;
    }
    function allMatches(list) {
      for (const sel of list) {
        try {
          const els = document.querySelectorAll(sel);
          if (els.length) return Array.from(els);
        } catch { /* ungültiger Selektor überspringen */ }
      }
      return [];
    }

    // PREIS
    let priceEl = firstMatch(selectors.price) || firstMatch(fallback.price);
    let price = text(priceEl);
    if (!price) {
      // Letzter Fallback: irgendein Element, das wie "2,49 €" aussieht
      const all = Array.from(document.querySelectorAll("body *"));
      const cand = all.find(el =>
        el.children.length === 0 && /^\d+[.,]\d{2}\s?€$/.test(el.textContent.trim())
      );
      price = text(cand);
    }
    // Bereinigung: Falls der Selektor eine ganze Produktkarte statt nur den
    // Preis getroffen hat (z.B. "...2.49Packungkg = 13.83 / 12.45..."),
    // den eigentlichen Verkaufspreis herausfiltern. Erkennungsmuster: eine
    // Zahl mit 2 Nachkommastellen, direkt gefolgt von einem Mengen-/
    // Verpackungswort (Packung, Stück, Beutel, Flasche, Dose, Glas) –
    // das unterscheidet den Verkaufspreis vom separat angegebenen
    // Grundpreis (z.B. "13.83/kg"), der KEIN solches Wort direkt danach hat.
    if (price && price.length > 12) {
      const m = price.match(/(\d+[.,]\d{2})\s*(?=Packung|Stück|St\.|Beutel|Flasche|Dose|Glas|Becher)/);
      if (m) price = m[1].replace(".", ",") + " €";
    }

    // BILD
    let imgEl = firstMatch(selectors.image) || firstMatch(fallback.image);
    const image = imgEl ? (imgEl.currentSrc || imgEl.src) : null;

    // SORTEN/VARIANTEN
    let variantEls = allMatches(selectors.variants);
    let variants = variantEls.map(el => text(el)).filter(Boolean);
    if (variants.length === 0) {
      const descEl = document.querySelector(".product-description") || document.querySelector("main");
      const fullText = text(descEl) || "";
      const matches = fullText.match(/[A-ZÄÖÜ][a-zäöüß]+(?:\s[A-ZÄÖÜ][a-zäöüß]+)*,\s*\d+\s?g/g);
      if (matches) variants = matches;
    }

    // LAGERHINWEIS
    let storageEl = firstMatch(selectors.storage);
    let storageText = text(storageEl);
    if (!storageText) {
      const bodyText = document.body.textContent;
      const m = bodyText.match(/(gekühlt(?:es)?\s*Produkt|Kühlung erforderlich|bei\s*\+?\d+\s?°?C\s*(bis|-)\s*\+?\d+\s?°?C\s*lagern)/i);
      storageText = m ? m[0] : null;
    }

    return {
      title: document.querySelector("h1")?.textContent?.trim() || null,
      price, image, variants, storage: storageText,
    };
  };
}

async function scrapeProduct(page, storeKey, url) {
  const store = STORES[storeKey];
  if (!store) throw new Error(`Unbekannter Markt-Schlüssel "${storeKey}" – prüfe stores.config.js`);

  console.log(`→ [${store.name}] ${url}`);
  if (store.type === "unclear") {
    console.log(`  ⚠️  Dieser Markt ist als "unclear" markiert – Angebote evtl. nur als Prospekt-Bild/PDF verfügbar.`);
  }

  await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(1500); // spät nachladende Widgets abwarten

  const extractFn = buildExtractorScript();
  const data = await page.evaluate(
    ({ selectors, fallback, fnStr }) => {
      // eslint-disable-next-line no-new-func
      const fn = new Function("return " + fnStr)();
      return fn(selectors, fallback);
    },
    { selectors: store.selectors, fallback: GENERIC_FALLBACK, fnStr: extractFn.toString() }
  );

  return {
    store: store.name,
    storeId: store.storeId,
    url,
    scrapedAt: new Date().toISOString(),
    storeStatus: store.status, // "unverified" | "unclear" | "defunct" – zur Einordnung im Ergebnis
    ...data,
  };
}

async function main() {
  console.log(`📋 ${PRODUCTS_TO_SCRAPE.length} Produkt(e) insgesamt zu scrapen (manuell + automatisch entdeckt).`);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();

  const results = [];
  for (const { store, url } of PRODUCTS_TO_SCRAPE) {
    try {
      const data = await scrapeProduct(page, store, url);
      results.push(data);
      console.log(
        `  ✓ Preis: ${data.price ?? "— nicht gefunden —"} | Sorten: ${data.variants.length} | Lagerhinweis: ${data.storage ?? "—"}`
      );
    } catch (err) {
      console.error(`  ✗ Fehler bei ${url}:`, err.message);
      results.push({ store, url, error: err.message, scrapedAt: new Date().toISOString() });
    }
    await sleep(DELAY_MS);
  }

  await browser.close();

  fs.writeFileSync("markt-produkte.json", JSON.stringify(results, null, 2), "utf-8");
  const ok = results.filter(r => !r.error && r.price).length;
  console.log(`\n✅ Fertig. ${ok}/${results.length} Produkte mit Preis gefunden → markt-produkte.json`);
  if (ok < results.length) {
    console.log(`ℹ️  Bei den übrigen ${results.length - ok} fehlen Daten – Selektoren in stores.config.js prüfen (siehe README.md).`);
  }
}

main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
