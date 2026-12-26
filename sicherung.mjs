// Tägliche Sicherung aller Familien samt Fotos auf diesen Mac, und der Weg zurück. Ohne Zusatzpakete, läuft als Kopie in ~/Allorina-Sicherung.
//   node sicherung.mjs einrichten          einmalig: Schlüssel, erste Sicherung, täglich um 12 Uhr
//   node sicherung.mjs                     jetzt sichern
//   node sicherung.mjs holen 2026-12-31    den Stand dieses Tages von Cloudflare laden, danach „zurueck“
//   SETUP_CODE=… node sicherung.mjs zurueck <stand-….json.gz>   in eine leere App zurückspielen
//   SETUP_CODE=… node sicherung.mjs zurueck familien             alle anderen Familien, jeweils der neueste Stand
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const URL_ = process.env.ALLORINA_URL || "https://allorina.example.workers.dev", DIR = process.env.ALLORINA_DIR || join(homedir(), "Allorina-Sicherung");
const KEY = join(DIR, ".schluessel"), FAMS = join(DIR, "familien"), KEEP = 30, FAM = /^[0-9a-v]{16}$/, NAME = /^stand-(\d{4}-\d\d-\d\d)\.json\.gz$/;
const pic = (i) => i.id + (i.sealed ? ".geheim" : "");
const read = (f) => JSON.parse(gunzipSync(readFileSync(f)));
const write = (f, data) => { writeFileSync(f + ".neu", data, { mode: 0o600 }); renameSync(f + ".neu", f); }; // nie eine halbe Datei
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const load = async (path, fam) => {
  const r = await fetch(URL_ + "/api/backup" + path, { headers: { Authorization: "Bearer " + (fam ? fam + "." : "") + readFileSync(KEY, "utf8") }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw Object.assign(new Error(`Server antwortet ${r.status}`), { status: r.status });
  return r;
};
// Abgelaufenes entfernen: Stände nach 30 Tagen, Bilder, die in keinem Stand mehr vorkommen
function aufraeumen(dir) {
  const old = new Date(Date.now() - KEEP * 864e5).toISOString().slice(0, 10), used = new Set(), pics = join(dir, "bilder");
  let left = 0;
  for (const f of readdirSync(dir)) { const day = f.match(NAME)?.[1]; if (!day) continue; if (day < old) rmSync(join(dir, f)); else { left++; for (const i of read(join(dir, f)).imgs) used.add(pic(i)); } }
  if (existsSync(pics)) for (const f of readdirSync(pics)) if (!used.has(f)) rmSync(join(pics, f));
  return left;
}
async function sichern() {
  const cloud = await eine(DIR);
  // Alle anderen Familien liegen hier nur verschlüsselt. Eine Störung bei einer hält die übrigen nicht auf.
  const { familien } = await (await load("/familien")).json(), bad = [];
  for (const fam of familien) {
    if (!FAM.test(fam)) throw new Error("Unerwartete Kennung");
    try { await eine(join(FAMS, fam), fam); } catch (e) { if (e.status !== 409) bad.push(e.message); } // 409: inzwischen gelöscht
    await wait(200);
  }
  for (const fam of existsSync(FAMS) ? readdirSync(FAMS).filter((f) => FAM.test(f)) : []) if (!aufraeumen(join(FAMS, fam))) rmSync(join(FAMS, fam), { recursive: true });
  console.log(`${new Date().toISOString()} ${familien.length - bad.length} weitere Familien gesichert.`);
  if (cloud && Date.now() - cloud > 50 * 36e5) throw new Error("Die Sicherung bei Cloudflare ist seit " + new Date(cloud).toISOString().slice(0, 10) + " ausgefallen, die auf dem Mac hat geklappt");
  if (bad.length) throw new Error(`${bad.length} von ${familien.length} Familien ließen sich nicht sichern (${bad[0]})`);
}
async function eine(dir, fam) {
  const PICS = join(dir, "bilder"), all = await (await load("", fam)).json();
  if (fam ? all.fam !== fam || !all.sealed : !all.family || !all.ents.some((e) => e.type === "member")) throw new Error("Die Antwort ist leer"); // nichts Gutes damit überschreiben
  mkdirSync(PICS, { recursive: true, mode: 0o700 });
  for (const i of all.imgs) if (!existsSync(join(PICS, pic(i)))) { write(join(PICS, pic(i)), Buffer.from(await (await load("/" + i.id, fam)).arrayBuffer())); await wait(200); } // unter der Bremse bleiben
  write(join(dir, `stand-${new Date().toISOString().slice(0, 10)}.json.gz`), gzipSync(JSON.stringify(all)));
  if (fam) return;
  aufraeumen(dir); // erst nach einer gelungenen Sicherung
  console.log(`${new Date().toISOString()} ${all.ents.length} Einträge und ${all.imgs.length} Bilder gesichert, Privates verschlüsselt.`);
  return all.cloud;
}
// Geht am Server vorbei direkt an den Speicher, klappt also auch, wenn die App nicht mehr läuft. Braucht die Anmeldung bei Cloudflare.
function holen(day) {
  if (!NAME.test(`stand-${day}.json.gz`)) throw new Error("Welcher Tag? Zum Beispiel 2026-12-31");
  const dir = join(DIR, "cloud-" + day), file = join(dir, `stand-${day}.json.gz`);
  const get = (key, to) => execFileSync("npx", ["wrangler", "r2", "object", "get", "allorina-sicherung/" + key, "--file", to, ...(process.env.ALLORINA_R2 || "--remote --jurisdiction eu").split(" ")], { stdio: ["ignore", "ignore", "inherit"], cwd: dirname(fileURLToPath(import.meta.url)) });
  mkdirSync(join(dir, "bilder"), { recursive: true, mode: 0o700 });
  get(`stand-${day}.json.gz`, file);
  for (const i of read(file).imgs) get("bilder/" + pic(i), join(dir, "bilder", pic(i)));
  console.log(file);
}

async function zurueck(file) {
  const code = process.env.SETUP_CODE; if (!file || !code) throw new Error("Datei oder SETUP_CODE fehlt");
  if (file === "familien") {
    const bad = [];
    for (const fam of readdirSync(FAMS).filter((f) => FAM.test(f))) {
      const last = readdirSync(join(FAMS, fam)).filter((f) => NAME.test(f)).sort().at(-1); if (!last) continue;
      try { await zurueck(join(FAMS, fam, last)); } catch (e) { bad.push(fam); console.error(`${fam}: ${e.message}`); }
      await wait(3500);
    }
    if (bad.length) throw new Error(`${bad.length} Familien ließen sich nicht zurückspielen`);
    return;
  }
  const { fam, family, ents, sealed, imgs } = read(file), pics = join(dirname(file), "bilder");
  const post = async (b) => { const r = await fetch(URL_ + "/api/import", { method: "POST", headers: fam ? { Authorization: `Bearer ${fam}.zurueck` } : {}, body: JSON.stringify({ code, ...b }) }), j = await r.json(); if (!r.ok) throw new Error(`${r.status}: ${j.error}`); return j; };
  for (const i of imgs) if (!existsSync(join(pics, pic(i)))) throw new Error("Es fehlt das Bild " + i.id);
  for (const [n, i] of imgs.entries()) { if (n) await wait(3500); await post({ img: { ...i, data: readFileSync(join(pics, pic(i))).toString("base64") } }); } // unter der Bremse bleiben
  const r = await post({ family, ents, sealed });
  if (fam) return console.log(`${fam}: ${imgs.length} Bilder und alle Einträge zurückgespielt, die Geräte bleiben angemeldet.`);
  console.log(`${r.ents} Einträge und ${imgs.length} Bilder zurückgespielt.\nAnmeldelinks, jeder gilt einmal und 48 Stunden:`);
  for (const p of r.people) console.log(`${p.name}: ${URL_}/#geraet=${p.code}`);
}

async function einrichten() {
  const me = join(DIR, "sicherung.mjs"), label = "com.example.allorina-sicherung", plist = join(homedir(), "Library/LaunchAgents", label + ".plist"), log = join(DIR, "protokoll.txt");
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  copyFileSync(fileURLToPath(import.meta.url), me); // Hintergrunddienste dürfen nicht in „Downloads“ lesen
  if (!existsSync(KEY)) {
    const put = (name, input) => execFileSync("npx", ["wrangler", "secret", "put", name], { input, stdio: ["pipe", "inherit", "inherit"], cwd: dirname(fileURLToPath(import.meta.url)) });
    const key = randomBytes(32).toString("hex"), paper = randomBytes(16).toString("hex").match(/.{4}/g).join("-"), note = join(DIR, "NOTFALLSCHLUESSEL-ausdrucken-und-loeschen.txt");
    writeFileSync(note, "", { mode: 0o600 }); spawnSync("tmutil", ["addexclusion", note]); // soll nicht in Time Machine landen
    writeFileSync(note, `Allorina: Notfallschlüssel\n\n${paper}\n\nDamit lassen sich private Listen und alle weiteren Familien aus der Sicherung wiederherstellen, falls der Zugang zu Cloudflare verloren geht.\nBitte ausdrucken, an einem sicheren Ort aufheben und diese Datei danach löschen. Wie es geht: README, Abschnitt „Datensicherung“.\n`);
    put("BACKUP_SEAL", paper); put("BACKUP_CODE", key);
    writeFileSync(KEY, key, { mode: 0o600 });
    await wait(15_000); // bis Cloudflare den Schlüssel überall kennt
  }
  await sichern();
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${process.execPath}</string><string>${me}</string></array>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>0</integer></dict>
<key>StandardOutPath</key><string>${log}</string><key>StandardErrorPath</key><string>${log}</string></dict></plist>
`);
  spawnSync("launchctl", ["bootout", `gui/${process.getuid()}/${label}`]); // falls schon eingerichtet
  execFileSync("launchctl", ["bootstrap", `gui/${process.getuid()}`, plist]);
  console.log(`Läuft ab jetzt täglich um 12 Uhr. Ordner: ${DIR}`);
}

const [what, file] = process.argv.slice(2);
try { await (what === "einrichten" ? einrichten() : what === "holen" ? holen(file) : what === "zurueck" ? zurueck(file) : sichern()); }
catch (e) {
  console.error(new Date().toISOString(), "Fehler:", e.message); process.exitCode = 1;
  if (!what && !process.env.ALLORINA_DIR) spawnSync("osascript", ["-e", 'display notification "Die Sicherung hat nicht geklappt. Näheres in Allorina-Sicherung/protokoll.txt." with title "Allorina"']);
}
