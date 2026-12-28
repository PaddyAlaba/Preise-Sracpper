const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { pruefen } = require("../bericht.js"), { uebrigeAlte } = require("../scrape-offer-pages.js");
const T = Date.parse("2026-12-28T08:00:00Z"), z = (storeId, at = "2026-12-28T06:00:00Z") => ({ storeId, scrapedAt: at });
const A = ["aldi", "aldi_s", "kaufland", "lidl", "norma", "penny", "denns", "rossmann"].map(s => z(s)), K = ["aldi", "aldi_s", "globus", "lidl", "rossmann", "dm"].map(s => z(s));
test("Bericht: alles frisch ist grün, übersprungene Schritte stören nicht", () => assert.deepEqual(pruefen({ angebote: A, katalog: K, edeka: [z("edeka")] }, { a: "success", b: "skipped", c: "" }, T).fehler, []));
test("Bericht: gescheiterter Schritt, fehlender Markt und veraltete Daten fallen auf", () => {
  const f = pruefen({ angebote: A.filter(o => o.storeId !== "penny"), katalog: K, edeka: [z("edeka", "2026-12-20T00:00:00Z")] }, { "EDEKA-Prospekt": "failure" }, T).fehler.join("|"); assert.match(f, /EDEKA-Prospekt“ ist gescheitert/); assert.match(f, /PENNY \(Angebote\): keine Daten/); assert.match(f, /Hessenring \(Angebote\): nichts Frisches/); assert.equal(pruefen({}, {}, T).fehler.length, 15);
});
test("Fällt ein Markt aus, bleiben nur seine noch gültigen Angebote", () => {
  const alt = [{ ...z("penny", "2026-12-27T05:00:00Z"), validUntil: "2027-01-02", n: 1 }, { ...z("penny", "2026-12-27T05:00:00Z"), validUntil: "2026-12-27", n: 2 }, { ...z("norma", "2026-12-27T05:00:00Z"), n: 3 }, { ...z("norma", "2026-12-10T05:00:00Z"), n: 4 }, { ...z("lidl", "2026-12-27T05:00:00Z"), n: 5 }, null, {}];
  assert.deepEqual(uebrigeAlte(alt, [z("lidl")], "2026-12-28", () => {}).map(o => o.n), [1, 3]); assert.deepEqual(uebrigeAlte([], [], "2026-12-28", () => {}), []);
});
test("Workflow ruft nur vorhandene Skripte auf", () => { const y = fs.readFileSync(path.join(__dirname, "../.github/workflows/scrape.yml"), "utf-8"); const s = [...y.matchAll(/^\s*(?:run: )?(?:node|python3) ([\w-]+\.(?:js|py))/gm)].map(m => m[1]); assert.ok(s.length >= 7, s.join()); for (const f of s) assert.ok(fs.existsSync(path.join(__dirname, "..", f)), f); });
