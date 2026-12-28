/**
 * nutzer-preise.js – holt die anonymen Preise der FoCoSm-Nutzer vom Sammeldienst (Ordner sammeldienst/) → nutzer-preise.json
 * Adresse: Repository-Variable SAMMEL_URL. Ohne Adresse passiert nichts.
 */
const fs = require("node:fs"), ZIEL = "nutzer-preise.json";
const NAMEN = { edeka: "EDEKA", rewe: "REWE", netto: "Netto", aldi: "ALDI Nord", lidl: "LIDL", penny: "PENNY", aldi_s: "ALDI Süd", kaufland: "Kaufland", norma: "Norma", globus: "Globus", famila: "famila", marktkauf: "Marktkauf", nahkauf: "nahkauf", denns: "denns BioMarkt", dm: "dm", rossmann: "Rossmann", mueller: "Müller" };
function umwandeln(liste) {
  return (Array.isArray(liste) ? liste : []).filter(x => x && Object.hasOwn(NAMEN, x.markt) && /^\d{5}$/.test(x.plz) && typeof x.name === "string" && x.name.length <= 80 && x.preis > 0 && x.preis <= 200 && /^\d{4}-\d\d$/.test(x.monat))
    .map(x => ({ store: NAMEN[x.markt], storeId: x.markt, title: x.kg ? `${x.name}, 1 kg` : x.name, price: `${x.preis.toFixed(2).replace(".", ",")} €`, scrapedAt: `${x.monat}-01T12:00:00.000Z`, plz: x.plz, nutzer: true }));
}
module.exports = { umwandeln };
if (require.main === module) (async () => {
  const url = process.env.SAMMEL_URL; if (!url) return console.log("ℹ️  Kein Sammeldienst eingerichtet (SAMMEL_URL fehlt), nichts zu holen.");
  const r = await fetch(`${url.replace(/\/+$/, "")}/v1/export`, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`Sammeldienst antwortet mit ${r.status}`);
  const l = umwandeln(await r.json()); fs.writeFileSync(ZIEL + ".neu", JSON.stringify(l, null, 1) + "\n"); fs.renameSync(ZIEL + ".neu", ZIEL); console.log(`✅ ${l.length} Preise von Nutzern`);
})().catch(e => { console.error(`✗ ${e.message}`); process.exit(1); });
