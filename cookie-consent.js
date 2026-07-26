/**
 * cookie-consent.js
 * ─────────────────────────────────────────────────────────────────────
 * Gemeinsame Hilfsfunktion für alle drei Skripte (discover-products.js,
 * scrape-markets.js, scrape-offer-pages.js): akzeptiert automatisch
 * Cookie-Consent-Banner, falls vorhanden.
 *
 * Hintergrund: Viele deutsche Seiten (v.a. mit OneTrust/Cookiebot/
 * Usercentrics) rendern den GESAMTEN restlichen Seiteninhalt erst NACH
 * einer Zustimmung – ohne das bleiben Kategorie- und Produkt-Links leer,
 * obwohl die Seite technisch normal lädt. Das erklärt vermutlich das am
 * 26.07.2026 beobachtete Muster bei Kaufland/REWE/Globus: viele
 * Kategorie-Links auf der Startseite, aber jede Unterseite komplett leer.
 * ─────────────────────────────────────────────────────────────────────
 */
async function acceptCookieConsent(page) {
  try {
    const consentSelectors = [
      "#onetrust-accept-btn-handler",                             // OneTrust (sehr verbreitet)
      "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll",    // Cookiebot
      "button[data-testid='uc-accept-all-button']",                // Usercentrics
    ];
    for (const sel of consentSelectors) {
      const btn = await page.$(sel);
      if (btn) { await btn.click({ timeout: 2000 }).catch(() => {}); break; }
    }
    // Rückfall: Button anhand von sichtbarem Text suchen (deckt die meisten
    // übrigen Consent-Anbieter ab, die keine der obigen IDs verwenden)
    const textButtons = ["Alle akzeptieren", "Alles akzeptieren", "Akzeptieren", "Zustimmen", "Accept all", "Alle zulassen"];
    for (const label of textButtons) {
      const btn = page.getByRole("button", { name: label, exact: false }).first();
      if (await btn.count().catch(() => 0)) { await btn.click({ timeout: 2000 }).catch(() => {}); break; }
    }
    await page.waitForTimeout(1000); // Zeit, damit die Seite nach Zustimmung nachlädt
  } catch { /* kein Consent-Banner gefunden oder Klick fehlgeschlagen – einfach weitermachen */ }
}

module.exports = { acceptCookieConsent };
