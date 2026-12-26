# Mitmachen

Ideen und Fehler bitte als Issue melden, Änderungen als Pull Request schicken. Bei größeren Vorhaben vorher kurz im Issue abstimmen. Mit einem Beitrag stellst du ihn unter die MIT-Lizenz des Projekts.

**Sicherheitslücken bitte nicht öffentlich melden**, sondern über „Security → Report a vulnerability“ auf der Projektseite.

## Loslegen

`npm install`, `cp .dev.vars.example .dev.vars`, `npm start`, dann http://localhost:8790 öffnen. `npm test` muss vor jedem Pull Request bestehen. Neue Logik braucht einen Test.

## Grundsätze

- **Ruhig:** gedeckte Farben, Systemschrift, wenig Bewegung. Mitteilungen nur bei Fälligem, bei Zuteilungen und bei „Fragen, ob noch was fehlt“.
- **Einfach:** Oberfläche auf Deutsch, kurz, per Du, ohne Technikbegriffe. Keine neuen Pakete für ein paar Zeilen Code.
- **Offline zuerst:** Jede Änderung landet zuerst auf dem Gerät. Nie bei `pagehide` in die Gerätedatenbank schreiben, sonst kann iOS sie blockieren.
- **Nicht geplant:** Werbung, Tracking, Käufe, Chat, öffentliche Listen, Anmeldung mit E-Mail und Passwort.

## Sicherheitsregeln (verbindlich)

1. Der Server prüft jede Eingabe. Ein neues Feld braucht eine Regel in `FIELDS` (`src/worker.js`) und einen Test.
2. Jede neue Schnittstelle fällt unter eine der Bremsen in `wrangler.jsonc`.
3. Bei jeder Änderung wird das Recht an der alten und der neuen Liste geprüft. Ein Foto sieht nur, wer eine Liste sieht, in der es vorkommt.
4. In `public/` und `ios/` stehen keine Geheimnisse. Schlüssel für Dienste liegen nur als Geheimnis bei Cloudflare.
5. Kein Code von anderen Anbietern zur Laufzeit. Texte werden nie als HTML ausgeführt.
6. Ändert sich, was gespeichert wird, gehört die Datenschutzseite (`rechtliches.mjs`) in dieselbe Änderung.
