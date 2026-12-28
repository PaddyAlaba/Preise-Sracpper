# Markt-Produkt-Auslesetool für FoCoSm (alle 18 Ketten)

Liest Preis, Bild, Sorten und Lagerhinweis von Produktseiten **beliebiger,
in `stores.config.js` konfigurierter Märkte** aus und wandelt sie in ein
Format um, das du manuell in FoCoSm (`App.jsx`, `RAW_OFFERS`) einfügen kannst.

## 🆕 Neu in v2

- **Kategorie-Scraping:** Statt jede Produkt-URL einzeln zu pflegen, trägst
  du pro Markt `categoryUrls` (Übersichtsseiten) und `selectors.productLink`
  ein. Der Scraper sammelt die Produktlinks dort automatisch ein und scrapet
  jedes gefundene Produkt. → Viel mehr Produkte ohne manuelle URL-Pflege.
- **Automatischer Betrieb per GitHub Actions:** `.github/workflows/scrape.yml`
  läuft 2×/Tag (und manuell auslösbar), committet die Ergebnis-JSON selbst.
  Läuft auf Linux → in einem **öffentlichen** Repo kostenlos & unbegrenzt.
- **Robustheit:** Retry mit Backoff, Weiterlaufen bei Einzelfehlern, Timeouts,
  konfigurierbares Delay + Jitter (schont die Server), Limit pro Markt.
- **Steuerung per Umgebungsvariablen** (praktisch für Actions): `SCRAPE_DELAY_MS`,
  `SCRAPE_JITTER_MS`, `SCRAPE_MAX_RETRIES`, `SCRAPE_MAX_PER_STORE`,
  `SCRAPE_ONLY_STORES` (z.B. `aldi,kaufland`), `SCRAPE_INCLUDE_UNCLEAR`.

### Schnellstart Kategorie-Scraping
1. In `stores.config.js` beim gewünschten Markt echte `categoryUrls` eintragen
   (im Browser geprüfte Übersichtsseiten).
2. `selectors.productLink` auf den echten Produktlink-Selektor der Seite setzen
   (Rechtsklick → Untersuchen auf einer Produktkachel).
3. `node scrape-markets.js` – der Rest läuft automatisch.

### GitHub Actions einrichten
- Liegt der Workflow im Repo, unter **Actions** aktivieren.
- Damit der Bot committen darf: **Settings → Actions → General → Workflow
  permissions → „Read and write permissions"** aktivieren.
- Manuell testen: **Actions → „Preise scrapen" → „Run workflow"**.

## ⚠️ Sehr wichtig, bitte vorher lesen

**Dies ist keine fertige "18 Märkte funktionieren sofort"-Lösung.** Ich
(Claude) hatte während der Erstellung **keinen Internetzugang** und konnte
nur bei ALDI Nord überhaupt eine Seite öffnen – und selbst dort nur die
Meta-Daten sehen, nicht das fertig gerenderte JavaScript-Ergebnis. Für die
anderen 17 Märkte kenne ich die tatsächliche Website-Struktur **gar nicht**.

Das bedeutet konkret:

- Die CSS-Selektoren in `stores.config.js` sind **unverifizierte
  Platzhalter/beste Vermutungen**. Erwarte, dass die meisten Märkte beim
  ersten Versuch leere Felder liefern (`price: null` usw.) – das ist normal
  und **kein Fehler im Skript**, sondern ein Hinweis, dass die Selektoren
  für genau diesen Markt noch angepasst werden müssen.
