// Start: node --test
const test = require("node:test"), assert = require("node:assert/strict");
const { parseOfferPrice } = require("../preis.js");
const { planBatch, mergeResult, finalize, pickPrice, keyOf } = require("../scrape-markets.js");
const { aldiNordItems, lidlTiles, lidlCampaignLinks, productFromJsonLd, directOffers, directProduct } = require("../marktdaten.js");
const now = new Date().toISOString();

test("Preise: Pfand, Grundpreis und Menge sind kein Verkaufspreis", () => {
  assert.equal(parseOfferPrice("+ 0,25 € Pfand EINWEG", "Saft 1 l"), null);
  assert.equal(parseOfferPrice("0,015 l (463,33 € je 1 l)", "Augencreme"), 6.95);
  assert.equal(parseOfferPrice("(29,95 €/1 kg)", "Löslicher Kaffee 200 g"), 5.99);
});
test("Kachelpreise: Verkaufspreis statt kleinster Zahl", () => {
  const { resolveTilePrices: r } = require("../scrape-offer-pages.js");
  const t = (name, ...p) => r({ name, priceTexts: p.map(([text, strikethrough]) => ({ text, strikethrough: !!strikethrough })) });
  assert.deepEqual(t("Orangensaft 1 l", ["1,79 €"], ["+ 0,25 € Pfand EINWEG"], ["2,49 €", 1]), { price: "1,79 €", oldPrice: "2,49 €" });
  assert.deepEqual(t("Vase", ["1 St (11,95 € je 1 St)"], ["Aktueller Preis:11,95 €"], ["Vorheriger Preis:14,95 €"]), { price: "11,95 €", oldPrice: "14,95 €" });
  assert.deepEqual(t("Primer 29 ml", ["(1 L = 82,41 €)"], ["2.39€"], ["2.99 €Ehemaliger Preis 2.99 €", 1]), { price: "2,39 €", oldPrice: "2,99 €" });
  assert.equal(t("Cola 1,25 l", ["+ 0,25 € Pfand EINWEG"]), null);
});
test("Regression 07.08.2026: entdeckte Adressen werden gelesen, Märkte wechseln sich ab, Neues zuerst", () => {
  const urls = [1, 2, 3].flatMap(i => [{ store: "aldi", url: `https://a/${i}` }, { store: "rossmann", url: `https://r/${i}?track=1` }]);
  const b = planBatch(urls, [{ storeId: "aldi", url: "https://a/1", title: "x", price: "1,00 €", scrapedAt: now }], { max: 4 });
  assert.deepEqual(b.map(x => x.url), ["https://a/2", "https://r/1?track=1", "https://a/3", "https://r/2?track=1"]);
  assert.equal(keyOf("https://r/1?x=1#y"), "https://r/1");
});
test("Ein Fehler löscht kein gutes Ergebnis; Preissenkung wird gemerkt", () => {
  const old = { title: "Milch", price: "1,29 €", scrapedAt: now };
  assert.equal(mergeResult(old, { error: "HTTP 403" }), old);
  assert.equal(mergeResult(old, { title: "Milch", price: "0,99 €", scrapedAt: now }).previousPrice, "1,29 €");
  assert.equal(mergeResult(old, { title: "Milch", price: "1,49 €", scrapedAt: now }).previousPrice, undefined);
});
test("Unbestätigte alte Preise und Fehler kommen nicht in den Katalog", () => {
  const m = new Map([["a", { title: "a", price: "1 €", scrapedAt: "2026-08-01" }], ["b", { title: "b", price: "1 €", scrapedAt: now }], ["c", { error: "x", scrapedAt: now }]]);
  assert.deepEqual(finalize(m).map(x => x.title), ["b"]);
});
test("Produktseite: durchgestrichener Preis ist der alte", () => {
  assert.deepEqual(pickPrice([{ text: "7,99 €", old: true }, { text: "5,99 €", old: false }, { text: "(1 l = 7,99 €)", old: false }], "Wein 0,75 l"), { price: 5.99, oldPrice: 7.99 });
});

const next = o => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { apiData: JSON.stringify([[{ res: { map: o } }]]) }, pad: "x".repeat(120) })}</script>`;
const item = (id, x = {}) => ({ objectID: id, brandName: "MUMM", name: "Jahrgangssekt", productSlug: `sekt-${id}`, salesUnit: "0,75-L-Flasche", categoryIDs: ["Angebote"], longDescription: "x".repeat(120),
  currentPrice: { priceValue: 3.79, strikePrice: { strikePriceValue: 6.49, strikePriceLabel: "UVP" }, validFrom: 1798412400, validUntil: 1798930799 }, ...x });
const html = next({ 1: item("1"), 2: item("2", { currentPrice: { priceValue: 0 } }) });
test("ALDI Nord: Name mit Marke und Größe, alter Preis, Gültigkeit; Preis 0 wird übergangen", () => {
  const [a, ...rest] = aldiNordItems(html);
  assert.equal(rest.length, 0);
  assert.deepEqual([a.title, a.price, a.oldPrice, a.oldPriceType, a.validFrom, a.validUntil], ["MUMM Jahrgangssekt, 0,75-L-Flasche", 3.79, 6.49, "UVP", "2026-12-28", "2027-01-02"]);
});
test("LIDL: Aktionsseiten und Kacheln", () => {
  assert.deepEqual(lidlCampaignLinks('<a href="/c/silvester-ab-28-12/a10109384?x=1"><a href="/c/impressum/s1"><a href="/c/kueche-ab-1-1/a1?pageId=3">'), ["https://www.lidl.de/c/silvester-ab-28-12/a10109384"]);
  const g = o => `<div data-grid-data="${JSON.stringify(o).replace(/"/g, "&quot;")}">`;
  const base = { title: "LED-Partylicht", canonicalUrl: "/p/led/p1", brand: { name: "LIVARNO®", showBrand: true }, price: { price: 2.99, oldPrice: 4.99, currencyCode: "EUR" } };
  const [l, ...rest] = lidlTiles(g(base) + g({ ...base, canonicalUrl: "/p/ab/p2", price: { ...base.price, variantsHaveDifferentPrices: true } }));
  assert.equal(rest.length, 0);
  assert.deepEqual([l.title, l.price, l.oldPrice, l.url], ["LIVARNO LED-Partylicht", 2.99, 4.99, "https://www.lidl.de/p/led/p1"]);
});
test("Fällt ein Markt aus, liefert der andere trotzdem; Abgelaufenes fehlt", async () => {
  const future = Math.floor(Date.now() / 1000) + 86400 * 3;
  const h = next({ 1: item("1", { currentPrice: { priceValue: 1, validUntil: future } }), 2: item("2", { currentPrice: { priceValue: 1, validUntil: 1700000000 } }) });
  const r = await directOffers({ log() {}, delayMs: 0, get: async u => { if (u.includes("lidl")) throw new Error("HTTP 403"); return h; } });
  assert.equal(r.length, 1); assert.equal(r[0].price, "1,00 €");
});
test("schema.org-Produktdaten", async () => {
  const ld = `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "Lugana", brand: { name: "FRATI" }, offers: [{ price: 12.95, priceCurrency: "EUR" }], image: ["i.jpg"] })}</script>`;
  assert.equal(productFromJsonLd(ld).price, 12.95);
  assert.equal((await directProduct("lidl", "u", async () => ld)).title, "FRATI Lugana");
  assert.equal(await directProduct("lidl", "u", async () => "<html>"), null);
});
