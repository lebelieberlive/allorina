// Trägt deine Internetadresse überall ein: node adresse.mjs allorina.DEIN-NAME.workers.dev (oder eine eigene Domain wie liste.example.de)
// Eigene Domain: erst ausführen, wenn sie bei Cloudflare „Active“ ist, sonst scheitert das Veröffentlichen. Die alte workers.dev-Adresse läuft weiter (workers_dev in wrangler.jsonc), dort angemeldete Geräte merken nichts.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const neu = process.argv[2] || "";
if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(neu)) throw new Error("Bitte nur die Adresse angeben, zum Beispiel liste.example.de");
const alt = readFileSync("ios/Allorina/Info.plist", "utf8").match(/WKAppBoundDomains<\/key><array><string>([^<]+)</)[1];
const next = ["ios/Allorina/AllorinaApp.swift", "ios/Allorina/Info.plist", "ios/Allorina/Allorina.entitlements", "src/worker.js", "sicherung.mjs", "siri/bauen.py", "appstore/texte.md"].map((f) => {
  const s = readFileSync(f, "utf8"); if (!s.includes(alt)) throw new Error(`${alt} steht nicht in ${f}`);
  return [f, s.replaceAll(alt, neu)];
});
const w = readFileSync("wrangler.jsonc", "utf8").replace(/^  "routes": .*\n/m, "");
next.push(["wrangler.jsonc", w.replace(/^  "workers_dev": true,.*\n/m, (l) => `${l}${neu.endsWith(".workers.dev") ? "" : `  "routes": [{ "pattern": "${neu}", "custom_domain": true }],\n`}`)]);
if (!w.includes('"workers_dev": true,')) throw new Error("workers_dev fehlt in wrangler.jsonc");
for (const [f, s] of next) writeFileSync(f, s); // erst schreiben, wenn alles gefunden ist
if (process.platform === "darwin") execFileSync("python3", ["siri/bauen.py"], { stdio: "inherit" });
else console.log("Der Siri-Kurzbefehl lässt sich nur auf einem Mac bauen: python3 siri/bauen.py");
console.log(`Umgestellt von ${alt} auf ${neu}. Jetzt testen und veröffentlichen.`);
