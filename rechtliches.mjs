// Texte für Datenschutz und Hilfe. Stand bei Änderungen anpassen. Ersetzt keine Rechtsberatung.
const STAND = "26. Dezember 2026";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, body) => `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>${title} – Allorina</title><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="icon" href="/icons/icon-192.png"><link rel="stylesheet" href="/style.css"></head>
<body><main class="doc"><article id="app"><a class="back" href="/">‹ Zurück zu Allorina</a><h1>${title}</h1>${body}</article></main></body></html>
`;
const operator = (w) => w.name && w.anschrift && w.email
  ? `<p>${esc(w.name)}<br>${esc(w.anschrift).replace(/\n/g, "<br>")}<br><a href="mailto:${esc(w.email)}">${esc(w.email)}</a></p>`
  : "<p>Die Person, die Allorina für eure Familie eingerichtet hat. Sie steht in der App unter „Dabei sind“.</p>";

export const datenschutz = (w) => page("Datenschutz", `
<p>Allorina speichert nur, was ihr für eure gemeinsamen Listen braucht. Es gibt keine Werbung, kein Tracking und keine Weitergabe zu Werbezwecken.</p>
<h2>Verantwortlich</h2>${operator(w)}
<h2>Was gespeichert wird</h2><ul>
<li>dein Vorname oder Spitzname, deine Farbe und der Name eurer Familie</li>
<li>eure Listen mit Einträgen, Notizen, Terminen und Fotos</li>
<li>je Gerät die Art (zum Beispiel „iPhone“), wann es angemeldet und zuletzt benutzt wurde, und eine Prüfsumme des Schlüssels</li>
<li>wenn du Mitteilungen einschaltest: die Adresse, unter der dein Gerät sie empfängt</li></ul>
<p>Eine E-Mail-Adresse, Telefonnummer oder ein Passwort fragen wir nicht ab. Rechtsgrundlage ist die Nutzung der App (Art. 6 Abs. 1 b DSGVO), für Mitteilungen deine Einwilligung (Art. 6 Abs. 1 a DSGVO), für Sicherheit und Fehlersuche unser berechtigtes Interesse (Art. 6 Abs. 1 f DSGVO).</p>
<h2>Wer es sieht</h2>
<p>Deine Familie sieht gemeinsame Listen. Listen, die du auf bestimmte Personen beschränkst, sehen nur diese. Allorina ist nicht Ende-zu-Ende-verschlüsselt: Der Betreiber könnte technisch auf die Datenbank zugreifen, tut das aber nur, wenn es zur Fehlerbehebung oder rechtlich nötig ist.</p>
<h2>Wo es liegt</h2>
<p>Die Datenbank liegt bei Cloudflare in der Europäischen Union. Cloudflare verarbeitet dabei auch deine IP-Adresse, um die Verbindung herzustellen und Angriffe abzuwehren, und kann als US-Unternehmen Daten außerhalb der EU verarbeiten. Wir bremsen damit zu viele Anfragen. Bei einer neuen Familie merken wir uns für höchstens zwei Tage eine Prüfsumme davon.</p>
<p>Fehlermeldungen des Servers werden kurze Zeit protokolliert, ohne Namen und Inhalte eurer Listen.</p>
<h2>Mitteilungen und Siri</h2>
<p>Mitteilungen laufen über den Dienst deines Geräts, zum Beispiel von Apple oder Google. In der iPhone-App kann Apple den Text dabei technisch lesen, in der Web-Fassung ist er verschlüsselt. Was du Siri sagst, verarbeitet Apple und gibt es als Text an Allorina weiter.</p>
<h2>Auf deinem Gerät</h2>
<p>Allorina legt eure Listen und deinen Schlüssel auf dem Gerät ab, damit die App auch ohne Netz geht. Das ist für die Funktion nötig. Cookies setzen wir nicht.</p>
<h2>Wie lange</h2><ul>
<li>Gelöschte Einträge verschwinden sofort aus der App und nach 90 Tagen endgültig vom Server.</li>
<li>Löschst du dein Konto, werden Name, Geräte und deine privaten Listen sofort gelöscht. Einträge in gemeinsamen Listen bleiben den anderen, ohne deinen Namen.</li>
<li>Selbst gegründete Familien werden nach einem Jahr ohne Nutzung gelöscht, oder nach 30 Tagen, wenn kein Gerät mehr angemeldet ist.</li>
<li>In Wiederherstellungsdaten von Cloudflare und in Sicherungskopien, die in einem Speicher von Cloudflare in der EU und auf einem verschlüsselten Rechner des Betreibers liegen, können gelöschte Daten noch bis zu 30 Tage stecken. Private Listen sind darin zusätzlich verschlüsselt, bei selbst gegründeten Familien alle Inhalte. Die Kopien dienen nur dazu, nach einem Datenverlust alles wiederherzustellen.</li></ul>
<h2>Deine Rechte</h2>
<p>In der App unter „Familie und Einstellungen“ kannst du deine Daten als Datei sichern und dein Konto löschen. Außerdem hast du das Recht auf Auskunft, Berichtigung, Einschränkung und Widerspruch, und du kannst dich bei einer Datenschutzbehörde beschweren. Mitteilungen kannst du jederzeit ausschalten.</p>
<h2>Kinder</h2><p>Kinder unter 16 Jahren sollen Allorina nur mit Zustimmung ihrer Eltern nutzen.</p>
<p>Stand: ${STAND}</p>`);

export const hilfe = (w) => page("Hilfe und Kontakt", `
<h2>Jemanden einladen</h2><p>Tippe oben rechts auf das Zahnrad, dann auf „Familie einladen“. Schicke den Link weiter oder lass den QR-Code scannen. Einladen kann, wer die Familie gegründet hat.</p>
<h2>Handy verloren oder neues Gerät</h2><p>Unter „Mein zweites Gerät“ meldest du ein weiteres Gerät als dich selbst an. Ein verlorenes sperrst du unter „Deine Geräte“. Richte am besten zwei Geräte ein, denn ein Passwort gibt es nicht.</p>
<h2>Mitteilungen kommen nicht</h2><p>Prüfe in den Einstellungen des Geräts, ob Allorina Mitteilungen senden darf, und schicke dir in Allorina eine Probe-Meldung.</p>
<h2>Konto löschen</h2><p>Zahnrad, ganz unten: „Mein Konto löschen“. Das wirkt sofort und lässt sich nicht rückgängig machen.</p>
<h2>Unpassende Inhalte oder Belästigung</h2><p>Wer die Familie gegründet hat, kann Mitglieder sofort entfernen. Du kannst jederzeit gehen, indem du dein Konto löschst. Melde Missbrauch bitte an den Kontakt unten.</p>
<h2>Kontakt</h2>${operator(w)}`);
