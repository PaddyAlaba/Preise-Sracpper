/* Intensivtest 27.12.2026: kaputte Dateien, Abbrüche, unsinnige Eingaben */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { parseOfferPrice } = require("../preis.js"), { verlaufErgaenzen, verlaufSpeichern } = require("../verlauf.js"), { mangel, uebernehmen } = require("../daten-pruefen.js");
const S = require("../scrape-markets.js"), F = require("../filialen.js"), tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "fs-"));
const P = (u, price, d = "2026-12-27") => ({ url: u, title: "Milch", price, scrapedAt: `${d}T05:00:00Z` });

test("Beschädigte Verlaufsdatei: Historie wird nicht durch einen leeren Neubeginn ersetzt", () => {
  const f = path.join(tmp(), "preisverlauf.json"), kaputt = '<<<<<<< HEAD\n{"a":[["2026-01-01",1]]}'; fs.writeFileSync(f, kaputt);
  verlaufSpeichern([P("https://x/a", "1,99 €")], f); assert.equal(fs.readFileSync(f, "utf-8"), kaputt);
  const g = path.join(tmp(), "preisverlauf.json"); verlaufSpeichern([P("https://x/a", "1,99 €")], g); assert.deepEqual(JSON.parse(fs.readFileSync(g)), { "https://x/a": [["2026-12-27", 1.99]] });
});
test("Veröffentlichung: Verlauf mit gleich vielen Produkten, aber verlorenen Preispunkten bleibt draußen", () => {
  const alt = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`u${i}`, Array.from({ length: 10 }, (_, n) => [`2026-12-${10 + n}`, n + 1])])), neu = Object.fromEntries(Object.keys(alt).map(k => [k, [["2026-12-27", 1]]]));
  assert.match(mangel("preisverlauf.json", neu, alt), /statt/); assert.equal(mangel("preisverlauf.json", alt, alt), null);
});
test("Abbruch mitten im Schreiben: die alte Datei bleibt ganz", () => {
  const { sicherSchreiben } = require("../schreiben.js"), f = path.join(tmp(), "a.json"); sicherSchreiben(f, "[1]"); assert.equal(fs.readFileSync(f, "utf-8"), "[1]"); const w = fs.writeFileSync;
  fs.writeFileSync = (n, d, ...r) => { w(n, String(d).slice(0, 2), ...r); throw new Error("abgebrochen"); }; try { assert.throws(() => sicherSchreiben(f, "[1,2,3]")); } finally { fs.writeFileSync = w; } assert.equal(fs.readFileSync(f, "utf-8"), "[1]");
  for (const n of ["scrape-markets.js", "scrape-offer-pages.js", "verlauf.js", "discover-products.js"]) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", n), "utf-8"), /fs\.writeFileSync\([^)]*(json|outFile|datei)/, n);
});
test("Preise: Abzug, Strichpreise, Unsinn", () => { for (const [t, p] of [["-1,99 €", null], ["–,79 €", 0.79], ["2,– €", 2], ["€ 1,99", 1.99], ["", null], [null, null], [{}, null], [NaN, null], [Infinity, null], ["1.299,00 €", 1299]]) assert.equal(parseOfferPrice(t), p, String(t)); });
test("App und Scraper lesen Preise mit derselben Logik", { skip: !fs.existsSync("/home/claude/focosm/focosm/src/offers.js") }, () => { const k = s => s.slice(s.indexOf("const NUM"), s.indexOf("lose Ware wird")).replace(/export /g, ""); assert.equal(k(fs.readFileSync(path.join(__dirname, "..", "preis.js"), "utf-8")), k(fs.readFileSync("/home/claude/focosm/focosm/src/offers.js", "utf-8"))); });
test("Verlauf: ungültige Tage, Preise und alte Reihen", () => { const r = verlaufErgaenzen({ "https://x/a": [["2026-12-20", 2]] }, [P("https://x/a?t=1", "2,00 €"), P("https://x/b", "gratis"), { url: null }, P("https://x/c", "1,00 €", "kaputt"), P("https://x/a", "9,00 €", "2026-12-01")]); assert.deepEqual(r, { "https://x/a": [["2026-12-20", 2]] }); assert.ok(verlaufErgaenzen({ "https://x/a": Array.from({ length: 300 }, (_, i) => ["2026-01-01", i]) }, [P("https://x/a", "5,00 €")])["https://x/a"].length <= 100); });
test("Katalog: Zusammenführen und Aussortieren mit kaputten Einträgen", () => {
  const now = Date.parse("2026-12-27T12:00:00Z"), m = new Map([["a", P("a", "1 €")], ["b", { url: "b", error: "x" }], ["c", P("c", "1 €", "2026-01-01")], ["d", { ...P("d", "1 €"), scrapedAt: null }], ["e", null]]); assert.deepEqual(S.finalize(m, now).map(x => x.url), ["a"]);
  assert.equal(S.mergeResult(P("a", "2,00 €"), { url: "a", error: "HTTP 500" }).price, "2,00 €"); assert.equal(S.mergeResult(undefined, P("a", "1 €")).price, "1 €"); assert.deepEqual(S.planBatch([], []), []); assert.deepEqual(S.planBatch([{ store: "gibtesnicht", url: "x" }], []), []); assert.equal(S.pickPrice([], "x"), null);
});
test("Veröffentlichung: leere, fremde und fehlende Dateien", () => {
  const q = tmp(), z = tmp(); fs.writeFileSync(path.join(q, "markt-produkte.json"), "[]"); fs.writeFileSync(path.join(q, "filialen.json"), '{"kaufland":{"liste":[["x",1]]}}'); fs.writeFileSync(path.join(q, "preisverlauf.json"), "[1]"); fs.writeFileSync(path.join(q, "geheim.env"), "TOKEN"); assert.deepEqual(uebernehmen(q, z, () => {}), []); assert.deepEqual(fs.readdirSync(z), []);
  for (const v of [null, 5, "x", {}, [null], [{}]]) assert.ok(mangel("markt-produkte.json", v)); assert.ok(mangel("filialen.json", null)); assert.ok(mangel("filialen.json", { kaufland: { liste: [null] }, globus: { liste: [[1, 2]] } }));
});
test("Bitfelder an den Rändern", () => { for (const n of [1, 7, 8, 9, 789]) { const b = F.packBits(n, i => i === n - 1); assert.ok(F.hasBit(b, n - 1)); assert.equal(F.hasBit(b, n + 50), false); } });
