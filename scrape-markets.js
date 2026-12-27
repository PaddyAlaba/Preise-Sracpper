/**
 * scrape-markets.js  (v3 – 27.12.2026)
 * ─────────────────────────────────────────────────────────────────────
 * Baut den Preis-Katalog (markt-produkte.json) aus den Adressen auf, die
 * discover-products.js in product-urls.json gesammelt hat.
 *
 *  • Bestehende Ergebnisse bleiben erhalten und werden Lauf für Lauf
 *    ergänzt/aufgefrischt (noch nie gelesene zuerst, dann die ältesten).
 *    ⚠️ Genau das fehlte in der Fassung vom 07.08.2026: Sie las
 *    product-urls.json nicht ein und überschrieb den Katalog mit 1 Produkt.
 *  • ALDI Nord und LIDL werden ohne Browser aus den mitgelieferten
 *    Produktdaten gelesen (marktdaten.js), alle anderen per Browser.
 *  • Preise prüft preis.js: Grundpreise („29,95 €/kg") und Pfand zählen nicht.
 *  • Ein Fehlschlag löscht nie ein früheres gutes Ergebnis.
 *  • Zeitbudget statt Abbruch: Nach SCRAPE_BUDGET_MIN Minuten wird gespeichert
 *    und beendet; zusätzlich wird alle 25 Produkte zwischengespeichert.
 *
 * AUSFÜHRUNG:  node scrape-markets.js
 * Optional: SCRAPE_BUDGET_MIN (75), SCRAPE_MAX (900), SCRAPE_DELAY_MS (2000),
 *           SCRAPE_ONLY_STORES (z. B. "aldi,lidl")
 */
const fs = require("fs");
const STORES = require("./stores.config.js");
const { sicherSchreiben } = require("./schreiben.js");
const { parseOfferPrice, euro } = require("./preis.js");
const { katalog, globusAdressen } = require("./katalog.js");
const { fetchHtml, dmUrls, directProduct, productFromJsonLd, fullTitle } = require("./marktdaten.js");

