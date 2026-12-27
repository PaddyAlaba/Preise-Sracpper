// Start: node --test
const test = require("node:test"), assert = require("node:assert/strict");
const { parseOfferPrice } = require("../preis.js");
const { planBatch, mergeResult, finalize, pickPrice, keyOf } = require("../scrape-markets.js");
const { kauflandItems, pennyItems, pennyPrices, applyPenny, flyerWeek, aldiSuedItems, aldiNordItems, lidlTiles, lidlCampaignLinks, productFromJsonLd, directOffers, directProduct } = require("../marktdaten.js");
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

// ── Kaufland, PENNY, ALDI Süd (Aufbau wie auf den echten Seiten vom 27.12.2026) ──
const kl = o => ({ klNr: "1", salesFrom: "2026-12-28", salesTo: "2027-01-02", listImage: "i", unit: "je 200-g-Packg.", title: "PATROS", subtitle: "Feta ", price: 1.99, formattedOldPrice: "2.99", ...o });
const kPage = offers => `<script>window.SSR = window.SSR || {}; window.SSR['x-1'] = ${JSON.stringify({ component: "OfferTemplate", props: { note: "Klammer } im \"Text\"", offerData: { cycles: [{ categories: [{ offers }] }] } } })};foo()</script>`;
test("Kaufland: Name, alter Preis, UVP, Kartenpreis getrennt, Mengenangebot gekennzeichnet, keine Doppelten", () => {
  const r = kauflandItems(kPage([kl({ loyaltyFormattedPrice: "1.69*" }), kl({ loyaltyFormattedPrice: "1.69*" }), kl({ klNr: "2", price: 7.99, formattedOldPrice: "UVP 12.99", title: null }),
    kl({ klNr: "3", price: 3, formattedOldPrice: "3.96", bbyMessage: ["4 Stück", "entspr. pro Fl. 0.75"] }), kl({ klNr: "4", price: 0, formattedOldPrice: null, loyaltyFormattedPrice: "0.99*", loyaltyFormattedOldPrice: "1.29" }), kl({ klNr: "5", price: 0 })]));
  assert.equal(r.length, 4);
  assert.deepEqual([r[0].title, r[0].price, r[0].oldPrice, r[0].cardPrice, r[0].cardLabel, r[0].onlyWithCard], ["PATROS Feta, 200-g-Packg.", 1.99, 2.99, 1.69, "Kaufland Card", false]);
  assert.deepEqual([r[1].title, r[1].oldPrice, r[1].oldPriceType], ["Feta, 200-g-Packg.", 12.99, "UVP"]);
  assert.match(r[2].title, /\(4 Stück zusammen\)$/);
  assert.deepEqual([r[3].price, r[3].oldPrice, r[3].onlyWithCard], [0.99, 1.29, true]);
});
const bubble = inner => `<div class="detail-block__bubble l-col"> <div class="bubble">${inner}</div> </div> <div class="detail-block__media-container l-col">Angebotspreis 0.01€`;
const main = p => `<div class="bubble__price"><span class="l-visually-hidden">Angebotspreis ${p}€</span> <span>${p}</span></div>`;
test("PENNY: Streichpreis, UVP und App-Preis werden unterschieden", () => {
  assert.deepEqual(pennyPrices(bubble(`<span class="value">6.49</span> <span>€</span>${main("4.99")}`)), { price: 4.99, app: null, oldPrice: 6.49, uvp: false, from: false });
  assert.deepEqual(pennyPrices(bubble(`<span>UVP</span><span>Unverbindlichle Preisempfehlung</span> <span>0-99</span> <span>€</span>${main("0.69")}`)), { price: 0.69, app: null, oldPrice: 0.99, uvp: true, from: false });
  const app = pennyPrices(bubble(`<span>Nur mit App</span> <span>App-preis 0.79²€</span> <span>0.79²</span> <span>Unverbindlichle Preisempfehlung 1.49€</span> UVP 1.49 ${main("0.99")}`));
  assert.deepEqual(app, { price: 0.99, app: 0.79, oldPrice: 1.49, uvp: true, from: false });
  assert.equal(pennyPrices(bubble(`<span>App-preis 7.99²€</span> <span>7.99²</span> ${main("9.99")}`)).oldPrice, null); // App-Preis ist kein Streichpreis
  assert.equal(pennyPrices(bubble(`<span class="label">ab</span>${main("3.99")}`)).from, true);
  assert.equal(pennyPrices("<html>"), null);
  const item = applyPenny({ price: 0.79, onlyWithCard: true }, app);
  assert.deepEqual([item.price, item.cardPrice, item.onlyWithCard], [0.99, 0.79, false]);
});
const pList = `<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "Product", name: "NIMM 2 Lachgummi", description: "je 200 g (1 kg = 4.95)", url: "https://www.penny.de/angebote/x/nimm2", image: "i", offers: { price: "0.79", description: "Nur mit App", validFrom: "2026-12-28", validThrough: "2027-01-02" } }] })}</script>`;
test("PENNY: Liste mit Größe; unveränderte Artikel werden nicht erneut abgerufen", async () => {
  assert.deepEqual([pennyItems(pList)[0].title, pennyItems(pList)[0].onlyWithCard], ["NIMM 2 Lachgummi, 200 g", true]);
  let detail = 0;
  const get = async u => { if (u === "https://www.penny.de/angebote") return pList; if (u.includes("nimm2")) { detail++; return bubble(`<span>App-preis 0.79²€</span> ${main("0.99")}`); } throw new Error("HTTP 403"); };
  const o = { log() {}, delayMs: 0, get, today: "2026-12-27" }, first = await directOffers(o), second = await directOffers({ ...o, previous: first });
  assert.equal(detail, 1);
  assert.deepEqual([second[0].price, second[0].cardPrice, second[0].cardLabel, second[0].onlyWithCard], ["0,99 €", "0,79 €", "PENNY App", undefined]);
});
test("ALDI Süd: Prospektwoche über den Jahreswechsel, Rezepte zählen nicht", () => {
  assert.deepEqual(flyerWeek("2026-12-27", 1), { slug: "kw53-26", monday: "2026-12-28", saturday: "2027-01-02" });
  assert.equal(flyerWeek("2027-01-04").slug, "kw01-27");
  const w = { ...flyerWeek("2026-12-28"), slug: "kw53-26-op-mp", page: 8 };
  const r = aldiSuedItems([{ type: "externalLink" }, { type: "product", products: [
    { title: "Shrimps-Salat", brand: "ALMARE", price: "2.19", discountedPrice: "1.69", webshopIdentifier: "1_kw53", customLabel1: "28.12.", customLabel2: "je 200-g-Becher" },
    { title: "Raclette", webshopIdentifier: "recipe-1" }, { title: "Tacos", price: "1.19", webshopIdentifier: "2_kw53", customLabel1: "2.1." }] }], w);
  assert.deepEqual(r.map(i => [i.title, i.price, i.oldPrice, i.validFrom, i.validUntil]), [["ALMARE Shrimps-Salat, 200-g-Becher", 1.69, 2.19, "2026-12-28", "2027-01-02"], ["Tacos", 1.19, null, "2027-01-02", "2027-01-02"]]);
});

