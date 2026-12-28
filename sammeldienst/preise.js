/* FoCoSm-Sammeldienst: nimmt einzelne Preise von Nutzern an, die das Teilen eingeschaltet haben.
   Gespeichert werden nur Markt, PLZ des Marktes, Artikel, Preis und Monat. Keine Nutzerkennung, keine Uhrzeit, kein Bon, keine IP-Adresse.
   Läuft als Cloudflare Worker mit D1-Datenbank; für Tests genügt jede Datenbank mit derselben Schnittstelle.
     POST /v1/preis    {markt, plz, name, preis, monat, kg?}
     GET  /v1/export   alle geprüften Preise (holt der tägliche GitHub-Lauf ab) */
export const MAERKTE = new Set(["edeka", "rewe", "netto", "aldi", "lidl", "penny", "aldi_s", "kaufland", "norma", "globus", "famila", "marktkauf", "nahkauf", "denns", "dm", "rossmann", "mueller"]);
export const MONATE = 6, JE_TAG = 300; // Preise nach 6 Monaten löschen; höchstens 300 Meldungen je Anschluss und Tag
const kopf = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" };
const antwort = (code, j) => new Response(JSON.stringify(j), { status: code, headers: kopf });
const monatVon = d => d.toISOString().slice(0, 7), vor = (d, n) => monatVon(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)));

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS preise (markt TEXT NOT NULL, plz TEXT NOT NULL, artikel TEXT NOT NULL, name TEXT NOT NULL, kg INTEGER NOT NULL, monat TEXT NOT NULL, cent INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (markt, plz, artikel, kg, monat, cent))",
  "CREATE TABLE IF NOT EXISTS bremse (wer TEXT PRIMARY KEY, tag TEXT NOT NULL, n INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS salz (tag TEXT PRIMARY KEY, wert TEXT NOT NULL)",
];

