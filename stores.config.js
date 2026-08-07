/**
 * stores.config.js
 * ─────────────────────────────────────────────────────────────────────
 * Konfiguration für alle 18 in FoCoSm hinterlegten Märkte.
 *
 * ⚠️ SEHR WICHTIG – bitte unbedingt lesen:
 * Ich (Claude) hatte KEINEN Einblick in die tatsächliche Website-Struktur
 * von 17 dieser 18 Märkte (nur bei ALDI Nord konnte ich die Seite
 * überhaupt öffnen, und selbst dort nur die Meta-Daten sehen, nicht das
 * fertig gerenderte JavaScript-Ergebnis). Die Selektoren unten sind reine
 * Platzhalter/beste Vermutungen nach üblichen Mustern – für die meisten
 * Märkte mit hoher Wahrscheinlichkeit FALSCH oder unvollständig.
 *
 * Du musst für jeden Markt, den du nutzen willst:
 *   1. Eine echte Produkt-URL dieses Marktes im Browser öffnen
 *   2. Mit Rechtsklick → "Untersuchen" prüfen, wo Preis/Bild/Sorten stehen
 *   3. Die Selektoren hier entsprechend eintragen/anpassen
 *   4. "status" auf "verified" setzen, sobald es funktioniert
 *
 * STRUKTURELLES PROBLEM bei einigen Ketten (ehrlicher Hinweis):
 * - EDEKA und REWE sind dezentral organisiert (selbstständige Kaufleute).
 *   Es gibt oft KEINE einheitliche zentrale Produktseiten-Struktur wie
 *   bei Aldi – oder die Preise unterscheiden sich ohnehin pro Filiale.
 * - Discounter/Ketten wie Penny, Netto, Lidl, Norma, Kaufland zeigen ihre
 *   Wochenangebote teils NUR als Prospekt-Bild/PDF, nicht als einzelne,
 *   scrapbare Produktseiten mit Preis-Element. Für solche Fälle bräuchte
 *   es einen völlig anderen Ansatz (z.B. Bild-/PDF-Texterkennung statt
 *   HTML-Scraping) – das deckt dieses Tool nicht ab.
 *   Diese Märkte sind unten mit "type: 'unclear'" markiert.
 * ─────────────────────────────────────────────────────────────────────
 */

