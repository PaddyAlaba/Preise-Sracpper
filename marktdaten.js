/**
 * marktdaten.js
 * ─────────────────────────────────────────────────────────────────────
 * Liest Produkte und Angebote aus den DATEN, die ALDI Nord, ALDI Süd, LIDL,
 * Kaufland und PENNY in ihren Seiten selbst mitliefern (schema.org-Produktdaten bzw. eingebettetes
 * JSON), statt Preise aus dem sichtbaren Text zu erraten.
 * Geprüft am 27.12.2026 mit echten Seiten.
 * ─────────────────────────────────────────────────────────────────────
 */
const https = require("node:https");
const zlib = require("node:zlib");
const { euro } = require("./preis.js");
const { packBits, kauflandZuordnen, kauflandAuswahl } = require("./filialen.js");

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
function fetchHtml(url, { cookie = null, timeoutMs = 25000, hops = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { ...HEADERS, "Accept-Encoding": "gzip", ...(cookie ? { Cookie: cookie } : {}) }, maxHeaderSize: 128 * 1024 }, res => {
      const c = res.statusCode;
      if (c >= 300 && c < 400 && res.headers.location) {
        res.resume();
        const to = new URL(res.headers.location, url);
        if (hops <= 0 || to.protocol !== "https:") return reject(new Error("zu viele Weiterleitungen"));
        return fetchHtml(to.href, { cookie: to.host === new URL(url).host ? cookie : null, timeoutMs, hops: hops - 1 }).then(resolve, reject);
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

/* ── Kaufland: Angebotsübersicht mit eingebetteten Daten ──────────── */
const KAUFLAND_URL = "https://filiale.kaufland.de/angebote/uebersicht.html";
const amount = t => { const m = String(t ?? "").replace(/(\d)-(\d\d)(?!\d)/, "$1.$2").match(/\d+(?:[.,]\d{1,2})?/); return m ? num(m[0].replace(",", ".")) : null; };
// JSON-Objekt ab einer Position ausschneiden (dahinter folgt weiterer Skripttext)
function jsonAt(text, from) {
  let depth = 0, str = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) { try { return JSON.parse(text.slice(from, i + 1)); } catch { return null; } }
  }
  return null;
}
/** Alle Filialen: die Seite liefert je Filiale eine Nummernliste; volle Seiten nur für Artikel, die sonst fehlen. */
async function kauflandOffers(get, { filialen, cache, delayMs, log, budgetMs = 30 * 60000 }) {
  const basis = kauflandItems(await get(KAUFLAND_URL));
  if (!filialen.length) return basis;
  const frisch = cache?.at && Date.now() - cache.at < 4 * DAY && cache.anzahl === filialen.length && basis.every(i => cache.nummern[i.id]);
  if (frisch) { log("  📄 [Kaufland] Filialzuordnung aus dem letzten Lauf übernommen"); return kauflandZuordnen(basis, cache.seiten, cache.nummern, filialen); }
  const ende = Date.now() + budgetMs, listen = new Array(filialen.length).fill(null);
  let fehlerReihe = 0;
  for (const [n, f] of filialen.entries()) {
    if (Date.now() > ende || fehlerReihe >= 8) break;
    await sleep(delayMs / 4);
    try { listen[n] = new Set(JSON.parse(await get(`https://filiale.kaufland.de/.kloffers.storeName=DE${f[3]}.json`)).map(o => String(o.klNr))); if (!listen[n].size) listen[n] = null; fehlerReihe = 0; } catch { fehlerReihe++; }
  }
  const gelesen = listen.filter(Boolean).length, seiten = [];
  // dazu verteilte Stichproben, weil einzelne Preise regional abweichen
  const probe = filialen.map((_, n) => n).filter(n => listen[n] && n % Math.ceil(filialen.length / 12) === 0);
  for (const n of new Set([...kauflandAuswahl(new Set(basis.map(i => i.id)), listen, 40), ...probe])) {
    await sleep(delayMs);
    try { seiten.push({ n, items: kauflandItems(await get(KAUFLAND_URL, { cookie: `x-aem-variant=DE${filialen[n][3]}` })) }); } catch { /* nächste */ }
  }
  log(`  📄 [Kaufland] ${gelesen} von ${filialen.length} Filialen zugeordnet, ${seiten.length} Filialseiten zusätzlich gelesen`);
  const nummern = {};
  if (gelesen) for (const id of new Set([...basis, ...seiten.flatMap(s => s.items)].map(i => i.id))) nummern[id] = packBits(filialen.length, n => !listen[n] || listen[n].has(id));
  if (gelesen >= filialen.length * 0.97 && cache) Object.assign(cache, { at: Date.now(), anzahl: filialen.length, nummern, seiten });
  return kauflandZuordnen(basis, seiten, nummern, filialen);
}
function kauflandItems(html) {
  const items = new Map();
  for (const m of html.matchAll(/window\.SSR\[[^\]]+\]\s*=\s*(?=\{)/g)) {
    const cycles = jsonAt(html, m.index + m[0].length)?.props?.offerData?.cycles;
    for (const o of (cycles || []).flatMap(c => c.categories || []).flatMap(c => c.offers || [])) {
      const normal = num(o.price), card = amount(o.loyaltyFormattedPrice), price = normal || card;
      const name = clean(o.subtitle || o.title), key = `${o.klNr}|${o.salesFrom}|${price}`;
      if (!price || !name || items.has(key)) continue;
      const old = amount(normal ? o.formattedOldPrice : o.loyaltyFormattedOldPrice);
      // „4 Stück" zum Preis von 3 €: Menge gehört in den Namen, sonst sähe es nach Stückpreis aus
      const bundle = clean([].concat(o.bbyMessage || [])[0]);
      const unit = clean(o.unit).replace(/^je\b\s*/i, "");
      items.set(key, {
        id: String(o.klNr || ""), title: fullTitle(o.subtitle ? o.title : "", name, unit) + (/^\d+/.test(bundle) ? ` (${bundle} zusammen)` : ""), price,
        oldPrice: old && old > price ? old : null, oldPriceType: old && old > price && /UVP/i.test(o.formattedOldPrice || "") ? "UVP" : null,
        cardPrice: normal && card && card < normal ? card : null, cardLabel: card ? "Kaufland Card" : null, onlyWithCard: !normal,
        validFrom: o.salesFrom || o.dateFrom || null, validUntil: o.salesTo || o.dateTo || null, image: o.listImage || null, url: KAUFLAND_URL,
      });
    }
  }
  return [...items.values()];
}

/* ── PENNY: Liste (schema.org) + Einzelseite für den alten Preis ──── */
function pennyItems(html) {
  const items = new Map();
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    for (const o of walk(j)) {
      const f = [].concat(o.offers || [])[0], price = num(f?.price);
      if (o["@type"] !== "Product" || !price || !/^https:\/\/www\.penny\.de\/angebote\//.test(o.url || "") || items.has(o.url)) continue;
      const app = /app/i.test(f.description || "");
      items.set(o.url, {
        id: o.url, title: fullTitle("", o.name, clean(o.description).match(/^je\s+([^(]*\d[^(]*?)\s*(?:\(|$)/)?.[1] || ""), price, oldPrice: null, oldPriceType: null,
        // In der Liste steht bei App-Artikeln nur der App-Preis; den Normalpreis liefert die Einzelseite
        listPrice: price, onlyWithCard: app, cardLabel: app ? "PENNY App" : null, cardPrice: null,
        validFrom: f.validFrom || null, validUntil: f.validThrough || null, image: [].concat(o.image || [])[0] || null, url: o.url,
      });
    }
  }
  return [...items.values()];
}
/** Preisblasen der PENNY-Einzelseite: {price, oldPrice, uvp, app} oder null */
function pennyPrices(html) {
  const from = html.indexOf("detail-block__bubble"); if (from < 0) return null;
  const end = html.indexOf("detail-block__media-container", from);
  const text = clean(unescapeHtml(html.slice(html.indexOf(">", from) + 1, end < 0 ? from + 4000 : end).replace(/<[^>]*(?:>|$)/g, " ")));
  const P = "(\\d+(?:[.,-]\\d{2})?)", hit = re => amount(text.match(new RegExp(re, "i"))?.[1]);
  const price = hit(`Angebotspreis\\s*${P}`), app = hit(`App-preis\\s*${P}`);
  if (!price && !app) return null;
  const uvp = hit(`(?:Preisempfehlung|UVP)\\s*${P}`);
  // Streichpreis: Zahl direkt vor „Angebotspreis", die kein App-Preis ist („6.49 € Angebotspreis 4.99€")
  const struck = hit(`(?:Streichpreis\\s*${P})`) || hit(`(?:^|\\s)${P}\\s*€\\s*Angebotspreis`);
  const base = price || app, old = [uvp, struck].find(o => o && o > base) || null;
  return { price, app, oldPrice: old, uvp: !!old && old === uvp, from: /(?:^|\s)ab\s+Angebotspreis/i.test(text) };
}
function applyPenny(item, p) {
  if (!p || p.from) return item; // „ab"-Preis: kein eindeutiger Artikelpreis, daher kein Rabatt
  const price = p.price || p.app;
  return { ...item, price, oldPrice: p.oldPrice, oldPriceType: p.oldPrice && p.uvp ? "UVP" : null,
    onlyWithCard: !p.price, cardPrice: p.price && p.app && p.app < p.price ? p.app : null, cardLabel: p.app ? "PENNY App" : null, checked: true };
}

/* ── ALDI Süd: Prospekt-Daten Seite für Seite ─────────────────────── */
const DAY = 86400000;
const utcDay = iso => new Date(`${iso}T00:00:00Z`);
/** ISO-Woche: {slug-Teil "kw53-26", montag, samstag} */
function flyerWeek(iso, plusWeeks = 0) {
  const d = utcDay(iso), monday = new Date(+d - ((d.getUTCDay() + 6) % 7) * DAY + plusWeeks * 7 * DAY), thu = new Date(+monday + 3 * DAY);
  const week = Math.ceil(((thu - Date.UTC(thu.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
  return { slug: `kw${String(week).padStart(2, "0")}-${String(thu.getUTCFullYear()).slice(2)}`, monday: monday.toISOString().slice(0, 10), saturday: new Date(+monday + 5 * DAY).toISOString().slice(0, 10) };
}
function aldiSuedItems(hotspots, { slug, page, monday, saturday }) {
  const out = [];
  for (const q of [].concat(hotspots || []).filter(h => h?.type === "product").flatMap(h => h.products || [])) {
    const list = num(q.price), sale = num(q.discountedPrice), price = sale || list;
    if (!price || !q.title || q.removedFromFeed || /^recipe/i.test(q.webshopIdentifier || "")) continue; // Rezepte
    // „29.12." → Datum im Jahr, das zur Prospektwoche passt
    const dm = String(q.customLabel1 || "").match(/^(\d{1,2})\.(\d{1,2})\./);
    const start = dm && [0, 1, -1].map(y => `${+monday.slice(0, 4) + y}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`).find(x => Math.abs(utcDay(x) - utcDay(monday)) <= 10 * DAY);
    out.push({
      id: String(q.webshopIdentifier || q.id), title: fullTitle(q.brand, q.title, clean(q.customLabel2).replace(/^je\b\s*/i, "")), price,
      oldPrice: sale && list > sale ? list : null, oldPriceType: null, validFrom: start || monday, validUntil: saturday,
      image: q.photoSharingUrl || null, url: `https://prospekt.aldi-sued.de/${slug}/page/${page}`,
    });
  }
  return out;
}
async function aldiSuedOffers(get, today, delayMs, log) {
  const items = new Map();
  for (const plus of [0, 1]) {
    const w = flyerWeek(today, plus);
    if (w.saturday < today) continue;
    const slug = `${w.slug}-op-mp`, base = `https://prospekt.aldi-sued.de/${slug}`;
    let pages; try { pages = JSON.parse(await get(`${base}/data.json`)).numPages; } catch { log(`  ℹ️  [ALDI Süd] ${slug} noch nicht verfügbar`); continue; }
    let failed = 0;
    for (let n = 1; n <= Math.min(pages || 0, 80); n++) {
      await sleep(delayMs / 3);
      try { for (const i of aldiSuedItems(JSON.parse(await get(`${base}/page/${n}/hotspots_data.json`)), { slug, page: n, ...w })) if (!items.has(i.id)) items.set(i.id, i); }
      catch { failed++; }
    }
    log(`  📄 [ALDI Süd] ${slug}: ${pages} Seiten${failed ? `, ${failed} nicht lesbar` : ""}`);
  }
  return [...items.values()];
}
/** PENNY hat rund 44 Verkaufsregionen mit je eigener Angebotsseite. regionen = Namen in fester Reihenfolge. */
async function pennyAlleRegionen(get, regionen, delayMs, log) {
  const pfad = u => u.replace(/\/angebote\/15A-[\d-]+\//, "/angebote/"), schluessel = i => `${pfad(i.url)}|${i.listPrice}|${i.validFrom}`;
  const items = new Map(pennyItems(await get("https://www.penny.de/angebote")).map(i => [schluessel(i), i])), wo = new Map(), gelesen = new Set();
  for (const [r, name] of regionen.entries()) {
    await sleep(delayMs);
    let seite; try { seite = pennyItems(await get(`https://www.penny.de/angebote/${name}`)); } catch { continue; }
    if (!seite.length) continue;
    gelesen.add(r);
    for (const i of seite) { const k = schluessel(i); if (!items.has(k)) items.set(k, i); (wo.get(k) || wo.set(k, new Set()).get(k)).add(r); }
  }
  if (regionen.length) log(`  📄 [PENNY] ${gelesen.size} von ${regionen.length} Regionen gelesen`);
  // Nicht lesbare Regionen gelten als „unbekannt" und blenden nichts aus
  return [...items].map(([k, i]) => {
    const da = wo.get(k) || new Set();
    return !gelesen.size || da.size === gelesen.size ? i : { ...i, nurIn: packBits(regionen.length, r => da.has(r) || !gelesen.has(r)) };
  });
}
async function pennyOffers(get, previous, delayMs, log, regionen) {
  const items = await pennyAlleRegionen(get, regionen, delayMs, log), prev = new Map(previous.filter(o => o.storeId === "penny" && o.checked).map(o => [`${o.url}|${o.listPrice}|${o.validFrom}`, o]));
  let loaded = 0, failed = 0, row = 0;
  const out = [];
  for (const i of items) {
    const p = prev.get(`${i.url}|${i.listPrice}|${i.validFrom}`);
    if (p) { out.push({ ...i, price: num(p.price.replace(",", ".")), oldPrice: p.oldPrice ? num(p.oldPrice.replace(",", ".")) : null, oldPriceType: p.oldPriceType, cardPrice: p.cardPrice ? num(p.cardPrice.replace(",", ".")) : null, cardLabel: p.cardLabel, onlyWithCard: !!p.onlyWithCard, checked: true }); continue; }
    if (row >= 8) { out.push(i); continue; } // Einzelseiten nicht erreichbar: Liste trotzdem behalten
    await sleep(delayMs / 2);
    try { out.push(applyPenny(i, pennyPrices(await get(i.url)))); loaded++; row = 0; } catch { out.push(i); failed++; row++; }
  }
  log(`  📄 [PENNY] ${loaded} Einzelseiten neu gelesen, ${items.length - loaded - failed} aus dem letzten Lauf übernommen${failed ? `, ${failed} nicht lesbar` : ""}`);
  return out;
}

/* ── Norma: Angebotsseiten „ab Montag, 28.12." ────────────────────── */
function normaPages(html) {
  return [...new Set([...html.matchAll(/href="(\/de\/angebote\/ab-[a-z]+,-\d\d\.\d\d\.\d\d\/)"/g)].map(m => `https://www.norma-online.de${m[1]}`))];
}
function normaItems(html, pageUrl) {
  const d = pageUrl.match(/-(\d\d)\.(\d\d)\.(\d\d)\/$/), out = [];
  const plain = t => clean(unescapeHtml(String(t ?? "").replace(/<[^>]*>/g, " ").replace(/&ndash;|&#8211;/g, "–").replace(/&nbsp;/g, " ")));
  for (const box of html.split(/<article [^>]*produktBoxContainer/).slice(1)) {
    const part = c => plain(box.match(new RegExp(`class="${c}"[^>]*>([\\s\\S]*?)</`))?.[1]);
    const price = amount(box.match(/aria-label="(\d+,\d{2}) Euro"/)?.[1]), name = part("produktBox-txt-headline"), href = box.match(/href="(\/de\/angebote\/[^"?]+)"/)?.[1];
    if (!price || !name || !href) continue;
    const oldText = part("produktBox-cont-wrapper-uvp").replace(/–,/, "0,"), old = amount(oldText);
    out.push({
      id: href, title: fullTitle(part("supplier"), name, part("produktBox-txt-inh").replace(/^je\b\s*/i, "")), price,
      oldPrice: old && old > price ? old : null, oldPriceType: old && old > price && /UVP/i.test(oldText) ? "UVP" : null,
      validFrom: d ? `20${d[3]}-${d[2]}-${d[1]}` : null, validUntil: null,
      image: box.match(/<img src="([^"]+)"/) ? new URL(box.match(/<img src="([^"]+)"/)[1], "https://www.norma-online.de").href : null, url: `https://www.norma-online.de${href}`,
    });
  }
  return out;
}
async function normaOffers(get, delayMs) {
  const items = new Map();
  for (const u of normaPages(await get("https://www.norma-online.de/de/angebote/"))) {
    await sleep(delayMs);
    try { for (const i of normaItems(await get(u), u)) if (!items.has(i.url)) items.set(i.url, i); } catch { /* nächste Seite */ }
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
    // nurIn: Bitfeld über die Filialen/Regionen aus filialen.json; fehlt es, gilt das Angebot überall
    ...(i.nurIn ? { nurIn: i.nurIn } : {}), ...(i.preisRegional ? { preisRegional: true } : {}),
    // Preis nur mit Karte/App: cardPrice = zusätzlicher Kartenpreis, onlyWithCard = price gilt NUR mit Karte/App
    ...(i.cardPrice ? { cardPrice: euro(i.cardPrice) } : {}), ...(i.cardLabel ? { cardLabel: i.cardLabel } : {}), ...(i.onlyWithCard ? { onlyWithCard: true } : {}),
    ...(i.listPrice ? { listPrice: i.listPrice, checked: !!i.checked } : {}),
  };
}

/* ── denns BioMarkt: Angebotsdaten der eigenen Website (robots.txt erlaubt alles) ── */
const DENNS_URL = "https://www.biomarkt.de/page-data/angebote/page-data.json", dez = t => num(String(t ?? "").trim().replace(/\.(?=\d{3})/g, "").replace(",", "."));
function dennsItems(json) {
  const nodes = json?.result?.data?.noLimitOffers?.nodes, out = [];
  for (const o of Array.isArray(nodes) ? nodes : []) {
    const price = dez(o?.price), app = dez(o?.priceApp), old = dez(o?.priceb), day = v => (/^\d{4}-\d\d-\d\d$/.test(v || "") ? v : null);
    if (!price || o.hidden || (o.land && o.land !== "de") || !clean(o.title)) continue; // „20 % auf …" ohne Preis ist kein Artikelangebot
    let pack = clean(o.subtitle).replace(/^je\s+/i, "");
    // „0" oder leer: Der Grundpreis verrät die Menge („5,49 €, 1 kg = 54,90" → 100 g)
    if (!/[1-9]/.test(pack)) { const g = String(o.pricec || "").match(/^1 (kg|l) ?= ?([\d,]+)$/), n = g ? Math.round(price / dez(g[2]) * 1000) : 0; pack = n >= 10 ? `${n} ${g[1] === "kg" ? "g" : "ml"}` : /pack/i.test(pack) ? "" : pack; }
    const frozen = /^\*{3}/.test(o.title), name = clean(o.title).replace(/^\*+\s*/, "").replace(/(\p{Ll})- (?=\p{Lu})/gu, "$1-").replace(/\b(\p{L}+)-(?=\p{Ll})/gu, "$1");
    out.push({ id: String(o.itemno || o._id || ""), title: `${fullTitle(o.brand, name, pack)}${frozen ? " (tiefgekühlt)" : ""}`, price, oldPrice: old && old > price ? old : null, cardPrice: app && app < price ? app : null, cardLabel: app && app < price ? "App" : null,
      validFrom: day(o.validfrom), validUntil: day(o.validto), image: /^https:\/\//.test(o.image || "") ? o.image : o.offerImage?.image?.asset?.url || null, url: "https://www.biomarkt.de/angebote/" });
  }
  return out;
}

/* ── dm: Normalpreise von dmBio. Adressen aus der Produkt-Sitemap, Preis aus den Daten der Produktseite.
   Die Produktsuche ist per robots.txt gesperrt und wird nicht benutzt. ── */
const dmUrls = xml => [...new Set([...xml.matchAll(/<loc>\s*(https:\/\/www\.dm\.de\/p\/d\/\d+\/dmbio-[^<\s]+)/g)].map(m => m[1]))];
function dmProduct(d) {
  const price = dez(clean(d?.price?.price?.current?.value).replace(/\s*€$/, "")), area = d?.breadcrumbs?.[0], title = clean(d?.title?.headline || d?.title || String(d?.a11yLabel || "").split(";")[0]);
  if (!price || !title) return null;
  return { title: fullTitle(d.brand?.name, title, ""), price: euro(price), oldPrice: null, discountPercent: null, image: d.images?.[0]?.src || null, variants: [], storage: null, cat: area === "Baby & Kind" ? "Baby & Kind" : "Lebensmittel" };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Alle direkt lesbaren Angebote. Ein Fehler bei einem Markt stoppt den anderen nicht. */
async function directOffers({ log = console.log, delayMs = 3000, get = fetchHtml, previous = [], today = isoDay(Date.now() / 1000), kauflandFilialen = [], kauflandCache = null, pennyRegionen = [] } = {}) {
  const out = [];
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
  for (const [name, id, load] of [
    ["Kaufland", "kaufland", () => kauflandOffers(get, { filialen: kauflandFilialen, cache: kauflandCache, delayMs, log })],
    ["ALDI Süd", "aldi_s", () => aldiSuedOffers(get, today, delayMs, log)],
    ["Norma", "norma", () => normaOffers(get, delayMs)],
    ["denns BioMarkt", "denns", async () => dennsItems(JSON.parse(await get(DENNS_URL)))],
    ["PENNY", "penny", () => pennyOffers(get, previous, delayMs, log, pennyRegionen)],
  ]) {
    try { log(`✅ [${name}] ${add(name, id, await load())}`); } catch (e) { log(`✗ [${name}] ${e.message}`); }
  }
  return out;
}

// „0.5 kg (2,78 € / 1 kg)" → „500 g"
function packText(t) {
  const m = clean(t).match(/^(\d+(?:[.,]\d+)?)\s*(kg|l|g|ml)\b/i); if (!m) return "";
  const n = parseFloat(m[1].replace(",", ".")), u = m[2].toLowerCase();
  return u === "kg" && n < 1 ? `${Math.round(n * 1000)} g` : u === "l" && n < 1 ? `${Math.round(n * 1000)} ml` : `${String(n).replace(".", ",")} ${u}`;
}
/** Produktseite ohne Browser lesen (ALDI Nord, LIDL). null = keine Daten → Browser versuchen. */
async function directProduct(storeKey, url, get = fetchHtml) {
  if (storeKey === "dm") { const id = url.match(/\/p\/d\/(\d+)\//)?.[1]; if (!id) return null; const r = dmProduct(JSON.parse(await get(`https://shopping.services.dmtech.com/product/detail/DE/dan/${id}`))); if (!r) throw new Error("kein eindeutiger Preis"); return r; }
  const html = await get(url), ld = productFromJsonLd(html);
  if (storeKey === "aldi") {
    const id = url.match(/-(\d+)\.html/)?.[1], i = aldiNordItems(html).find(x => x.id === id || x.url === url);
    if (i) return { title: i.title, price: euro(i.price), oldPrice: i.oldPrice ? euro(i.oldPrice) : null, discountPercent: null, image: ld?.image || i.image, variants: [], storage: i.cooled ? "Gekühltes Produkt" : null };
  }
  if (!ld?.name) return null;
  if (storeKey === "globus") {
    // „0.5 kg (2,78 € / 1 kg)" auf der Produktseite → „500 g" für Vergleich je kg
    const box = clean(unescapeHtml(html.slice(html.indexOf("price-unit-reference-content")).slice(0, 3000).replace(/^[\s\S]*?>/, "").replace(/<[^>]*(?:>|$)/g, " ")));
    return { title: fullTitle(ld.brand, ld.name, packText(box)), price: euro(ld.price), oldPrice: null, discountPercent: null, image: ld.image, variants: [], storage: null, cat: "Lebensmittel" };
  }
  return { title: fullTitle(ld.brand, ld.name, ""), price: euro(ld.price), oldPrice: null, discountPercent: null, image: ld.image, variants: [], storage: null };
}

module.exports = { dennsItems, dmUrls, dmProduct, productFromJsonLd, aldiNordItems, lidlCampaignLinks, lidlTiles, kauflandItems, kauflandOffers, pennyAlleRegionen, pennyItems, pennyPrices, applyPenny, flyerWeek, aldiSuedItems, normaPages, normaItems, directOffers, directProduct, packText, fullTitle, fetchHtml };
