/**
 * find-mueller-pdf-url.js
 * ─────────────────────────────────────────────────────────────────────
 * Findet die URL des AKTUELLEN Wochen-Prospekt-PDFs ("App Highlights der
 * Woche") auf mueller.de/prospekte/. Läuft VOR parse-mueller-flyer.py in
 * der GitHub-Actions-Pipeline.
 *
 * Hintergrund: mueller.de/prospekte/ verlinkt auf mehrere PDFs (App
 * Highlights, Parfümerie-Sonderflyer, Schreibwaren-Sonderflyer, ...) –
 * wir wollen gezielt den WÖCHENTLICHEN "App Highlights"-Prospekt, der
 * laut Recherche unter einem Pfad wie
 * ".../shop-master/prospekte/app-highlights/..." liegt.
 *
 * ⚠️ Der genaue Linktext/URL-Aufbau konnte nicht an einer aktuellen
 * Live-Version der Seite verifiziert werden (nur an einer möglicherweise
 * älteren zwischengespeicherten Version) – nach dem ersten echten Lauf
 * prüfen, ob der richtige Link gefunden wurde (siehe Konsolen-Ausgabe).
 *
 * AUSFÜHRUNG:
 *   node find-mueller-pdf-url.js
 *
 * Ergebnis: mueller-pdf-url.txt (eine Zeile: die gefundene PDF-URL, oder
 * leer, falls nichts gefunden wurde)
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const { acceptCookieConsent } = require("./cookie-consent.js");

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();

  console.log("📂 Öffne mueller.de/prospekte/ …");
  await page.goto("https://www.mueller.de/prospekte/", { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForTimeout(2000);
  await acceptCookieConsent(page);
  await page.waitForTimeout(1000);

  const links = await page.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map(a => a.href));

  // Bevorzugt: Link mit "app-highlights" im Pfad (der wöchentliche Haupt-Prospekt)
  let pdfUrl = links.find(l => /shop-master\/prospekte\/app-highlights\//i.test(l));
  // Rückfall: irgendein Link, der wie ein Prospekt-PDF aussieht (S3-Bucket-Pfad
  // unter "shop-master/prospekte/"), falls "app-highlights" nicht mehr im Pfad steht
  if (!pdfUrl) {
    pdfUrl = links.find(l => /mueller-dam-bucket\.s3[^/]*\.amazonaws\.com\/prod\/public\/shop-master\/prospekte\//i.test(l));
    if (pdfUrl) console.log("⚠️  Kein 'app-highlights'-Link gefunden, verwende ersten passenden Prospekt-Link als Rückfall.");
  }

  await browser.close();

  if (!pdfUrl) {
    console.log("✗ Kein Prospekt-PDF-Link gefunden. Prüfe die Seitenstruktur manuell (siehe README).");
    fs.writeFileSync("mueller-pdf-url.txt", "", "utf-8");
    process.exit(0); // kein harter Fehler – der Rest der Pipeline soll trotzdem weiterlaufen
  }

  console.log(`✅ Gefunden: ${pdfUrl}`);
  fs.writeFileSync("mueller-pdf-url.txt", pdfUrl, "utf-8");
}

main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  fs.writeFileSync("mueller-pdf-url.txt", "", "utf-8");
  process.exit(0); // kein harter Fehler
});