// ── Normalpreise von den Sortimentsseiten ──
const { katalog, globusAdressen, globusUrls, globusLast, aldiPages, aldiCategory } = require("../katalog.js");
const { normaPages, normaItems, packText } = require("../marktdaten.js");
const gBox = n => `<a href="https://produkte.globus.de/obst/gurken/${2070000660000 + n}/bio-gurke" title="Bio Gurke" data-product-gtin="1" class="p"></a><div data-value="0.09">0,09 €</div>`;
test("Globus: Preis kommt von der Produktseite, nie aus der (falschen) Liste", async () => {
  assert.equal(globusUrls(gBox(1) + gBox(1) + gBox(2) + '<a href="https://produkte.globus.de/obst/">').length, 2);
  assert.equal(globusLast('<input id="p-last"\n value="73"'), 73); assert.equal(globusLast(""), 1);
  const ld = `<script type="application/ld+json">${JSON.stringify([{ "@type": "Product", name: "Broccoli, foliert", brand: { name: "keine Marke" }, offers: [{ price: 1.39, priceCurrency: "EUR" }] }])}</script>`;
  const r = await directProduct("globus", "u", async () => ld + '<span class="price-unit-reference-content" data-x="a"> 0.5 kg (2,78 € / 1 kg)</span>');
  assert.deepEqual([r.title, r.price], ["Broccoli, foliert, 500 g", "1,39 €"]);
  assert.equal(await directProduct("globus", "u", async () => ld.replace("1.39", "0")), null); // Preis 0 = nicht im Sortiment
  assert.deepEqual([packText("1.5 l (x)"), packText("0.09 l"), packText("6 St")], ["1,5 l", "90 ml", ""]);
});
test("ALDI-Sortimentsseiten: ohne Doppel- und Markenseiten, Nicht-Lebensmittel erkannt", () => {
  const u = p => `<loc>https://www.aldi-nord.de/${p}</loc>`;
  assert.deepEqual(aldiPages(u("sortiment/milchprodukte.html") + u("sortiment/milchprodukte.html") + u("sortiment/aldi-eigenmarken/x.html") + u("ratgeber/x.html")), ["https://www.aldi-nord.de/sortiment/milchprodukte.html"]);
  assert.equal(aldiCategory("https://www.aldi-nord.de/sortiment/milchprodukte.html"), "Lebensmittel");
  assert.equal(aldiCategory("https://www.aldi-nord.de/sortiment/haushalt/putzen.html"), "Haushalt & Reinigung");
});
test("Seitenlimit gilt; Ausfall eines Marktes stoppt den Rest nicht; Guthabenkarten sind keine Ware", async () => {
  const seen = [], get = async u => { seen.push(u); return gBox(+(u.match(/p=(\d+)/)?.[1] || 1)) + '<input id="p-last" value="9"'; };
  assert.equal((await globusAdressen({ get, delayMs: 0, log() {}, areas: [["frische-produkte", 3]] })).length, 3); assert.equal(seen.length, 3);
  const page = next({ 1: item("1", { categoryIDs: [], currentPrice: { priceValue: 1.29 } }), 2: item("2", { name: "ALDI TALK 15 € Guthabenkarte", currentPrice: { priceValue: 15 } }) });
  const r = await katalog({ delayMs: 0, log() {}, get: async u => { if (u.includes("lidl")) throw new Error("HTTP 403"); return u.includes("sitemap") ? "<loc>https://www.aldi-nord.de/sortiment/getraenke.html</loc>" : page; } });
  assert.deepEqual(r.map(i => [i.storeId, i.price, i.cat]), [["aldi", "1,29 €", "Lebensmittel"]]);
});
test("Norma: „–,89“-Preise, statt-Preis und Startdatum", () => {
  const page = "https://www.norma-online.de/de/angebote/ab-montag,-28.12.26/";
  assert.deepEqual(normaPages('<a href="/de/angebote/ab-montag,-28.12.26/"><a href="/de/angebote/ab-montag,-28.12.26/thema-t-1/">'), [page]);
  const box = (uvp, p) => `<article class="b463 produktBoxContainer" id="o"><a href="/de/angebote/x-i-1/"><img src="/ext/a.png"/><strong class="supplier">Haribo</strong><h3 class="produktBox-txt-headline">Fruchtgummi</h3>
    <li class="produktBox-txt-inh">je 150 g</li><li class="produktBox-cont-wrapper-uvp">${uvp}</li><span aria-label="${p} Euro">&ndash;,89</span></article>`;
  const [a] = normaItems(box("statt 1,19", "0,89"), page), [b] = normaItems(box("UVP &ndash;,99", "0,79"), page);
  assert.deepEqual([a.title, a.price, a.oldPrice, a.oldPriceType, a.validFrom], ["Haribo Fruchtgummi, 150 g", 0.89, 1.19, null, "2026-12-28"]);
  assert.deepEqual([b.oldPrice, b.oldPriceType], [0.99, "UVP"]);
});
