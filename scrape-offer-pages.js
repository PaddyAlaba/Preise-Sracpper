/**
 * scrape-offer-pages.js
 * ─────────────────────────────────────────────────────────────────────
 * NEUER, EIGENSTÄNDIGER Ansatz für echte Prospekt-/Angebots-Daten:
 * Liest Name, Preis, alten Preis und Rabatt DIREKT von den Prospekt-
 * Übersichtsseiten aus (der Kachel-Ansicht, wie man sie beim Öffnen von
 * "Angebote" auf der Markt-Website sieht) – OHNE jede einzelne Produktseite
 * einzeln zu besuchen. Das ist schneller und trifft die eigentliche
 * Prospekt-Information direkter als der bisherige Ansatz (scrape-markets.js
 * + discover-products.js), der für JEDES Produkt eine eigene Seite aufruft.
 *
 * ⚠️ WICHTIG – wie immer bei neuen Selektoren: Ich (Claude) konnte die
 * tatsächliche HTML-Struktur dieser Übersichtsseiten nicht einsehen. Die
 * Kachel-Erkennung unten ist eine GENERISCHE HEURISTIK (sucht nach
 * Elementen mit Preis-Text, die zu einem Container mit Bild + Titel + Link
 * gehören) – kein fester CSS-Selektor pro Markt. Nach dem ersten echten
 * Lauf unbedingt die Konsolen-Ausgabe prüfen: Werden sinnvolle Namen/Preise
 * gefunden, oder nur Datenmüll? Bei Bedarf in extractOfferTiles() nachschärfen
 * (siehe README.md, Abschnitt "Nach dem ersten Lauf prüfen").
 *
 * Dieses Skript ERSETZT NICHT discover-products.js/scrape-markets.js – die
 * laufen weiterhin für den "Standardpreise"-Katalog (alle Produkte, egal ob
 * gerade im Angebot). Dieses Skript hier befüllt NUR den "Angebote"-Reiter
 * mit echten Prospekt-Rabatten.
 *
 * AUSFÜHRUNG:
 *   node scrape-offer-pages.js
 *
 * Ergebnis: prospekt-angebote.json
 * ─────────────────────────────────────────────────────────────────────
 */

const { chromium } = require("playwright");
const fs = require("fs");
const { sicherSchreiben } = require("./schreiben.js");
const STORES = require("./stores.config.js");
const { acceptCookieConsent } = require("./cookie-consent.js");
const { parseOfferPrice, euro } = require("./preis.js");
const { directOffers, fetchHtml } = require("./marktdaten.js");
const { alleFilialen } = require("./filialen.js");

