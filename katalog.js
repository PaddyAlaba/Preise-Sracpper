/**
 * katalog.js – Normalpreise direkt von den offiziellen Sortimentsseiten
 * ─────────────────────────────────────────────────────────────────────
 * Liest ganze Kategorieseiten statt einzelner Produkte (24–50 Preise je Abruf):
 *  • ALDI Nord: alle Sortimentsseiten aus der Sitemap
 *  • LIDL:      Lebensmittel- und Tiernahrungsseiten des Online-Shops
 *  • Globus:    NUR die Adressen der Artikel. ⚠️ Die Preise in den Globus-Listen
 *    stimmen oft nicht (Bio-Gurke 0,09 € statt 1,59 €, auch mit gewählter
 *    Filiale). Den Preis liest scrape-markets.js deshalb von der Produktseite.
 * Stichprobe am 27.12.2026 gegen die Produktseiten: ALDI Nord 31 von 31, LIDL 15 von 15 gleich. Keine Normalpreise auf der Website nennen Kaufland,
 * PENNY, Norma, nahkauf, famila und tegut; REWE, EDEKA, Netto und Marktkauf
 * lassen automatische Abrufe nicht zu (HTTP 403) – das wird nicht umgangen.
 * dm: Die Produktsuche ist per robots.txt gesperrt.
 */
const { fetchHtml, aldiNordItems, lidlTiles } = require("./marktdaten.js");
const { euro } = require("./preis.js");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GUTHABEN = /guthaben|geschenkkarte|aldi talk|prepaid|gutschein/i; // keine Ware

/* ── ALDI Nord ── */
const NONFOOD = [["Haushalt & Reinigung", /haushalt|reinig|wasch|putz/], ["Drogerie & Kosmetik", /drogerie|koerperpflege|kosmetik|hygiene/], ["Baby & Kind", /baby/], ["Tierbedarf", /tier/], ["Sonstiges", /blumen|pflanzen|non-?food|kleidung|garten/]];
const aldiCategory = url => (NONFOOD.find(([, re]) => re.test(url)) || ["Lebensmittel"])[0];
function aldiPages(sitemap) {
  return [...new Set([...sitemap.matchAll(/<loc>\s*(https:\/\/www\.aldi-nord\.de\/sortiment\/[^<\s]+)\s*<\/loc>/g)].map(m => m[1]))]
    .filter(u => !/\/(?:aldi-eigenmarken|sortiment-highlights)\b/.test(u));
}

/* ── Globus ── */
const GLOBUS = "https://produkte.globus.de";
const GLOBUS_AREAS = [ // [Bereich, höchstens so viele Seiten à 24 Artikel]
  ["obst-gemuese", 6], ["frische-produkte", 10], ["fleisch-fisch", 5], ["tiefkuehl", 4], ["vorratsschrank", 10], ["suesses-salziges", 3],
  ["getraenke/soft-drinks", 2], ["getraenke/saefte", 2], ["getraenke/wasser", 2], ["getraenke/bier", 2],
];
const globusLast = html => Math.max(1, ...[...html.matchAll(/id="p-last"\s+value="(\d+)"/g)].map(m => +m[1]));
const globusUrls = html => [...new Set([...html.matchAll(/<a href="(https:\/\/produkte\.globus\.de\/[^"]+\/\d{6,14}\/[^"]+)"[^>]*data-product-gtin/g)].map(m => m[1]))];

/* ── LIDL ── */
const LIDL_PAGES = [["alkoholfreies/h10067585", "Lebensmittel"], ["bier/h10067586", "Lebensmittel"], ["suesswaren-snacks/h10096205", "Lebensmittel"], ["tiernahrung/h10071025", "Tierbedarf"]];

/** Alle Normalpreise. Fällt eine Seite oder ein Markt aus, läuft der Rest weiter. */
async function katalog({ get = fetchHtml, delayMs = 1200, log = console.log, now = () => new Date().toISOString() } = {}) {
  const items = new Map();
  const add = (store, storeId, cat, list) => { for (const i of list) if (!items.has(i.url) && !GUTHABEN.test(i.title)) items.set(i.url, { store, storeId, title: i.title, price: euro(i.price), oldPrice: i.oldPrice ? euro(i.oldPrice) : null, url: i.url, image: i.image, cat, scrapedAt: now() }); };
  const count = id => [...items.values()].filter(i => i.storeId === id).length;
  // Bricht nach 5 Fehlern in Folge ab: Dann ist der Markt gerade nicht erreichbar
  const each = async (urls, fn) => { let row = 0, bad = 0; for (const u of urls) { await sleep(delayMs); try { fn(u, await get(u)); row = 0; } catch { bad++; if (++row >= 5) break; } } return bad; };
  try {
    const pages = aldiPages(await get("https://www.aldi-nord.de/sitemaps/.aldi-nord-sitemap-pages.xml"));
    const bad = await each(pages, (u, h) => add("ALDI Nord", "aldi", aldiCategory(u), aldiNordItems(h)));
    log(`✅ [ALDI Nord] ${count("aldi")} Normalpreise von ${pages.length} Sortimentsseiten${bad ? ` (${bad} nicht lesbar)` : ""}`);
  } catch (e) { log(`✗ [ALDI Nord] ${e.message}`); }
  const lidl = new Map(LIDL_PAGES.map(([p, cat]) => [`https://www.lidl.de/h/${p}`, cat]));
  await each([...lidl.keys()], (u, h) => add("LIDL", "lidl", lidl.get(u), lidlTiles(h)));
  log(`✅ [LIDL] ${count("lidl")} Lebensmittelpreise`);
  return [...items.values()];
}
/** Adressen gängiger Globus-Lebensmittel (Reihenfolge der Website, meistgekaufte zuerst). */
async function globusAdressen({ get = fetchHtml, delayMs = 1200, log = console.log, areas = GLOBUS_AREAS } = {}) {
  const out = new Set(); let row = 0;
  for (const [area, max] of areas) {
    let last = max;
    for (let p = 1; p <= last && row < 5; p++) {
      try { const h = await get(`${GLOBUS}/${area}/${p > 1 ? `?p=${p}` : ""}`); if (p === 1) last = Math.min(max, globusLast(h)); globusUrls(h).forEach(u => out.add(u)); row = 0; } catch { row++; }
      await sleep(delayMs);
    }
  }
  log(`🔎 [Globus] ${out.size} Artikel-Adressen gefunden`);
  return [...out];
}
module.exports = { katalog, globusAdressen, globusUrls, globusLast, aldiPages, aldiCategory, LIDL_PAGES };