- Manche Märkte sind mit `status: "unclear"` oder `type: "unclear"`
  markiert. Dafür gibt es **begründete strukturelle Zweifel**, ob
  klassisches Scraping überhaupt funktioniert:
  - **EDEKA und REWE** sind dezentral organisiert (selbstständige
    Kaufleute) – es gibt oft keine einheitliche zentrale
    Produktseiten-Struktur, und Preise unterscheiden sich je Filiale.
  - **Discounter wie Netto, Lidl, Penny, Norma** zeigen Wochenangebote
    teils nur als **Prospekt-Bild oder PDF**, nicht als einzelne
    scrapbare Produktseite mit Preis-Element. Für solche Fälle bräuchte
    es einen komplett anderen Ansatz (Bild-/PDF-Texterkennung statt
    HTML-Scraping) – das deckt dieses Tool nicht ab.
  - **real** existiert seit 2021 nicht mehr eigenständig (Weiterleitung
    zu kaufland.de) – dieser Eintrag ist als `status: "defunct"` markiert.
- Rechne damit, dass am Ende vielleicht **3–6 von 18 Märkten** überhaupt
  mit vertretbarem Aufwand funktionieren. Das ist keine Enttäuschung,
  sondern eine realistische Einschätzung angesichts der sehr
  unterschiedlichen Website-Strukturen der Handelsketten.
- **robots.txt von aldi-nord.de sperrt Produktseiten nicht ausdrücklich**
  (Stand: bei Erstellung geprüft). Prüfe das für jeden weiteren Markt
  selbst (`https://www.MARKT-DOMAIN/robots.txt`), und beachte zusätzlich,
  dass robots.txt **keine Aussage über die Nutzungsbedingungen (AGB)** der
  jeweiligen Seite ist. Automatisiertes Auslesen kann trotzdem untersagt
  sein. Nutze das Tool nur für den privaten Gebrauch, mit moderater
  Abrufrate (siehe `DELAY_MS`), nicht zur Weiterverbreitung der Daten.

## Voraussetzungen

