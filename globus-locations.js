/**
 * globus-locations.js
 * ─────────────────────────────────────────────────────────────────────
 * Vollständige Liste aller GLOBUS-Lebensmittel-Markthallen in Deutschland
 * (NICHT Globus Baumarkt – das ist eine komplett andere Kette).
 *
 * Direkt von der offiziellen Filial-Auswahlseite übernommen:
 * https://www.globus.de/maerkte.php (Stand: 28.07.2026, 62 Standorte)
 *
 * Jede Markthalle hat ihre eigene Angebotsseite unter:
 *   https://www.globus.de/{slug}/aktuelles-prospekt.php
 *
 * Da GLOBUS filial-spezifische Angebote zeigt (anders als die meisten
 * anderen Märkte), wird hier JEDE Markthalle einzeln abgefragt.
 * ─────────────────────────────────────────────────────────────────────
 */

const GLOBUS_LOCATIONS = [
  "bobenheim-roxheim", "bochum", "braunschweig", "castrop-rauxel", "chemnitz",
  "dudweiler", "duisburg", "dutenhofen", "erfurt-linderbach", "erfurt-mittelhausen",
  "eschborn", "essen", "forchheim", "freilassing", "gensingen", "gera-trebnitz",
  "gruenstadt", "saarbruecken-guedingen", "halle-dieselstrasse", "hamburg-lurup",
  "hattersheim", "hermsdorf", "hockenheim", "homburg-einoed", "hoyerswerda",
  "idar-oberstein", "isserstedt", "kaiserslautern", "koblenz", "koeln-marsdorf",
  "krefeld", "lahnstein", "leipzig-seehausen", "limburg", "losheim", "ludwigshafen",
  "maintal", "mannheim-vogelstang", "markkleeberg-wachau", "muehldorf",
  "neubrandenburg", "neunkirchen", "neustadt", "neutraubling", "plattling",
  "rostock-roggentin", "rostock-sievershagen", "ruesselsheim-bauschheim",
  "saarlouis", "schwandorf", "siegen", "simmern", "sankt-wendel",
  "theissen-zeitz", "toenisvorst", "voelklingen", "waechtersbach", "weischlitz",
  "wesel", "wiesbaden", "wiesental", "wittlich", "zell", "zwickau",
];

module.exports = { GLOBUS_LOCATIONS };
