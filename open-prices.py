"""
open-prices.py – Normalpreise aus Open Prices (Open Food Facts) für Märkte, die ihre Preise nicht zum Abruf freigeben
  python3 open-prices.py [datei.parquet]   →  open-preise.json

Quelle: offizieller Tagesexport https://huggingface.co/datasets/openfoodfacts/open-prices, kein Schlüssel nötig.
Lizenz: Open Database License (ODbL) 1.0, © Open Food Facts und Mitwirkende. open-preise.json ist davon abgeleitet und steht unter derselben Lizenz.
Die Preise stammen aus Bons und Preisschildern, die Freiwillige in Märkten derselben Kette irgendwo in Deutschland erfasst haben.
"""
import datetime, json, os, re, statistics, sys

URL = "https://huggingface.co/datasets/openfoodfacts/open-prices/resolve/main/prices.parquet"
ZIEL, TAGE = "open-preise.json", 180
# „Netto" ohne Zusatz ist die dänische Kette mit eigenem Sortiment und zählt deshalb nicht
KETTEN = [("rewe", "REWE", r"^rewe\b(?!.*to go)"), ("edeka", "EDEKA", r"^(edeka|e[- ]center)\b"), ("netto", "Netto", r"^netto (marken|city)"), ("kaufland", "Kaufland", r"^kaufland\b"), ("penny", "PENNY", r"^penny\b"),
          ("marktkauf", "Marktkauf", r"^marktkauf\b"), ("nahkauf", "nahkauf", r"^nahkauf\b"), ("mueller", "Müller", r"^müller$"), ("norma", "Norma", r"^norma\b"), ("famila", "famila", r"^famila\b")]
SPALTEN = ["id", "type", "product_code", "product_name", "price", "price_is_discounted", "price_per", "currency", "date", "duplicate_of", "location_id", "location_type", "location_osm_name", "location_osm_brand", "location_osm_address_country_code", "location_osm_address_postcode",
           "product_product_name", "product_brands", "product_product_quantity", "product_product_quantity_unit", "product_quantity"]

def kette(z):
    for t in (z["location_osm_brand"], z["location_osm_name"]):
        for i, n, r in KETTEN:
            if t and re.search(r, t.strip(), re.I): return i, n
def name(z):
    """„Marke Produkt, 500 g\"; ohne richtigen Produktnamen None (Bontexte sind oft unlesbar gekürzt)"""
    n = re.sub(r"\s+", " ", z["product_product_name"] or "").strip(" ,-"); marke = (z["product_brands"] or "").split(",")[0].strip()
    n = re.sub(r"\s*\b\d{8,14}\b", "", n).strip(" ,-")
    if "€" in n: return None
    if len(re.sub(r"[^A-Za-zÄÖÜäöüß]", "", n)) < 3 or len(n) > 90: return None
    if marke and marke.lower() not in n.lower() and len(marke) < 25: n = f"{marke} {n}"
    q, u = z["product_product_quantity"], (z["product_product_quantity_unit"] or "").lower()
    if q and u in ("g", "ml") and not re.search(r"\d ?(g|kg|ml|l|cl)\b", n, re.I):
        q = float(q); n += f", {q/1000:g} {'kg' if u == 'g' else 'l'}".replace(".", ",") if q >= 1000 else f", {q:g} {u}".replace(".", ",")
    return n
def auswahl(zeilen, heute):
    ab, gruppen, alle = (heute - datetime.timedelta(days=TAGE)).isoformat(), {}, {}
    for z in zeilen:
        if z["type"] != "PRODUCT" or not re.fullmatch(r"\d{8,14}", z["product_code"] or "") or z["currency"] != "EUR" or z["location_osm_address_country_code"] != "DE" or z["location_type"] != "OSM" or z["duplicate_of"]: continue
        d, p = str(z["date"] or "")[:10], float(z["price"] or 0)
        if z["price_is_discounted"] or z["price_per"] == "KILOGRAM" or not ab <= d <= heute.isoformat() or not .05 <= p <= 200: continue
        alle.setdefault(z["product_code"], []).append(p); k = kette(z)
        if k: gruppen.setdefault((k, z["product_code"], (z["location_osm_address_postcode"] or "")[:2]), []).append((d, z["id"], p, z))
    out = []
    for ((sid, store), ean, _), L in gruppen.items():
        d, _, p, z = max(L, key=lambda x: x[:2]); n = name(z); mitte = statistics.median(alle[ean])
        if not n or not mitte / 2.5 <= p <= mitte * 2.5: continue   # Ausreißer: Mehrfachpackung oder Tippfehler
        out.append(dict(store=store, storeId=sid, title=n, price=f"{p:.2f} €".replace(".", ","), scrapedAt=f"{d}T12:00:00.000Z", plz=z["location_osm_address_postcode"] if re.fullmatch(r"\d{5}", z["location_osm_address_postcode"] or "") else None, ean=ean, url=f"https://prices.openfoodfacts.org/products/{ean}", maerkte=len({x[3]["location_id"] for x in L})))
    return sorted(out, key=lambda o: (o["storeId"], o["title"].lower(), o["ean"], o["plz"] or ""))   # je Produkt und PLZ-Region (erste zwei Ziffern) der neueste
def main():
    import pyarrow.parquet as pq
    pfad = sys.argv[1] if len(sys.argv) > 1 else "open-prices.parquet"
    if len(sys.argv) < 2:
        import requests
        with requests.get(URL, timeout=120, stream=True, headers={"User-Agent": "FoCoSm-Preisleser (privat; +https://github.com/PaddyAlaba)"}) as r:
            r.raise_for_status()
            with open(pfad, "wb") as f:
                for c in r.iter_content(1 << 20): f.write(c)
    L = auswahl(pq.read_table(pfad, columns=SPALTEN, filters=[("location_osm_address_country_code", "=", "DE")]).to_pylist(), datetime.date.today())
    if len(L) < 100: raise SystemExit(f"✗ Nur {len(L)} Preise: Aufbau geändert? Alte Datei bleibt.")
    with open(ZIEL + ".neu", "w", encoding="utf-8") as f: f.write(json.dumps(L, ensure_ascii=False, indent=1) + "\n")
    os.replace(ZIEL + ".neu", ZIEL); z = {}
    for o in L: z[o["store"]] = z.get(o["store"], 0) + 1
    print(f"✅ {len(L)} Normalpreise aus Open Prices: " + ", ".join(f"{k} {v}" for k, v in sorted(z.items(), key=lambda x: -x[1])))
if __name__ == "__main__": main()