- [Node.js](https://nodejs.org) (Version 18 oder neuer)
- Internetzugang auf dem Rechner, auf dem du das Tool ausführst

## Installation (einmalig)

```bash
npm init -y
npm install playwright
npx playwright install chromium
```

## Nutzung

### 1. Für einen Markt die Selektoren herausfinden

Für **jeden Markt**, den du nutzen willst, brauchst du zunächst die echten
CSS-Selektoren:

1. Öffne eine echte Produktseite dieses Marktes im Browser
2. Rechtsklick auf den Preis → **„Untersuchen"** (Inspect Element)
3. Schau dir im geöffneten DevTools-Fenster die CSS-Klasse des Elements an
   (z. B. `class="product-price__value"`)
4. Öffne `stores.config.js`, suche den Eintrag für diesen Markt (z. B.
   `kaufland: { ... }`) und ergänze die gefundene Klasse ganz oben in der
   jeweiligen Selektor-Liste:
   ```js
   price: [
     ".product-price__value",  // ← neu ergänzt, ganz oben = wird zuerst versucht
     "[data-price]",
     ".price",
   ],
   ```
5. Gleiches Vorgehen für `image`, `variants` und `storage`.
6. Wenn es funktioniert: setze `status: "verified"` bei diesem Markt, damit
   du den Überblick behältst, welche Märkte schon geprüft sind.

**Tipp:** In den Chrome-DevTools kannst du unter dem Reiter „Console"
testweise einen Selektor eintippen, z. B. `document.querySelector(".price")`,
um sofort zu sehen, ob er das richtige Element trifft – ohne das Skript
jedes Mal neu laufen zu lassen.

### 2. Produkt-URLs eintragen

Öffne `scrape-markets.js` und trage im Array `PRODUCTS_TO_SCRAPE` die
Produkte ein, jeweils mit dem passenden Markt-Schlüssel aus
`stores.config.js`:

```js
const PRODUCTS_TO_SCRAPE = [
  { store: "aldi",     url: "https://www.aldi-nord.de/produkt/....html" },
  { store: "kaufland", url: "https://www.kaufland.de/produkt/....html" },
  { store: "dm",       url: "https://www.dm.de/produkt/....html" },
];
```

### 3. Auslesen starten

```bash
node scrape-markets.js
```

Ergebnis: `markt-produkte.json`. In der Konsolen-Ausgabe siehst du direkt,
bei welchen Produkten ein Preis gefunden wurde und bei welchen nicht –
und einen Hinweis, wenn ein Markt als „unclear" markiert ist.

### 4. In FoCoSm-Format umwandeln

```bash
node convert-to-focosm.js
```

Erzeugt `focosm-snippet.txt` mit fertigen `RAW_OFFERS`-Zeilen (inkl. dem
korrekten `storeId` je Markt, damit die Zuordnung in FoCoSm passt). Öffne
die Datei, prüfe die Werte und kopiere die Zeilen manuell in `RAW_OFFERS`
in `App.jsx`.

## Automatisch & kostenlos über GitHub Actions laufen lassen

Die Datei `.github/workflows/scrape.yml` lässt den Scraper **kostenlos
automatisch nach Zeitplan** laufen – für alle in `PRODUCTS_TO_SCRAPE`
eingetragenen Produkte über alle Märkte hinweg.

### Einrichtung (einmalig)

1. Erstelle ein **kostenloses GitHub-Konto** (falls noch nicht vorhanden):
   https://github.com/signup
2. Erstelle ein neues Repository (z. B. „focosm-preise") – wähle
   **„Public"** (öffentlich), damit GitHub Actions unbegrenzt kostenlos
   läuft und die Ergebnis-Datei mit CORS-Freigabe abrufbar ist.
3. Lade den kompletten Inhalt dieses Ordners in das neue Repository hoch:
   ```bash
   git init
   git add .
   git commit -m "Erster Stand"
   git branch -M main
   git remote add origin https://github.com/DEIN-NUTZERNAME/focosm-preise.git
   git push -u origin main
   ```
4. Fertig. Kein API-Key nötig – der Workflow nutzt den von GitHub
   automatisch bereitgestellten Zugriffs-Token.

### Zeitplan anpassen

In `.github/workflows/scrape.yml`:
```yaml
schedule:
  - cron: "17 0 * * *"  # täglich 0:17 Uhr UTC (GitHub startet oft Stunden später)
```
Mit https://crontab.guru kannst du dir jeden Cron-Ausdruck verständlich
anzeigen lassen.

### Manuell testen

Im GitHub-Repository unter dem Reiter **„Actions"** → „Markt-Preise
auslesen (alle Ketten)" → Button **„Run workflow"**.

### In FoCoSm einbinden

Nach jedem erfolgreichen Lauf liegt die aktuelle Datei unter:
```
https://raw.githubusercontent.com/DEIN-NUTZERNAME/focosm-preise/main/markt-produkte.json
```
Mit CORS-Freigabe – funktioniert direkt mit `fetch()` im Browser, auch aus
FoCoSm heraus. Sag mir Bescheid, wenn du diesen Teil in `App.jsx` einbauen
möchtest – dann ergänze ich die passende Ladefunktion direkt in FoCoSm.

## Ablauf im Überblick

```
stores.config.js         → Selektoren je Markt (von dir gepflegt/angepasst)
scrape-markets.js         → markt-produkte.json    (Rohdaten aller Märkte)
convert-to-focosm.js      → focosm-snippet.txt     (fertig zum Einfügen)
```

## Realistische Erwartungshaltung

Dieses Tool gibt dir die **technische Infrastruktur**, um beliebig viele
Märkte anzubinden – aber die eigentliche Arbeit (jeden Markt einzeln im
Browser inspizieren und die Selektoren anpassen) kann ich dir nicht
abnehmen, weil ich die Seiten selbst nicht sehen kann. Am effizientesten:
fang mit 2–3 Märkten an, bei denen du einen zentralen Online-Shop
vermutest (z. B. Kaufland, dm, Rossmann), und arbeite dich von dort aus vor.
# Markt-Produkt-Auslesetool für FoCoSm (alle 18 Ketten)

Liest Preis, Bild, Sorten und Lagerhinweis von Produktseiten **beliebiger,
in `stores.config.js` konfigurierter Märkte** aus und wandelt sie in ein
Format um, das du manuell in FoCoSm (`App.jsx`, `RAW_OFFERS`) einfügen kannst.

## ⚠️ Sehr wichtig, bitte vorher lesen

**Dies ist keine fertige "18 Märkte funktionieren sofort"-Lösung.** Ich
(Claude) hatte während der Erstellung **keinen Internetzugang** und konnte
nur bei ALDI Nord überhaupt eine Seite öffnen – und selbst dort nur die
Meta-Daten sehen, nicht das fertig gerenderte JavaScript-Ergebnis. Für die
anderen 17 Märkte kenne ich die tatsächliche Website-Struktur **gar nicht**.

Das bedeutet konkret:

- Die CSS-Selektoren in `stores.config.js` sind **unverifizierte
  Platzhalter/beste Vermutungen**. Erwarte, dass die meisten Märkte beim
  ersten Versuch leere Felder liefern (`price: null` usw.) – das ist normal
  und **kein Fehler im Skript**, sondern ein Hinweis, dass die Selektoren
  für genau diesen Markt noch angepasst werden müssen.
- Manche Märkte sind mit `status: "unclear"` oder `type: "unclear"`
  markiert. Dafür gibt es **begründete strukturelle Zweifel**, ob
  klassisches Scraping überhaupt funktioniert:
  - **EDEKA und REWE** sind dezentral organisiert (selbstständige
    Kaufleute) – es gibt oft keine einheitliche zentrale
    Produktseiten-Struktur, und Preise unterscheiden sich je Filiale.
  - **Discounter wie Netto, Lidl, Penny, Norma** zeigen Wochenangebote
    teils nur als **Prospekt-Bild oder PDF**, nicht als einzelne
    scrapbare Produktseite mit Preis-Element. Für solche Fälle bräuchte
    es einen komplett anderen Ansatz (Bild-/PDF-Texterkennung statt
    HTML-Scraping) – das deckt dieses Tool nicht ab.
  - **real** existiert seit 2021 nicht mehr eigenständig (Weiterleitung
    zu kaufland.de) – dieser Eintrag ist als `status: "defunct"` markiert.
- Rechne damit, dass am Ende vielleicht **3–6 von 18 Märkten** überhaupt
  mit vertretbarem Aufwand funktionieren. Das ist keine Enttäuschung,
  sondern eine realistische Einschätzung angesichts der sehr
  unterschiedlichen Website-Strukturen der Handelsketten.
- **robots.txt von aldi-nord.de sperrt Produktseiten nicht ausdrücklich**
  (Stand: bei Erstellung geprüft). Prüfe das für jeden weiteren Markt
  selbst (`https://www.MARKT-DOMAIN/robots.txt`), und beachte zusätzlich,
  dass robots.txt **keine Aussage über die Nutzungsbedingungen (AGB)** der
  jeweiligen Seite ist. Automatisiertes Auslesen kann trotzdem untersagt
  sein. Nutze das Tool nur für den privaten Gebrauch, mit moderater
  Abrufrate (siehe `DELAY_MS`), nicht zur Weiterverbreitung der Daten.

## Voraussetzungen

- [Node.js](https://nodejs.org) (Version 18 oder neuer)
- Internetzugang auf dem Rechner, auf dem du das Tool ausführst

## Installation (einmalig)

```bash
npm init -y
npm install playwright
npx playwright install chromium
```

## Nutzung

### 1. Für einen Markt die Selektoren herausfinden

Für **jeden Markt**, den du nutzen willst, brauchst du zunächst die echten
CSS-Selektoren:

1. Öffne eine echte Produktseite dieses Marktes im Browser
2. Rechtsklick auf den Preis → **„Untersuchen"** (Inspect Element)
3. Schau dir im geöffneten DevTools-Fenster die CSS-Klasse des Elements an
   (z. B. `class="product-price__value"`)
4. Öffne `stores.config.js`, suche den Eintrag für diesen Markt (z. B.
   `kaufland: { ... }`) und ergänze die gefundene Klasse ganz oben in der
   jeweiligen Selektor-Liste:
   ```js
   price: [
     ".product-price__value",  // ← neu ergänzt, ganz oben = wird zuerst versucht
     "[data-price]",
     ".price",
   ],
   ```
5. Gleiches Vorgehen für `image`, `variants` und `storage`.
6. Wenn es funktioniert: setze `status: "verified"` bei diesem Markt, damit
   du den Überblick behältst, welche Märkte schon geprüft sind.

**Tipp:** In den Chrome-DevTools kannst du unter dem Reiter „Console"
testweise einen Selektor eintippen, z. B. `document.querySelector(".price")`,
um sofort zu sehen, ob er das richtige Element trifft – ohne das Skript
jedes Mal neu laufen zu lassen.

### 2. Produkt-URLs eintragen

Öffne `scrape-markets.js` und trage im Array `PRODUCTS_TO_SCRAPE` die
Produkte ein, jeweils mit dem passenden Markt-Schlüssel aus
`stores.config.js`:

```js
const PRODUCTS_TO_SCRAPE = [
  { store: "aldi",     url: "https://www.aldi-nord.de/produkt/....html" },
  { store: "kaufland", url: "https://www.kaufland.de/produkt/....html" },
  { store: "dm",       url: "https://www.dm.de/produkt/....html" },
];
```

### 3. Auslesen starten

```bash
node scrape-markets.js
```

Ergebnis: `markt-produkte.json`. In der Konsolen-Ausgabe siehst du direkt,
bei welchen Produkten ein Preis gefunden wurde und bei welchen nicht –
und einen Hinweis, wenn ein Markt als „unclear" markiert ist.

### 4. In FoCoSm-Format umwandeln

```bash
node convert-to-focosm.js
```

Erzeugt `focosm-snippet.txt` mit fertigen `RAW_OFFERS`-Zeilen (inkl. dem
korrekten `storeId` je Markt, damit die Zuordnung in FoCoSm passt). Öffne
die Datei, prüfe die Werte und kopiere die Zeilen manuell in `RAW_OFFERS`
in `App.jsx`.

## Automatisch & kostenlos über GitHub Actions laufen lassen

Die Datei `.github/workflows/scrape.yml` lässt den Scraper **kostenlos
automatisch nach Zeitplan** laufen – für alle in `PRODUCTS_TO_SCRAPE`
eingetragenen Produkte über alle Märkte hinweg.

### Einrichtung (einmalig)

1. Erstelle ein **kostenloses GitHub-Konto** (falls noch nicht vorhanden):
   https://github.com/signup
2. Erstelle ein neues Repository (z. B. „focosm-preise") – wähle
   **„Public"** (öffentlich), damit GitHub Actions unbegrenzt kostenlos
   läuft und die Ergebnis-Datei mit CORS-Freigabe abrufbar ist.
3. Lade den kompletten Inhalt dieses Ordners in das neue Repository hoch:
   ```bash
   git init
   git add .
   git commit -m "Erster Stand"
   git branch -M main
   git remote add origin https://github.com/DEIN-NUTZERNAME/focosm-preise.git
   git push -u origin main
   ```
4. Fertig. Kein API-Key nötig – der Workflow nutzt den von GitHub
   automatisch bereitgestellten Zugriffs-Token.

### Zeitplan anpassen

In `.github/workflows/scrape.yml`:
```yaml
schedule:
  - cron: "17 0 * * *"  # täglich 0:17 Uhr UTC (GitHub startet oft Stunden später)
```
Mit https://crontab.guru kannst du dir jeden Cron-Ausdruck verständlich
anzeigen lassen.

### Manuell testen

Im GitHub-Repository unter dem Reiter **„Actions"** → „Markt-Preise
auslesen (alle Ketten)" → Button **„Run workflow"**.

### In FoCoSm einbinden

Nach jedem erfolgreichen Lauf liegt die aktuelle Datei unter:
```
https://raw.githubusercontent.com/DEIN-NUTZERNAME/focosm-preise/main/markt-produkte.json
```
Mit CORS-Freigabe – funktioniert direkt mit `fetch()` im Browser, auch aus
FoCoSm heraus. Sag mir Bescheid, wenn du diesen Teil in `App.jsx` einbauen
möchtest – dann ergänze ich die passende Ladefunktion direkt in FoCoSm.

## Ablauf im Überblick

```
stores.config.js         → Selektoren je Markt (von dir gepflegt/angepasst)
scrape-markets.js         → markt-produkte.json    (Rohdaten aller Märkte)
convert-to-focosm.js      → focosm-snippet.txt     (fertig zum Einfügen)
```

## Realistische Erwartungshaltung

Dieses Tool gibt dir die **technische Infrastruktur**, um beliebig viele
Märkte anzubinden – aber die eigentliche Arbeit (jeden Markt einzeln im
Browser inspizieren und die Selektoren anpassen) kann ich dir nicht
abnehmen, weil ich die Seiten selbst nicht sehen kann. Am effizientesten:
fang mit 2–3 Märkten an, bei denen du einen zentralen Online-Shop
vermutest (z. B. Kaufland, dm, Rossmann), und arbeite dich von dort aus vor.

## Änderungen am 27.12.2026

- **Katalog wächst wieder:** `scrape-markets.js` liest wieder `product-urls.json` und ergänzt `markt-produkte.json`, statt sie zu überschreiben (Fehler seit 07.08.2026).
- **ALDI Nord und LIDL ohne Browser:** `marktdaten.js` liest Preise, alte Preise und Gültigkeit aus den mitgelieferten Seitendaten.
- **Richtige Preise:** `preis.js` erkennt Pfand, Mengen und Grundpreise (gleiche Logik wie `src/offers.js` in FoCoSm).
- `oldPriceType: "UVP"` heißt: Vergleich mit der Preisempfehlung des Herstellers, nicht mit dem früheren Marktpreis.
- Tests: `node --test`
- **Kaufland, PENNY und ALDI Süd** werden ebenfalls direkt gelesen. Kaufland: bundesweite Standardseite, Preise können je Filiale abweichen. PENNY: der alte Preis kommt von der Einzelseite (`www.penny.de` erlaubt das laut robots.txt, `shop.penny.de` bleibt ausgenommen). ALDI Süd: Prospekt der laufenden und der nächsten Woche.
- `cardPrice`/`cardLabel`: zusätzlicher Preis mit Karte oder App. `onlyWithCard: true`: `price` gilt NUR mit Karte/App.
- **Normalpreise (`katalog.js`)**: ALDI Nord und LIDL lesen ganze Sortimentsseiten. Globus: Adressen aus den Listen, Preis von der Produktseite („ab"-Preis ohne gewählte Filiale); je Lauf ein Teil, nach einigen Tagen ist die Auswahl komplett. **Norma**: Angebotsseiten mit „statt"-Preis.

### Filialen nach Standort und Preisverlauf

Die App fragt nach dem Standort und sucht daraus die nächste Filiale. Der Standort bleibt auf dem Handy; dieses Werkzeug liefert nur die Listen.

- `filialen.json`: Filialen mit Koordinaten für Kaufland (789), GLOBUS (60) und PENNY (rund 2.130 Märkte in 44 Regionen).
- Im Angebot steht `nurIn` (Bitfeld, siehe `filialen.js`). Fehlt es, gilt das Angebot überall.
- **Kaufland:** Jede Filiale liefert eine Liste ihrer Artikelnummern. Die volle Seite wird nur für wenige Filialen gelesen. Weicht ein Preis ab (`preisRegional`), gilt der Preis der nächsten gelesenen Filiale. Das ist eine Näherung.
- **PENNY:** Jede Verkaufsregion hat eine eigene Seite `/angebote/<Region>`.
- **GLOBUS:** keine Angebote. Die Prospekte der Markthallen liegen auf `ofbt.globus.de`, dessen robots.txt Automaten ausschließt. Die App verlinkt das Prospekt der nächsten Markthalle. Normalpreise stehen im Katalog; in einer Stichprobe waren sie in allen Märkten gleich.
- **Norma, ALDI, LIDL und die übrigen Ketten:** Hier wird nur die allgemeine Angebotsseite gelesen. Norma hat regionale Angebote, deren Filialwahl ist noch nicht gelöst.
- `kaufland-filialen.json` ist eine feste Liste (Stand 27.12.2026). Neue Filialen immer **ans Ende** anfügen, sonst passen die Bitfelder nicht mehr.
- `preisverlauf.json`: je Produkt ein Punkt pro Preisänderung (`verlauf.js`), höchstens 100. Die App lädt die Datei nur, wenn der Preisverlauf eingeschaltet ist.

### Sichere Veröffentlichung

- `daten-pruefen.js` übernimmt nur gültige Dateien ins öffentliche Repo. Beschädigte oder stark geschrumpfte Dateien (unter 20 % der bisherigen Einträge) bleiben draußen, der letzte gute Stand bleibt online.
- Jeder Lauf startet mit dem aktuellen Stand von `main`; bei Überschneidungen gelten die Daten des laufenden Laufs.
- Nur neu veröffentlichen, ohne auszulesen: Actions → Run workflow → „nur die vorhandenen Daten neu veröffentlichen" anhaken.

## EDEKA (Region Hessenring)

`parse-edeka-flyer.py` liest einmal je Lauf den Handzettel, den EDEKA Hahner (Künzell) offen als PDF anbietet, und übernimmt daraus nur den Regionalprospekt der EDEKA Hessenring (Text und Preise, keine Bilder). Coupon-Preise stehen als `cardPrice` mit `cardLabel: "EDEKA Coupon"` am Angebot. `edeka-gebiet.json` beschreibt das Gebiet nach Landkreisen; an anderen Orten zeigt die App diese Preise nicht. Einzelne Kaufleute können abweichen (`preisRegional`). EDEKA Südwest (Südhessen) hat den PDF-Download abgeschaltet und wird nicht gelesen.

## Bericht am Ende jedes Laufs

`bericht.js` prüft, ob jeder Markt frische Daten hat, und schreibt eine Tabelle auf die Seite des Laufs. Scheitert ein Schritt oder liefert ein Markt nichts, wird der Lauf rot; gute Daten sind dann trotzdem veröffentlicht. Fällt ein Markt aus, bleiben seine noch gültigen Angebote bis zu 7 Tage stehen.

Seit 28.12.2026 entfallen die PDF-Schritte für Müller (Seite sperrt den Abruf) und LIDL (Download im Prospekt abgeschaltet, `enableDownload: false`). Ältere Abschnitte dazu weiter oben sind überholt. LIDL-Angebote kommen weiter von den Aktionsseiten auf lidl.de.

## Normalpreise aus Open Prices

`open-prices.py` lädt täglich den offenen Export von [Open Prices](https://prices.openfoodfacts.org) (kein Schlüssel nötig) und schreibt `open-preise.json`: Normalpreise der letzten 180 Tage für REWE, EDEKA, Netto, Kaufland, PENNY und kleinere Ketten. Die Preise stammen aus Bons und Preisschildern von Freiwilligen in Märkten irgendwo in Deutschland. Lizenz: ODbL 1.0, siehe `OPEN-PREISE-LIZENZ.md`.

## Preise der Nutzer

`nutzer-preise.js` holt anonyme Preise vom Sammeldienst (siehe `sammeldienst/README.md`). Solange die Variable `SAMMEL_URL` fehlt, passiert nichts.