// Nur Märkte, deren konfigurierte Angebots-URL tatsächlich eine echte
// Prospekt-/Rabatt-Übersichtsseite ist (nicht der allgemeine Produktkatalog).
// Übernommen aus den bereits in discover-products.js recherchierten
// Startseiten – hier noch einmal explizit als "das ist eine Angebotsseite"
// gekennzeichnet.
const OFFER_PAGES = [
  // ALDI Nord und LIDL stehen hier nicht: Sie werden ohne Browser direkt aus den
  // mitgelieferten Daten gelesen (marktdaten.js). Die alte LIDL-Adresse
  // ".../aktuelle-angebote/s10006803" gibt es nicht mehr (HTTP 404, 27.12.2026).
  { store: "rossmann",  url: "https://www.rossmann.de/de/angebote/m/angebote" },
  { store: "edeka",     url: "https://www.edeka24.de/reduzierte-artikel/" },
  { store: "mueller",   url: "https://www.mueller.de/prospekte/" }, // ✅ verifiziert (27.07.2026): echte strukturierte Preise (UVP + aktueller Preis), NICHT /angebote/
  { store: "rewe",      url: "https://www.rewe.de/angebote/" },
  { store: "dm",        url: "https://www.dm.de/ausverkauf" }, // ✅ Recherche (28.07.2026): dm hat KEINE klassischen Wochenangebote (Dauerpreisgarantie), reguläre Rabatte laufen über "Ausverkauf"
  { store: "netto",     url: "https://www.netto-online.de/angebote/c-N07" }, // ✅ Recherche (28.07.2026): präzisere, echte Angebots-Kategorieseite
  // NORMA nutzt KEINE benannten Filial-Adressen (anders als GLOBUS), sondern
  // eine Postleitzahl-/Koordinaten-Suche. Da eine Vollerfassung aller 1.450+
  // Filialen unrealistisch wäre (siehe README), wird stattdessen eine
  // regionale Stichprobe über mehrere PLZ abgedeckt. WICHTIG: Norma hat laut
  // Recherche (28.07.2026) KEINE Filialen in Hamburg, Bremen und großen
  // Teilen von Niedersachsen/Westfalen/Hessen – diese Regionen daher bewusst
  // ausgelassen, Schwerpunkt liegt auf Bayern/Baden-Württemberg/Sachsen/
  // Thüringen/Saarland, wo Norma tatsächlich vertreten ist.
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "90411" }, // Nürnberg (Stammsitz-Region)
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "80331" }, // München
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "70173" }, // Stuttgart
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "01067" }, // Dresden
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "04103" }, // Leipzig
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "99084" }, // Erfurt
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "93047" }, // Regensburg
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "97070" }, // Würzburg
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "09111" }, // Chemnitz
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "85049" }, // Ingolstadt
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "79098" }, // Freiburg
  { store: "norma", url: "https://www.norma-online.de/de/angebote/", plz: "66111" }, // Saarbrücken
  { store: "famila",    url: "https://www.famila.de/angebote/" },
  { store: "marktkauf", url: "https://www.marktkauf.de/angebote/" },
  { store: "nahkauf",   url: "https://www.nahkauf.de/angebote/" },
  { store: "kaufland",  url: "https://filiale.kaufland.de/angebote/uebersicht.html" }, // ✅ verifiziert (25.07.2026): echte Angebotsseite
  { store: "aldi_s",    url: "https://www.aldi-sued.de/" }, // ✅ verifiziert (25.07.2026): Startseite zeigt bereits Produkte mit "Spare X%"-Kennzeichnung + durchgestrichenem alten Preis direkt im Text
  // "penny" bewusst NICHT enthalten: shop.penny.de verbietet automatisierten
  // Zugriff über robots.txt (bestätigt 25.07.2026) – wird respektiert.
  // GLOBUS bewusst NICHT enthalten: Das Prospekt jeder Markthalle liegt auf ofbt.globus.de, und deren
  // robots.txt schließt Automaten aus. Die frühere Abfrage der Filialseiten fand deshalb nichts; Treffer gab es
  // nur auf Seiten ohne eigenen Markt (Essen, Chemnitz …). Die App verlinkt stattdessen das Prospekt der
  // nächsten Markthalle (filialen.json), Normalpreise kommen aus dem Katalog.
];

const DELAY_MS = 3000;
const MAX_SCROLLS_PER_PAGE = 8; // viele Angebotsseiten laden per "unendlichem Scrollen" nach
const PAGE_TIMEOUT_MS = 20000;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * Läuft im Browser-Kontext (page.evaluate). Sucht nach wiederkehrenden
 * "Kacheln" auf der Seite: ein Element mit Preis-Text, das zu einem
 * gemeinsamen Container mit Bild + Titel + Link gehört.
 */
