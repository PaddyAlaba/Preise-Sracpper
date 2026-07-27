/**
 * scrape-offer-pages.js
 * ─────────────────────────────────────────────────────────────────────
 * NEUER, EIGENSTÄNDIGER Ansatz für echte Prospekt-/Angebots-Daten:
 * Liest Name, Preis, alten Preis und Rabatt DIREKT von den Prospekt-
 * Übersichtsseiten aus (der Kachel-Ansicht, wie man sie beim Öffnen von
 * "Angebote" auf der Markt-Website sieht) – OHNE jede einzelne Produktseite
 * einzeln zu besuchen. Das ist schneller und trifft die eigentliche
 * Prospekt-Information direkter als der bisherige Ansatz (scrape-markets.js
 * + discover-products.js), der für JEDES Produkt eine eigene Seite aufruft.
 *
 * ⚠️ WICHTIG – wie immer bei neuen Selektoren: Ich (Claude) konnte die
 * tatsächliche HTML-Struktur dieser Übersichtsseiten nicht einsehen. Die
 * Kachel-Erkennung unten ist eine GENERISCHE HEURISTIK (sucht nach
 * Elementen mit Preis-Text, die zu einem Container mit Bild + Titel + Link
 * gehören) – kein fester CSS-Selektor pro Markt. Nach dem ersten echten
 * Lauf unbedingt die Konsolen-Ausgabe prüfen: Werden sinnvolle Namen/Preise
 * gefunden, oder nur Datenmüll? Bei Bedarf in extractOfferTiles() nachschärfen
 * (siehe README.md, Abschnitt "Nach dem ersten Lauf prüfen").
 *
 * Dieses Skript ERSETZT NICHT discover-products.js/scrape-markets.js – die
 * laufen weiterhin für den "Standardpreise"-Katalog (alle Produkte, egal ob
 * gerade im Angebot). Dieses Skript hier befüllt NUR den "Angebote"-Reiter
 * mit echten Prospekt-Rabatten.
 *
 * AUSFÜHRUNG:
 *   node scrape-offer-pages.js
 *
 * Ergebnis: prospekt-angebote.json
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const STORES = require("./stores.config.js");
const { acceptCookieConsent } = require("./cookie-consent.js");

// Nur Märkte, deren konfigurierte Angebots-URL tatsächlich eine echte
// Prospekt-/Rabatt-Übersichtsseite ist (nicht der allgemeine Produktkatalog).
// Übernommen aus den bereits in discover-products.js recherchierten
// Startseiten – hier noch einmal explizit als "das ist eine Angebotsseite"
// gekennzeichnet.
const OFFER_PAGES = [
  { store: "lidl",      url: "https://www.lidl.de/de/aktuelle-angebote/s10006803" },
  { store: "rossmann",  url: "https://www.rossmann.de/de/angebote/m/angebote" },
  { store: "edeka",     url: "https://www.edeka24.de/reduzierte-artikel/" },
  { store: "mueller",   url: "https://www.mueller.de/angebote/" },
  { store: "rewe",      url: "https://www.rewe.de/angebote/" },
  { store: "dm",        url: "https://www.dm.de/angebote/" },
  { store: "netto",     url: "https://www.netto-online.de/angebote/" },
  { store: "norma",     url: "https://www.norma-online.de/de/angebote/" },
  { store: "famila",    url: "https://www.famila.de/angebote/" },
  { store: "marktkauf", url: "https://www.marktkauf.de/angebote/" },
  { store: "nahkauf",   url: "https://www.nahkauf.de/angebote/" },
  { store: "kaufland",  url: "https://filiale.kaufland.de/angebote/uebersicht.html" }, // ✅ verifiziert (25.07.2026): echte Angebotsseite
  { store: "aldi_s",    url: "https://www.aldi-sued.de/" }, // ✅ verifiziert (25.07.2026): Startseite zeigt bereits Produkte mit "Spare X%"-Kennzeichnung + durchgestrichenem alten Preis direkt im Text
  // "penny" bewusst NICHT enthalten: shop.penny.de verbietet automatisierten
  // Zugriff über robots.txt (bestätigt 25.07.2026) – wird respektiert.
];

const DELAY_MS = 3000;
const MAX_SCROLLS_PER_PAGE = 8; // viele Angebotsseiten laden per "unendlichem Scrollen" nach
const PAGE_TIMEOUT_MS = 20000;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * Läuft im Browser-Kontext (page.evaluate). Sucht nach wiederkehrenden
 * "Kacheln" auf der Seite: ein Element mit Preis-Text, das zu einem
 * gemeinsamen Container mit Bild + Titel + Link gehört.
 */
