// Startet einen eigenen Server mit leerer Wegwerf-Datenbank und spielt drei Familienmitglieder durch.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PNG = Buffer.concat([Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(200)]), CODE = "geheimer-einrichtungscode-123456";
const PORT = 8799, URL_ = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "allorina-"));
const procs = [];
const start = async (PORT, dir, extra = []) => {
  const URL_ = `http://127.0.0.1:${PORT}`;
  procs.push(spawn("node_modules/.bin/wrangler", ["dev", "--port", PORT, "--inspector-port", "0", "--persist-to", dir, ...extra], { stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }));
  for (let i = 0; i < 120; i++) { try { if ((await fetch(URL_ + "/api/status")).ok) return; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  throw new Error("Server startet nicht");
};
// Zweiter Server so streng wie im Internet: Einrichten nur mit Code.
before(() => Promise.all([start(PORT, dir), start(8798, dir + "/zu", ["--env-file", "test/streng.env"])]));
after(() => { for (const p of procs) p.kill("SIGINT"); rmSync(dir, { recursive: true, force: true }); });

const post = async (p, b) => { const r = await fetch(URL_ + p, { method: "POST", body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
function client(token, since = 0) {
  const ws = new WebSocket(URL_.replace("http", "ws") + "/api/ws", ["allorina", token]), c = { ents: new Map(), msgs: [], ws, n: 0 };
  ws.onopen = () => ws.send(JSON.stringify({ t: "hi", since }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "sync") { c.v = m.v; for (const x of m.ents) x.gone ? c.ents.delete(x.id) : c.ents.set(x.id, x.data); } };
  c.until = async (f, ms = 3000) => { const end = Date.now() + ms; for (;;) { const r = f(); if (r) return r; if (Date.now() > end) throw new Error("Zeitüberschreitung: " + f); await new Promise((r) => setTimeout(r, 10)); } };
  c.op = async (type, id, set) => { const n = ++c.n; ws.send(JSON.stringify({ t: "op", n, type, id, set })); return c.until(() => c.msgs.find((m) => m.t === "ack" && m.n === n)); };
  c.ask = async (m, t) => { const n = c.msgs.length; ws.send(JSON.stringify(m)); return c.until(() => c.msgs.slice(n).find((x) => x.t === t)); };
  c.hi = () => c.until(() => c.msgs.find((m) => m.hi)?.hi);
  return c;
}
let A, B, a, b, invite;
test("Einrichten geht genau einmal, beitreten nur mit Einladung", async () => {
  const two = await Promise.all([post("/api/setup", { family: "Test", name: "Anna", color: "tomate" }), post("/api/setup", { family: "Test", name: "Eve" })]);
  A = two.find((r) => r.status === 200);
  assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
  a = client(A.token); await a.hi(); invite = (await a.ask({ t: "einladung" }, "invite")).invite;
  assert.equal((await post("/api/join", { invite: "falsch", name: "Eve" })).status, 403);
  assert.equal((await post("/api/join", { name: "Eve" })).status, 403);
  B = await post("/api/join", { invite, name: "Ben", color: "himmel" });
  b = client(B.token); await b.hi();
  assert.deepEqual([...b.ents.values()].filter((e) => e.kind).map((e) => e.name).sort(), ["Drogerie", "Einkauf", "Zuhause"]);
  await a.until(() => [...a.ents.values()].some((e) => e.name === "Ben"));
});
test("Änderungen kommen live an und überschreiben sich nicht feldweise", async () => {
  const list = [...a.ents].find(([, e]) => e.kind === "einkauf")[0];
  const t = Date.now(); await a.op("item", "milch1", { list, title: "Milch", boese: "x" });
  await b.until(() => b.ents.get("milch1")); console.log("Laufzeit A→B:", Date.now() - t, "ms");
  assert.equal(b.ents.get("milch1").boese, undefined);
  await Promise.all([a.op("item", "milch1", { qty: "3 l" }), b.op("item", "milch1", { done: 5 })]);
  await a.until(() => a.ents.get("milch1").done && a.ents.get("milch1").qty);
});
test("Private Listen bleiben privat, Freigabe liefert alte Einträge nach", async () => {
  await a.op("list", "geheim", { name: "Geschenke", members: [A.me] });
  await a.op("item", "x9999", { list: "geheim", title: "Ring" });
  await a.op("learn", "geheim:ring", { list: "geheim", name: "Ring" });
  const c = client(B.token); await c.hi();
  assert.ok(!JSON.stringify([...b.msgs, ...c.msgs]).toLowerCase().includes("ring"));
  assert.ok(!JSON.stringify([...b.msgs, ...c.msgs]).includes("Geschenke"));
  for (const [ty, id, set] of [["item", "x9999", { title: "?" }], ["item", "neu11", { list: "geheim", title: "?" }], ["list", "geheim", { members: null }], ["member", A.me, { name: "?" }]])
    assert.ok((await b.op(ty, id, set)).error, ty + id);
  assert.ok((await b.op("constructor", "abcd", { x: 1 })).error);
  for (const [ty, id, set] of [["list", "namenlos", { kind: "frei" }], ["item", "namenlos", { list: [...b.ents].find(([, e]) => e.kind)[0] }], ["member", B.me, { name: " " }]]) assert.ok((await b.op(ty, id, set)).error, "ohne Namen: " + ty);
  await a.op("list", "geheim", { members: null });
  await b.until(() => b.ents.get("x9999"));
  await a.op("list", "geheim", { members: [A.me] });
  await b.until(() => !b.ents.get("geheim"));
  c.ws.close();
});
test("Nach Offline-Phase kommt nur das Verpasste", async () => {
  const v = b.v; b.ws.close();
  await a.op("item", "milch1", { title: "Hafermilch" });
  b = client(B.token, v); await b.hi();
  assert.equal(b.msgs.find((m) => m.hi).ents.length, 1);
  assert.equal(b.ents.get("milch1").title, "Hafermilch");
});
test("Bilder nur für Mitglieder", async () => {
  const body = new Uint8Array(200_000).fill(7).map((x, i) => [255, 216, 255][i] ?? x), h = { Authorization: "Bearer " + A.token, "Content-Type": "image/jpeg" };
  assert.equal((await fetch(URL_ + "/api/img/bild12345", { method: "PUT", body, headers: h })).status, 200);
  assert.equal((await fetch(URL_ + "/api/img/bild12345", { method: "PUT", body, headers: { "Content-Type": "image/jpeg" } })).status, 401);
  assert.equal((await fetch(URL_ + "/api/img/bild12346", { method: "PUT", body, headers: { ...h, "Content-Type": "text/html" } })).status, 415);
  assert.equal((await fetch(URL_ + "/api/img/bild12346", { method: "PUT", body: new Uint8Array(2e6), headers: h })).status, 413);
  assert.equal((await fetch(URL_ + "/api/img/bild12346", { method: "PUT", body: "<script>alert(1)</script>", headers: h })).status, 415);
  assert.equal((await fetch(URL_ + "/api/img/bild12345")).status, 401);
  const get = async (t) => (await fetch(URL_ + "/api/img/bild12345", { headers: { Authorization: "Bearer " + t } })).status, list = [...a.ents].find(([, e]) => e.kind === "einkauf")[0];
  assert.equal(await get(B.token), 404, "noch in keiner Liste");
  // Nur in Annas privater Liste: Ben kommt weder direkt noch über einen eigenen Eintrag heran, auch nicht nach entzogener Freigabe.
  await a.op("list", "bilder", { name: "Bilder", members: [A.me] });
  assert.ok(!(await a.op("item", "mitbild", { list: "bilder", title: "Ring", img: "bild12345" })).error);
  const locked = async (why) => {
    assert.equal(await get(A.token), 200, why); assert.equal(await get(B.token), 404, why);
    assert.ok((await b.op("item", "trick1", { list, title: "Trick", img: "bild12345" })).error, why);
    assert.ok((await b.op("learn", list + ":trick", { list, name: "Trick", img: "bild12345" })).error, why);
    assert.equal(await get(B.token), 404, why);
  };
  await locked("privat");
  await a.op("list", "bilder", { members: null }); assert.equal(await get(B.token), 200);
  await a.op("list", "bilder", { members: [A.me] }); await locked("entzogen");
  await a.op("item", "mitbild", { img: null });
  assert.ok((await b.op("item", "trick1", { list, title: "Trick", img: "bild12345" })).error, "Foto ohne Eintrag");
  assert.ok(!(await a.op("item", "mitbild", { list, img: "bild12345" })).error, "die eigene Aufnahme bleibt nutzbar");
  const r = await fetch(URL_ + "/api/img/bild12345", { headers: { Authorization: "Bearer " + B.token } });
  assert.equal((await r.arrayBuffer()).byteLength, 200_000);
});
test("Unangemeldete erfahren und ändern nichts", async () => {
  for (const t of ["falsch", "a".repeat(32), "' OR 1=1 --".replace(/[^\w-]/g, "")]) { const c = client(t); await c.until(() => c.ws.readyState === 3); assert.deepEqual(c.msgs.map((m) => m.t), ["bye"]); }
  assert.equal((await fetch(URL_ + "/api/ws", { headers: { Upgrade: "websocket" } }).catch(() => ({ status: 401 }))).status >= 400, true);
  const evil = await fetch(URL_ + "/api/status", { headers: { Origin: "https://boese.example" } });
  assert.equal(evil.status, 403);
  assert.equal((await fetch(URL_ + "/api/join", { method: "POST", body: "x".repeat(5000) })).status, 413);
  assert.equal((await fetch(URL_ + "/api/join", { method: "POST", body: "null" })).status, 400);
  // Vor der Begrüßung zählt keine Änderung
  const ws = new WebSocket(URL_.replace("http", "ws") + "/api/ws", ["allorina", B.token]), got = [];
  await new Promise((r) => (ws.onopen = r)); ws.onmessage = (e) => got.push(e.data);
  ws.send(JSON.stringify({ t: "op", n: 1, type: "item", id: "frueh1", set: {} })); ws.send("kein json"); ws.send("null"); ws.send(JSON.stringify([1]));
  await new Promise((r) => setTimeout(r, 200)); assert.deepEqual(got, []); ws.close();
});
test("Einladen darf nur der Admin", async () => {
  b.ws.send(JSON.stringify({ t: "einladung" })); b.ws.send(JSON.stringify({ t: "invite-neu" }));
  await b.op("member", B.me, { name: "Ben", admin: 1 });
  b.ws.send(JSON.stringify({ t: "einladung" })); await b.op("member", B.me, { name: "Ben" });
  assert.ok(!b.msgs.some((m) => m.t === "invite")); assert.ok(!b.ents.get(B.me).admin);
  assert.ok(!JSON.stringify(b.msgs).includes(invite));
  assert.equal((await (await fetch(URL_ + "/api/invite", { headers: { "X-Invite": invite } })).json()).family, "Test");
});
let B2;
test("Geräte-Code gilt genau einmal, verlorenes Gerät lässt sich sperren", async () => {
  const { code } = await b.ask({ t: "koppeln" }, "pair");
  const r = await Promise.all([post("/api/pair", { code }), post("/api/pair", { code })]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 403]);
  B2 = r.find((x) => x.token); assert.equal(B2.me, B.me); assert.notEqual(B2.token, B.token);
  assert.equal((await post("/api/pair", { code: B.token })).status, 403);
  const c = client(B2.token); await c.hi();
  const { devices } = await b.ask({ t: "geraete" }, "devices"); assert.equal(devices.length, 2);
  const lost = devices.find((d) => !d.mine);
  a.ws.send(JSON.stringify({ t: "geraet-ab", id: lost.id })); await a.op("member", A.me, { name: "Anna" }); // fremde Geräte sind tabu
  assert.equal((await b.ask({ t: "geraete" }, "devices")).devices.length, 2);
  b.ws.send(JSON.stringify({ t: "geraet-ab", id: lost.id }));
  await c.until(() => c.msgs.some((m) => m.t === "bye"));
  assert.equal((await fetch(URL_ + "/api/img/bild12345", { headers: { Authorization: "Bearer " + B2.token } })).status, 401);
  assert.equal((await fetch(URL_ + "/api/img/bild12345", { headers: { Authorization: "Bearer " + B.token } })).status, 200);
});
test("Abmelden macht den Schlüssel auf dem Server ungültig", async () => {
  const { code } = await b.ask({ t: "koppeln" }, "pair"), n = await post("/api/pair", { code }), c = client(n.token); await c.hi();
  c.ws.send(JSON.stringify({ t: "abmelden" })); await c.until(() => c.ws.readyState === 3);
  const d = client(n.token); await d.until(() => d.msgs.some((m) => m.t === "bye"));
});
test("Entfernte Mitglieder sind draußen, alte Einladung verfällt", async () => {
  b.ws.send(JSON.stringify({ t: "entfernen", id: A.me }));          // Ben darf das nicht
  a.ws.send(JSON.stringify({ t: "entfernen", id: B.me }));
  await b.until(() => b.msgs.some((m) => m.t === "bye"));
  const c = client(B.token); await c.until(() => c.msgs.some((m) => m.t === "bye"));
  assert.equal((await post("/api/join", { invite, name: "Ben" })).status, 403);
  assert.ok(!(await a.op("item", "nochda", { list: [...a.ents].find(([, e]) => e.kind)[0], title: "ok" })).error);
  a.ws.close();
});
test("Im Internet: Einrichten, Zurückspielen und Rettung nur mit Code", async () => {
  const at = async (p, b) => { const r = await fetch("http://127.0.0.1:8798" + p, { method: "POST", body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
  const ents = [{ type: "member", id: "anna-1234", data: { name: "J", color: "himmel", admin: 1 } }, { type: "list", id: "liste1", data: { name: "Einkauf", kind: "einkauf", members: null } }, { type: "item", id: "mitbild", data: { list: "liste1", title: "Milch", img: "bild1234" } }, { type: "tokens", id: "x", data: {} }];
  assert.equal((await at("/api/setup", { family: "X", name: "Eve" })).status, 403);
  assert.equal((await at("/api/setup", { family: "X", name: "Eve", code: "falsch" })).status, 403);
  assert.equal((await at("/api/import", { family: "X", ents })).status, 403);
  assert.equal((await at("/api/pair", { code: CODE })).status, 403); // noch niemand da
  assert.equal((await at("/api/import", { code: CODE, img: { id: "bild1234", mime: "image/png", data: PNG.toString("base64") } })).status, 200);
  const r = await at("/api/import", { code: CODE, family: "F", ents }); assert.equal(r.status, 200);
  assert.equal((await at("/api/import", { code: CODE, family: "Y", ents })).status, 403);
  assert.equal((await at("/api/setup", { family: "Y", name: "Eve", code: CODE })).status, 409);
  const p = await at("/api/pair", { code: r.people[0].code }); assert.equal(p.me, "anna-1234");
  assert.equal((await fetch("http://127.0.0.1:8798/api/img/bild1234", { headers: { Authorization: "Bearer " + p.token } })).status, 200);
  assert.equal((await at("/api/pair", { code: CODE })).me, "anna-1234"); // Rettung nach Handyverlust
});
test("Durchprobieren wird gebremst", async () => {
  const s = []; for (let i = 0; i < 45; i++) s.push((await post("/api/join", { invite: "rate" + i, name: "Eve" })).status);
  assert.ok(s.includes(429)); assert.ok(!s.includes(200));
});
test("Gründen bleibt zu, auch mit erfundener Kennung in der Kopfzeile", async () => {
  for (const headers of [{}, { "X-Invite": "0123456789abcdef.x" }, { Authorization: "Bearer 0123456789abcdef.x" }, { "X-Fam": "0123456789abcdef" }])
    assert.equal((await fetch("http://127.0.0.1:8798/api/setup", { method: "POST", headers, body: '{"family":"Fremd","name":"Eve"}' })).status, 403);
});
test("Ausgelieferte Dateien passen zu den Prüfsummen, mit denen Handys eine neue Fassung prüfen", async () => {
  const files = JSON.parse((await (await fetch(URL_ + "/sw.js")).text()).match(/FILES = (\{.*?\})/s)[1]);
  assert.ok(Object.keys(files).length > 10);
  for (const [f, sum] of Object.entries(files)) assert.equal("sha256-" + createHash("sha256").update(Buffer.from(await (await fetch(URL_ + f)).arrayBuffer())).digest("base64"), sum, f + ": erst „node version.mjs“ ausführen");
});