function buildTileExtractor() {
  return function extractOfferTiles() {
    const priceRegex = /(\d+[.,]\d{2})\s?€/;
    const discountRegex = /-\s?(\d{1,2})\s?%/;

    // Preis-tragende Elemente finden: entweder ein reines Textelement (kein
    // Kind) mit Preis-Muster, ODER ein kleiner Container mit bis zu 5
    // Kind-Elementen, dessen GESAMTER Text zusammen ein Preis-Muster ergibt
    // (viele moderne Shops teilen "2,99 €" auf mehrere <span> auf, z.B. für
    // größere/kleinere Nachkommastellen-Darstellung – ein reiner
    // "keine Kind-Elemente"-Check würde solche Preise verpassen).
    function isPriceCarrier(el) {
      if (el.children.length === 0) return priceRegex.test((el.textContent || "").trim());
      if (el.children.length <= 5) {
        const allChildrenAreLeaves = Array.from(el.children).every(c => c.children.length === 0);
        return allChildrenAreLeaves && priceRegex.test((el.textContent || "").trim());
      }
      return false;
    }

    const all = Array.from(document.querySelectorAll("body *"));
    const priceEls = all.filter(isPriceCarrier);

    const tiles = [];
    const seenUrls = new Set();

    for (const priceEl of priceEls) {
      // Im DOM nach oben gehen, bis ein Container mit Bild + Link + Titel gefunden wird
      let container = priceEl.parentElement;
      let found = null;
      for (let depth = 0; depth < 8 && container; depth++) {
        const link = container.querySelector("a[href]");
        const img = container.querySelector("img");
        // WICHTIG: Alle passenden Überschrift-ähnlichen Elemente sammeln (nicht
        // nur das erste!) und den LÄNGSTEN Text als Name verwenden. Grund:
        // Manche Seiten (z.B. ALDI Süd) zeigen Marke UND vollständigen
        // Produktnamen als zwei separate Elemente, die beide auf die
        // Heading-Muster passen ("CORNY" als Marke, "Corny Big Erdbeer-Joghurt"
        // als eigentlicher Produktname) – das erste gefundene Element war
        // bisher oft nur die kurze Marke, nicht der vollständige, eindeutige
        // Name. Der längste Kandidat ist fast immer der aussagekräftigste.
        const headingEls = Array.from(container.querySelectorAll(
          "h1,h2,h3,h4,[class*='title'],[class*='name'],[class*='headline']"
        ));
        const candidates = [
          ...headingEls.map(el => (el.textContent || "").trim()),
          (img?.alt || "").trim(),
          (container.getAttribute("aria-label") || "").trim(),
          (link?.getAttribute("aria-label") || "").trim(),
          (link?.title || "").trim(),
        ].filter(Boolean);
        const nameSource = candidates.length ? candidates.sort((a, b) => b.length - a.length)[0] : "";
        if (link && img && nameSource) {
          found = { container, link, img, nameSource };
          break;
        }
        container = container.parentElement;
      }
      if (!found) continue;

      const url = found.link.href;
      if (!url || seenUrls.has(url)) continue;

      // Sicherheitsprüfung: Falls der gefundene "Container" absurd viel Text
      // enthält (mehrere tausend Zeichen), handelt es sich sehr wahrscheinlich
      // nicht um eine echte Produkt-Kachel, sondern z.B. um einen technischen
      // Datenblock der Seite selbst (beobachtet bei ALDI Süd: ein ganzer
      // interner Zustands-Datensatz der Webseite wurde fälschlich als
      // "Kachel" erkannt, weil irgendwo darin eine Zahl wie ein Preis aussah).
      // Deutlich höher angesetzt als der ursprüngliche Wert (war zu niedrig
      // und hat dadurch fälschlich auch echte Produkt-Kacheln ausgeschlossen,
      // z.B. bei EDEKA komplett auf 0 Treffer eingebrochen).
      const containerTextLength = (found.container.textContent || "").length;
      if (containerTextLength > 20000) continue;

      // Alle Preis-ähnlichen Texte innerhalb dieser Kachel sammeln (inkl.
      // aufgeteilter Preise, siehe isPriceCarrier oben)
      const priceTexts = Array.from(found.container.querySelectorAll("*"))
        .filter(isPriceCarrier)
        .map(e => {
          const t = e.textContent.trim();
          return {
            text: t,
            // "Alter Preis" wird auf zwei Arten erkannt: entweder optisch
            // durchgestrichen (CSS line-through), ODER explizit mit "UVP"
            // (unverbindliche Preisempfehlung) gekennzeichnet – letzteres
            // fanden wir bei Müller (mueller.de/prospekte/), wo UVP-Preise
            // nicht immer durchgestrichen sind, aber eindeutig als
            // Referenzpreis gekennzeichnet werden.
            strikethrough: window.getComputedStyle(e).textDecorationLine.includes("line-through") || /^UVP/i.test(t),
          };
        });
      if (!priceTexts.length) continue;

      // Rabatt-Kennzeichnung ("-25%") irgendwo in der Kachel suchen
      const discountEl = Array.from(found.container.querySelectorAll("*"))
        .find(e => e.children.length === 0 && discountRegex.test((e.textContent || "").trim()));
      const discountMatch = discountEl ? discountEl.textContent.match(discountRegex) : null;

      const name = found.nameSource.trim();
      if (!name || name.length > 200) continue;
      // Bekannte Werbe-/Versandhinweis-Banner ausschließen (keine echten
      // Produkte, z.B. "5,95 € Versand sparen" bei LIDL beobachtet)
      const nonProductPatterns = /versand(kosten)?\s*sparen|kostenloser?\s*versand|gratis\s*versand|newsletter|gutschein|selfie/i;
      if (nonProductPatterns.test(name)) continue;

      seenUrls.add(url);
      tiles.push({
        name,
        url,
        image: found.img.currentSrc || found.img.src || null,
        priceTexts,
        discountPercent: discountMatch ? parseInt(discountMatch[1], 10) : null,
      });
    }
    return tiles;
  };
}