function buildTileExtractor() {
  return function extractOfferTiles() {
    const priceRegex = /(\d+[.,]\d{2})\s?€/;
    const discountRegex = /-\s?(\d{1,2})\s?%/;

    // Preis-tragende Elemente finden: entweder ein reines Textelement (kein
    // Kind) mit Preis-Muster, ODER ein kleiner Container mit bis zu 5
    // Kind-Elementen, dessen GESAMTER Text zusammen ein Preis-Muster ergibt
    // (viele moderne Shops teilen "2,99 €" auf mehrere <span> auf, z.B. für
    // größere/kleinere Nachkommastellen-Darstellung – ein reiner
    // "keine Kind-Elemente"-Check würde solche Preise verpassen).
    function isPriceCarrier(el) {
      if (el.children.length === 0) return priceRegex.test((el.textContent || "").trim());
      if (el.children.length <= 5) {
        const allChildrenAreLeaves = Array.from(el.children).every(c => c.children.length === 0);
        return allChildrenAreLeaves && priceRegex.test((el.textContent || "").trim());
      }
      return false;
    }

    const all = Array.from(document.querySelectorAll("body *"));
    const priceEls = all.filter(isPriceCarrier);

    const tiles = [];
    const seenUrls = new Set();

    for (const priceEl of priceEls) {
      // Im DOM nach oben gehen, bis ein Container mit Bild + Link + Titel gefunden wird
      let container = priceEl.parentElement;
      let found = null;
      for (let depth = 0; depth < 8 && container; depth++) {
        const link = container.querySelector("a[href]");
        const img = container.querySelector("img");
        const heading = container.querySelector("h1,h2,h3,h4,[class*='title'],[class*='name'],[class*='headline']");
        // Gelockert: Bild-Alt-Text ist eine sehr verbreitete Namensquelle
        // (Barrierefreiheit) und wird oft anstelle einer eigenen Überschrift
        // verwendet – ohne diesen Rückfall wurden bei manchen Märkten (z.B.
        // EDEKA, trotz nachweislich vorhandener Preise) 0 Container gefunden,
        // weil dort keine <h1-4>/"title"-Klasse existiert.
        const nameSource = heading?.textContent || img?.alt || container.getAttribute("aria-label")
          || link?.getAttribute("aria-label") || link?.title || "";
        if (link && img && nameSource.trim()) {
          found = { container, link, img, nameSource };
          break;
        }
        container = container.parentElement;
      }
      if (!found) continue;

      const url = found.link.href;
      if (!url || seenUrls.has(url)) continue;

      // Sicherheitsprüfung: Falls der gefundene "Container" absurd viel Text
      // enthält (mehrere tausend Zeichen), handelt es sich sehr wahrscheinlich
      // nicht um eine echte Produkt-Kachel, sondern z.B. um einen technischen
      // Datenblock der Seite selbst (beobachtet bei ALDI Süd: ein ganzer
      // interner Zustands-Datensatz der Webseite wurde fälschlich als
      // "Kachel" erkannt, weil irgendwo darin eine Zahl wie ein Preis aussah).
      // Deutlich höher angesetzt als der ursprüngliche Wert (war zu niedrig
      // und hat dadurch fälschlich auch echte Produkt-Kacheln ausgeschlossen,
      // z.B. bei EDEKA komplett auf 0 Treffer eingebrochen).
      const containerTextLength = (found.container.textContent || "").length;
      if (containerTextLength > 20000) continue;

      // Alle Preis-ähnlichen Texte innerhalb dieser Kachel sammeln (inkl.
      // aufgeteilter Preise, siehe isPriceCarrier oben)
      const priceTexts = Array.from(found.container.querySelectorAll("*"))
        .filter(isPriceCarrier)
        .map(e => ({
          text: e.textContent.trim(),
          strikethrough: window.getComputedStyle(e).textDecorationLine.includes("line-through"),
        }));
      if (!priceTexts.length) continue;

      // Rabatt-Kennzeichnung ("-25%") irgendwo in der Kachel suchen
      const discountEl = Array.from(found.container.querySelectorAll("*"))
        .find(e => e.children.length === 0 && discountRegex.test((e.textContent || "").trim()));
      const discountMatch = discountEl ? discountEl.textContent.match(discountRegex) : null;

      const name = found.nameSource.trim();
      if (!name || name.length > 200) continue;
      // Bekannte Werbe-/Versandhinweis-Banner ausschließen (keine echten
      // Produkte, z.B. "5,95 € Versand sparen" bei LIDL beobachtet)
      const nonProductPatterns = /versand\s*sparen|kostenloser?\s*versand|gratis\s*versand|newsletter|gutschein/i;
      if (nonProductPatterns.test(name)) continue;

      seenUrls.add(url);
      tiles.push({
        name,
        url,
        image: found.img.currentSrc || found.img.src || null,
        priceTexts,
        discountPercent: discountMatch ? parseInt(discountMatch[1], 10) : null,
      });
    }
    return tiles;
  };
}

