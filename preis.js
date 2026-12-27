/* preis.js – gleiche Logik wie FoCoSm src/offers.js (bitte beide zusammen ändern)
   ── Preise zuverlässig aus Markt-Texten lesen ────────────────
   Die Preisfelder des Markt-Scrapers enthalten oft nicht einfach „1,99 €",
   sondern z. B. „0,015 l (463,33 € je 1 l)", „(1 L = 82,41 €)", „1 St (11,95 €
   je 1 St)" oder „+ 0,25 € Pfand". Früher zählte schlicht die erste Zahl –
   daraus wurden 0,015 €, 1 € und 0,25 €. Regel hier: Im Zweifel null (Angebot
   wird nicht gezeigt) statt eines falschen Preises. */

const NUM = "\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d+)?";
const UNIT = "kg|g|ml|cl|l|liter|stück|stk|st|wl|blatt|m";
const UNITS = { kg: ["kg", 1], g: ["kg", 0.001], l: ["l", 1], liter: ["l", 1], ml: ["l", 0.001], cl: ["l", 0.01],
  "stück": ["st", 1], stk: ["st", 1], st: ["st", 1], wl: ["wl", 1], blatt: ["blatt", 1], m: ["m", 1] };

function num(t) {
  let s = String(t);
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");
  return parseFloat(s.replace(",", "."));
}
const round2 = n => Math.round((n + 1e-9) * 100) / 100;

// Packungsgröße aus einem Text: „6 x 75 g", „750 + 75 g", „0,7 l", „4er Set"
function packAmount(text, base) {
  const s = String(text || "");
  const re = new RegExp(`(?:(\\d+)\\s*[x×]\\s*)?(?:(${NUM})\\s*\\+\\s*)?(${NUM})\\s*(${UNIT})(?![a-zäöüß])`, "gi");
  for (const m of s.matchAll(re)) {
    const [b, f] = UNITS[m[4].toLowerCase()];
    if (b !== base) continue;
    const a = (m[1] ? +m[1] : 1) * ((m[2] ? num(m[2]) : 0) + num(m[3])) * f;
    if (a > 0) return a;
  }
  if (base === "st") { const m = s.match(/(\d+)er[\s-]?(?:set|pack)/i); if (m) return +m[1]; }
  return null;
}

/** Verkaufspreis in Euro oder null, wenn er sich nicht sicher bestimmen lässt. */
function parseOfferPrice(raw, title = "") {
  if (raw == null) return null;
  if (typeof raw === "number") return raw > 0 && Number.isFinite(raw) ? raw : null;
  let s = String(raw).replace(/[\u00a0\u202f\s]+/g, " ").trim();
  if (!s) return null;
  if (/versand|spare /i.test(s) || /^[-–−]\s?\d/.test(s)) return null; // Versand-Werbung bzw. Abzug („-1,99 €")
  s = s.replace(/(^|[^\d,.])[-–—]\s?,\s?(\d{2})(?!\d)/g, "$10,$2").replace(/(\d),\s?[-–—]{1,2}(?=\s|€|$)/g, "$1,00"); // „–,79 €", „2,– €"
  if (new RegExp(`^€\\s*(?:${NUM})$`).test(s)) s = `${s.slice(1).trim()} €`; // „€ 1,99"
  s = s.replace(new RegExp(`niedrigster preis:?\\s*(?:${NUM})\\s*€\\*?`, "gi"), " ").trim(); // 30-Tage-Tiefstpreis
  s = s.replace(new RegExp(`\\+?\\s*(?:${NUM})\\s*€\\s*Pfand(?:\\s+(?:EINWEG|MEHRWEG))?`, "gi"), " ").trim();
  if (!s) return null;

  if (!s.includes("€")) {
    if (new RegExp(`^(?:${NUM})$`).test(s)) return num(s) || null;
    const m = s.match(/(?<![\d.,=])(\d+[.,]\d{2})(?![\d.,])/); // „…verschiedene Sorten2.49Packungkg = 13.83"
    return m ? num(m[1]) || null : null;
  }

  // Grundpreise herauslösen: „1 L = 82,41 €" bzw. „463,33 € je 1 l" / „1,79 €/kg"
  // Ohne Klammer („3,90 €/1 kg", „5,99 € / 1 Stk.") ist es bereits der Preis selbst.
  let unit = null;
  const take = (whole, price, q, u) => {
    if (!unit) {
      const [b, f] = UNITS[u.toLowerCase()], amount = (q ? num(q) : 1) * f;
      unit = { per: num(price) / amount, amount, base: b, raw: num(price), main: !whole.includes("(") && !whole.includes("=") };
    }
    return " ";
  };
  let rest = s
    .replace(new RegExp(`\\(?\\s*(${NUM})?\\s*(${UNIT})\\s*=\\s*(${NUM})\\s*€\\s*\\)?`, "gi"), (w, q, u, p) => take(w, p, q, u))
    .replace(new RegExp(`\\(?\\s*(${NUM})\\s*€[*¹²³⁴⁵⁶⁷⁸⁹⁰]*\\s*(?:\\/|je)\\s*(${NUM})?\\s*(${UNIT})(?![a-zäöüß])\\.?\\s*\\)?`, "gi"), (w, p, q, u) => take(w, p, q, u));

  const plain = rest.match(new RegExp(`(${NUM})\\s*€`));
  if (plain) return round2(num(plain[1])) || null;
  if (!unit) return null;
  if (unit.main) return unit.raw || null;
  if (unit.base === "blatt" || unit.base === "m") return null; // „20 Rollen je 200 Blatt" ist nicht eindeutig
  const amount = packAmount(rest, unit.base) ?? packAmount(title, unit.base);
  if (amount) {
    // Grundpreise sind auf den Cent gerundet: bei zu großer Unschärfe (z. B. 72 WL × 0,20 €) lieber nichts zeigen
    if ((amount / unit.amount) * 0.005 > 0.0201) return null;
    return round2(unit.per * amount) || null;
  }
  return /\blose\b/i.test(title) ? unit.raw : null; // lose Ware wird nach Gewicht verkauft
}

/** 3.79 → "3,79 €" (Format der Ergebnis-Dateien) */
const euro = n => `${n.toFixed(2).replace(".", ",")} €`;

module.exports = { parseOfferPrice, packAmount, euro };
