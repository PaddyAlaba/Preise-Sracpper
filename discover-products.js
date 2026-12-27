/**
 * discover-products.js
 * ─────────────────────────────────────────────────────────────────────
 * Findet automatisch Produkt-URLs, ausgehend von EINER Startseite (z.B.
 * einer obersten Übersichtsseite wie "sortiment.html"). Anders als eine
 * einzelne Seite abzugrasen, folgt dieses Skript auch Links zu vermuteten
 * UNTERKATEGORIEN – bis zu einer einstellbaren Tiefe (siehe MAX_DEPTH).
 *
 * WIE ES FUNKTIONIERT (Breitensuche mit Sicherheitsgrenzen):
 *   1. Startseite öffnen (z.B. "sortiment.html")
 *   2. Alle Links darauf einsammeln, in zwei Töpfe sortieren:
 *      a) sieht aus wie eine PRODUKT-Seite  → direkt merken
 *      b) sieht aus wie eine KATEGORIE-Seite → merken, um sie als
 *         Nächstes ebenfalls zu besuchen (bis MAX_DEPTH erreicht ist)
 *   3. Schritt 2 wiederholen für jede gefundene Unterkategorie-Seite,
 *      bis entweder MAX_DEPTH erreicht ist oder MAX_PAGES_TOTAL Seiten
 *      besucht wurden (Sicherheitsgrenze!)
 *
 * ⚠️ WARUM DIE SICHERHEITSGRENZEN WICHTIG SIND:
 * Ohne Begrenzung könnte ein rekursiver Crawler theoretisch die halbe
 * Website abgrasen – das wäre weder fair gegenüber dem Server noch in
 * unserem Sinne (siehe Hinweise zu Nutzungsbedingungen in der README).
 * MAX_PAGES_TOTAL und MAX_DEPTH sorgen dafür, dass der Lauf überschaubar
 * bleibt. Erhöhe sie nur bewusst und moderat.
 *
 * ⚠️ Die Muster, an denen "Produkt-Seite" vs. "Kategorie-Seite" erkannt
 * werden (PRODUCT_LINK_PATTERNS / CATEGORY_LINK_PATTERNS), sind
 * ungetestete Vermutungen – ich (Claude) konnte die Website-Struktur
 * nicht selbst einsehen. Nach dem ersten Lauf prüfen und ggf. anpassen
 * (siehe README.md, Abschnitt "Selektoren/Muster anpassen").
 *
 * AUSFÜHRUNG:
 *   node discover-products.js
 *
 * Ergebnis: product-urls.json – wird von scrape-markets.js automatisch
 * mitgelesen.
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const { sicherSchreiben } = require("./schreiben.js");
const STORES = require("./stores.config.js");
const { acceptCookieConsent } = require("./cookie-consent.js");

// ── Startseite(n) eintragen – z.B. eine oberste Übersichtsseite ──
const START_PAGES = [
  { store: "aldi",      url: "https://www.aldi-nord.de/sortiment.html" },          // ✅ bestätigt funktionierend
  { store: "aldi_s",    url: "https://www.aldi-sued.de/produkte/dauerhaft-guenstig/k/1588161425467260" }, // ✅ verifiziert erreichbar (25.07.2026); alte URL "/sortiment.html" lieferte 404
  { store: "kaufland",  url: "https://filiale.kaufland.de/sortiment.html?intcid=Home+Marketplace_None_None_Assortment%3ANavi-Marktplatz" },
  { store: "rewe",      url: "https://www.rewe.de/angebote/" },
  { store: "dm",        url: "https://www.dm.de/ausverkauf" }, // ✅ dm hat keine klassischen Wochenangebote, siehe scrape-offer-pages.js
  { store: "rossmann",  url: "https://www.rossmann.de/de/angebote/m/neu-im-sortiment" },
  { store: "edeka",     url: "https://www.edeka24.de/reduzierte-artikel/" }, // echter Online-Shop (EDEKA Südwest), nicht die dezentrale Hauptseite
  { store: "netto",     url: "https://www.netto-online.de/angebote/c-N07" }, // ✅ präzisere, echte Angebots-Kategorieseite
  // Lebensmittel-Seiten von LIDL (27.12.2026 geprüft). Die alte Adresse ".../aktuelle-angebote/s10006803" gibt es nicht mehr.
  { store: "lidl",      url: "https://www.lidl.de/h/alkoholfreies/h10067585" },
  { store: "lidl",      url: "https://www.lidl.de/h/suesswaren-snacks/h10096205" },
  // "penny" bewusst entfernt: shop.penny.de verbietet automatisierten Zugriff
  // ausdrücklich über robots.txt (bestätigt 25.07.2026) – das respektieren wir.
  { store: "norma",     url: "https://www.norma-online.de/de/angebote/" },
  { store: "globus",    url: "https://www.globus.de/sortiment/index.php" }, // allgemeine Sortiments-Übersicht statt Wochenangebote
  { store: "famila",    url: "https://www.famila.de/angebote/" },
  { store: "marktkauf", url: "https://www.marktkauf.de/angebote/" },
  { store: "nahkauf",   url: "https://www.nahkauf.de/angebote/" },
  // "denns" bewusst entfernt: bestätigt kein allgemeiner Online-Shop
  // vorhanden (siehe stores.config.js) – würde nur Zeit/Budget verschwenden.
  { store: "mueller",   url: "https://www.mueller.de/prospekte/" }, // ✅ verifiziert (27.07.2026): echte strukturierte Preise, NICHT /angebote/
  // "real" bewusst ausgelassen: real.de existiert seit 2021 nicht mehr
  // eigenständig, sondern leitet zu kaufland.de weiter (siehe stores.config.js,
  // status "defunct") – wird bereits über den "kaufland"-Eintrag abgedeckt.
];

// ── Sicherheitsgrenzen ──
// Deutlich erhöht, nachdem sich gezeigt hat, dass die Website zuverlässig
// und schnell antwortet (realer Testlauf: 2:52 Min. Gesamtdauer). Damit
// kann jetzt ein Großteil des Kategoriebaums erfasst werden, statt nur
// einer Handvoll Seiten wie beim vorsichtigen Erstversuch.
const MAX_DEPTH = 2;           // 2 Klick-Ebenen tief (Kategorie → Unterkategorie)
const MAX_PAGES_TOTAL = 150;   // bis zu 150 besuchte Seiten insgesamt (alle Märkte zusammen)
const MAX_PAGES_PER_STORE = 15; // zusätzlich: max. Seiten PRO Markt, damit bei 17 Märkten
                                 // nicht die ersten paar (z.B. Aldi) das gesamte Budget
                                 // aufbrauchen und die übrigen Märkte gar nicht drankommen
const MAX_PRODUCTS_TOTAL = 5000; // Sicherheitsgrenze für gesammelte Produkt-URLs (Obergrenze, kein Ziel)
const DELAY_MS = 2000;        // Wartezeit zwischen Seitenaufrufen – schont den Server (bewusst unverändert)

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Muster für Produkt-Seiten (wie in scrape-markets.js/stores.config.js verwendet).
// ⚠️ Für alle Märkte außer ALDI Nord sind das UNGETESTETE VERMUTUNGEN nach
// üblichen Mustern – erwarte, dass viele davon beim ersten Lauf 0 Treffer
// liefern und angepasst werden müssen (siehe README, Abschnitt "Selektoren
// anpassen"). Generische Fallback-Muster (z.B. "/produkt/", "/p/", "/artikel/")
// decken oft mehrere Plattformen gleichzeitig ab.
const PRODUCT_LINK_PATTERNS = {
  aldi: /\/produkt\/.+\.html$/,                    // ✅ bestätigt funktionierend
  aldi_s: /\/produkt\/[\w-]+-\d{6,}$/,               // ✅ verifiziert (25.07.2026): z.B. "/produkt/name-000000000000486241"
  kaufland: /\/produkt\/.+/,
  dm: /\/p\d+\.html$/,
  rossmann: /\/p\/.+/,
  rewe: /\/p\/.+/,
  edeka: /edeka24\.de\/[^/#?]+-\d+\/?$|edeka24\.de\/.+\/p\/.+/,  // edeka24.de-Produktseiten, Muster ungetestet
  netto: /\/(produkt|artikel)\/.+/,
  lidl: /\/p\/.+/,
  // PENNY: Einzelne Angebots-/Produktseiten sehen aus wie
  // "/angebote/top-angebote/coca-cola-fanta-sprite-oder-mezzo-mix" – also
  // GENAU ZWEI Pfad-Segmente nach "/angebote/". Seiten mit nur EINEM
  // Segment (z.B. "/angebote/top-angebote/") sind dagegen echte
  // Kategorien. Bestätigt durch echten Lauf vom 24.07.2026.
  // PENNY: altes Muster (penny.de/angebote/.../...) bleibt als Fallback, plus
  // eine Vermutung für den neuen Online-Shop shop.penny.de (Struktur ungetestet)
  penny: /shop\.penny\.de\/(p|product)\/.+|penny\.de\/angebote\/[^/#?]+\/[^/#?]+\/?(?:[?#].*)?$/,
  norma: /\/(produkt|artikel)\/.+/,
  globus: /\/(produkt|artikel)\/.+/,  // Muster ungetestet für produkte.globus.de-Struktur
  famila: /\/(produkt|artikel)\/.+/,
  marktkauf: /\/(produkt|artikel)\/.+/,
  nahkauf: /\/(produkt|artikel)\/.+/,
  denns: /\/(produkt|artikel)\/.+/,
  mueller: /\/p\/.+/,
};

// Muster für (vermutete) Kategorie-/Unterkategorie-Seiten – bewusst weiter
// gefasst, da wir nicht wissen, wie genau Unterkategorien benannt sind.
// Schließt Produkt-URLs aus, damit nichts doppelt eingeordnet wird.
const CATEGORY_LINK_PATTERNS = {
  aldi: /aldi-nord\.de\/(sortiment|kategorie|c\/).+/,
  aldi_s: /aldi-sued\.de\/produkte\/[\w-]+\/k\/\d+/,  // ✅ verifiziert (25.07.2026): z.B. "/produkte/kaese/k/1588..."
  // Kaufland nutzt teils die Subdomain "filiale.kaufland.de" statt "www." –
  // das Muster unten matcht "kaufland.de/" als Teilstring, funktioniert also
  // unabhängig von der Subdomain. "sortiment" ergänzt (echte URL vom Nutzer).
  kaufland: /kaufland\.de\/(sortiment|kategorie|c\/|angebote).+/,
  rewe: /rewe\.de\/(angebote|kategorie|c\/).+/,
  dm: /dm\.de\/(angebote|kategorie|c\/).+/,
  // Rossmann hat ein Sprachpräfix im Pfad (z.B. "/de/angebote/m/...") –
  // Muster daher nicht direkt an "rossmann.de/" gebunden, sondern sucht die
  // Schlüsselwörter irgendwo im weiteren Pfad.
  rossmann: /rossmann\.de\/.*(angebote|kategorie|sortiment)/,
  edeka: /edeka24\.de\/(nach-marke|kategorie|reduzierte-artikel|c\/).+/,
  netto: /netto-online\.de\/(angebote|kategorie|c\/).+/,
  lidl: /lidl\.de\/(angebote|c\/).+/,
  penny: /shop\.penny\.de\/.+|penny\.de\/(angebote|kategorie|c\/).+/,
  norma: /norma-online\.de\/(angebote|kategorie|c\/).+/,
  globus: /globus\.de\/sortiment\/.+|produkte\.globus\.de\/.+/,
  famila: /famila\.de\/(angebote|kategorie|c\/).+/,
  marktkauf: /marktkauf\.de\/(angebote|kategorie|c\/).+/,
  nahkauf: /nahkauf\.de\/(angebote|kategorie|c\/).+/,
  denns: /biomarkt\.de\/(angebote|kategorie|c\/).+/,
  mueller: /mueller\.de\/(prospekte|angebote|kategorie|c\/).+/,
};

function classify(storeKey, href) {
  const productPattern = PRODUCT_LINK_PATTERNS[storeKey];
  const categoryPattern = CATEGORY_LINK_PATTERNS[storeKey];
  if (productPattern && productPattern.test(href)) return "product";
  if (categoryPattern && categoryPattern.test(href)) return "category";
  return null;
}

async function visitPage(page, url) {
  // "networkidle" scheitert auf vielen modernen Seiten, weil Tracking-/
  // Analytics-Skripte dauerhaft im Hintergrund kommunizieren und die Seite
  // nie komplett zur Ruhe kommt. "domcontentloaded" ist robuster.
  // WICHTIG: nur EIN Versuch mit kurzem Zeitlimit (15s) – schlägt eine Seite
  // fehl, geben wir schnell auf, statt fast das gesamte Zeitbudget mit
  // wiederholten langen Versuchen auf einer einzigen, evtl. blockierten
  // Seite zu verbrennen (siehe Hinweis zu möglichem Bot-Schutz in der README).
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
  await page.waitForTimeout(2000); // Zeit für clientseitiges Nachladen der Inhalte

  // Cookie-Consent-Banner automatisch akzeptieren, falls vorhanden – siehe
  // cookie-consent.js für die Begründung (viele Seiten rendern Inhalte erst
  // NACH Zustimmung, genau das beobachtete Muster bei Kaufland/REWE/Globus).
  await acceptCookieConsent(page);

  // Ein paar Mal scrollen, falls Inhalte per "Infinite Scroll" nachladen
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(500);
  }
  const links = await page.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map(a => a.href));
  // Diagnose-Hilfe: Falls eine Seite NULL Links liefert, könnte das auf einen
  // nicht erkannten Consent-Banner oder eine Bot-Sperre hindeuten – kurzer
  // Hinweis in der Konsole, damit man das beim nächsten Mal gezielt nachschärfen kann.
  if (links.length === 0) {
    const bodyTextLength = await page.evaluate(() => document.body?.innerText?.length || 0);
    console.log(`    ⚠️  0 Links UND nur ${bodyTextLength} Zeichen sichtbarer Text – evtl. Consent-Banner/Bot-Sperre nicht erkannt.`);
  }
  return links;
}

// Entfernt den Anker-/Sprungmarken-Teil einer URL (alles ab "#") – der
// verändert den Seiteninhalt nicht, führt aber ohne Normalisierung dazu,
// dass dieselbe Produktseite mehrfach besucht/gescraped wird (z.B.
// ".../p/123" und ".../p/123#GRP_WARNHINWEISE" wurden bisher als zwei
// verschiedene Produkte gezählt – reine Verschwendung von Zeit/Budget).
function normalizeUrl(url) {
  return url.split("#")[0];
}

// Strengerer Vergleichs-Schlüssel NUR zur Duplikat-Erkennung (nicht für die
// tatsächlich gespeicherte/besuchte URL!): entfernt zusätzlich alle
// Abfrageparameter (?...). Grund: Manche Märkte (z.B. LIDL, Rossmann)
// hängen Tracking-Parameter wie "?fromRecommendation=true&scenario=..."
// an ansonsten identische Produkt-URLs an – ohne diese Zusatzprüfung
// wurde dasselbe Produkt mehrfach als "neu" erkannt und mehrfach
// gespeichert (führte zu doppelten Einträgen mit identischem Preis in
// FoCoSm, siehe Rückmeldung vom 25.07.2026). Die eigentlich gespeicherte
// URL bleibt unverändert vollständig, damit sie weiterhin funktioniert.
function dedupKey(url) {
  return normalizeUrl(url).split("?")[0];
}

async function crawlFromStartPage(page, storeKey, startUrl, stats) {
  const productUrls = new Set();
  const seenProductKeys = new Set(); // für die strengere Duplikat-Prüfung (siehe dedupKey)
  const visitedPages = new Set();
  let frontier = [{ url: startUrl, depth: 0 }];
  let pagesForThisStore = 0;

  while (frontier.length > 0) {
    if (stats.pagesVisited >= MAX_PAGES_TOTAL) {
      console.log(`  ⛔ Globale Sicherheitsgrenze erreicht (${MAX_PAGES_TOTAL} Seiten insgesamt, alle Märkte zusammen) – breche Suche ab.`);
      break;
    }
    if (pagesForThisStore >= MAX_PAGES_PER_STORE) {
      console.log(`  ⛔ Budget für diesen Markt erreicht (${MAX_PAGES_PER_STORE} Seiten) – weiter zum nächsten Markt, damit alle Märkte drankommen.`);
      break;
    }
    if (productUrls.size >= MAX_PRODUCTS_TOTAL) {
      console.log(`  ⛔ Sicherheitsgrenze erreicht (${MAX_PRODUCTS_TOTAL} Produkte) – breche Suche ab.`);
      break;
    }

    const { url: rawUrl, depth } = frontier.shift();
    const url = normalizeUrl(rawUrl);
    if (visitedPages.has(url)) continue;
    visitedPages.add(url);
    stats.pagesVisited++;
    pagesForThisStore++;

    console.log(`  ${"  ".repeat(depth)}→ (Ebene ${depth}) ${url}`);
    let links;
    try {
      links = await visitPage(page, url);
    } catch (err) {
      console.log(`  ${"  ".repeat(depth)}✗ Fehler: ${err.message}`);
      continue;
    }
    await sleep(DELAY_MS);

    const uniqueLinks = [...new Set(links.map(normalizeUrl))];
    let foundProducts = 0, foundCategories = 0;
    for (const href of uniqueLinks) {
      const kind = classify(storeKey, href);
      if (kind === "product" && !seenProductKeys.has(dedupKey(href))) {
        seenProductKeys.add(dedupKey(href));
        productUrls.add(href);
        foundProducts++;
      } else if (kind === "category" && depth < MAX_DEPTH && !visitedPages.has(href)) {
        frontier.push({ url: href, depth: depth + 1 });
        foundCategories++;
      }
    }
    console.log(`  ${"  ".repeat(depth)}  ✓ ${foundProducts} Produkt-Link(s), ${foundCategories} weitere Kategorie-Link(s) gefunden`);
  }

  return [...productUrls];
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

  const stats = { pagesVisited: 0 };
  let allFound = [];

  for (const { store, url } of START_PAGES) {
    const storeInfo = STORES[store];
    console.log(`\n📂 [${storeInfo?.name || store}] Starte Suche ab: ${url}`);
    if (!PRODUCT_LINK_PATTERNS[store]) {
      console.log(`  ⚠️  Kein Produkt-Muster für "${store}" hinterlegt – überspringe.`);
      continue;
    }
    if (!CATEGORY_LINK_PATTERNS[store]) {
      console.log(`  ℹ️  Kein Kategorie-Muster für "${store}" hinterlegt – es wird NUR die Startseite selbst durchsucht (keine Unterkategorien).`);
    }
    const found = await crawlFromStartPage(page, store, url, stats);
    console.log(`  ✅ Insgesamt ${found.length} Produkt-URL(s) für "${storeInfo?.name || store}" gefunden.`);
    allFound = allFound.concat(found.map(u => ({ store, url: u })));
  }

  await browser.close();

  const seen = new Set();
  const deduped = allFound.filter(p => {
    const key = p.store + "|" + p.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  sicherSchreiben("product-urls.json", JSON.stringify(deduped, null, 2));
  console.log(`\n✅ Fertig. ${deduped.length} eindeutige Produkt-URLs gefunden (${stats.pagesVisited} Seiten besucht) → product-urls.json`);
  console.log("   Als Nächstes: node scrape-markets.js (liest product-urls.json automatisch mit ein)");
}

main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