/**
 * Wandelt die rohen priceTexts einer Kachel in {price, oldPrice} um.
 * Durchgestrichene Preise gelten als "alter Preis", der Rest als aktueller
 * Preis (kleinster nicht-durchgestrichener Wert, falls mehrere gefunden werden
 * – z.B. Grundpreis pro kg neben dem eigentlichen Verkaufspreis).
 */
function resolveTilePrices(tile) {
  const parseNum = (t) => parseFloat(t.replace(",", ".").match(/[\d.]+/)?.[0]);
  const struck = tile.priceTexts.filter(p => p.strikethrough);
  let normal = tile.priceTexts.filter(p => !p.strikethrough);
  // Rückfall: Falls ALLE gefundenen Preise als "durchgestrichen" erkannt wurden
  // (z.B. weil ein CSS-Rahmen um die ganze Preis-Box fälschlich als
  // line-through erkannt wurde), lieber den kleinsten Preis trotzdem als
  // aktuellen Preis verwenden, statt die ganze Kachel wegzuwerfen.
  if (!normal.length && struck.length) normal = struck;
  if (!normal.length) return null;
  // Aktueller Preis: kleinster normaler Preis (Grundpreise pro kg/L sind meist höher als der Stückpreis, außer bei sehr kleinen Mengen –
  // in der Praxis meist der zuerst gefundene, daher als Fallback den ersten nehmen, wenn "kleinster" unplausibel wirkt)
  const normalNums = normal.map(p => ({ num: parseNum(p.text), text: p.text })).filter(p => !isNaN(p.num));
  if (!normalNums.length) return null;
  const price = normalNums.sort((a,b) => a.num - b.num)[0];
  // "Alter Preis" nur zählen, wenn er NICHT dieselbe Preis-Liste ist, aus der
  // wir gerade den aktuellen Preis genommen haben (verhindert, dass sich ein
  // Preis selbst als "alten Preis" markiert im Rückfall-Fall oben).
  const oldPrice = (struck.length && normal !== struck) ? struck[0] : null;
  return {
    price: price.text.includes("€") ? price.text : price.text + " €",
    oldPrice: oldPrice ? (oldPrice.text.includes("€") ? oldPrice.text : oldPrice.text + " €") : null,
  };
}

