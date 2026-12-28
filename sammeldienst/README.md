# FoCoSm-Sammeldienst

Nimmt einzelne, anonyme Preise von Nutzern an, die das Teilen in FoCoSm eingeschaltet haben. Der tägliche GitHub-Lauf holt sie ab und veröffentlicht sie als `nutzer-preise.json`.

**Gespeichert:** Markt, PLZ des Marktes, Artikel, Preis, Monat und wie oft gemeldet. **Nicht gespeichert:** Bon, Nutzer, Uhrzeit, Einkaufssumme, IP-Adresse. Gegen Missbrauch zählt der Dienst je Anschluss mit einem Prüfwert, dessen Schlüssel täglich wechselt. Preise werden nach 6 Monaten gelöscht.

## Freischalten (einmalig, etwa 10 Minuten)

1. Kostenloses Konto bei https://dash.cloudflare.com anlegen.
2. In diesem Ordner:

```
npx wrangler login
npx wrangler d1 create focosm-preise
```

3. Die angezeigte `database_id` in `wrangler.toml` eintragen, dann:

```
npx wrangler d1 execute focosm-preise --remote --file schema.sql
npx wrangler deploy
```

4. Die angezeigte Adresse (`https://focosm-preise.….workers.dev`) an zwei Stellen eintragen:
   - GitHub: Settings → Secrets and variables → Actions → Variables → `SAMMEL_URL`
   - App: `SHARE_URL` in `src/sharePrices.js`

Bevor andere Nutzer mitmachen: Datenschutzerklärung bereitstellen.
