/**
 * marktdaten.js
 * ─────────────────────────────────────────────────────────────────────
 * Liest Produkte und Angebote aus den DATEN, die ALDI Nord und LIDL in
 * ihren Seiten selbst mitliefern (schema.org-Produktdaten bzw. eingebettetes
 * JSON), statt Preise aus dem sichtbaren Text zu erraten.
 * Geprüft am 27.12.2026 mit echten Seiten.
 * ─────────────────────────────────────────────────────────────────────
 */
const https = require("node:https");
const zlib = require("node:zlib");
const { euro } = require("./preis.js");

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "de-DE,de;q=0.9",
};
const clean = t => String(t ?? "").replace(/[\s\u00a0]+/g, " ").trim();
const num = v => { const n = typeof v === "number" ? v : parseFloat(v); return Number.isFinite(n) && n > 0 ? n : null; };
const isoDay = sec => (sec ? new Date(sec * 1000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) : null);
const unescapeHtml = s => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// Bewusst https statt fetch(): LIDL schickt über 16 KB Kopfzeilen, daran bricht fetch() ab
// („Headers Overflow", festgestellt am 27.12.2026).
function fetchHtml(url, timeoutMs = 25000, hops = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { ...HEADERS, "Accept-Encoding": "gzip" }, maxHeaderSize: 128 * 1024 }, res => {
      const c = res.statusCode;
      if (c >= 300 && c < 400 && res.headers.location) {
        res.resume();
        const to = new URL(res.headers.location, url);
        if (hops <= 0 || to.protocol !== "https:") return reject(new Error("zu viele Weiterleitungen"));
        return fetchHtml(to.href, timeoutMs, hops - 1).then(resolve, reject);
      }
      if (c !== 200) { res.resume(); return reject(new Error(`HTTP ${c}`)); }
      const body = res.headers["content-encoding"] === "gzip" ? res.pipe(zlib.createGunzip()) : res, parts = [];
      body.on("data", d => parts.push(d)).on("end", () => resolve(Buffer.concat(parts).toString("utf-8"))).on("error", reject);
      res.on("error", reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("Zeitüberschreitung")));
    req.on("error", reject);
  });
}

