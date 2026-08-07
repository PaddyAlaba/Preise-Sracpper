/**
 * scrape-markets.js  (v2 – erweitert)
 * ─────────────────────────────────────────────────────────────────────
 * Liest Produktdaten (Preis, Bild, Sorten, Lagerhinweis) von den in
 * stores.config.js konfigurierten Märkten aus.
 *
 * NEU in v2:
 *  • KATEGORIE-SCRAPING: Statt jede Produkt-URL einzeln zu pflegen, kann
 *    pro Markt eine oder mehrere Kategorie-/Übersichtsseiten angegeben
 *    werden. Der Scraper sammelt die Produktlinks dort automatisch ein
 *    (store.selectors.productLink + store.categoryUrls in stores.config.js).
 *  • RETRY MIT BACKOFF: Jede Seite wird bei Fehlern mehrfach versucht.
 *  • WEITERLAUFEN BEI FEHLERN: Ein kaputtes Produkt/Markt stoppt nie den
 *    ganzen Lauf – Fehler werden gesammelt und am Ende berichtet.
 *  • LIMITS & HÖFLICHKEIT: Konfigurierbares Delay + Jitter, max. Produkte
 *    pro Markt, damit die Server geschont werden.
 *  • CONFIG PER UMGEBUNG: Über Umgebungsvariablen steuerbar (praktisch für
 *    GitHub Actions), ohne den Code zu ändern.
 *
 * ⚠️ EHRLICHER HINWEIS zu den Selektoren:
 *    Für 17 der 18 Märkte sind die Selektoren in stores.config.js
 *    unverifizierte Platzhalter. „Mehr Produkte" bringt erst dann etwas,
 *    wenn die Selektoren für den jeweiligen Markt echt stimmen. Prüfe sie
 *    im Browser (Rechtsklick → Untersuchen) und setze status:"verified".
 *
 * AUSFÜHRUNG:
 *   node scrape-markets.js
 *   (optional gesteuert über Umgebungsvariablen, siehe CONFIG unten)
 *
 * Ergebnis: markt-produkte.json
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const STORES = require("./stores.config.js");

// ── CONFIG (per Umgebungsvariablen überschreibbar) ───────────────────
const CONFIG = {
  delayMs: intEnv("SCRAPE_DELAY_MS", 3000),          // Pause zwischen Abrufen
  jitterMs: intEnv("SCRAPE_JITTER_MS", 1500),        // zufälliger Zusatz (0..jitter)
  maxRetries: intEnv("SCRAPE_MAX_RETRIES", 3),       // Wiederholungen bei Fehler
  maxProductsPerStore: intEnv("SCRAPE_MAX_PER_STORE", 40), // 0 = unbegrenzt
  navTimeoutMs: intEnv("SCRAPE_NAV_TIMEOUT_MS", 30000),
  onlyStores: (process.env.SCRAPE_ONLY_STORES || "").split(",").map(s => s.trim()).filter(Boolean),
  includeUnclear: boolEnv("SCRAPE_INCLUDE_UNCLEAR", false),
  outFile: process.env.SCRAPE_OUT || "markt-produkte.json",
};

function intEnv(name, def) { const v = parseInt(process.env[name], 10); return Number.isFinite(v) ? v : def; }
function boolEnv(name, def) { const v = process.env[name]; return v == null ? def : /^(1|true|yes|ja)$/i.test(v); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function politeDelay() { return sleep(CONFIG.delayMs + Math.floor(Math.random() * CONFIG.jitterMs)); }

// ── Manuelle Einzel-Produkte (weiterhin möglich, optional) ───────────
const PRODUCTS_TO_SCRAPE = [
  { store: "aldi", url: "https://www.aldi-nord.de/produkt/oesterreichische-kaesespezialitaet-9319.html" },
];

// Generische Fallback-Selektoren (letzter Versuch je Feld).
const GENERIC_FALLBACK = {
  price: [".price", "[class*='price']", "[data-testid*='price']"],
  image: ["main img", ".product-image img", "picture img"],
  variants: ["li"],
  storage: [],
};

// Läuft im BROWSER-Kontext (via page.evaluate).
function buildExtractorScript() {
  return function extract(selectors, fallback) {
    const text = (el) => (el ? el.textContent.trim().replace(/\s+/g, " ") : null);
    function firstMatch(list) {
      for (const sel of (list || [])) { try { const el = document.querySelector(sel); if (el) return el; } catch {} }
      return null;
    }
    function allMatches(list) {
      for (const sel of (list || [])) { try { const els = document.querySelectorAll(sel); if (els.length) return Array.from(els); } catch {} }
      return [];
    }
    let priceEl = firstMatch(selectors.price) || firstMatch(fallback.price);
    let price = text(priceEl);
    if (!price) {
      const all = Array.from(document.querySelectorAll("body *"));
      const cand = all.find(el => el.children.length === 0 && /^\d+[.,]\d{2}\s?€$/.test(el.textContent.trim()));
      price = text(cand);
    }
    let imgEl = firstMatch(selectors.image) || firstMatch(fallback.image);
    const image = imgEl ? (imgEl.currentSrc || imgEl.src) : null;
    let variantEls = allMatches(selectors.variants);
    let variants = variantEls.map(el => text(el)).filter(Boolean);
    if (variants.length === 0) {
      const descEl = document.querySelector(".product-description") || document.querySelector("main");
      const fullText = text(descEl) || "";
      const matches = fullText.match(/[A-ZÄÖÜ][a-zäöüß]+(?:\s[A-ZÄÖÜ][a-zäöüß]+)*,\s*\d+\s?g/g);
      if (matches) variants = matches;
    }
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

// Sammelt Produktlinks aus einer Kategorie-/Übersichtsseite.
async function collectProductLinks(page, store) {
  const linkSelectors = store.selectors.productLink || ["a[href*='/produkt/']", "a[href*='/p/']"];
  const links = await page.evaluate((sels) => {
    const out = new Set();
    for (const sel of sels) {
      try { document.querySelectorAll(sel).forEach(a => { const href = a.getAttribute("href"); if (href) out.add(href); }); } catch {}
    }
    return Array.from(out);
  }, linkSelectors);
  const abs = [];
  const seen = new Set();
  const baseDomain = (store.domain || "").replace(/^www\./, "").split("/")[0];
  for (const href of links) {
    try {
      const u = new URL(href, `https://www.${store.domain}`);
      if (baseDomain && !u.hostname.includes(baseDomain)) continue; // Fremdlinks raus
      const clean = u.origin + u.pathname;
      if (!seen.has(clean)) { seen.add(clean); abs.push(clean); }
    } catch {}
  }
  return abs;
}

// URL mit Retry+Backoff laden.
async function gotoWithRetry(page, url) {
  let lastErr;
  for (let attempt = 1; attempt <= CONFIG.maxRetries; attempt++) {
    try {
      await page.goto(url, { waitUntil: "networkidle", timeout: CONFIG.navTimeoutMs });
      return true;
    } catch (err) {
      lastErr = err;
      if (attempt < CONFIG.maxRetries) {
        const backoff = 1000 * attempt + Math.floor(Math.random() * 1000);
        console.log(`    ⟳ Versuch ${attempt} fehlgeschlagen (${err.message.split("\n")[0]}) – warte ${backoff}ms`);
        await sleep(backoff);
      }
    }
  }
  throw lastErr;
}

async function scrapeProduct(page, store, url, extractFn) {
  await gotoWithRetry(page, url);
  await page.waitForTimeout(1200);
  const data = await page.evaluate(
    ({ selectors, fallback, fnStr }) => {
      const fn = new Function("return " + fnStr)();
      return fn(selectors, fallback);
    },
    { selectors: store.selectors, fallback: GENERIC_FALLBACK, fnStr: extractFn.toString() }
  );
  return {
    store: store.name, storeId: store.storeId, url,
    scrapedAt: new Date().toISOString(), storeStatus: store.status, ...data,
  };
}

// Aufgabenliste bauen: Kategorie-Seiten einsammeln + manuelle URLs.
async function buildTaskList(page, storeKeys) {
  const tasks = [];
  const errors = [];
  for (const key of storeKeys) {
    const store = STORES[key];
    if (!store) { errors.push(`Unbekannter Markt "${key}"`); continue; }
    const cats = store.categoryUrls || [];
    if (!cats.length) continue;
    console.log(`\n📂 [${store.name}] ${cats.length} Kategorie-Seite(n) …`);
    for (const catUrl of cats) {
      try {
        await gotoWithRetry(page, catUrl);
        await page.waitForTimeout(1000);
        let links = await collectProductLinks(page, store);
        if (CONFIG.maxProductsPerStore > 0) links = links.slice(0, CONFIG.maxProductsPerStore);
        console.log(`   → ${links.length} Produktlink(s) gefunden`);
        for (const url of links) tasks.push({ storeKey: key, url });
        await politeDelay();
      } catch (err) {
        errors.push(`[${store.name}] Kategorie ${catUrl}: ${err.message.split("\n")[0]}`);
        console.log(`   ✗ Kategorie-Seite fehlgeschlagen: ${err.message.split("\n")[0]}`);
      }
    }
  }
  for (const { store, url } of PRODUCTS_TO_SCRAPE) {
    if (storeKeys.includes(store)) tasks.push({ storeKey: store, url });
  }
  const seen = new Set();
  const deduped = tasks.filter(t => { const k = `${t.storeKey}|${t.url}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { tasks: deduped, errors };
}

function selectStoreKeys() {
  let keys = Object.keys(STORES);
  const withWork = new Set([
    ...keys.filter(k => (STORES[k].categoryUrls || []).length),
    ...PRODUCTS_TO_SCRAPE.map(p => p.store),
  ]);
  keys = keys.filter(k => withWork.has(k));
  if (!CONFIG.includeUnclear) {
    keys = keys.filter(k => !["unclear", "defunct"].includes(STORES[k].type) && !["unclear", "defunct"].includes(STORES[k].status));
  }
  if (CONFIG.onlyStores.length) keys = keys.filter(k => CONFIG.onlyStores.includes(k));
  return keys;
}

async function main() {
  const startedAt = Date.now();
  const storeKeys = selectStoreKeys();
  console.log("🛒 FoCoSm Scraper v2");
  console.log(`   Märkte in dieser Runde: ${storeKeys.length ? storeKeys.join(", ") : "— keine —"}`);
  console.log(`   Delay ${CONFIG.delayMs}ms (+≤${CONFIG.jitterMs}ms), Retries ${CONFIG.maxRetries}, max/Markt ${CONFIG.maxProductsPerStore || "∞"}`);

  if (!storeKeys.length) {
    console.log("\n⚠️  Keine Märkte mit Kategorie-URLs oder manuellen Produkten konfiguriert.");
    console.log("    Trage in stores.config.js bei einem Markt categoryUrls + selectors.productLink ein.");
    fs.writeFileSync(CONFIG.outFile, JSON.stringify([], null, 2), "utf-8");
    return;
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();
  const extractFn = buildExtractorScript();

  const results = [];
  const errors = [];
  const { tasks, errors: taskErrors } = await buildTaskList(page, storeKeys);
  errors.push(...taskErrors);
  console.log(`\n🧾 ${tasks.length} Produktseite(n) insgesamt zu scrapen.\n`);

  let done = 0;
  for (const { storeKey, url } of tasks) {
    const store = STORES[storeKey];
    done++;
    console.log(`→ [${done}/${tasks.length}] [${store.name}] ${url}`);
    try {
      const data = await scrapeProduct(page, store, url, extractFn);
      results.push(data);
      console.log(`  ✓ Preis: ${data.price ?? "— nicht gefunden —"} | Sorten: ${data.variants.length} | Lager: ${data.storage ?? "—"}`);
    } catch (err) {
      const msg = err.message.split("\n")[0];
      errors.push(`[${store.name}] ${url}: ${msg}`);
      results.push({ store: store.name, storeId: store.storeId, url, error: msg, scrapedAt: new Date().toISOString() });
      console.log(`  ✗ Fehler: ${msg}`);
    }
    await politeDelay();
  }

  await browser.close();
  fs.writeFileSync(CONFIG.outFile, JSON.stringify(results, null, 2), "utf-8");

  const ok = results.filter(r => !r.error && r.price).length;
  const noprice = results.filter(r => !r.error && !r.price).length;
  const failed = results.filter(r => r.error).length;
  const secs = ((Date.now() - startedAt) / 1000).toFixed(0);
  console.log(`\n────────── Zusammenfassung (${secs}s) ──────────`);
  console.log(`✅ mit Preis:        ${ok}`);
  console.log(`⚠️  ohne Preis:       ${noprice}  (Selektoren prüfen)`);
  console.log(`✗ Fehler:            ${failed}`);
  console.log(`→ Datei:             ${CONFIG.outFile} (${results.length} Einträge)`);
  if (errors.length) {
    console.log(`\nFehlerdetails (${errors.length}):`);
    for (const e of errors.slice(0, 20)) console.log(`  • ${e}`);
    if (errors.length > 20) console.log(`  … und ${errors.length - 20} weitere`);
  }
}

main().catch(err => { console.error("Unerwarteter Fehler:", err); process.exit(1); });
