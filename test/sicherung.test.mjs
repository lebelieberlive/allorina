// Sichert eine Familie mit dem echten Skript und spielt sie in einen zweiten, leeren Server zurück.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
const A = "http://127.0.0.1:8789", B = "http://127.0.0.1:8788", dir = mkdtempSync(join(tmpdir(), "allorina-")), box = join(dir, "box"), CODE = "c".repeat(32), SEAL = "ab12-cd34-ef56-ab78-cd90-ef12", C = "http://127.0.0.1:8787", D = "http://127.0.0.1:8785", procs = [];
const PNG = Buffer.concat([Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(200, 7)]), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const start = async (U, name, env, many = 0) => {
  writeFileSync(join(dir, name + ".env"), `EU=0\nFAMILIES=${many}\n${env}\n`);
  procs.push(spawn("node_modules/.bin/wrangler", ["dev", "--port", new URL(U).port, "--inspector-port", "0", "--persist-to", join(dir, name), "--env-file", join(dir, name + ".env")], { stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }));
  for (let i = 0; i < 160; i++) { try { if ((await fetch(U + "/api/status")).ok) return; } catch {} await wait(250); }
  throw new Error("Server startet nicht");
};
before(() => Promise.all([start(A, "a", `OPEN_SETUP=1\nBACKUP_CODE=${CODE}\nBACKUP_SEAL=${SEAL}`), start(B, "b", `OPEN_SETUP=0\nSETUP_CODE=${CODE}\nBACKUP_CODE=${CODE}\nBACKUP_SEAL=${SEAL.replaceAll("-", "").toUpperCase()}`), start(C, "c", `OPEN_SETUP=0\nSETUP_CODE=${CODE}\nBACKUP_CODE=${CODE}`)]));
after(() => { for (const p of procs) p.kill("SIGINT"); rmSync(dir, { recursive: true, force: true }); });
const run = (U, args = [], env = {}) => new Promise((r) => execFile(process.execPath, ["sicherung.mjs", ...args], { env: { ...process.env, ALLORINA_URL: U, ALLORINA_DIR: box, ...env } }, (e, out, err) => r({ code: e ? e.code : 0, out, err })));
const post = async (U, p, b) => (await fetch(U + p, { method: "POST", body: JSON.stringify(b) })).json();
async function client(U, token, since = 0) {
  const ws = new WebSocket(U.replace("http", "ws") + "/api/ws", ["allorina", token]), ents = new Map(), msgs = []; let n = 0;
  ws.onopen = () => ws.send(JSON.stringify({ t: "hi", since })); ws.onmessage = (e) => { const m = JSON.parse(e.data); msgs.push(m); if (m.t === "sync") for (const x of m.ents) x.gone ? ents.delete(x.id) : ents.set(x.id, x.data); };
  const until = async (f) => { for (let i = 0; i < 300; i++) { const r = f(); if (r) return r; await wait(10); } throw new Error("Zeitüberschreitung: " + f); };
  const hi = (await until(() => msgs.find((m) => m.hi))).hi;
  return { ws, ents, msgs, hi, op: async (type, id, set) => { const k = ++n; ws.send(JSON.stringify({ t: "op", n: k, type, id, set })); assert.equal((await until(() => msgs.find((m) => m.t === "ack" && m.n === k))).error, null); }, ask: async (m, t) => { ws.send(JSON.stringify(m)); return until(() => msgs.find((x) => x.t === t)); } };
}
test("Sichern und Zurückspielen: Listen, private Listen, Fotos und Personen sind wieder da", async () => {
  const anna = await post(A, "/api/setup", { family: "Test", name: "Anna", color: "tomate" }), a = await client(A, anna.token);
  const ben = await post(A, "/api/join", { invite: (await a.ask({ t: "einladung" }, "invite")).invite, name: "Ben" }), b = await client(A, ben.token), list = [...a.ents].find(([, e]) => e.kind === "einkauf")[0];
  await fetch(A + "/api/img/bild1234", { method: "PUT", headers: { Authorization: "Bearer " + anna.token, "Content-Type": "image/png" }, body: PNG });
  await a.op("item", "milch123", { list, title: "Milch", img: "bild1234" }); await a.op("item", "weg12345", { list, title: "Weg" }); await a.op("item", "weg12345", { deleted: 1 });
  await fetch(A + "/api/img/bild9999", { method: "PUT", headers: { Authorization: "Bearer " + ben.token, "Content-Type": "image/png" }, body: PNG });
  await b.op("list", "geheim12", { name: "Geschenke", members: [ben.me] }); await b.op("item", "socken12", { list: "geheim12", title: "Socken", due: "2099-01-01", img: "bild9999" });
  await b.op("list", "altgehei", { name: "Altgeheimnis", members: [ben.me] }); await b.op("item", "altitem1", { list: "altgehei", title: "Altkram" }); await b.op("list", "altgehei", { deleted: 1 });

  for (const h of [{}, { Authorization: "Bearer falsch" }, { Authorization: "Bearer " + anna.token }]) for (const p of ["", "/bild1234"]) assert.equal((await fetch(A + "/api/backup" + p, { headers: h })).status, 403);

  // Alter Stand und verwaistes Bild fliegen raus, aber erst nach einer gelungenen Sicherung
  mkdirSync(join(box, "bilder"), { recursive: true }); writeFileSync(join(box, "stand-2020-01-01.json.gz"), "alt"); writeFileSync(join(box, "bilder", "verwaist1"), "x");
  writeFileSync(join(box, ".schluessel"), "falsch"); assert.equal((await run(A)).code, 1); assert.ok(existsSync(join(box, "stand-2020-01-01.json.gz")));
  writeFileSync(join(box, ".schluessel"), CODE); assert.equal((await run(B)).code, 1); // leerer Server überschreibt nichts
  const r = await run(A); assert.equal(r.code, 0, r.err); assert.equal((await run(A)).code, 0);
  const files = readdirSync(box).filter((f) => f.startsWith("stand-")); assert.equal(files.length, 1); assert.deepEqual(readdirSync(join(box, "bilder")).sort(), ["bild1234", "bild9999.geheim"]); assert.deepEqual(readFileSync(join(box, "bilder", "bild1234")), PNG);

  const file = join(box, files[0]), plain = gunzipSync(readFileSync(file)).toString();
  assert.match(plain, /Milch/); assert.doesNotMatch(plain, /Geschenke|Socken|Altgeheimnis|Altkram|geheim12/); // Privates ist unlesbar, auch aus gelöschten Listen
  assert.ok(!readFileSync(join(box, "bilder", "bild9999.geheim")).includes(PNG.subarray(0, 8)));
  const c = await run(C, ["zurueck", file], { SETUP_CODE: CODE }); assert.equal(c.code, 1); assert.match(c.err, /Notfallschlüssel/); // ohne den Schlüssel geht nichts zurück
  assert.equal((await fetch(C + "/api/backup", { headers: { Authorization: "Bearer " + CODE } })).status, 503);
  assert.equal((await run(B, ["zurueck", file], { SETUP_CODE: "falsch".repeat(6) })).code, 1);
  const z = await run(B, ["zurueck", file], { SETUP_CODE: CODE }); assert.equal(z.code, 0, z.err);
  assert.equal((await run(B, ["zurueck", file], { SETUP_CODE: CODE })).code, 1); // überschreibt nie eine bestehende Familie
  const links = Object.fromEntries([...z.out.matchAll(/^(\w+): \S+#geraet=(\S+)$/gm)].map((m) => [m[1], m[2]])), back = {};
  for (const [name, old] of [["Anna", anna], ["Ben", ben]]) { back[name] = await post(B, "/api/pair", { code: links[name] }); assert.equal(back[name].me, old.me); }
  const a2 = await client(B, back.Anna.token), b2 = await client(B, back.Ben.token);
  assert.equal(a2.hi.family, "Test"); assert.equal(a2.ents.get("milch123").title, "Milch"); assert.equal(a2.ents.get(anna.me).admin, 1);
  assert.ok(!a2.ents.has("weg12345")); assert.ok(!a2.ents.has("socken12")); assert.equal(b2.ents.get("socken12").title, "Socken"); // Privates bleibt privat
  for (const id of ["bild1234", "bild9999"]) assert.deepEqual(Buffer.from(await (await fetch(B + "/api/img/" + id, { headers: { Authorization: "Bearer " + back.Ben.token } })).arrayBuffer()), PNG);
});
test("Nächtliche Sicherung bei Cloudflare: gleicher Inhalt wie auf dem Mac, Ausfall wird gemeldet", async () => {
  assert.ok((await fetch(A + "/cdn-cgi/handler/scheduled")).ok);
  const day = new Date().toISOString().slice(0, 10), h = await run(A, ["holen", day], { ALLORINA_R2: "--local --persist-to " + join(dir, "a") }); assert.equal(h.code, 0, h.err);
  const cloud = join(box, "cloud-" + day), get = (d) => JSON.parse(gunzipSync(readFileSync(join(d, `stand-${day}.json.gz`))));
  assert.deepEqual([get(cloud).ents, get(cloud).imgs], [get(box).ents, get(box).imgs]); assert.ok(get(cloud).sealed); assert.doesNotMatch(JSON.stringify(get(cloud)), /Geschenke|Socken/);
  assert.deepEqual(readFileSync(join(cloud, "bilder", "bild1234")), PNG); assert.ok(!readFileSync(join(cloud, "bilder", "bild9999.geheim")).includes(PNG.subarray(0, 8)));
  assert.equal((await run(A, ["holen", "../x"])).code, 1);
  // Und zurück: der private Teil lässt sich mit dem Notfallschlüssel öffnen
  await start(D, "d", `OPEN_SETUP=0\nSETUP_CODE=${CODE}\nBACKUP_CODE=${CODE}\nBACKUP_SEAL=${SEAL}`);
  const z = await run(D, ["zurueck", join(cloud, `stand-${day}.json.gz`)], { SETUP_CODE: CODE }); assert.equal(z.code, 0, z.err); assert.match(z.out, /2 Bilder zurückgespielt/);
  // Alter Zeitstempel: der Mac sichert trotzdem und schlägt Alarm
  const alt = createServer(async (q, s) => { const r = await fetch(A + q.url, { headers: { Authorization: q.headers.authorization } }); s.writeHead(r.status); s.end(r.headers.get("content-type")?.includes("json") ? JSON.stringify({ ...(await r.json()), cloud: Date.now() - 3 * 864e5 }) : Buffer.from(await r.arrayBuffer())); }).listen(8786, "127.0.0.1");
  const w = await run("http://127.0.0.1:8786"); alt.close(); assert.equal(w.code, 1); assert.match(w.err, /bei Cloudflare ist seit .* ausgefallen/);
  assert.equal((await run(A)).code, 0);
});
test("Weitere Familien: vollständig verschlüsselt gesichert, nach dem Zurückspielen läuft jedes Gerät weiter", async () => {
  // Server A noch einmal starten, jetzt offen für andere Familien
  const old = procs[0]; old.kill("SIGINT"); await new Promise((r) => old.on("exit", r));
  await start(A, "a", `OPEN_SETUP=0\nBACKUP_CODE=${CODE}\nBACKUP_SEAL=${SEAL}`, 1);
  const cem = await post(A, "/api/setup", { family: "Demir", name: "Cemile" }), dora = await post(A, "/api/setup", { family: "Wegmann", name: "Dora" }), F = cem.token.slice(0, 16), G = dora.token.slice(0, 16);
  assert.ok((await post(A, "/api/setup", { family: "", name: "Leer" })).error);
  const c = await client(A, cem.token), eli = await post(A, "/api/join", { invite: (await c.ask({ t: "einladung" }, "invite")).invite, name: "Elif" }), list = [...c.ents].find(([, e]) => e.kind === "einkauf")[0];
  await fetch(A + "/api/img/bildcem1", { method: "PUT", headers: { Authorization: "Bearer " + cem.token, "Content-Type": "image/png" }, body: PNG });
  await c.op("item", "honig123", { list, title: "Honig", img: "bildcem1" }); await c.op("list", "tagebuch", { name: "Tagebuch", members: [cem.me] }); await c.op("item", "kummer12", { list: "tagebuch", title: "Kummer" });
  await c.ask({ t: "siri", key: F + "." + "s".repeat(32) }, "siri");

  const auth = (t) => ({ headers: { Authorization: "Bearer " + t } });
  assert.deepEqual((await (await fetch(A + "/api/backup/familien", auth(CODE))).json()).familien, [F, G].sort()); // der misslungene Versuch steht nicht drin
  for (const t of ["falsch", F + ".falsch", cem.token]) for (const p of ["", "/familien", "/bildcem1"]) assert.equal((await fetch(A + "/api/backup" + p, auth(t))).status, 403);
  const r = await run(A); assert.equal(r.code, 0, r.err); assert.match(r.out, /2 weitere Familien/);
  const dir_ = join(box, "familien", F), file = join(dir_, readdirSync(dir_).find((f) => f.startsWith("stand-"))), plain = gunzipSync(readFileSync(file)).toString();
  assert.doesNotMatch(plain, /Demir|Cemile|Elif|Honig|Tagebuch|Kummer|Einkauf|[0-9a-f]{64}/); assert.deepEqual(readdirSync(join(dir_, "bilder")), ["bildcem1.geheim"]); // nichts lesbar
  assert.ok(!readFileSync(join(dir_, "bilder", "bildcem1.geheim")).includes(PNG.subarray(0, 8)));

  // Gelöschte Familie: fehlt ab sofort, ihre Stände laufen nach 30 Tagen ab
  const d = await client(A, dora.token); d.ws.send(JSON.stringify({ t: "familie-weg" })); await wait(500);
  assert.deepEqual((await (await fetch(A + "/api/backup/familien", auth(CODE))).json()).familien, [F]);
  const gone = join(box, "familien", G), stand = readdirSync(gone).find((f) => f.startsWith("stand-")); assert.equal((await run(A)).code, 0); assert.ok(existsSync(join(gone, stand)));
  writeFileSync(join(gone, "stand-2020-01-01.json.gz"), readFileSync(join(gone, stand))); rmSync(join(gone, stand)); assert.equal((await run(A)).code, 0); assert.ok(!existsSync(gone));

  // Zurück auf einen anderen Server, auf dem diese Familie fehlt
  assert.equal((await run(B, ["zurueck", "familien"], { SETUP_CODE: "falsch".repeat(6) })).code, 1);
  assert.equal((await fetch(B + "/api/backup", auth(F + "." + CODE))).status, 409); // ein falscher Code legt nichts an
  const z = await run(B, ["zurueck", "familien"], { SETUP_CODE: CODE }); assert.equal(z.code, 0, z.err); assert.doesNotMatch(z.out, /Cemile|geraet=/);
  assert.equal((await run(B, ["zurueck", "familien"], { SETUP_CODE: CODE })).code, 1); // überschreibt nie
  const c2 = await client(B, cem.token, 5), e2 = await client(B, eli.token);
  assert.equal(c2.hi.family, "Demir"); assert.equal(c2.msgs.find((m) => m.hi).reset, true); assert.equal(c2.ents.get("honig123").title, "Honig"); assert.equal(c2.ents.get("kummer12").title, "Kummer"); assert.equal(c2.ents.get(cem.me).admin, 1);
  assert.ok(!JSON.stringify(e2.msgs).match(/Tagebuch|Kummer/));
  assert.deepEqual(Buffer.from(await (await fetch(B + "/api/img/bildcem1", auth(eli.token))).arrayBuffer()), PNG);
  const s = await fetch(B + "/api/siri", { method: "POST", body: JSON.stringify({ text: "Butter" }), ...auth(F + "." + "s".repeat(32)) }); assert.match(await s.text(), /Butter steht auf/);
  assert.deepEqual((await (await fetch(B + "/api/backup/familien", auth(CODE))).json()).familien, [F]); // wird dort wieder mitgesichert
  const c3 = await client(B, cem.token, c2.msgs.find((m) => m.hi).v); assert.equal(c3.msgs.find((m) => m.hi).reset, false); // danach normaler Abgleich
});