/** Meldung prüfen → bereinigt oder null. Unbekannte Felder werden verworfen, nicht gespeichert */
export function pruefen(b, jetzt = new Date()) {
  if (!b || typeof b !== "object" || !MAERKTE.has(b.markt) || typeof b.plz !== "string" || !/^\d{5}$/.test(b.plz) || typeof b.name !== "string" || typeof b.preis !== "number") return null;
  const name = b.name.normalize("NFC").replace(/\s+/g, " ").trim(), cent = Math.round(b.preis * 100);
  // Nur Warennamen: keine Links, Adressen, langen Nummern (Telefon, Karte, Kundennummer)
  if (name.length < 3 || name.length > 80 || !/\p{L}{3}/u.test(name) || !/^[\p{L}\p{N} .,%&'’"!()\/+:*°®-]+$/u.test(name) || /\d{6,}|https?:|www\.|\/\//i.test(name) || !(cent >= 5 && cent <= 20000)) return null;
  if (typeof b.monat !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.monat) || b.monat > monatVon(jetzt) || b.monat < vor(jetzt, 2)) return null;
  return { markt: b.markt, plz: b.plz, name, artikel: name.toLowerCase(), cent, monat: b.monat, kg: b.kg === true ? 1 : 0 };
}

/** Zählt je Anschluss und Tag. Statt der IP-Adresse steht nur ein Prüfwert da, dessen Schlüssel jeden Tag wechselt und gelöscht wird */
async function zuViel(db, ip, jetzt) {
  const tag = jetzt.toISOString().slice(0, 10);
  await db.prepare("DELETE FROM salz WHERE tag <> ?").bind(tag).run(); await db.prepare("DELETE FROM bremse WHERE tag <> ?").bind(tag).run();
  await db.prepare("INSERT OR IGNORE INTO salz (tag, wert) VALUES (?, ?)").bind(tag, crypto.randomUUID() + crypto.randomUUID()).run();
  const { wert } = await db.prepare("SELECT wert FROM salz WHERE tag = ?").bind(tag).first();
  const wer = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${wert}|${ip}`)))].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join("");
  const r = await db.prepare("INSERT INTO bremse (wer, tag, n) VALUES (?, ?, 1) ON CONFLICT(wer) DO UPDATE SET n = n + 1 RETURNING n").bind(wer, tag).first();
  return r.n > JE_TAG;
}
export async function aufraeumen(db, jetzt = new Date()) { await db.prepare("DELETE FROM preise WHERE monat < ?").bind(vor(jetzt, MONATE - 1)).run(); const tag = jetzt.toISOString().slice(0, 10); await db.prepare("DELETE FROM bremse WHERE tag <> ?").bind(tag).run(); await db.prepare("DELETE FROM salz WHERE tag <> ?").bind(tag).run(); }

const mitte = l => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Je Markt, PLZ und Artikel der Preis des neuesten Monats. Ausreißer gegenüber den übrigen Meldungen desselben Artikels fallen weg */
export function zusammenfassen(zeilen) {
  const alle = new Map(), gruppen = new Map();
  for (const z of zeilen) { const a = `${z.artikel}|${z.kg}`, g = `${z.markt}|${z.plz}|${a}`; (alle.get(a) || alle.set(a, []).get(a)).push(...Array(Math.min(z.n, 20)).fill(z.cent)); (gruppen.get(g) || gruppen.set(g, []).get(g)).push(z); }
  const out = [];
  for (const l of gruppen.values()) {
    const m = l.reduce((x, z) => (z.monat > x ? z.monat : x), ""), neu = l.filter(z => z.monat === m).sort((a, b) => b.n - a.n || a.cent - b.cent), z = neu[0], ref = alle.get(`${z.artikel}|${z.kg}`);
    if (ref.length >= 3 && (z.cent > mitte(ref) * 2.5 || z.cent < mitte(ref) / 2.5)) continue;
    out.push({ markt: z.markt, plz: z.plz, name: z.name, preis: z.cent / 100, monat: m, ...(z.kg ? { kg: true } : {}) });
  }
  return out.sort((a, b) => (a.markt + a.plz + a.name < b.markt + b.plz + b.name ? -1 : 1));
}

/** Tabellen beim ersten Aufruf anlegen, dann ist zum Einrichten kein weiterer Schritt nötig */
const fertig = new WeakMap();
const bereit = db => { if (!fertig.has(db)) fertig.set(db, (async () => { for (const s of SCHEMA) await db.prepare(s).run(); })().catch(e => { fertig.delete(db); throw e; })); return fertig.get(db); };

export default {
  async fetch(req, env, _ctx, jetzt = new Date()) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });
    try {
      if (url.pathname.startsWith("/v1/")) await bereit(env.DB);
      if (req.method === "POST" && url.pathname === "/v1/preis") {
        const t = await req.text(); if (t.length > 600) return antwort(413, { fehler: "zu groß" }); let b; try { b = JSON.parse(t); } catch { return antwort(400, { fehler: "ungültig" }); }
        const p = pruefen(b, jetzt); if (!p) return antwort(400, { fehler: "ungültig" });
        if (await zuViel(env.DB, req.headers.get("CF-Connecting-IP") || "?", jetzt)) return antwort(429, { fehler: "zu viele Meldungen" });
        await env.DB.prepare("INSERT INTO preise (markt, plz, artikel, name, kg, monat, cent, n) VALUES (?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1").bind(p.markt, p.plz, p.artikel, p.name, p.kg, p.monat, p.cent).run();
        return antwort(200, { ok: true });
      }
      if (req.method === "GET" && url.pathname === "/v1/export") return antwort(200, zusammenfassen((await env.DB.prepare("SELECT markt, plz, artikel, name, kg, monat, cent, n FROM preise").all()).results));
      if (req.method === "GET" && url.pathname === "/") return antwort(200, { dienst: "FoCoSm-Preise", gespeichert: "Markt, PLZ des Marktes, Artikel, Preis, Monat", geloescht: `nach ${MONATE} Monaten` });
      return antwort(404, { fehler: "unbekannt" });
    } catch { return antwort(500, { fehler: "Fehler im Dienst" }); } // keine Einzelheiten nach außen und keine Eingaben ins Protokoll
  },
  async scheduled(_e, env) { await bereit(env.DB); await aufraeumen(env.DB); },
};