/**
 * Wandelt die rohen priceTexts einer Kachel in {price, oldPrice} um.
 * Früher zählte der kleinste Zahlenwert – dadurch wurden Pfand („+ 0,25 €"),
 * Mengen („0,015 l (463,33 € je 1 l)") und Grundpreise zu Verkaufspreisen.
 * Jetzt: zuerst klar ausgeschriebene Preise, Grundpreise nur umgerechnet mit
 * der Packungsgröße; ist nichts eindeutig, wird die Kachel übersprungen.
 */
function resolveTilePrices(tile) {
  const isUnit = t => /=|\bje\b|\/\s*\d*\s*(?:kg|g|l|ml|st|stk|stück|wl|m|blatt)\b/i.test(t);
  const read = p => ({ n: parseOfferPrice(p.text.replace(/^UVP:?\s*/i, ""), tile.name), unit: isUnit(p.text), old: p.strikethrough || /vorher|ehemals|ehemalig|statt/i.test(p.text) });
  const all = tile.priceTexts.map(read).filter(p => p.n);
  const olds = all.filter(p => p.old), now = all.filter(p => !p.old);
  const plain = now.filter(p => !p.unit);
  const price = (plain.length ? plain : now).map(p => p.n).sort((a, b) => a - b)[0];
  if (!price) return null;
  const old = olds.map(p => p.n).find(n => n > price && price / n >= 0.1);
  return { price: euro(price), oldPrice: old ? euro(old) : null };
}

