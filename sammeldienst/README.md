# FoCoSm-Sammeldienst

Nimmt einzelne, anonyme Preise von Nutzern an, die das Teilen in FoCoSm eingeschaltet haben. Der tägliche GitHub-Lauf holt sie ab und veröffentlicht sie als `nutzer-preise.json`.

**Gespeichert:** Markt, PLZ des Marktes, Artikel, Preis, Monat und wie oft gemeldet. **Nicht gespeichert:** Bon, Nutzer, Uhrzeit, Einkaufssumme, IP-Adresse. Gegen Missbrauch zählt der Dienst je Anschluss mit einem Prüfwert, dessen Schlüssel täglich wechselt. Preise werden nach 6 Monaten gelöscht.

## Freischalten (einmalig)

**Im Browser, auch am Handy:** dash.cloudflare.com → Workers & Pages → Create application → GitHub → dieses Projekt wählen. Name `focosm-preise`, Root directory `sammeldienst`, Deploy command `npx wrangler deploy`. Datenbank (in der EU) und Tabellen entstehen von selbst.

**Oder am PC** (Node.js ab 22.19): in diesem Ordner `node freischalten.mjs`.

Die Adresse gehört danach an zwei Stellen: GitHub → Settings → Secrets and variables → Actions → Variables → `SAMMEL_URL` und App → `SHARE_URL` in `src/sharePrices.js`.

Bevor andere Nutzer mitmachen: Datenschutzerklärung bereitstellen.
