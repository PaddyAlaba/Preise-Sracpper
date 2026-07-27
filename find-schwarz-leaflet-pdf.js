/**
 * find-schwarz-leaflet-pdf.js
 * ─────────────────────────────────────────────────────────────────────
 * LIDL (und vermutlich auch Kaufland, da beide zum Schwarz-Konzern
 * gehören) zeigen ihren Prospekt über einen reinen JavaScript-/Bild-
 * Blätterkatalog an – ein normaler Seitenabruf liefert dafür keinen
 * brauchbaren Inhalt (siehe README, Abschnitt "LIDL-Prospekt").
 *
 * DER ENTSCHEIDENDE FUND (danke an den Nutzer für den Hinweis!): Dieser
 * Blätterkatalog lädt INTERN trotzdem eine echte PDF-Datei nach – über
 * eine Netzwerk-Anfrage an "endpoints.leaflets.schwarz", deren Antwort
 * ein Feld "pdfUrl" enthält. Das lässt sich über Playwrights
 * Netzwerk-Abhör-Funktion abfangen, OHNE die genaue API-Struktur im
 * Voraus zu kennen (kein Rätselraten wie sonst bei neuen Selektoren nötig
 * – das ist eine der zuverlässigsten Fundstellen bisher).
 *
 * AUSFÜHRUNG:
 *   node find-schwarz-leaflet-pdf.js [leaflet-viewer-url]
 *
 * Ohne Argument wird die Standard-LIDL-Prospekt-URL verwendet. Für
 * Kaufland (falls es dieselbe Technik nutzt) einfach die entsprechende
 * Viewer-URL als Argument übergeben.
 *
 * Ergebnis: schwarz-leaflet-pdf-url.txt (eine Zeile: die gefundene
 * PDF-URL, oder leer, falls nichts gefunden wurde)
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const { acceptCookieConsent } = require("./cookie-consent.js");

// Stabile "latest-leaflet"-Adresse (verweist laut Nutzer-Hinweis immer auf
// den JEWEILS aktuellen Prospekt, muss also nicht wöchentlich aktualisiert
// werden – anders als bei Müller, wo wir die aktuelle Wochen-URL erst
// suchen mussten).
const DEFAULT_URL = "https://www.lidl.de/l/prospekte/latest-leaflet-f5771509-f19a-11e9-b196-005056ab0fb6/view/flyer/page/1";

async function main() {
  const targetUrl = process.argv[2] || DEFAULT_URL;
  const outputFile = process.argv[3] || "schwarz-leaflet-pdf-url.txt";

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();

  let pdfUrl = null;

  // Auf JEDE Netzwerk-Antwort horchen, bevor die Seite überhaupt geladen wird –
  // sonst könnte die entscheidende Anfrage verpasst werden, falls sie sehr
  // früh im Ladevorgang passiert.
  page.on("response", async (response) => {
    if (pdfUrl) return; // schon gefunden, nicht mehr nötig
    const url = response.url();
    if (!/endpoints\.leaflets\.schwarz/i.test(url)) return;
    try {
      const json = await response.json();
      // "pdfUrl" laut Nutzer-Anleitung; zusätzlich ein paar plausible
      // Varianten des Feldnamens als Rückfall (camelCase-Abweichungen
      // zwischen API-Versionen sind keine Seltenheit).
      const found = json?.pdfUrl || json?.pdf_url || json?.data?.pdfUrl || null;
      if (found) {
        pdfUrl = found;
        console.log(`✅ PDF-URL gefunden über ${url}`);
      }
    } catch {
      // Antwort war kein JSON oder ließ sich nicht parsen – ignorieren und weitersuchen
    }
  });

  console.log(`📂 Öffne ${targetUrl} …`);
  try {
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
  } catch (err) {
    console.log(`⚠️  Seite hat nicht vollständig geladen (${err.message}) – prüfe trotzdem, ob die PDF-Anfrage schon passiert ist.`);
  }
  await acceptCookieConsent(page);
  // Etwas länger warten als sonst üblich – der Blätterkatalog lädt seine
  // Netzwerk-Anfragen teils erst nach der Cookie-Zustimmung nach.
  await page.waitForTimeout(4000);

  await browser.close();

  if (!pdfUrl) {
    console.log("✗ Keine PDF-URL über endpoints.leaflets.schwarz gefunden.");
    console.log("  Mögliche Gründe: anderer Feldname in der Antwort, Anfrage kam später als 4 Sekunden,");
    console.log("  oder die Seite nutzt inzwischen einen anderen Mechanismus. Bei Bedarf im Firefox-");
    console.log("  Inspect-Modus (Netzwerk-Tab) erneut manuell nachschauen, siehe README.");
    fs.writeFileSync(outputFile, "", "utf-8");
    process.exit(0); // kein harter Fehler – der Rest der Pipeline soll trotzdem weiterlaufen
  }

  console.log(`✅ Gefunden: ${pdfUrl}`);
  fs.writeFileSync(outputFile, pdfUrl, "utf-8");
}

main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(0); // kein harter Fehler
});