async function scrapeOfferPage(page, storeKey, url, stats, plz = null) {
  const store = STORES[storeKey];
  if (!store) { console.log(`  ⚠️  Unbekannter Markt-Schlüssel "${storeKey}" – überspringe.`); return []; }

  console.log(`\n📂 [${store.name}] Prospekt-Übersicht: ${url}${plz ? ` (PLZ ${plz})` : ""}`);
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  } catch (err) {
    console.log(`  ✗ Fehler beim Laden: ${err.message}`);
    return [];
  }
  await page.waitForTimeout(2500);
  await acceptCookieConsent(page);
  // Nach der Cookie-Zustimmung braucht die Seite oft noch etwas Zeit, um den
  // eigentlichen Inhalt (der vorher evtl. durch das Consent-Overlay verdeckt
  // oder noch nicht geladen war) nachzuladen.
  await page.waitForTimeout(2000);

  // NORMA-Sonderfall: Postleitzahl eingeben, um regionale Angebote/Preise
  // freizuschalten (ohne das bleibt die Seite vermutlich leer – siehe
  // Rückmeldung vom 28.07.2026 zu "viel Text, aber 0 Preise").
  // ⚠️ UNGETESTET: Die genauen Feld-/Button-Bezeichnungen sind Vermutungen
  // (mehrere Varianten werden der Reihe nach probiert), da die tatsächliche
  // Formular-Struktur nicht einsehbar war. Nach dem ersten Lauf prüfen und
  // ggf. nachschärfen (siehe README, Abschnitt "Norma-PLZ-Eingabe").
  if (plz) {
    try {
      const plzSelectors = [
        "input[name*='plz' i]",
        "input[placeholder*='PLZ' i]",
        "input[placeholder*='Postleitzahl' i]",
        "input[aria-label*='PLZ' i]",
        "input[type='search']",
        "input[type='text']",
      ];
      let filled = false;
      let matchedSelector = null;
      for (const sel of plzSelectors) {
        const input = await page.$(sel);
        if (input) {
          await input.click({ timeout: 2000 }).catch(() => {});
          await input.fill(plz, { timeout: 2000 }).catch(() => {});
          filled = true;
          matchedSelector = sel;
          break;
        }
      }
      console.log(`  🔍 PLZ-Diagnose: ${filled ? `Feld gefunden über Selektor "${matchedSelector}"` : "KEIN Feld gefunden"}, URL vorher: ${page.url()}`);
      if (filled) {
        // PLZ-Suchfelder sind sehr häufig als AUTOVERVOLLSTÄNDIGUNG gebaut:
        // nach der Eingabe erscheint eine Vorschlagsliste (z.B. "12345 Musterstadt"),
        // aus der man einen Eintrag AUSWÄHLEN muss – reines Enter-Drücken
        // reicht dann nicht. Das könnte erklären, warum bisher trotz
        // gefundenem Feld nie eine Navigation stattfand. Erst kurz warten,
        // ob ein Vorschlag erscheint, und diesen dann anklicken.
        await page.waitForTimeout(1200);
        const suggestionSelectors = [
          "li[role='option']", "[role='option']", "li[class*='suggest' i]",
          "[class*='autocomplete' i] li", "[class*='dropdown' i] li", "ul li",
        ];
        let suggestionClicked = false;
        for (const sel of suggestionSelectors) {
          const item = page.locator(sel).first();
          if (await item.count().catch(() => 0)) {
            await item.click({ timeout: 2000 }).catch(() => {});
            suggestionClicked = true;
            console.log(`  🔍 PLZ-Diagnose: Vorschlag aus Liste "${sel}" angeklickt`);
            break;
          }
        }
        if (!suggestionClicked) {
          // Kein Vorschlag gefunden – Tastatur-Variante probieren (Pfeiltaste
          // runter wählt oft den ersten Autovervollständigungs-Vorschlag aus)
          await page.keyboard.press("ArrowDown").catch(() => {});
          await page.keyboard.press("Enter").catch(() => {});
        }
        // Zusätzlich weiterhin nach einem klassischen Bestätigen-Button
        // suchen (falls die Seite doch kein Autovervollständigungs-Muster
        // nutzt) – jetzt auch über reinen Text-Inhalt, nicht nur role="button",
        // da viele Web-Oberflächen <div>/<a> statt <button> für Klickflächen
        // verwenden (kein role="button"-Attribut gesetzt).
        const confirmLabels = ["Filiale wählen", "Suchen", "Bestätigen", "Übernehmen", "Auswählen", "Standort", "Los", "Finden", "Anzeigen"];
        let clickedButton = null;
        for (const label of confirmLabels) {
          const btn = page.getByRole("button", { name: label, exact: false }).first();
          if (await btn.count().catch(() => 0)) { await btn.click({ timeout: 2000 }).catch(() => {}); clickedButton = label + " (button)"; break; }
        }
        if (!clickedButton) {
          for (const label of confirmLabels) {
            const el = page.getByText(label, { exact: false }).first();
            if (await el.count().catch(() => 0)) { await el.click({ timeout: 2000 }).catch(() => {}); clickedButton = label + " (Text-Element)"; break; }
          }
        }
        await page.waitForTimeout(3000); // Zeit für Nachladen der regionalen Angebote
        console.log(`  🔍 PLZ-Diagnose: Vorschlag angeklickt: ${suggestionClicked}, Button "${clickedButton || "keiner gefunden"}", URL nachher: ${page.url()}`);
      } else {
        console.log(`  ⚠️  Konnte kein PLZ-Eingabefeld finden – Ergebnis evtl. ohne Regionsbezug.`);
      }
    } catch { /* PLZ-Eingabe fehlgeschlagen – trotzdem mit dem Rest weitermachen */ }
  }

  // Viele Angebotsseiten laden per Scrollen nach ("infinite scroll") – mehrfach
  // nach unten scrollen, damit möglichst viele Kacheln im DOM landen.
  for (let i = 0; i < MAX_SCROLLS_PER_PAGE; i++) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(700);
  }

  // Diagnose: Steckt überhaupt Preis-Text ("X,XX €") irgendwo im gerenderten
  // Text der Seite? Das unterscheidet "Seite hat nie geladen/JS-Inhalt fehlt"
  // von "Inhalt ist da, aber die Kachel-Heuristik erkennt die Struktur nicht".
  const diagInfo = await page.evaluate(() => {
    const bodyText = document.body.innerText || "";
    const priceMatches = bodyText.match(/\d+[.,]\d{2}\s?€/g) || [];
    return { totalChars: bodyText.length, priceMentions: priceMatches.length, sample: priceMatches.slice(0, 3) };
  });
  console.log(`  🔍 Diagnose: ${diagInfo.totalChars} Zeichen sichtbarer Text, ${diagInfo.priceMentions} Preis-Erwähnung(en) im Text${diagInfo.sample.length ? ` (Beispiel: ${diagInfo.sample.join(", ")})` : ""}.`);

  const extractFn = buildTileExtractor();
  let rawTiles = [];
  try {
    rawTiles = await page.evaluate(
      ({ fnStr }) => {
        // eslint-disable-next-line no-new-func
        const fn = new Function("return " + fnStr)();
        return fn();
      },
      { fnStr: extractFn.toString() }
    );
  } catch (err) {
    console.log(`  ✗ Fehler beim Auslesen der Kacheln: ${err.message}`);
    return [];
  }

  console.log(`  ℹ️  ${rawTiles.length} Kachel(n) mit Preis-Text gefunden.`);
  if (rawTiles.length === 0 && diagInfo.priceMentions > 0) {
    console.log(`  ⚠️  WICHTIG: Preis-Text ist auf der Seite vorhanden, aber die Kachel-Erkennung findet keinen passenden Container (Bild+Link+Titel). Die Heuristik in extractOfferTiles() muss für diesen Markt nachgeschärft werden.`);
  } else if (rawTiles.length === 0 && diagInfo.priceMentions === 0) {
    console.log(`  ⚠️  WICHTIG: Auch im rohen Seitentext ist KEIN Preis zu finden – die Seite hat vermutlich nicht rechtzeitig geladen (JavaScript-Inhalt/Cookie-Banner) oder die URL zeigt nicht auf die erwartete Seite.`);
  }

  const results = [];
  for (const tile of rawTiles) {
    const resolved = resolveTilePrices(tile);
    if (!resolved) {
      console.log(`  ⚠️  "${tile.name}": kein eindeutiger Preis erkannt – übersprungen.`);
      continue;
    }
    results.push({
      store: store.name,
      storeId: store.storeId,
      title: tile.name,
      url: tile.url,
      image: tile.image,
      price: resolved.price,
      oldPrice: resolved.oldPrice,
      discountPercent: tile.discountPercent,
      scrapedAt: new Date().toISOString(),
      // Bei filial-spezifischen Märkten (aktuell nur GLOBUS): aus welcher
      // Markthalle stammt dieser Treffer – wichtig zur Nachvollziehbarkeit,
      // da 64 Markthallen einzeln abgefragt werden.
      branch: url.match(/globus\.de\/([^/]+)\//)?.[1] || null,
      plz: plz || null, // bei NORMA: für welche Postleitzahl/Region dieser Treffer gilt
    });
    console.log(`  ✓ "${tile.name}": ${resolved.price}${resolved.oldPrice ? ` (vorher ${resolved.oldPrice})` : ""}${tile.discountPercent ? ` -${tile.discountPercent}%` : ""}`);
  }
  return results;
}

