/**
 * filialen.js – welche Angebote gelten in welcher Filiale?
 * Die App sucht aus filialen.json die nächste Filiale zum eingegebenen Standort. Der Standort
 * selbst verlässt das Handy nicht.
 *   liste:  [Breite, Länge, Name, Nummer/Slug, Bit]   nurIn (am Angebot): Bitfeld als Base64
 *   kaufland: Bit = Filiale · penny: Bit = Verkaufsregion · globus: nur Link zum Prospekt der Markthalle
 */
const { GLOBUS_FILIALEN } = require("./globus-locations.js");

function packBits(size, test) {
  const b = Buffer.alloc(Math.ceil(size / 8));
  for (let i = 0; i < size; i++) if (test(i)) b[i >> 3] |= 1 << (i & 7);
  return b.toString("base64");
}
function hasBit(bits, i) { const b = Buffer.from(bits, "base64"); return !!(b[i >> 3] & (1 << (i & 7))); }
const entfernung = (a, b) => { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.hypot(x, y) * 6371; };

/** Wenige Filialen auswählen, deren Seiten zusammen alle Artikel zeigen, die auf der allgemeinen Seite fehlen. */
function kauflandAuswahl(bekannt, listen, max) {
  const offen = new Set(listen.filter(Boolean).flatMap(l => [...l]).filter(id => !bekannt.has(id))), wahl = [];
  while (offen.size && wahl.length < max) {
    let best = -1, treffer = 0;
    listen.forEach((l, n) => { if (!l) return; let t = 0; for (const id of offen) if (l.has(id)) t++; if (t > treffer) { treffer = t; best = n; } });
    if (best < 0) break;
    wahl.push(best);
    for (const id of listen[best]) offen.delete(id);
  }
  return wahl;
}

/** Artikel mit ihren Filialen verbinden. Weicht ein Preis ab, gilt je Filiale der Preis der nächsten gelesenen Filialseite. */
function kauflandZuordnen(basis, seiten, nummern, filialen) {
  const alle = packBits(filialen.length, () => true), gruppen = new Map();
  const add = (i, n) => { const k = `${i.id}|${i.validFrom}`; const g = gruppen.get(k) || gruppen.set(k, new Map()).get(k); const e = g.get(i.price) || g.set(i.price, { item: i, seiten: [] }).get(i.price); if (n != null) e.seiten.push(n); };
  for (const i of basis) add(i, null);
  for (const s of seiten) for (const i of s.items) add(i, s.n);
  const out = [];
  for (const g of gruppen.values()) {
    const varianten = [...g.values()], bits = nummern[varianten[0].item.id];
    if (!bits) { out.push(...varianten.map(v => v.item)); continue; }
    if (varianten.length === 1) { out.push(bits === alle ? varianten[0].item : { ...varianten[0].item, nurIn: bits }); continue; }
    const punkte = varianten.flatMap((v, x) => v.seiten.map(n => [n, x]));
    const wahl = filialen.map((f, n) => { let best = 0, d = Infinity; for (const [p, x] of punkte) { const e = p === n ? -1 : entfernung(f, filialen[p]); if (e < d) { d = e; best = x; } } return best; });
    varianten.forEach((v, x) => { const b = packBits(filialen.length, n => wahl[n] === x && hasBit(bits, n)); if (/[^A=]/.test(b)) out.push({ ...v.item, nurIn: b, preisRegional: true }); });
  }
  return out;
}

const rund = n => Math.round(Number(n) * 1e4) / 1e4;
function pennyFilialen(maerkte) {
  const ok = maerkte.filter(m => m.sellingRegion && Number(m.latitude) && Number(m.longitude)), regionen = [...new Set(ok.map(m => m.sellingRegion))].sort();
  return { regionen, liste: ok.map(m => [rund(m.latitude), rund(m.longitude), [m.city, m.streetWithHouseNumber].filter(Boolean).join(", "), m.wwIdent, regionen.indexOf(m.sellingRegion)]) };
}
/** Filialen aller Märkte mit filialabhängigen Angeboten. Fällt PENNY aus, gilt die letzte Liste. */
async function alleFilialen(get, vorher) {
  let penny = vorher?.penny || null;
  try { const neu = pennyFilialen(JSON.parse(await get("https://www.penny.de/.rest/market"))); if (neu.liste.length > 500) penny = neu; } catch (e) { console.log(`✗ [PENNY] Marktliste: ${e.message}`); }
  return {
    stand: new Date().toISOString().slice(0, 10),
    kaufland: { liste: require("./kaufland-filialen.json").map((f, n) => [...f, n]) },
    globus: { prospekt: "https://www.globus.de/{key}/aktuelles-prospekt.php", liste: Object.entries(GLOBUS_FILIALEN).map(([slug, [a, b, name]]) => [a, b, name, slug]) },
    edeka: require("./edeka-gebiet.json"), // Region der EDEKA Hessenring; „-" = andere EDEKA-Region, dort gelten diese Angebote nicht
    ...(penny ? { penny } : {}),
  };
}
module.exports = { packBits, hasBit, kauflandAuswahl, kauflandZuordnen, pennyFilialen, alleFilialen };