// Alle Objekte eines JSON-Baums, auch wenn Teile davon als Text verschachtelt sind
function* walk(o) {
  if (Array.isArray(o)) { for (const v of o) yield* walk(v); return; }
  if (o && typeof o === "object") { yield o; for (const v of Object.values(o)) yield* walk(v); return; }
  if (typeof o === "string" && o.length > 100 && /^[[{]/.test(o)) { let j; try { j = JSON.parse(o); } catch { return; } yield* walk(j); }
}

/* ── schema.org-Produkt (eine Produktseite) ───────────────────────── */
function productFromJsonLd(html) {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    for (const o of walk(j)) {
      if (![].concat(o["@type"] || []).includes("Product")) continue;
      const offer = [].concat(o.offers || []).find(x => num(x?.price ?? x?.lowPrice));
      if (!offer || (offer.priceCurrency && offer.priceCurrency !== "EUR")) continue;
      return { name: clean(o.name), brand: clean(o.brand?.name || (typeof o.brand === "string" ? o.brand : "")),
        price: num(offer.price ?? offer.lowPrice), image: [].concat(o.image || [])[0] || null };
    }
  }
  return null;
}

// Marke voranstellen, wenn sie nicht schon im Namen steckt; Größe anhängen, wenn vorhanden
function fullTitle(brand, name, unit) {
  const b = /^keine marke/i.test(clean(brand)) ? "" : clean(brand).replace(/[®™]/g, ""), n = clean(name).replace(/[®™]/g, ""), u = clean(unit);
  const t = b && !n.toLowerCase().includes(b.toLowerCase()) ? `${b} ${n}` : n;
  return /\d/.test(u) && !/z\. ?B\./i.test(u) && !t.toLowerCase().includes(u.toLowerCase()) ? `${t}, ${u}` : t;
}

/* ── ALDI Nord: eingebettete Artikeldaten ─────────────────────────── */
function aldiNordItems(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  let data; try { data = JSON.parse(m[1]); } catch { return []; }
  const items = new Map();
  for (const o of walk(data)) {
    const p = o.currentPrice, price = num(p?.priceValue);
    if (!price || !o.name || !o.productSlug || items.has(o.productSlug)) continue; // Preis 0 = „ab 18"-Artikel ohne Preis
    const strike = num(p.strikePrice?.strikePriceValue);
    items.set(o.productSlug, {
      id: String(o.objectID || ""), title: fullTitle(o.brandName, o.name, o.salesUnit), price,
      oldPrice: strike && strike > price ? strike : null,
      oldPriceType: strike && strike > price ? clean(p.strikePrice.strikePriceLabel) || null : null,
      validFrom: isoDay(p.validFrom), validUntil: isoDay(p.validUntil),
      image: (o.assets || []).find(a => a.type === "primary")?.url || null,
      url: `https://www.aldi-nord.de/produkt/${o.productSlug}.html`,
      cooled: !!o.isCooling, isOffer: (o.categoryIDs || []).includes("Angebote") || o.mainCategoryID === "Angebote",
    });
  }
  return [...items.values()];
}

/* ── LIDL: Aktionsseiten („…-ab-28-12/a10109384") und ihre Kacheln ── */
// Adressen mit diesen Parametern sind laut robots.txt nicht für Automaten gedacht
const LIDL_BLOCKED = /[?&](?:offset|idsOnly|productsOnly|id|pageId|advisor|sort|q)=/i;
function lidlCampaignLinks(html) {
  const out = new Set();
  for (const m of html.matchAll(/href="([^"]+)"/g)) {
    const h = unescapeHtml(m[1]);
    if (/\/c\/(?:[\w-]+\/)?[\w-]*-ab-\d{1,2}-\d{1,2}\/a\d+/.test(h) && !LIDL_BLOCKED.test(h)) out.add(new URL(h, "https://www.lidl.de").href.split(/[?#]/)[0]);
  }
  return [...out];
}
function lidlTiles(html) {
  const items = new Map();
  for (const m of html.matchAll(/data-grid(?:-data|box-impression)="([^"]+)"/g)) {
    let t = unescapeHtml(m[1]); if (/^%7B|^%5B/i.test(t)) { try { t = decodeURIComponent(t); } catch { continue; } }
    let j; try { j = JSON.parse(t); } catch { continue; }
    for (const o of [].concat(j)) {
      const price = num(o?.price?.price);
      // variantsHaveDifferentPrices: „ab"-Preis, kein eindeutiger Artikelpreis
      if (!price || !o.canonicalUrl || o.price.variantsHaveDifferentPrices || (o.price.currencyCode || "EUR") !== "EUR") continue;
      const old = num(o.price.discount?.deletedPrice) || num(o.price.oldPrice);
      const until = Date.parse(o.price.endDate || "") / 1000 || null;
      items.set(o.canonicalUrl, {
        id: String(o.productId || ""), title: fullTitle(o.brand?.showBrand === false ? "" : o.brand?.name, o.title, ""), price,
        oldPrice: old && old > price ? old : null,
        oldPriceType: old && old > price && o.price.discount?.fromRecommendedPrice ? "UVP" : null,
        validFrom: isoDay(o.storeStartDate), validUntil: isoDay(until), image: o.image || null,
        url: new URL(o.canonicalUrl, "https://www.lidl.de").href,
      });
    }
  }
  return [...items.values()];
}

/* ── In das Format von prospekt-angebote.json ─────────────────────── */
function toOffer(store, storeId, i) {
  return {
    store, storeId, title: i.title, url: i.url, image: i.image, price: euro(i.price),
    oldPrice: i.oldPrice ? euro(i.oldPrice) : null, oldPriceType: i.oldPriceType,
    discountPercent: i.oldPrice ? Math.round((1 - i.price / i.oldPrice) * 100) : null,
    validFrom: i.validFrom, validUntil: i.validUntil, scrapedAt: new Date().toISOString(), branch: null, plz: null,
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Alle direkt lesbaren Angebote. Ein Fehler bei einem Markt stoppt den anderen nicht. */
async function directOffers({ log = console.log, delayMs = 3000, get = fetchHtml } = {}) {
  const today = isoDay(Date.now() / 1000), out = [];
  const add = (store, id, items) => {
    const fresh = items.filter(i => !i.validUntil || i.validUntil >= today);
    out.push(...fresh.map(i => toOffer(store, id, i)));
    return `${fresh.length} Artikel, ${fresh.filter(i => i.oldPrice).length} mit altem Preis`;
  };
  try {
    log(`✅ [ALDI Nord] ${add("ALDI Nord", "aldi", aldiNordItems(await get("https://www.aldi-nord.de/angebote.html")).filter(i => i.isOffer))}`);
  } catch (e) { log(`✗ [ALDI Nord] ${e.message}`); }
  try {
    const links = lidlCampaignLinks(await get("https://www.lidl.de/")), items = new Map();
    log(`📂 [LIDL] ${links.length} Aktionsseite(n)`);
    for (const u of links) {
      await sleep(delayMs);
      try { for (const i of lidlTiles(await get(u))) items.set(i.url, i); } catch (e) { log(`  ✗ ${u}: ${e.message}`); }
    }
    log(`✅ [LIDL] ${add("LIDL", "lidl", [...items.values()])}`);
  } catch (e) { log(`✗ [LIDL] ${e.message}`); }
  return out;
}

/** Produktseite ohne Browser lesen (ALDI Nord, LIDL). null = keine Daten → Browser versuchen. */
async function directProduct(storeKey, url, get = fetchHtml) {
  const html = await get(url), ld = productFromJsonLd(html);
  if (storeKey === "aldi") {
    const id = url.match(/-(\d+)\.html/)?.[1], i = aldiNordItems(html).find(x => x.id === id || x.url === url);
    if (i) return { title: i.title, price: euro(i.price), oldPrice: i.oldPrice ? euro(i.oldPrice) : null, discountPercent: null, image: ld?.image || i.image, variants: [], storage: i.cooled ? "Gekühltes Produkt" : null };
  }
  if (!ld?.name) return null;
  return { title: fullTitle(ld.brand, ld.name, ""), price: euro(ld.price), oldPrice: null, discountPercent: null, image: ld.image, variants: [], storage: null };
}

module.exports = { productFromJsonLd, aldiNordItems, lidlCampaignLinks, lidlTiles, directOffers, directProduct, fullTitle, fetchHtml };
