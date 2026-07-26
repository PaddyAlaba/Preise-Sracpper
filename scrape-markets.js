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
const { acceptCookieConsent } = require("./cookie-consent.js");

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
// Erneut deutlich erhöht: Mehrere echte Läufe (u.a. Rossmann: 100 Produkte
// in ca. 10 Minuten, ≈6s/Produkt im Schnitt) zeigen durchgehend, dass die
// Praxis viel schneller ist als der vorsichtig kalkulierte Worst-Case.
// Bei jetzt kontinuierlich wachsender Entdeckungsliste (neue Märkte wie
// EDEKA/PENNY/Globus tragen laufend neue URLs bei) reichte 100/Lauf nicht
// mehr aus, um den Rückstand spürbar zu verkleinern.
// Sicherheitsrechnung für den ungünstigsten Fall (alle Seiten scheitern am
// vollen Zeitlimit): 300 × (20s Zeitlimit + 3s DELAY_MS) ≈ 115 Min. – das
// wäre zwar sehr lang, ist aber in keinem bisherigen Lauf auch nur annähernd
// eingetreten. Das Zeitlimit unten (scrape.yml) ist bewusst nicht auf den
// absoluten Worst-Case, sondern auf einen realistischen "schlechten Tag"
// (ca. 3× langsamer als normal) kalkuliert.
const MAX_PRODUCTS_PER_RUN = 300;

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
        el.children.length === 0 && /^\d+[.,]\d{2}\s?€$/.test((el.textContent || "").trim())
      );
      price = text(cand);
    }
    // Bereinigung: Falls der Selektor eine ganze Produktkarte statt nur den
    // Preis getroffen hat, den eigentlichen Verkaufspreis herausfiltern.
    // Vier bekannte Muster (je nach Markt-Website), der Reihe nach versucht:
    //   1) LIDL: der AKTUELLE Preis steht immer direkt vor einem Sternchen
    //      (z.B. "...vorher: 7.99-25%5.99*je 0.75-l..." → 5.99 ist richtig,
    //      7.99 ist der alte Preis vor Rabatt). Wird zuerst versucht, da
    //      eindeutig (verwechselt sonst leicht alten mit neuem Preis).
    //   2) Aldi (einfacher Fall, keine Gewichtsangabe): Zahl direkt gefolgt
    //      von einem Mengen-/Verpackungswort (z.B. "...2.49Packungkg =
    //      13.83...") – unterscheidet den Verkaufspreis vom Grundpreis.
    //   3) Müller: der AKTUELLE Preis ist immer die ERSTE Preisangabe direkt
    //      nach "Inhalt:" (z.B. "...Inhalt: 30 ml98,95 €3.298,33 € / 1 l..."
    //      → 98,95 ist richtig). WICHTIG: Müllers Format nutzt bereits
    //      deutsches Komma-Dezimal – KEINE Punkt→Komma-Umwandlung anwenden,
    //      sonst würde ein Tausender-Punkt verfälscht.
    //   4) Aldi (Fall mit Rabatt UND Gewichtsangabe, z.B. "...-4 %10.99
    //      11.491.000-g-Packungkg = 10.99..."): Hier klappt Muster 2 nicht
    //      mehr, weil zwischen Preis und "Packung" jetzt eine Gewichtsangabe
    //      steht ("1.000-g-" statt direkt "Packung"). Generischer Rückfall:
    //      die ERSTE Zahl mit genau 2 Nachkommastellen im gesamten Text ist
    //      zuverlässig der Verkaufspreis (Rabatt-%, alter Preis und
    //      Gewichtsangaben kommen in den beobachteten Fällen immer danach).
    //      Mit echten Log-Daten vom 25.07.2026 getestet (6 Fälle, alle korrekt).
    //
    // ECHTER PROSPEKT-RABATT: Zusätzlich zum bereinigten aktuellen Preis wird
    // versucht, den ALTEN Preis + Rabatt-% direkt aus derselben Rohtext-
    // Struktur zu extrahieren – viele Produktseiten zeigen "-25% 7.99 5.99"-
    // artige Muster bereits auf der Seite selbst, das ist die eigentliche
    // Prospekt-/Angebots-Information (nicht nur der bereinigte Endpreis).
    // Wird NUR gesetzt, wenn ein eindeutiges Rabatt-Muster gefunden wurde –
    // ein normaler Standardpreis ohne Rabatt bekommt kein oldPrice/discountPercent.
    let oldPrice = null, discountPercent = null;
    if (price && price.length > 12) {
      const lidlDiscountMatch = price.match(/vorher:\s*(\d+[.,]\d{2})-(\d+)%(\d+[.,]\d{2})\*/);
      const aldiDiscountMatch = price.match(/-(\d+)\s?%(\d+[.,]\d{2})(\d+[.,]\d{2})/);
      const muellerDiscountMatch = price.match(/(\d[\d.]*,\d{2})\s?€UVP(\d[\d.]*,\d{2})\s?€/);
      if (lidlDiscountMatch) {
        oldPrice = lidlDiscountMatch[1].replace(".", ",") + " €";
        discountPercent = parseInt(lidlDiscountMatch[2], 10);
      } else if (aldiDiscountMatch) {
        discountPercent = parseInt(aldiDiscountMatch[1], 10);
        oldPrice = aldiDiscountMatch[3].replace(".", ",") + " €";
      } else if (muellerDiscountMatch) {
        oldPrice = muellerDiscountMatch[2] + " €"; // schon deutsches Format
        const newNum = parseFloat(muellerDiscountMatch[1].replace(",", "."));
        const oldNum = parseFloat(muellerDiscountMatch[2].replace(",", "."));
        if (oldNum > 0) discountPercent = Math.round((1 - newNum / oldNum) * 100);
      }
    }
    if (price && price.length > 12) {
      const starMatch = price.match(/(\d+[.,]\d{2})\*/);
      const packMatch = price.match(/(\d+[.,]\d{2})\s*(?=Packung|Stück|St\.|Beutel|Flasche|Dose|Glas|Becher)/);
      const inhaltMatch = price.match(/Inhalt:[\s\S]*?(\d[\d.]*,\d{2})\s?€/);
      const firstDecimalMatch = price.match(/(\d+[.,]\d{2})/);
      if (starMatch || packMatch) {
        const m = starMatch || packMatch;
        price = m[1].replace(".", ",") + " €";
      } else if (inhaltMatch) {
        price = inhaltMatch[1] + " €"; // schon im deutschen Format, keine Umwandlung nötig
      } else if (firstDecimalMatch) {
        price = firstDecimalMatch[1].replace(".", ",") + " €";
      }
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
      const bodyText = document.body?.textContent || "";
      const m = bodyText.match(/(gekühlt(?:es)?\s*Produkt|Kühlung erforderlich|bei\s*\+?\d+\s?°?C\s*(bis|-)\s*\+?\d+\s?°?C\s*lagern)/i);
      storageText = m ? m[0] : null;
    }

    return {
      title: document.querySelector("h1")?.textContent?.trim() || null,
      price, oldPrice, discountPercent, image, variants, storage: storageText,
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

  // "networkidle" kann bei Seiten mit dauerhaften Hintergrundverbindungen
  // (Tracking/Analytics) in einen Timeout laufen, obwohl die Seite längst
  // sichtbar geladen ist. "domcontentloaded" ist robuster. Nur EIN Versuch
  // mit moderatem Zeitlimit – bei vielen Produkten in der Liste würde ein
  // zweiter, langer Rückfallversuch pro fehlgeschlagener Seite das
  // Gesamt-Zeitbudget des Workflows schnell sprengen (siehe README).
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForTimeout(2000); // spät nachladende Widgets abwarten
  await acceptCookieConsent(page);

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

// Bereits vorhandene Ergebnisse laden (falls von einem früheren Lauf vorhanden),
// damit der Katalog sich über mehrere automatische Läufe hinweg aufbaut,
// statt bei jedem Lauf komplett neu bei 0 anzufangen.
function loadExistingResults() {
  try {
    const raw = fs.readFileSync("markt-produkte.json", "utf-8");
    const list = JSON.parse(raw);
    console.log(`ℹ️  ${list.length} Ergebnis(se) aus einem vorherigen Lauf geladen.`);
    return list;
  } catch {
    return [];
  }
}

async function main() {
  const existing = loadExistingResults();
  const existingByUrl = new Map(existing.map(r => [r.url, r]));

  // Priorisierung für diesen Lauf: Produkte, die NOCH NIE erfolgreich
  // ausgelesen wurden (kein Preis bekannt), kommen zuerst dran – so wächst
  // der Katalog Lauf für Lauf, statt immer nur dieselben ersten Einträge zu
  // wiederholen. Ist noch Kapazität übrig, werden zusätzlich die am
  // längsten nicht mehr aktualisierten bekannten Produkte aufgefrischt.
  const neverScraped = mergedProducts.filter(p => {
    const prev = existingByUrl.get(p.url);
    return !prev || prev.error || !prev.price;
  });
  const alreadyKnown = mergedProducts.filter(p => {
    const prev = existingByUrl.get(p.url);
    return prev && !prev.error && prev.price;
  }).sort((a, b) => {
    const ta = new Date(existingByUrl.get(a.url)?.scrapedAt || 0).getTime();
    const tb = new Date(existingByUrl.get(b.url)?.scrapedAt || 0).getTime();
    return ta - tb; // am längsten nicht aktualisiert zuerst
  });

  const batch = [...neverScraped, ...alreadyKnown].slice(0, MAX_PRODUCTS_PER_RUN);
  console.log(`📋 ${mergedProducts.length} Produkt(e) insgesamt bekannt (manuell + entdeckt), ${neverScraped.length} davon noch nie erfolgreich ausgelesen.`);
  console.log(`📋 Dieser Lauf verarbeitet ${batch.length} Produkt(e) (Obergrenze: ${MAX_PRODUCTS_PER_RUN} pro Lauf, siehe MAX_PRODUCTS_PER_RUN).`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();

  const newResults = [];
  for (const { store, url } of batch) {
    try {
      const data = await scrapeProduct(page, store, url);
      newResults.push(data);
      console.log(
        `  ✓ Preis: ${data.price ?? "— nicht gefunden —"} | Sorten: ${data.variants.length} | Lagerhinweis: ${data.storage ?? "—"}`
      );
    } catch (err) {
      console.error(`  ✗ Fehler bei ${url}:`, err.message);
      newResults.push({ store, url, error: err.message, scrapedAt: new Date().toISOString() });
    }
    await sleep(DELAY_MS);
  }

  await browser.close();

  // ── ECHTE ANGEBOTS-ERKENNUNG (Preissenkung ggü. dem letzten Lauf) ──
  // Der Scraper erfasst grundsätzlich AKTUELLE STANDARDPREISE, keine
  // zeitlich begrenzten Rabatte. Damit FoCoSm trotzdem einen echten
  // "Angebote"-Reiter mit echten Preissenkungen zeigen kann (statt der
  // bisherigen Demo-Daten), wird hier verglichen: Ist der neue Preis
  // niedriger als der zuletzt gespeicherte? Falls ja, wird der alte Preis
  // als "previousPrice" mitgespeichert – FoCoSm zeigt das dann als
  // echtes Angebot (mit echtem Rabatt-%) an. Steigt der Preis wieder oder
  // bleibt gleich, verschwindet die Kennzeichnung automatisch wieder.
  function parsePriceNum(str) {
    if (!str) return null;
    const m = String(str).replace(",", ".").match(/[\d.]+/);
    return m ? parseFloat(m[0]) : null;
  }
  for (const r of newResults) {
    if (r.error || !r.price) continue;
    const prev = existingByUrl.get(r.url);
    const newNum = parsePriceNum(r.price);
    const prevNum = prev && !prev.error ? parsePriceNum(prev.price) : null;
    if (newNum != null && prevNum != null && newNum < prevNum) {
      // Echte Preissenkung erkannt – als Angebot markieren
      r.previousPrice = prev.price;
      r.offerDetectedAt = new Date().toISOString();
    } else if (newNum != null && prevNum != null && newNum === prevNum && prev?.previousPrice) {
      // Preis unverändert seit der Senkung – Angebot bleibt aktiv
      r.previousPrice = prev.previousPrice;
      r.offerDetectedAt = prev.offerDetectedAt;
    }
    // Falls der Preis wieder gestiegen ist: previousPrice bewusst NICHT
    // übernehmen – das Angebot ist dann vorbei, kein "history reason"
  }

  // Neue Ergebnisse mit den bisherigen zusammenführen (nach URL) – alte
  // Einträge, die in diesem Lauf nicht erneut besucht wurden, bleiben erhalten.
  for (const r of newResults) existingByUrl.set(r.url, r);
  const results = [...existingByUrl.values()];

  fs.writeFileSync("markt-produkte.json", JSON.stringify(results, null, 2), "utf-8");
  const ok = results.filter(r => !r.error && r.price).length;
  const offersCount = results.filter(r => r.previousPrice).length;
  console.log(`\n✅ Fertig. ${ok}/${results.length} Produkte insgesamt mit Preis im Katalog (${newResults.length} in diesem Lauf aktualisiert) → markt-produkte.json`);
  console.log(`🏷️  ${offersCount} echte(s) Angebot(e) erkannt (Preis niedriger als beim letzten Lauf).`);
  if (ok < results.length) {
    console.log(`ℹ️  Bei den übrigen ${results.length - ok} fehlen Daten – Selektoren in stores.config.js prüfen (siehe README.md).`);
  }
}

main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
