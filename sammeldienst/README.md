# FoCoSm-Sammeldienst

Nimmt einzelne, anonyme Preise von Nutzern an, die das Teilen in FoCoSm eingeschaltet haben. Der tägliche GitHub-Lauf holt sie ab und veröffentlicht sie als `nutzer-preise.json`.

**Gespeichert:** Markt, PLZ des Marktes, Artikel, Preis, Monat und wie oft gemeldet. **Nicht gespeichert:** Bon, Nutzer, Uhrzeit, Einkaufssumme, IP-Adresse. Gegen Missbrauch zählt der Dienst je Anschluss mit einem Prüfwert, dessen Schlüssel täglich wechselt. Preise werden nach 6 Monaten gelöscht.

## Freischalten (einmalig)

Voraussetzung: Konto bei Cloudflare und Node.js ab Version 22. In diesem Ordner:

```
node freischalten.mjs
```

Der Browser öffnet sich zur Anmeldung, danach läuft alles von selbst: Datenbank in der EU anlegen, Dienst veröffentlichen, prüfen. Am Ende steht die Adresse da. Sie gehört an zwei Stellen:

- GitHub: Settings → Secrets and variables → Actions → Variables → `SAMMEL_URL`
- App: `SHARE_URL` in `src/sharePrices.js`

Bevor andere Nutzer mitmachen: Datenschutzerklärung bereitstellen.