const intEnv = (n, d) => { const v = parseInt(process.env[n], 10); return Number.isFinite(v) ? v : d; };
const CONFIG = {
  budgetMin: intEnv("SCRAPE_BUDGET_MIN", 75), // Schritt-Zeitlimit in scrape.yml: 90 Minuten
  max: intEnv("SCRAPE_MAX", 900),
  delayMs: intEnv("SCRAPE_DELAY_MS", 2000),
  only: (process.env.SCRAPE_ONLY_STORES || "").split(",").map(s => s.trim()).filter(Boolean),
  outFile: process.env.SCRAPE_OUT || "markt-produkte.json",
  urlFile: "product-urls.json",
  maxAgeDays: 45, // Preise, die so lange nicht bestätigt wurden, fliegen raus
};
const DIRECT = new Set(["lidl", "globus", "dm"]);
// Diese Märkte liefert katalog.js vollständig – einzelne Produktseiten sind dort überflüssig
const BY_CATALOG = new Set(["aldi"]);
const BLOCK_LIMIT = 8; // so viele Fehlschläge in Folge → Markt für diesen Lauf überspringen
const sleep = ms => new Promise(r => setTimeout(r, ms));
const keyOf = url => String(url).split(/[?#]/)[0]; // Tracking-Parameter ergeben kein neues Produkt
const isGood = r => !!(r && !r.error && r.price && r.title);

function readJson(file) {
  let raw; try { raw = fs.readFileSync(file, "utf-8"); } catch { return []; }
  const d = JSON.parse(raw); // kaputte Datei: lieber abbrechen als den Katalog überschreiben
  if (!Array.isArray(d)) throw new Error(`${file} ist keine Liste`);
  return d;
}

/** Reihenfolge: je Markt „nie gelesen" vor „am längsten her", Märkte abwechselnd. */
function planBatch(urls, existing, { max = Infinity, only = [] } = {}) {
  const byKey = new Map(existing.map(r => [keyOf(r.url), r])), queues = new Map(), seen = new Set();
  // Auch bekannte Produkte weiter prüfen, die die Suche diesmal nicht gefunden hat
  const known = existing.filter(isGood).map(r => ({ store: Object.keys(STORES).find(k => STORES[k].storeId === r.storeId), url: r.url }));
  for (const p of [...urls, ...known]) {
    const k = keyOf(p.url);
    if (!STORES[p.store] || seen.has(k) || (only.length && !only.includes(p.store))) continue;
    seen.add(k);
    if (!queues.has(p.store)) queues.set(p.store, []);
    const prev = byKey.get(k);
    queues.get(p.store).push({ ...p, at: isGood(prev) ? Date.parse(prev.scrapedAt) || 1 : 0 });
  }
  for (const q of queues.values()) q.sort((a, b) => a.at - b.at);
  const out = [], qs = [...queues.values()];
  while (out.length < max && qs.some(q => q.length)) for (const q of qs) if (q.length && out.length < max) out.push(q.shift());
  return out;
}

/** Neues Ergebnis mit dem alten zusammenführen (Preissenkung merken, Gutes nie durch Fehler ersetzen). */
function mergeResult(prev, next) {
  if (!isGood(next)) return isGood(prev) ? prev : next;
  if (!isGood(prev)) return next;
  const a = parseOfferPrice(prev.price, prev.title), b = parseOfferPrice(next.price, next.title);
  if (a && b && b < a) return { ...next, previousPrice: prev.price, offerDetectedAt: next.scrapedAt };
  if (a && b && a === b && prev.previousPrice) return { ...next, previousPrice: prev.previousPrice, offerDetectedAt: prev.offerDetectedAt };
  return next;
}

/** Fertige Liste: Fehler-Einträge und lange unbestätigte Preise gehören nicht in den Katalog. */
function finalize(map, now = Date.now(), maxAgeDays = CONFIG.maxAgeDays) {
  return [...map.values()].filter(r => isGood(r) && now - Date.parse(r.scrapedAt) < maxAgeDays * 86400000);
}

/** Aus den Preis-Texten einer Seite den Verkaufspreis (und ggf. alten Preis) wählen. */
function pickPrice(cands, title) {
  const list = cands.map(c => ({ ...c, n: parseOfferPrice(c.text.replace(/^UVP:?/i, ""), title) })).filter(c => c.n);
  const i = list.findIndex(c => !c.old);
  if (i < 0) return null;
  const old = [list[i - 1], list[i + 1]].find(c => c?.old && c.n > list[i].n);
  return { price: list[i].n, oldPrice: old?.n || null };
}

// Läuft im Browser
function extractInPage({ sel }) {
  const text = el => (el?.textContent || "").replace(/\s+/g, " ").trim();
  const all = list => { for (const s of list) { try { const e = [...document.querySelectorAll(s)]; if (e.length) return e; } catch {} } return []; };
  const h1 = document.querySelector("h1");
  // Durchgestrichen: das Element selbst, ein Eltern-<s>/<del> oder – häufig – ein Kind, das den ganzen Preis enthält
  const lined = e => e.matches("s,del") || getComputedStyle(e).textDecorationLine.includes("line-through");
  const struck = e => /^UVP/i.test(text(e)) || lined(e) || !!e.closest("s,del") || [...e.querySelectorAll("*")].some(c => lined(c) && text(c) === text(e));
  const after = el => !h1 || !!(h1.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  let els = all([...(sel.price || []), "[data-testid*='price']", ".price", "[class*='price']"]).filter(after);
  if (!els.length) els = [...document.querySelectorAll("body *")].filter(e => !e.children.length && /\d[.,]\d{2}\s?€/.test(e.textContent) && after(e));
  const img = all([...(sel.image || []), "main img", ".product-image img", "picture img"])[0];
  const body = document.body?.textContent || "";
  return {
    title: text(h1) || null, image: img ? img.currentSrc || img.src : null,
    cands: els.slice(0, 6).map(e => ({ text: text(e).slice(0, 200), old: struck(e) })),
    storage: body.match(/(gekühlt(?:es)?\s*Produkt|Kühlung erforderlich|bei\s*\+?\d+\s?°?C\s*(?:bis|-)\s*\+?\d+\s?°?C\s*lagern)/i)?.[0] || null,
  };
}

async function browserProduct(getPage, store, url) {
  const { acceptCookieConsent } = require("./cookie-consent.js");
  const page = await getPage();
  const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
  if (res && res.status() >= 400) throw new Error(`HTTP ${res.status()}`);
  await page.waitForTimeout(1500);
  await acceptCookieConsent(page);
  const ld = productFromJsonLd(await page.content());
  const dom = await page.evaluate(extractInPage, { sel: store.selectors || {} });
  const title = ld?.name ? fullTitle(ld.brand, ld.name, "") : dom.title;
  const seen = pickPrice(dom.cands, title);
  const price = ld?.price || seen?.price;
  // Alten Preis nur glauben, wenn der sichtbare Verkaufspreis zu den Produktdaten passt
  const oldPrice = seen?.oldPrice && Math.abs(seen.price - price) < 0.005 ? seen.oldPrice : null;
  return { title, price: price ? euro(price) : null, oldPrice: oldPrice ? euro(oldPrice) : null,
    discountPercent: oldPrice ? Math.round((1 - price / oldPrice) * 100) : null, image: ld?.image || dom.image, variants: [], storage: dom.storage };
}

async function main() {
  const started = Date.now(), existing = readJson(CONFIG.outFile), results = new Map(existing.map(r => [keyOf(r.url), r]));
  // 1) Ganze Sortimentsseiten (viele Preise je Abruf)
  if (!CONFIG.only.length) for (const r of await katalog()) results.set(keyOf(r.url), mergeResult(results.get(keyOf(r.url)), r));
  // 2) Übrige Märkte Produkt für Produkt
  const globus = !CONFIG.only.length || CONFIG.only.includes("globus") ? await globusAdressen().catch(() => []) : [];
  const dm = !CONFIG.only.length || CONFIG.only.includes("dm") ? await fetchHtml("https://www.dm.de/product-sitemap.xml").then(dmUrls).catch(e => { console.log(`✗ [dm] Sitemap: ${e.message}`); return []; }) : [];
  if (dm.length) console.log(`🔎 [dm] ${dm.length} dmBio-Adressen gefunden`);
  const urls = [...globus.map(url => ({ store: "globus", url })), ...dm.map(url => ({ store: "dm", url })), ...readJson(CONFIG.urlFile).filter(p => !BY_CATALOG.has(p.store))];
  const batch = planBatch(urls, existing.filter(r => !BY_CATALOG.has(Object.keys(STORES).find(k => STORES[k].storeId === r.storeId))), CONFIG);
  console.log(`📋 ${urls.length} Adressen, ${existing.length} Produkte im Katalog, dieser Lauf: bis zu ${batch.length} (max. ${CONFIG.budgetMin} Min.)`);
  const save = () => { const l = finalize(results); sicherSchreiben(CONFIG.outFile, `[\n${l.map(x => JSON.stringify(x)).join(",\n")}\n]\n`); return l; };

  let browser = null, page = null;
  const getPage = async () => {
    if (page) return page;
    browser = await require("playwright").chromium.launch({ headless: true });
    const ctx = await browser.newContext({ locale: "de-DE", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" });
    return (page = await ctx.newPage());
  };

  const stats = {}, row = k => (stats[k] ??= { ok: 0, fehler: 0, folge: 0, grund: {} });
  let done = 0;
  for (const { store: key, url } of batch) {
    if ((Date.now() - started) / 60000 > CONFIG.budgetMin) { console.log("⏱️  Zeitbudget erreicht – der Rest folgt im nächsten Lauf."); break; }
    const s = row(key), store = STORES[key];
    if (s.folge >= BLOCK_LIMIT) continue;
    let r = { store: store.name, storeId: store.storeId, url, scrapedAt: new Date().toISOString(), storeStatus: store.status };
    try {
      const data = (DIRECT.has(key) ? await directProduct(key, url) : null) || await browserProduct(getPage, store, url);
      if (!data.price) throw new Error("kein eindeutiger Preis");
      if (!data.title) throw new Error("kein Name");
      r = { ...r, ...data }; s.ok++; s.folge = 0;
      console.log(`✓ [${store.name}] ${r.title}: ${r.price}${r.oldPrice ? ` (vorher ${r.oldPrice})` : ""}`);
    } catch (e) {
      const why = e.message.split("\n")[0].slice(0, 80);
      r.error = why; s.fehler++; s.folge++; s.grund[why] = (s.grund[why] || 0) + 1;
      if (/HTTP 40[4]|HTTP 410/.test(why)) { results.delete(keyOf(url)); s.folge = 0; } // Artikel gibt es nicht mehr
      if (s.folge === BLOCK_LIMIT) console.log(`⛔ [${store.name}] ${BLOCK_LIMIT} Fehlschläge in Folge (${why}) – für diesen Lauf übersprungen.`);
    }
    if (isGood(r) || results.has(keyOf(url))) results.set(keyOf(url), mergeResult(results.get(keyOf(url)), r));
    if (++done % 25 === 0) save();
    await sleep(CONFIG.delayMs + Math.random() * 1000);
  }
  if (browser) await browser.close();

  const list = save();
  if (!CONFIG.only.length) require("./verlauf.js").verlaufSpeichern(list);
  console.log(`\n✅ Katalog: ${list.length} Produkte (vorher ${existing.length}), ${list.filter(r => r.oldPrice || r.previousPrice).length} reduziert`);
  for (const [k, s] of Object.entries(stats)) console.log(`   ${STORES[k].name}: ${s.ok} gelesen, ${s.fehler} Fehler ${s.fehler ? JSON.stringify(s.grund) : ""}`);
}

module.exports = { planBatch, mergeResult, finalize, pickPrice, keyOf };
if (require.main === module) main().catch(e => { console.error("Unerwarteter Fehler:", e); process.exit(1); });
