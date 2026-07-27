"""
parse-mueller-flyer.py
─────────────────────────────────────────────────────────────────────
Lädt Müllers wöchentliches Prospekt-PDF ("App Highlights der Woche")
herunter und extrahiert Produktname + Preis(e) über POSITIONSBASIERTE
Text-Extraktion (nicht über HTML-Selektoren, da hier gar kein HTML
vorliegt, sondern eine PDF-Datei mit grafisch gestalteten Kacheln).

⚠️ WICHTIG – bewusste Einschränkung, ehrlich benannt: Das exakte zuordnen
BENACHBARTER Kacheln zueinander (welcher Preis gehört zu welcher Marke)
ist ein echtes 2D-Layout-Rätsel. Diese Version liefert zuverlässig
Markenname + MINDESTENS EINEN echten Preis, aber die genaue Zuordnung
"welcher der zwei Preise (regulär vs. App-Rabatt) gehört zusammen" kann
bei eng benachbarten Kacheln noch danebenliegen. Nach dem ersten echten
Lauf die Ergebnisse in mueller-prospekt-angebote.json stichprobenartig
prüfen (siehe README.md).

VORAUSSETZUNG:
  pip install pdfplumber requests

AUSFÜHRUNG:
  python3 parse-mueller-flyer.py

Liest: mueller-pdf-url.txt (von find-mueller-pdf-url.js erzeugt)
Ergebnis: mueller-prospekt-angebote.json
─────────────────────────────────────────────────────────────────────
"""

import json
import re
import sys
from pathlib import Path

try:
    import requests
    import pdfplumber
except ImportError:
    print("✗ Bitte zuerst installieren: pip install pdfplumber requests")
    sys.exit(1)

PRICE_PATTERN = re.compile(r'^\d+[.,]\d{2}$')
COLUMN_COUNT_GUESS = 3  # grobe Annahme, siehe README – variiert je nach Seite/Layout


def load_pdf_url():
    path = Path("mueller-pdf-url.txt")
    if not path.exists():
        return None
    url = path.read_text(encoding="utf-8").strip()
    return url or None


def download_pdf(url, dest="mueller-prospekt.pdf"):
    print(f"⬇️  Lade PDF herunter: {url}")
    resp = requests.get(url, timeout=30, headers={"User-Agent": "Mozilla/5.0"})
    resp.raise_for_status()
    Path(dest).write_bytes(resp.content)
    print(f"✅ Gespeichert als {dest} ({len(resp.content)} Bytes)")
    return dest


