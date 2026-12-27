const test = require("node:test"), assert = require("node:assert/strict");
const { dennsItems, dmUrls, dmProduct, directProduct, directOffers } = require("../marktdaten.js");
const N = (...nodes) => ({ result: { data: { noLimitOffers: { nodes } } } }), B = { land: "de", title: "Käse in Scheiben", brand: "Andechser", subtitle: "je 125 g", price: "2,20", priceb: "3,19", validfrom: "2026-12-16", validto: "2099-01-05", itemno: "1" };
test("denns: Preis, alter Preis, App-Preis, Menge und Tiefkühlkennzeichen", () => {
  const [a, b, c, d] = dennsItems(N(B, { ...B, priceApp: "1,99", priceb: "2,00" }, { ...B, title: "***Gänsekeule", brand: "", subtitle: "0 ", price: "5,49", priceb: null, pricec: "1 kg = 54,90" }, { ...B, title: "Knödel- Spezialitäten Geschirr-spülmittel", brand: null, subtitle: null }));
  assert.deepEqual([a.title, a.price, a.oldPrice, a.validUntil], ["Andechser Käse in Scheiben, 125 g", 2.2, 3.19, "2099-01-05"]); assert.deepEqual([b.oldPrice, b.cardPrice, b.cardLabel], [null, 1.99, "App"]); assert.equal(c.title, "Gänsekeule, 100 g (tiefgekühlt)"); assert.equal(d.title, "Knödel-Spezialitäten Geschirrspülmittel");
});
test("denns: Rabatt ohne Preis, Österreich, Verstecktes und Unsinn zählen nicht", () => { assert.deepEqual(dennsItems(N({ ...B, price: null }, { ...B, land: "at" }, { ...B, hidden: true }, { ...B, title: null }, null, { ...B, price: "gratis" })), []); for (const x of [null, {}, { result: 5 }, N()]) assert.deepEqual(dennsItems(x), []); });
test("denns läuft im Gesamtlauf mit; Ausfall stört die anderen nicht", async () => {
  const run = f => directOffers({ log() {}, delayMs: 0, get: async u => { if (u.includes("biomarkt")) return f(); throw new Error("HTTP 403"); } }); const r = await run(() => JSON.stringify(N(B))); assert.deepEqual([r.length, r[0].storeId, r[0].price, r[0].oldPrice], [1, "denns", "2,20 €", "3,19 €"]); assert.deepEqual(await run(() => "<html>"), []);
});
test("dm: nur dmBio aus der Sitemap; Preis aus der Produktseite", async () => {
  assert.deepEqual(dmUrls("<loc>https://www.dm.de/p/d/1/dmbio-udon</loc><loc>https://www.dm.de/p/d/2/balea-seife</loc><loc>https://www.dm.de/p/d/1/dmbio-udon</loc>"), ["https://www.dm.de/p/d/1/dmbio-udon"]);
  const D = { title: { headline: "Udon Nudeln, 200 g" }, brand: { name: "dmBio" }, breadcrumbs: ["Ernährung"], price: { price: { current: { value: "1,35\u00a0€" } } } }, seen = []; const r = await directProduct("dm", "https://www.dm.de/p/d/3065602/dmbio-udon", async u => { seen.push(u); return JSON.stringify(D); });
  assert.deepEqual([r.title, r.price, r.cat], ["dmBio Udon Nudeln, 200 g", "1,35 €", "Lebensmittel"]); assert.match(seen[0], /\/dan\/3065602$/); assert.equal(dmProduct({ ...D, price: null }), null); assert.equal(dmProduct(null), null); assert.equal(dmProduct({ ...D, breadcrumbs: ["Baby & Kind"] }).cat, "Baby & Kind"); await assert.rejects(directProduct("dm", "https://www.dm.de/p/d/1/x", async () => "{}"), /Preis/);
});
