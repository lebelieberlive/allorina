# Allorina in den App Store bringen

Der Code ist vorbereitet. Offen ist, was nur der Betreiber tun kann.

## 1. Angaben und Konto
1. **Apple Developer Program** abschließen: https://developer.apple.com/programs/ (kostenpflichtig, jährlich). Als Privatperson steht dein voller Name als Anbieter im Store.
2. **`betreiber.json`** ausfüllen: Name, ladungsfähige Anschrift, E-Mail, dazu die Team-ID aus dem Apple-Konto. Diese Angaben werden auf der Datenschutz- und Hilfeseite **öffentlich**. Am besten eine eigene E-Mail-Adresse dafür anlegen.
3. **Rechtliches prüfen lassen:** Mit fremden Familien wirst du Verantwortlicher nach DSGVO. Nötig sind mindestens der Auftragsverarbeitungsvertrag mit Cloudflare, ein Verzeichnis der Verarbeitungen und ein Blick von jemandem mit Fachkenntnis auf `rechtliches.mjs`. Vor dem Festlegen auch den Namen „Allorina“ beim DPMA auf Marken prüfen.

## 2. Eigene Internetadresse
Vor dem ersten Hochladen, denn die Adresse steckt fest in der iPhone-App.
1. Domain kaufen, erst nach der Markenprüfung. `.de` und `.eu` gibt es nicht bei Cloudflare, sondern bei einem deutschen Anbieter. Bei `.app` oder `.com` geht beides. Der Anbieter muss andere Nameserver erlauben.
2. Im Cloudflare-Konto unter „Domains“ die Domain hinzufügen (Free genügt) und die beiden genannten Nameserver beim Anbieter eintragen. Warten, bis dort „Active“ steht, das kann einen Tag dauern. Hängen schon E-Mail oder eine Website an der Domain, vorher deren Einträge vergleichen.
3. `node adresse.mjs liste.example.de` stellt App, Server, Kurzbefehl, Sicherung und Texte um. Danach `npm test`, `npm run deploy` und `node sicherung.mjs einrichten`.
4. Die alte Adresse läuft weiter und führt zu denselben Daten. Angemeldete Geräte und Kurzbefehle bleiben, wie sie sind. Wer die neue Adresse nutzen will, meldet dort ein weiteres Gerät an. `workers_dev` deshalb nicht abschalten.

## 3. Mitteilungen über Apple
1. Im Apple-Konto unter „Keys“ einen Schlüssel für **Apple Push Notifications** anlegen und die `.p8`-Datei sicher aufheben (nur einmal ladbar, nie ins Projekt legen).
2. Bei Cloudflare hinterlegen, die Werte werden jeweils abgefragt:
   `npx wrangler secret put APNS_KEY < AuthKey_XXXX.p8`, dann `npx wrangler secret put APNS_KEY_ID` und `npx wrangler secret put APNS_TEAM_ID`.
3. Mit einem echten iPhone testen. Der Versand vom Cloudflare-Server an Apple ist bisher nur gegen einen nachgebauten Dienst geprüft.

## 4. Für alle öffnen
In `wrangler.jsonc` `"FAMILIES": "1"` setzen und veröffentlichen. Ab dann kann **jeder** eine Familie gründen, auch über die Webadresse. Bestehende Geräte bleiben angemeldet. Vorher im Cloudflare-Konto Tarif und Limits ansehen: Im kostenlosen Tarif steht die App still, sobald ein Tageslimit erreicht ist, im bezahlten eine Kostenwarnung einrichten.

## 5. App hochladen
1. `ios/Allorina.xcodeproj` in Xcode öffnen, unter „Signing & Capabilities“ das Team wählen.
2. Auf dem eigenen iPhone starten und Siri, Mitteilungen, Kamera und Einladungslink testen.
3. „Product → Archive“, dann „Distribute App“. Zuerst über **TestFlight** mit der Familie testen.
4. In App Store Connect die Texte aus `texte.md` und die Bilder aus `bilder/` eintragen und einreichen. Die iPhone-Bilder stammen aus der App im Simulator (iPhone 17, auf 6,9 Zoll gebracht), die iPad-Bilder aus dem Browser in iPad-Größe. Auf einem iPad ist die App selbst noch nicht durchgespielt: vor dem Einreichen dort testen und die Bilder ersetzen, oder in Xcode unter „Supported Destinations“ das iPad entfernen.

## Gut zu wissen
- Die Kennung der App ist `com.example.allorina`. Nach dem ersten Hochladen lässt sie sich nicht mehr ändern. Bei einem Wechsel anpassen: Xcode-Projekt, `betreiber.json`, `APNS_TOPIC`.
- Größtes Risiko bei der Prüfung ist Regel 4.2 (zu wenig „echte App“), weil die Oberfläche aus dem Web kommt. Dagegen sprechen Siri, Mitteilungen, Kamera und Offline-Betrieb, sie stehen in den Prüfhinweisen.
- Änderungen an der Oberfläche kommen mit `npm run deploy` sofort in die App. Nur Änderungen unter `ios/` brauchen eine neue Prüfung.
