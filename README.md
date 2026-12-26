# Allorina – Familienlisten

Gemeinsame Einkaufs- und Aufgabenlisten für die Familie: Einer schreibt „3 Milch, Brot, Zahnpasta“, alle sehen es sofort und auf der richtigen Liste. Läuft als Web-App auf dem Handy, auch ohne Netz, ohne E-Mail-Adresse, Passwort, Werbung oder Tracking.

*German-language, self-hosted shared family lists (PWA on Cloudflare Workers).*

<p><img src="appstore/bilder/iphone-1-uebersicht.png" width="200" alt="Übersicht aller Listen"> <img src="appstore/bilder/iphone-2-einkauf.png" width="200" alt="Einkaufsliste nach Abteilungen"> <img src="appstore/bilder/iphone-4-zuhause.png" width="200" alt="Aufgaben mit Terminen und Zuständigen"> <img src="appstore/bilder/iphone-5-dunkel.png" width="200" alt="Dunkles Aussehen"></p>

**Kann:** Live-Abgleich, Fotos, private Listen, Termine und Wiederholungen, Erinnerungen, Siri, Einladen per Link oder QR-Code.

**Stand:** Als Web-App im täglichen Einsatz bei einer Familie. Die iPhone-App in `ios/` ist nur im Simulator erprobt. Der Dienst ist nicht Ende-zu-Ende-verschlüsselt: Wer ihn betreibt, könnte die Datenbank lesen.

## Ausprobieren

