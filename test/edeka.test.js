/* EDEKA Hessenring: Zuordnung, Coupons, Gültigkeit, Gebiet */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { spawnSync } = require("node:child_process");
const root = path.join(__dirname, ".."), hatPython = spawnSync("python3", ["-c", "import pdfplumber, scipy"]).status === 0;
const py = code => { const r = spawnSync("python3", ["-c", `import importlib.util,json\ns=importlib.util.spec_from_file_location('e','parse-edeka-flyer.py');e=importlib.util.module_from_spec(s);s.loader.exec_module(e)\n${code}`], { cwd: root, encoding: "utf-8" }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const opt = { skip: !hatPython && "pdfplumber/scipy nicht installiert" };
const SEITE = `
def w(t,x0,y0,s,f='EDEKAText',b=None): return dict(t=t,x0=x0,x1=x0+(b or len(t)*s*.5),y0=y0,y1=y0+s*1.1,f=f,s=s,up=True)
class Pg:
    def __init__(s,t): s.t=t
    def dedupe_chars(s,**k): return s
    def extract_text(s): return s.t
def seite(ws,t=''):
    e.words=lambda p: ws
    return [{k:v for k,v in x.items() if k in('name','price','ok','old','coupon')}|{'titel':e.titel(x)} for x in e.page(Pg(t))[0]]
`;
test("Preis und Produkt: nebeneinander, alter Preis, Grundpreis prüft", opt, () => {
  const r = py(`${SEITE}
print(json.dumps(seite([w('Weihenstephan Butter',20,100,19,'EDEKAHead'),w('250 g, (1 kg = 4.44)',20,124,11),w('1.11',150,200,42),w('Joghurt mild',300,100,19,'EDEKAHead'),w('500 g, (1 kg = 1.76)',300,124,11),w('statt 2.39',420,190,13,'EDEKAHead'),w('0',420,200,123),w('88',480,205,82)])))`);
  assert.deepEqual(r.map(x => [x.titel, x.price, x.ok, x.old]), [["Weihenstephan Butter, 250 g", 1.11, true, null], ["Joghurt mild, 500 g", 0.88, true, 2.39]]);
});
test("Widerspricht der Grundpreis, gibt es kein Angebot", opt, () => { assert.deepEqual(py(`${SEITE}
print(json.dumps(seite([w('Butter',20,100,19,'EDEKAHead'),w('250 g, (1 kg = 4.44)',20,124,11),w('9.99',60,180,42)])))`), []); });
test("Coupon-Preis wird nie zum normalen Preis und hängt am richtigen Produkt", opt, () => {
  const ws = "[w('Kaffee Crema',20,250,19,'EDEKAHead'),w('500 g, mit Coupon: (1 kg = 11.98), ohne Coupon: (1 kg = 12.98)',20,274,11,b=100),w('ohne Coupon!',140,270,20,'EDEKAHead'),w('6',140,290,89),w('49',185,295,59),w('mit Coupon!',260,240,31,'EDEKAHead'),w('5',260,270,115),w('99',315,275,77)]";
  const [a] = py(`${SEITE}\nprint(json.dumps(seite(${ws},'Preis von 5.99 € je Packung statt 6.49 €')))`); assert.equal(a.price, 6.49); assert.equal(a.coupon, 5.99);
  const [b] = py(`${SEITE}\nprint(json.dumps(seite(${ws},'ohne Coupon-Text')))`); assert.equal(b.price, 6.49); assert.equal(b.coupon, undefined, "ohne Bestätigung im Coupon-Text kein Coupon-Preis");
});
test("Gültigkeit über den Jahreswechsel; Unsinn wird abgelehnt", opt, () => { assert.deepEqual(py("print(json.dumps([e.gueltig(t) for t in ['Gültig von Montag, 28. Dezember 2026 bis Samstag, 2. Januar 2027','Gültig von Montag, 28. Foo 2026 bis Samstag, 2. Januar 2027','Gültig von Montag, 1. Januar 2026 bis Samstag, 2. Januar 2027','']]))"), [["2026-12-28", "2027-01-02"], null, null, null]); });
test("Gebiet: Städte liegen richtig, außerhalb gelten die Angebote nicht", () => {
  const { liste } = require("../edeka-gebiet.json"), nah = (a, b) => liste.reduce((m, p) => { const d = (p[0] - a) ** 2 + ((p[1] - b) * 0.63) ** 2; return d < m[0] ? [d, p[3]] : m; }, [Infinity])[1];
  for (const [a, b] of [[50.55, 9.68], [51.31, 9.49], [50.81, 8.77], [50.58, 8.67], [50.98, 11.03], [51.53, 9.93], [50.87, 8.02]]) assert.equal(nah(a, b), "hessenring"); for (const [a, b] of [[50.11, 8.68], [49.87, 8.65], [50.08, 8.24], [52.52, 13.4], [49.79, 9.95], [48.1, 11.6], [52.37, 9.73], [50.94, 6.96]]) assert.equal(nah(a, b), "-");
});
test("Veröffentlichte Datei: nur einwandfreie Zeilen, Coupon günstiger als der Preis", () => {
  const { uebernehmen } = require("../daten-pruefen.js"), ziel = fs.mkdtempSync(path.join(os.tmpdir(), "e-")); assert.ok(uebernehmen(root, ziel, () => {}).includes("edeka-prospekt-angebote.json")); const p = t => parseFloat(t.replace(",", "."));
  for (const o of JSON.parse(fs.readFileSync(path.join(ziel, "edeka-prospekt-angebote.json"), "utf-8"))) { assert.equal(o.image, null, "keine Bilder"); assert.equal(o.branch, "hessenring"); if (o.cardPrice) assert.ok(p(o.cardPrice) < p(o.price)); if (o.oldPrice) assert.ok(p(o.oldPrice) > p(o.price)); }
});
