/* Sammeldienst gegen eine echte SQLite-Datenbank mit der Schnittstelle von D1 */
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import w, { SCHEMA, pruefen, zusammenfassen, aufraeumen, JE_TAG } from "../preise.js";
const NOW = new Date("2026-12-28T10:00:00Z");
const db = () => { const d = new DatabaseSync(":memory:"); SCHEMA.forEach(s => d.exec(s)); return { d, prepare: s => { const st = d.prepare(s), mk = a => ({ bind: (...x) => mk(x), run: async () => st.run(...a), first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }) }); return mk([]); } }; };
const P = { markt: "rewe", plz: "36132", name: "ja! Vollmilch 1l", preis: 1.09, monat: "2026-12" };
const post = (env, b, ip = "1.2.3.4", now = NOW) => w.fetch(new Request("https://x/v1/preis", { method: "POST", headers: { "CF-Connecting-IP": ip }, body: typeof b === "string" ? b : JSON.stringify(b) }), env, null, now), get = async env => (await w.fetch(new Request("https://x/v1/export"), env)).json();

test("Preis annehmen, zusammenzählen, ausgeben; Zusatzangaben werden nicht gespeichert", async () => {
  const env = { DB: db() }; for (const x of [P, { ...P, nutzer: "Patrick", zeit: "12:31" }, { ...P, plz: "36037", preis: 1.19 }]) assert.equal((await post(env, x)).status, 200);
  assert.deepEqual(await get(env), [{ markt: "rewe", plz: "36037", name: P.name, preis: 1.19, monat: "2026-12" }, { markt: "rewe", plz: "36132", name: P.name, preis: 1.09, monat: "2026-12" }]);
  const all = JSON.stringify(["preise", "bremse", "salz"].map(t => env.DB.d.prepare(`SELECT * FROM ${t}`).all())); assert.ok(!/Patrick|12:31|1\.2\.3\.4/.test(all)); assert.equal(env.DB.d.prepare("SELECT n FROM preise WHERE plz='36132'").get().n, 2);
});
test("Ungültiges wird abgelehnt", async () => {
  for (const x of [{ plz: "3613" }, { plz: 36132 }, { markt: "constructor" }, { preis: "1" }, { preis: NaN }, { preis: 0 }, { preis: 999 }, { name: "ab" }, { name: "x".repeat(90) }, { name: "Ruf 0665212345 an" }, { name: "www.werbung" }, { name: "<b>Milch</b>" }, { name: "Milch; DROP" }, { monat: "2026-08" }, { monat: "2027-01" }, { monat: "2026-13" }]) assert.equal(pruefen({ ...P, ...x }, NOW), null, JSON.stringify(x)); for (const x of [null, 5, [], "x"]) assert.equal(pruefen(x, NOW), null);
  const env = { DB: db() }; assert.equal((await post(env, "{kaputt")).status, 400); assert.equal((await post(env, "x".repeat(700))).status, 413); assert.equal((await w.fetch(new Request("https://x/gibtsnicht"), env)).status, 404); assert.equal((await w.fetch(new Request("https://x/"), env)).status, 200);
});
test("Bremse je Anschluss, am nächsten Tag vergessen", async () => {
  const env = { DB: db() }; for (let i = 0; i < JE_TAG; i++) assert.equal((await post(env, P)).status, 200); assert.equal((await post(env, P)).status, 429); assert.equal((await post(env, P, "5.6.7.8")).status, 200); assert.equal((await post(env, P, "1.2.3.4", new Date("2026-12-29T00:01:00Z"))).status, 200); assert.equal(env.DB.d.prepare("SELECT count(*) c FROM bremse").get().c, 1); assert.equal(env.DB.d.prepare("SELECT count(*) c FROM salz").get().c, 1);
});
test("Ausreißer fallen weg, neuester Monat zählt, bei Streit die Mehrheit", () => {
  const z = (plz, cent, n = 1, monat = "2026-12") => ({ markt: "rewe", plz, artikel: "milch", name: "Milch", kg: 0, monat, cent, n }); assert.deepEqual(zusammenfassen([z("1", 109, 3), z("2", 999)]).map(x => x.plz), ["1"]); assert.equal(zusammenfassen([z("1", 99, 9, "2026-11"), z("1", 109)])[0].preis, 1.09); assert.equal(zusammenfassen([z("1", 99, 1), z("1", 109, 2)])[0].preis, 1.09);
});
test("alte Preise werden gelöscht", async () => { const env = { DB: db() }; env.DB.d.exec("INSERT INTO preise VALUES ('rewe','36132','a','A',0,'2026-06',100,1),('rewe','36132','b','B',0,'2026-07',100,1)"); await aufraeumen(env.DB, NOW); assert.deepEqual(env.DB.d.prepare("SELECT artikel FROM preise").all().map(x => x.artikel), ["b"]); });

test("legt fehlende Tabellen beim ersten Aufruf selbst an", async () => { const d = new DatabaseSync(":memory:"), DB = { prepare: s => { const mk = a => ({ bind: (...x) => mk(x), run: async () => d.prepare(s).run(...a), first: async () => d.prepare(s).get(...a) ?? null, all: async () => ({ results: d.prepare(s).all(...a) }) }); return mk([]); } }; assert.deepEqual(await get({ DB }), []); assert.equal((await post({ DB }, P)).status, 200); assert.equal((await get({ DB })).length, 1); });