def assign_column(x, page_width, n_cols):
    return int(x // (page_width / n_cols))


def cluster_prices_by_column(price_words, page_width, n_cols, y_threshold=70):
    """Gruppiert nahe beieinanderliegende Preise INNERHALB derselben Spalte
    (regulärer Preis + App-Rabattpreis gehören meist zusammen). Preise aus
    unterschiedlichen Spalten werden NIE zusammengefasst – das war die
    Hauptfehlerquelle bei einer rein abstandsbasierten Gruppierung."""
    columns = {}
    for p in price_words:
        col = assign_column(p["x0"], page_width, n_cols)
        columns.setdefault(col, []).append(p)

    groups = []
    for _, plist in columns.items():
        used = set()
        for p in plist:
            if id(p) in used:
                continue
            group = [p]
            used.add(id(p))
            for q in plist:
                if id(q) in used:
                    continue
                if abs(p["top"] - q["top"]) < y_threshold:
                    group.append(q)
                    used.add(id(q))
            groups.append(group)
    return groups


def nearby_text(words, anchor_x, anchor_y, radius=110, x_width=160):
    return [
        w for w in words
        if anchor_y - 20 < w["top"] < anchor_y + radius
        and abs(w["x0"] - anchor_x) < x_width
    ]


def join_adjacent_caps(nearby):
    """Fasst benachbarte Großbuchstaben-Wörter (nah beieinander in derselben
    Zeile) zu einer zusammenhängenden Marken-Phrase zusammen, z.B.
    'AXE' + 'FINE' + 'FRAGRANCE' -> 'AXE FINE FRAGRANCE'. Ohne das wurden
    mehrteilige Markennamen nur als einzelnes, oft falsches Wort erkannt."""
    STOPWORDS = {"NEU", "RABATT", "NUR", "BEI", "IHR", "PREIS", "MIT", "DER", "APP", "WL"}
    caps = [w for w in nearby if w["text"].isupper() and w["text"].isalpha()
            and len(w["text"]) > 1 and w["text"] not in STOPWORDS]
    if not caps:
        return None
    caps.sort(key=lambda w: (round(w["top"] / 5), w["x0"]))  # nach Zeile, dann X-Position
    phrases, current = [], [caps[0]]
    for w in caps[1:]:
        prev = current[-1]
        same_line = abs(w["top"] - prev["top"]) < 8
        close_x = (w["x0"] - prev.get("x1", prev["x0"])) < 15
        if same_line and close_x:
            current.append(w)
        else:
            phrases.append(current)
            current = [w]
    phrases.append(current)
    best = max(phrases, key=lambda p: (len(p), sum(len(w["text"]) for w in p)))
    return " ".join(w["text"] for w in best)


def extract_tiles_from_page(page):
    words = page.extract_words()
    page_width = page.width
    price_words = [w for w in words if PRICE_PATTERN.match(w["text"])]
    groups = cluster_prices_by_column(price_words, page_width, COLUMN_COUNT_GUESS)

    tiles = []
    for group in groups:
        prices = sorted(float(w["text"].replace(",", ".")) for w in group)
        cx = sum(w["x0"] for w in group) / len(group)
        cy = sum(w["top"] for w in group) / len(group)
        nearby = nearby_text(words, cx, cy)

        brand = join_adjacent_caps(nearby)
        if not brand or len(brand) < 3:
            continue  # keine erkennbare Marke – Kachel überspringen statt Datenmüll zu erzeugen

        # Rabatt-Prozent in der Nähe suchen (z.B. "20 %" oder "30%")
        discount_match = None
        for w in nearby:
            m = re.match(r"^(\d{1,2})\s?%$", w["text"])
            if m:
                discount_match = int(m.group(1))
                break

        tiles.append({
            "name": brand,
            "prices": prices,  # kann 1 oder 2 Werte enthalten (regulär / App-Preis)
            "discountPercent": discount_match,
        })
    return tiles


def main():
    pdf_url = load_pdf_url()
    if not pdf_url:
        print("ℹ️  Keine Prospekt-PDF-URL gefunden (mueller-pdf-url.txt leer/fehlt) – überspringe.")
        Path("mueller-prospekt-angebote.json").write_text("[]", encoding="utf-8")
        return

    pdf_path = download_pdf(pdf_url)

    results = []
    with pdfplumber.open(pdf_path) as pdf:
        print(f"📄 {len(pdf.pages)} Seite(n) im PDF gefunden.")
        for i, page in enumerate(pdf.pages):
            tiles = extract_tiles_from_page(page)
            print(f"  Seite {i+1}: {len(tiles)} Kachel(n) erkannt")
            for t in tiles:
                # Kleinster Preis = aktueller/App-Preis, größerer (falls vorhanden)
                # = regulärer Referenzpreis. Siehe Modul-Kommentar zur bekannten
                # Einschränkung bei eng benachbarten Kacheln.
                price = min(t["prices"])
                old_price = max(t["prices"]) if len(t["prices"]) > 1 and max(t["prices"]) > price else None
                results.append({
                    "store": "Müller",
                    "storeId": "mueller",
                    "title": t["name"],
                    "url": "https://www.mueller.de/prospekte/",
                    "image": None,
                    "price": f"{price:.2f}".replace(".", ",") + " €",
                    "oldPrice": (f"{old_price:.2f}".replace(".", ",") + " €") if old_price else None,
                    "discountPercent": t["discountPercent"],
                    "scrapedAt": None,
                    "source": "pdf-flyer",  # zur Unterscheidung von HTML-basierten Treffern
                })

    Path("mueller-prospekt-angebote.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"\n✅ Fertig. {len(results)} Kachel(n) aus dem PDF-Prospekt → mueller-prospekt-angebote.json")
    print("ℹ️  Bitte stichprobenartig prüfen (siehe README.md, bekannte Einschränkung bei Nachbar-Kacheln).")


if __name__ == "__main__":
    main()