async function main() {
  let previous = []; try { previous = JSON.parse(fs.readFileSync("prospekt-angebote.json", "utf-8")); } catch { /* erster Lauf */ }
  const lies = f => { try { return JSON.parse(fs.readFileSync(f, "utf-8")); } catch { return null; } };
  const filialen = await alleFilialen(fetchHtml, lies("filialen.json")), kauflandCache = lies("kaufland-filialen-cache.json") || {};
  const direct = await directOffers({ previous: Array.isArray(previous) ? previous : [], kauflandFilialen: filialen.kaufland.liste, kauflandCache, pennyRegionen: filialen.penny?.regionen || [] });
  sicherSchreiben("filialen.json", JSON.stringify(filialen));
  if (kauflandCache.at) sicherSchreiben("kaufland-filialen-cache.json", JSON.stringify(kauflandCache));
  // Märkte, die direkt gelesen wurden, nicht noch einmal über den Browser (sonst doppelt)
  const have = new Set(direct.map(o => o.storeId));
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await context.newPage();

  const allResults = [...direct];
  const stats = { pagesVisited: 0 };
  for (const { store, url, plz } of OFFER_PAGES) {
    if (have.has(STORES[store]?.storeId)) continue;
    const results = await scrapeOfferPage(page, store, url, stats, plz);
    allResults.push(...results);
    await sleep(DELAY_MS);
  }

  await browser.close();

  if (!allResults.length) { console.log("⚠️  Kein einziges Angebot gefunden – alte Datei bleibt bestehen."); return; }
  sicherSchreiben("prospekt-angebote.json", JSON.stringify(allResults, null, 2));
  console.log(`\n✅ Fertig. ${allResults.length} echte Prospekt-Angebot(e) gefunden → prospekt-angebote.json`);
}

module.exports = { resolveTilePrices };
if (require.main === module) main().catch(err => {
  console.error("Unerwarteter Fehler:", err);
  process.exit(1);
});