async function scrapeOfferPage(page, storeKey, url, stats) {
  const store = STORES[storeKey];
  if (!store) { console.log(`  ⚠️  Unbekannter Markt-Schlüssel "${storeKey}" – überspringe.`); return []; }

  console.log(`\n📂 [${store.name}] Prospekt-Übersicht: ${url}`);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  } catch (err) {
    console.log(`  ✗ Fehler beim Laden: ${err.message}`);
    return [];
  }
  await page.waitForTimeout(2500);
  await acceptCookieConsent(page);
  // Nach der Cookie-Zustimmung braucht die Seite oft noch etwas Zeit, um den
  // eigentlichen Inhalt (der vorher evtl. durch das Consent-Overlay verdeckt
  // oder noch nicht geladen war) nachzuladen.
  await page.waitForTimeout(2000);

  // Viele Angebotsseiten laden per Scrollen nach ("infinite scroll") – mehrfach
  // nach unten scrollen, damit möglichst viele Kacheln im DOM landen.
  for (let i = 0; i < MAX_SCROLLS_PER_PAGE; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(700);
  }

  // Diagnose: Steckt überhaupt Preis-Text ("X,XX €") irgendwo im gerenderten
  // Text der Seite? Das unterscheidet "Seite hat nie geladen/JS-Inhalt fehlt"
  // von "Inhalt ist da, aber die Kachel-Heuristik erkennt die Struktur nicht".
  const diagInfo = await page.evaluate(() => {
    const bodyText = document.body.innerText || "";
    const priceMatches = bodyText.match(/\d+[.,]\d{2}\s?€/g) || [];
    return { totalChars: bodyText.length, priceMentions: priceMatches.length, sample: priceMatches.slice(0, 3) };
  });
  console.log(`  🔍 Diagnose: ${diagInfo.totalChars} Zeichen sichtbarer Text, ${diagInfo.priceMentions} Preis-Erwähnung(en) im Text${diagInfo.sample.length ? ` (Beispiel: ${diagInfo.sample.join(", ")})` : ""}.`);

  const extractFn = buildTileExtractor();
  let rawTiles = [];
  try {
    rawTiles = await page.evaluate(
      ({ fnStr }) => {
        // eslint-disable-next-line no-new-func
        const fn = new Function("return " + fnStr)();
        return fn();
      },
      { fnStr: extractFn.toString() }
    );
  } catch (err) {
    console.log(`  ✗ Fehler beim Auslesen der Kacheln: ${err.message}`);
    return [];
  }

  console.log(`  ℹ️  ${rawTiles.length} Kachel(n) mit Preis-Text gefunden.`);
  if (rawTiles.length === 0 && diagInfo.priceMentions > 0) {
    console.log(`  ⚠️  WICHTIG: Preis-Text ist auf der Seite vorhanden, aber die Kachel-Erkennung findet keinen passenden Container (Bild+Link+Titel). Die Heuristik in extractOfferTiles() muss für diesen Markt nachgeschärft werden.`);
  } else if (rawTiles.length === 0 && diagInfo.priceMentions === 0) {
    console.log(`  ⚠️  WICHTIG: Auch im rohen Seitentext ist KEIN Preis zu finden – die Seite hat vermutlich nicht rechtzeitig geladen (JavaScript-Inhalt/Cookie-Banner) oder die URL zeigt nicht auf die erwartete Seite.`);
  }

  const results = [];
  for (const tile of rawTiles) {
    const resolved = resolveTilePrices(tile);
    if (!resolved) {
      console.log(`  ⚠️  "${tile.name}": kein eindeutiger Preis erkannt – übersprungen.`);
      continue;
    }
    results.push({
      store: store.name,
      storeId: store.storeId,
      title: tile.name,
      url: tile.url,
      image: tile.image,
      price: resolved.price,
      oldPrice: resolved.oldPrice,
      discountPercent: tile.discountPercent,
      scrapedAt: new Date().toISOString(),
    });
    console.log(`  ✓ "${tile.name}": ${resolved.price}${resolved.oldPrice ? ` (vorher ${resolved.oldPrice})` : ""}${tile.discountPercent ? ` -${tile.discountPercent}%` : ""}`);
  }
  return results;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();

  const allResults = [];
  const stats = { pagesVisited: 0 };
  for (const { store, url } of OFFER_PAGES) {
    const results = await scrapeOfferPage(page, store, url, stats);
    allResults.push(...results);
    await sleep(DELAY_MS);
  }

  await browser.close();

  fs.writeFileSync("prospekt-angebote.json", JSON.stringify(allResults, null, 2), "utf-8");
  console.log(`\n✅ Fertig. ${allResults.length} echte Prospekt-Angebot(e) gefunden → prospekt-angebote.json`);
}

main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