Braucht [Node.js](https://nodejs.org) 22 oder neuer.

```bash
npm install
cp .dev.vars.example .dev.vars
npm start
```

Dann http://localhost:8790 öffnen, am Handy im selben WLAN `http://<IP-des-Rechners>:8790`. Ohne HTTPS gibt es dort keinen Offline-Start und keine Erinnerungen.

## Für die eigene Familie einrichten

Du brauchst ein eigenes Cloudflare-Konto. Für eine Familie reicht erfahrungsgemäß der kostenlose Tarif.

1. `npx wrangler login`
2. **Sicherung:** Im Cloudflare-Dashboard R2 aktivieren, dann `npx wrangler r2 bucket create allorina-sicherung -J eu` und `npx wrangler r2 bucket lifecycle add allorina-sicherung alles-nach-30-tagen --expire-days 30 -J eu`. Ohne R2 die Zeilen `triggers` und `r2_buckets` in `wrangler.jsonc` löschen.
3. `npm run deploy`. Am Ende steht deine Adresse, zum Beispiel `allorina.DEIN-NAME.workers.dev`.
4. `node adresse.mjs allorina.DEIN-NAME.workers.dev` trägt sie überall ein und baut den Siri-Kurzbefehl (nur auf einem Mac). Danach noch einmal `npm run deploy`.
5. `npx wrangler secret put SETUP_CODE` mit einem zufälligen Code ab 20 Zeichen. Adresse öffnen, mit dem Code die Familie gründen, dann `npx wrangler secret delete SETUP_CODE`.
6. Damit überhaupt gesichert wird: auf einem Mac `node sicherung.mjs einrichten` ausführen, siehe [Datensicherung](#datensicherung).

`betreiber.json` enthält die Angaben für `/datenschutz` und `/hilfe`. Sobald andere als deine eigene Familie mitmachen, bist du für deren Daten verantwortlich.

Mit `FAMILIES` in `wrangler.jsonc` auf `"0"` kann niemand eine weitere Familie gründen, mit `"1"` jeder, der die Adresse kennt.

Mitmachen: [CONTRIBUTING.md](CONTRIBUTING.md). Lizenz: [MIT](LICENSE), fremde Bausteine: [lizenzen](lizenzen/README.md).

## Aufbau
| Datei | Aufgabe |
|---|---|
| `src/worker.js` | Server: Anmeldung, Rechte, Live-Verteilung, Bilder (Durable Object mit SQLite) |
| `src/push.js` | Erinnerungen: Uhrzeiten (Europe/Berlin), Verschlüsselung, Versand an Apple/Google |
| `public/add.js` | Text → Einträge, gemeinsam für App und Siri |
| `adresse.mjs` | Trägt die Internetadresse überall ein |
| `siri/bauen.py` | Baut und signiert den Kurzbefehl `public/Allorina.shortcut` (nur auf dem Mac, liegt nicht im Projekt) |
| `public/app.js` | Oberfläche |
| `public/store.js` | Speicher auf dem Gerät, Warteschlange, Verbindung |
| `public/smart.js` | Mengen, Termine und Warengruppen erkennen (Wörterliste `WORDS` erweiterbar) |
| `rechtliches.mjs`, `betreiber.json` | Texte und Angaben für `/datenschutz` und `/hilfe` (die HTML-Dateien baut `version.mjs`) |
| `ios/` | iPhone-App: Hülle um die Oberfläche, dazu Siri, Mitteilungen, Offline-Speicher |
| `appstore/` | Texte, Bilder und Schritte für den App Store |
| `sicherung.mjs` | Tägliche Sicherung auf den Mac und Zurückspielen |
| `version.mjs` | Kennzeichnet neue Fassungen mit Prüfsummen, damit Handys sie nachladen und nur vollständig übernehmen |

## Sicherheit

- Einladung: nur der Admin, 48 Stunden gültig, jederzeit erneuerbar. Geräte-Code: 30 Minuten, genau einmal.
- Jedes Gerät hat einen eigenen Schlüssel, der Server kennt nur dessen Prüfsumme. Unter „Deine Geräte“ lassen sich Geräte sperren. Nach 180 Tagen ohne Nutzung verfällt ein Schlüssel.
- **Bremse (Rate Limiting), Pflicht für jede Schnittstelle:** je Anschluss höchstens 20 Anmelde- und Einladungsversuche und 400 sonstige Anfragen in der Minute (`ratelimits` in `wrangler.jsonc`), je Gerät 3000 Nachrichten in der Minute über die Live-Verbindung (`MAX` in `src/worker.js`).
- **Eingaben prüft immer der Server**, die App nur zur Bequemlichkeit. Er nimmt nur Felder aus `FIELDS` an, begrenzt Länge und Größe, lehnt namenlose Einträge ab und prüft bei jeder Änderung das Recht an der Liste. Neue Felder brauchen dort eine Regel und einen Test.
- **Fotos** bekommt vom Server nur, wer eine Liste mit diesem Foto sieht. Einem Eintrag anhängen darf es nur, wer es sieht oder selbst hochgeladen hat.
- **Keine geheimen Schlüssel in `public/` oder `ios/`:** Alles dort kann jeder lesen. Schlüssel für Dienste liegen nur als Geheimnis bei Cloudflare (`wrangler secret put`), nie im Code oder bei GitHub.
- Die Datenbank liegt in der EU (`EU`, nach der ersten Veröffentlichung nicht mehr ändern, sonst startet die App leer).
- Erinnerungen gehen verschlüsselt über den Push-Dienst des Geräts (Apple, Google, Mozilla, Microsoft). Der Dienst sieht, dass etwas kommt, aber nicht was. Die Schlüssel erzeugt der Server selbst, sie liegen in seiner Datenbank.
- Siri hat je Gerät einen eigenen Schlüssel. Er kann nur Einträge hinzufügen, liegt auf dem Server nur als Prüfsumme und verfällt, sobald das Gerät abgemeldet oder gesperrt wird.
- Schlüssel, Einladungen und Codes tragen die Kennung ihrer Familie vorn (`kennung.geheimnis`). Ohne Kennung ist die erste Familie gemeint.
- „Mein Konto löschen“ entfernt Name, Geräte und private Listen sofort, „Ganze Familie löschen“ alles. Unbenutzte neue Familien löscht der Server nach einem Jahr, solche ohne angemeldetes Gerät nach 30 Tagen. Die erste Familie ist davon ausgenommen.
- `.dev.vars` öffnet die Einrichtung nur lokal und wird nie veröffentlicht.

## Datensicherung

`node sicherung.mjs einrichten` legt einmalig die Schlüssel an (Cloudflare-Geheimnisse `BACKUP_CODE` zum Abholen, `BACKUP_SEAL` zum Verschlüsseln), sichert sofort und danach täglich um 12 Uhr nach `~/Allorina-Sicherung`. Ist der Mac dann im Ruhezustand, holt er es beim Aufwachen nach. Schlägt es fehl, erscheint eine Mitteilung auf dem Mac.

- **Erste Familie:** alle Einträge und Fotos, private Listen samt Fotos aber nur verschlüsselt. Nicht enthalten: Geräte, Schlüssel, Gelöschtes.
- **Alle anderen Familien:** vollständig verschlüsselt in `familien/<Kennung>/`, auch Namen und Fotos. Enthalten sind zusätzlich die Prüfsummen ihrer Geräte. Nach dem Zurückspielen bleiben diese angemeldet, denn anschreiben könnte der Betreiber niemanden. Nur Mitteilungen müssen sie neu einschalten.
- **Zusätzlich bei Cloudflare:** Jede Nacht um 1 Uhr UTC legt der Server denselben Stand der ersten Familie im R2-Speicher `allorina-sicherung` (EU) ab, unabhängig vom Mac. Weitere Familien sind dort noch nicht dabei. Fällt das mehr als zwei Tage aus, meldet es die nächste Sicherung auf dem Mac.
- Einmalig angelegt mit `npx wrangler r2 bucket create allorina-sicherung -J eu` und `npx wrangler r2 bucket lifecycle add allorina-sicherung alles-nach-30-tagen --expire-days 30 -J eu`.
- `node sicherung.mjs holen 2026-12-31` lädt den Stand dieses Tages von dort. Die ausgegebene Datei lässt sich wie unten zurückspielen.
- Gelöschte Familien sichert der nächste Lauf nicht mehr, ihre alten Stände verschwinden nach 30 Tagen.
- Ver- und entschlüsselt wird nur auf dem Server. Der Notfallschlüssel liegt nach dem Einrichten einmal als Textdatei im Ordner: ausdrucken, sicher aufheben, Datei löschen. Ohne `BACKUP_SEAL` und ohne Ausdruck sind die privaten Listen und alle anderen Familien der Sicherung verloren.
- Aufbewahrt werden 30 Tage. Löscht jemand sein Konto und soll sofort überall weg sein, auch die älteren Dateien im Ordner und im R2-Speicher löschen.

**Zurückspielen** geht nur in eine leere App, eine bestehende Familie wird nie überschrieben:

1. `npx wrangler secret put SETUP_CODE` (zufällig, mindestens 20 Zeichen)
2. Nur bei neuem Cloudflare-Konto: `npx wrangler secret put BACKUP_SEAL` und den Notfallschlüssel vom Ausdruck eingeben
3. `SETUP_CODE=… node sicherung.mjs zurueck ~/Allorina-Sicherung/stand-….json.gz`
4. Jedem seinen eigenen Anmeldelink aus der Ausgabe schicken (gilt einmal, 48 Stunden)
5. Weitere Familien: `SETUP_CODE=… node sicherung.mjs zurueck familien` spielt von jeder den neuesten Stand zurück, bestehende bleiben unberührt. Einzeln geht es mit der Datei aus ihrem Ordner. Was nach der Sicherung dazukam, fehlt danach auch auf den Handys.
6. `npx wrangler secret delete SETUP_CODE`

Alle Geräte des Admins verloren? `SETUP_CODE` neu setzen, `https://…workers.dev/#geraet=CODE` öffnen, Code wieder löschen.