module.exports = {

  // ── Läden mit vermutlich zentralem Online-Shop/Produktseiten ──
  // (höhere Erfolgschance, aber weiterhin ungetestet)

  aldi: {
    name: "ALDI Nord",
    storeId: "aldi",
    domain: "aldi-nord.de",
    status: "unverified", // vom Nutzer bereits einmal grob geprüft, aber Selektoren nicht final
    type: "product-page",
    // ── KATEGORIE-SCRAPING (v2) ──
    // Trage hier echte Kategorie-/Übersichtsseiten ein. Der Scraper sammelt
    // dann automatisch die Produktlinks (per selectors.productLink) ein und
    // scrapet jedes gefundene Produkt einzeln. So musst du nicht mehr jede
    // Produkt-URL von Hand pflegen.
    //   ⚠️ Beispiel-URLs unten sind unverifiziert – bitte durch echte,
    //   im Browser geprüfte Kategorieseiten ersetzen.
    categoryUrls: [
      // "https://www.aldi-nord.de/angebote.html",
      // "https://www.aldi-nord.de/produkte/kuehlung.html",
    ],
    selectors: {
      // Wird auf den Kategorie-Seiten benutzt, um Produktlinks einzusammeln:
      productLink: [
        "a[href*='/produkt/']",
        ".product-tile a",
        "article a[href]",
      ],
      price: [
        "[data-testid='price']",
        ".price__value",
        ".product-price",
        ".price",
      ],
      image: [
        "[data-testid='product-image'] img",
        ".product-gallery img",
        ".product-image img",
        "main img",
      ],
      variants: [
        "[data-testid='variants'] li",
        ".product-variants li",
        ".variants-list li",
        ".product-description li",
      ],
      storage: [
        "[data-testid='storage-info']",
        ".storage-info",
        ".product-info",
      ],
    },
  },

  aldi_s: {
    name: "ALDI Süd",
    storeId: "aldi_s",
    domain: "aldi-sued.de",
    status: "unverified",
    type: "product-page",
    // ALDI Süd nutzt vermutlich eine ähnliche, aber NICHT identische
    // Plattform wie ALDI Nord (getrennte Unternehmen!). Selektoren
    // wahrscheinlich anders – unbedingt selbst prüfen.
    selectors: {
      price: [".price__value", ".product-price", ".price"],
      image: [".product-gallery img", ".product-image img", "main img"],
      variants: [".product-variants li", ".variants-list li"],
      storage: [".storage-info", ".product-info"],
    },
  },

  kaufland: {
    name: "Kaufland",
    storeId: "kaufland",
    domain: "kaufland.de",
    status: "unverified",
    type: "product-page",
    // Kaufland hat einen zentralen Online-Shop (kaufland.de) – vermutlich
    // am ehesten mit Aldi vergleichbar aufgebaut.
    selectors: {
      price: ["[data-price]", ".price", ".product-price__value"],
      image: [".product-image img", ".gallery img"],
      variants: [".variant-list li", ".product-variants li"],
      storage: [".product-details", ".storage-hint"],
    },
  },

  rewe: {
    name: "REWE",
    storeId: "rewe",
    // Achtung: rewe.de zeigt lokale Angebote je nach gewählter Filiale.
    // shop.rewe.de (Lieferservice) hat einen zentralen Katalog, aber
    // andere Preise/Sortiment als die lokale Filiale.
    domain: "shop.rewe.de",
    status: "unverified",
    type: "product-page-regional", // Preis kann je nach gewählter Filiale abweichen!
    selectors: {
      price: [".product-price", "[data-testid='price']", ".price"],
      image: [".product-image img", "picture img"],
      variants: [".variant-selector li", ".product-variants li"],
      storage: [".product-info", ".storage-hint"],
    },
  },

  dm: {
    name: "dm-drogerie markt",
    storeId: "dm",
    domain: "dm.de",
    status: "unverified",
    type: "product-page",
    selectors: {
      price: [".price", "[data-dmid='price']", ".product-price"],
      image: [".product-image img", ".gallery-image img"],
      variants: [".variant-list li"],
      storage: [".product-details-info"],
    },
  },

  rossmann: {
    name: "Rossmann",
    storeId: "rossmann",
    domain: "rossmann.de",
    status: "unverified",
    type: "product-page",
    selectors: {
      price: [".price", ".product-price__value"],
      image: [".product-image img", ".swiper-slide img"],
      variants: [".variant-list li", ".product-variants li"],
      storage: [".product-info", ".additional-info"],
    },
  },

  netto: {
    name: "Netto Marken-Discount",
    storeId: "netto",
    domain: "netto-online.de",
    status: "unverified",
    // Netto zeigt Wochenangebote traditionell oft als Prospekt/Bildergalerie,
    // nicht zwingend als einzelne Produktseiten mit Preis-Element.
    type: "unclear",
    selectors: {
      price: [".price", ".offer-price"],
      image: [".product-image img", ".offer-image img"],
      variants: [".variant-list li"],
      storage: [".product-info"],
    },
  },

  // ── Läden, bei denen ich stark vermute, dass Angebote NUR als
  //    Prospekt-Bild/PDF gezeigt werden (kein klassisches Scraping möglich) ──

  edeka: {
    name: "EDEKA",
    storeId: "edeka",
    domain: "edeka.de",
    status: "unclear",
    type: "unclear", // dezentral (selbstständige Kaufleute) – siehe Hinweis oben
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  lidl: {
    name: "LIDL",
    storeId: "lidl",
    domain: "lidl.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [".price"], image: [".product-image img"], variants: [], storage: [] },
  },
  penny: {
    name: "PENNY",
    storeId: "penny",
    domain: "penny.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [".price"], image: [".product-image img"], variants: [], storage: [] },
  },
  norma: {
    name: "Norma",
    storeId: "norma",
    domain: "norma-online.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  real: {
    name: "real",
    storeId: "real",
    // real.de existiert seit 2021 nicht mehr eigenständig – wurde zu
    // kaufland.de umgeleitet. In FoCoSm sollte dieser Eintrag ggf. auf
    // kaufland verweisen oder entfernt werden (siehe Hinweis im Chat).
    domain: "kaufland.de",
    status: "defunct",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  globus: {
    name: "Globus",
    storeId: "globus",
    domain: "globus.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  famila: {
    name: "famila",
    storeId: "famila",
    domain: "famila.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  marktkauf: {
    name: "Marktkauf",
    storeId: "marktkauf",
    domain: "marktkauf.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  nahkauf: {
    name: "nahkauf",
    storeId: "nahkauf",
    domain: "nahkauf.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  denns: {
    name: "denn's Biomarkt",
    storeId: "denns",
    domain: "biomarkt.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  mueller: {
    name: "Müller",
    storeId: "mueller",
    domain: "mueller.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
};
/**
 * stores.config.js
 * ─────────────────────────────────────────────────────────────────────
 * Konfiguration für alle 18 in FoCoSm hinterlegten Märkte.
 *
 * ⚠️ SEHR WICHTIG – bitte unbedingt lesen:
 * Ich (Claude) hatte KEINEN Einblick in die tatsächliche Website-Struktur
 * von 17 dieser 18 Märkte (nur bei ALDI Nord konnte ich die Seite
 * überhaupt öffnen, und selbst dort nur die Meta-Daten sehen, nicht das
 * fertig gerenderte JavaScript-Ergebnis). Die Selektoren unten sind reine
 * Platzhalter/beste Vermutungen nach üblichen Mustern – für die meisten
 * Märkte mit hoher Wahrscheinlichkeit FALSCH oder unvollständig.
 *
 * Du musst für jeden Markt, den du nutzen willst:
 *   1. Eine echte Produkt-URL dieses Marktes im Browser öffnen
 *   2. Mit Rechtsklick → "Untersuchen" prüfen, wo Preis/Bild/Sorten stehen
 *   3. Die Selektoren hier entsprechend eintragen/anpassen
 *   4. "status" auf "verified" setzen, sobald es funktioniert
 *
 * STRUKTURELLES PROBLEM bei einigen Ketten (ehrlicher Hinweis):
 * - EDEKA und REWE sind dezentral organisiert (selbstständige Kaufleute).
 *   Es gibt oft KEINE einheitliche zentrale Produktseiten-Struktur wie
 *   bei Aldi – oder die Preise unterscheiden sich ohnehin pro Filiale.
 * - Discounter/Ketten wie Penny, Netto, Lidl, Norma, Kaufland zeigen ihre
 *   Wochenangebote teils NUR als Prospekt-Bild/PDF, nicht als einzelne,
 *   scrapbare Produktseiten mit Preis-Element. Für solche Fälle bräuchte
 *   es einen völlig anderen Ansatz (z.B. Bild-/PDF-Texterkennung statt
 *   HTML-Scraping) – das deckt dieses Tool nicht ab.
 *   Diese Märkte sind unten mit "type: 'unclear'" markiert.
 * ─────────────────────────────────────────────────────────────────────
 */

module.exports = {

  // ── Läden mit vermutlich zentralem Online-Shop/Produktseiten ──
  // (höhere Erfolgschance, aber weiterhin ungetestet)

  aldi: {
    name: "ALDI Nord",
    storeId: "aldi",
    domain: "aldi-nord.de",
    status: "verified", // ✅ Bestätigt durch hunderte erfolgreiche, saubere Läufe seit 23.07.2026
    type: "product-page",
    selectors: {
      price: [
        "[data-testid='price']",
        ".price__value",
        ".product-price",
        ".price",
      ],
      image: [
        "[data-testid='product-image'] img",
        ".product-gallery img",
        ".product-image img",
        "main img",
      ],
      variants: [
        "[data-testid='variants'] li",
        ".product-variants li",
        ".variants-list li",
        ".product-description li",
      ],
      storage: [
        "[data-testid='storage-info']",
        ".storage-info",
        ".product-info",
      ],
    },
  },

  aldi_s: {
    name: "ALDI Süd",
    storeId: "aldi_s",
    domain: "aldi-sued.de",
    status: "unverified",
    type: "product-page",
    // ALDI Süd nutzt vermutlich eine ähnliche, aber NICHT identische
    // Plattform wie ALDI Nord (getrennte Unternehmen!). Selektoren
    // wahrscheinlich anders – unbedingt selbst prüfen.
    selectors: {
      price: [".price__value", ".product-price", ".price"],
      image: [".product-gallery img", ".product-image img", "main img"],
      variants: [".product-variants li", ".variants-list li"],
      storage: [".storage-info", ".product-info"],
    },
  },

  kaufland: {
    name: "Kaufland",
    storeId: "kaufland",
    domain: "kaufland.de",
    status: "unverified",
    type: "product-page",
    // Kaufland hat einen zentralen Online-Shop (kaufland.de) – vermutlich
    // am ehesten mit Aldi vergleichbar aufgebaut.
    selectors: {
      price: ["[data-price]", ".price", ".product-price__value"],
      image: [".product-image img", ".gallery img"],
      variants: [".variant-list li", ".product-variants li"],
      storage: [".product-details", ".storage-hint"],
    },
  },

  rewe: {
    name: "REWE",
    storeId: "rewe",
    // Achtung: rewe.de zeigt lokale Angebote je nach gewählter Filiale.
    // shop.rewe.de (Lieferservice) hat einen zentralen Katalog, aber
    // andere Preise/Sortiment als die lokale Filiale.
    domain: "shop.rewe.de",
    status: "unverified",
    type: "product-page-regional", // Preis kann je nach gewählter Filiale abweichen!
    selectors: {
      price: [".product-price", "[data-testid='price']", ".price"],
      image: [".product-image img", "picture img"],
      variants: [".variant-selector li", ".product-variants li"],
      storage: [".product-info", ".storage-hint"],
    },
  },

  dm: {
    name: "dm-drogerie markt",
    storeId: "dm",
    domain: "dm.de",
    status: "unverified",
    type: "product-page",
    selectors: {
      price: [".price", "[data-dmid='price']", ".product-price"],
      image: [".product-image img", ".gallery-image img"],
      variants: [".variant-list li"],
      storage: [".product-details-info"],
    },
  },

  rossmann: {
    name: "Rossmann",
    storeId: "rossmann",
    domain: "rossmann.de",
    // ✅ Bestätigt funktionierend (Lauf vom 24.07.2026, 50 Produkte mit
    // sauberen, korrekten Preisen von der Startseite "neu-im-sortiment").
    status: "verified",
    type: "product-page",
    selectors: {
      price: [".price", ".product-price__value"],
      image: [".product-image img", ".swiper-slide img"],
      variants: [".variant-list li", ".product-variants li"],
      storage: [".product-info", ".additional-info"],
    },
  },

  netto: {
    name: "Netto Marken-Discount",
    storeId: "netto",
    domain: "netto-online.de",
    status: "unverified",
    // Netto zeigt Wochenangebote traditionell oft als Prospekt/Bildergalerie,
    // nicht zwingend als einzelne Produktseiten mit Preis-Element.
    type: "unclear",
    selectors: {
      price: [".price", ".offer-price"],
      image: [".product-image img", ".offer-image img"],
      variants: [".variant-list li"],
      storage: [".product-info"],
    },
  },

  // ── Läden, bei denen ich stark vermute, dass Angebote NUR als
  //    Prospekt-Bild/PDF gezeigt werden (kein klassisches Scraping möglich) ──

  edeka: {
    name: "EDEKA",
    storeId: "edeka",
    // ⚠️ Domain geändert: edeka.de selbst ist dezentral (siehe Hinweis oben),
    // aber edeka24.de (EDEKA Südwest) ist ein echter, zentraler Online-Shop
    // mit strukturierten Produktseiten – neuer, vielversprechender Ansatz,
    // aber noch nicht durch einen echten Lauf bestätigt.
    domain: "edeka24.de",
    status: "unverified",
    type: "product-page",
    selectors: { price: [".price"], image: [".product-image img"], variants: [], storage: [] },
  },
  lidl: {
    name: "LIDL",
    storeId: "lidl",
    domain: "lidl.de",
    // ✅ Bestätigt funktionierend (Lauf vom 24.07.2026): lidl.de hat echte,
    // einzelne Produktseiten (nicht nur Prospekt-Bilder wie ursprünglich
    // vermutet) – der Preis-Fallback findet Werte zuverlässig, musste aber
    // um ein LIDL-spezifisches Bereinigungsmuster ergänzt werden (siehe
    // scrape-markets.js: aktueller Preis steht bei LIDL direkt vor "*").
    status: "verified",
    type: "product-page",
    selectors: { price: [".price"], image: [".product-image img"], variants: [], storage: [] },
  },
  penny: {
    name: "PENNY",
    storeId: "penny",
    // ⛔ BESTÄTIGT (25.07.2026): shop.penny.de verbietet automatisierten
    // Zugriff ausdrücklich über robots.txt. Wird deshalb nicht mehr
    // angesteuert – aus Startseiten-Liste entfernt (siehe discover-products.js).
    domain: "shop.penny.de",
    status: "defunct",
    type: "unclear",
    selectors: { price: [".price"], image: [".product-image img"], variants: [], storage: [] },
  },
  norma: {
    name: "Norma",
    storeId: "norma",
    domain: "norma-online.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  real: {
    name: "real",
    storeId: "real",
    // real.de existiert seit 2021 nicht mehr eigenständig – wurde zu
    // kaufland.de umgeleitet. In FoCoSm sollte dieser Eintrag ggf. auf
    // kaufland verweisen oder entfernt werden (siehe Hinweis im Chat).
    domain: "kaufland.de",
    status: "defunct",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  globus: {
    name: "Globus",
    storeId: "globus",
    // ⚠️ "sortiment/index.php" (allgemeine Sortimentsübersicht) statt der
    // Wochenangebote-Seite gefunden – ähnliches Muster wie bei Aldi Nords
    // erfolgreicher "sortiment.html". Noch nicht durch echten Lauf bestätigt.
    domain: "globus.de",
    status: "unverified",
    type: "product-page",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  famila: {
    name: "famila",
    storeId: "famila",
    domain: "famila.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  marktkauf: {
    name: "Marktkauf",
    storeId: "marktkauf",
    domain: "marktkauf.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  nahkauf: {
    name: "nahkauf",
    storeId: "nahkauf",
    domain: "nahkauf.de",
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  denns: {
    name: "denn's Biomarkt",
    storeId: "denns",
    domain: "biomarkt.de",
    // ⛔ BESTÄTIGT (nicht mehr nur Vermutung): Laut offizieller Marktservice-
    // FAQ bietet denn's KEINEN allgemeinen Online-Shop für den normalen
    // Einkauf – nur einen schmalen Vorbestellservice für Bio-Fleisch/-Fisch
    // über biomarkt-bestellung.de. Klassisches Produktseiten-Scraping ist
    // hier grundsätzlich nicht möglich, unabhängig von den Selektoren.
    status: "unclear",
    type: "unclear",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
  mueller: {
    name: "Müller",
    storeId: "mueller",
    domain: "mueller.de",
    // ✅ Bestätigt funktionierend (Lauf vom 24.07.2026): echte, einzelne
    // Produktseiten. Preis-Fallback findet Werte zuverlässig, brauchte ein
    // Müller-spezifisches Bereinigungsmuster (siehe scrape-markets.js:
    // aktueller Preis = erste Preisangabe direkt nach "Inhalt:").
    status: "verified",
    type: "product-page",
    selectors: { price: [], image: [], variants: [], storage: [] },
  },
};
