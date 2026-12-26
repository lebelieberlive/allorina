// Baut Datenschutz- und Hilfeseite mit den Angaben aus betreiber.json und schreibt die Prüfsummen aller App-Dateien in sw.js, damit Geräte Änderungen bemerken und nur vollständige Fassungen übernehmen. Läuft vor start und deploy.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { datenschutz, hilfe } from "./rechtliches.mjs";
const who = JSON.parse(readFileSync("betreiber.json", "utf8"));
writeFileSync("public/datenschutz.html", datenschutz(who)); writeFileSync("public/hilfe.html", hilfe(who));
// Einladungslinks öffnen direkt die iPhone-App (erst mit Apples Team-Kennung möglich)
if (who.teamId) { mkdirSync("public/.well-known", { recursive: true }); writeFileSync("public/.well-known/apple-app-site-association", JSON.stringify({ applinks: { details: [{ appIDs: [`${who.teamId}.${who.bundleId}`], components: [{ "/": "/", "#": "einladung=*" }, { "/": "/", "#": "geraet=*" }] }] } })); }
const hash = (x, as) => createHash("sha256").update(x).digest(as);
const sw = readFileSync("public/sw.js", "utf8"), list = sw.match(/FILES = (\{.*?\})/s)[1];
const files = Object.fromEntries(Object.keys(JSON.parse(list)).map((f) => [f, "sha256-" + hash(readFileSync("public" + (f === "/" ? "/index.html" : f)), "base64")]));
const next = sw.replace(list, () => JSON.stringify(files));
writeFileSync("public/sw.js", next.replace(/"allorina-\w+"/, `"allorina-${hash(next.replace(/"allorina-\w+"/, ""), "hex").slice(0, 10)}"`));
