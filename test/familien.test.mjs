// Viele Familien auf einem Server: Trennung, Löschen, Bremse, Mitteilungen über Apple.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const U = "http://127.0.0.1:8793", dir = mkdtempSync(join(tmpdir(), "allorina-")), wait = (ms) => new Promise((r) => setTimeout(r, ms)), apple = [];
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const PNG = Buffer.concat([Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(200)]);
let proc, service, answer = 200;
before(async () => {
  service = createServer(async (q, r) => { const c = []; for await (const x of q) c.push(x); apple.push({ url: q.url, h: q.headers, b: JSON.parse(Buffer.concat(c)) }); r.writeHead(answer).end(answer === 200 ? "" : '{"reason":"Unregistered"}'); }).listen(8792);
  writeFileSync(dir + "/env", `OPEN_SETUP=0\nEU=0\nFAMILIES=1\nAPNS_KEY_ID=KEY1234567\nAPNS_TEAM_ID=TEAM123456\nAPNS_TEST=http://127.0.0.1:8792\nAPNS_KEY="${privateKey.export({ type: "pkcs8", format: "pem" }).replace(/\n/g, "\\n")}"\n`);
  proc = spawn("node_modules/.bin/wrangler", ["dev", "--port", "8793", "--inspector-port", "0", "--persist-to", dir + "/db", "--env-file", dir + "/env"], { stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  for (let i = 0; i < 160; i++) { try { if ((await fetch(U + "/api/status")).ok) return; } catch {} await wait(250); }
  throw new Error("Server startet nicht");
});
after(() => { proc.kill("SIGINT"); service.close(); rmSync(dir, { recursive: true, force: true }); });
const until = async (f, ms = 4000) => { const end = Date.now() + ms; for (;;) { const r = f(); if (r) return r; if (Date.now() > end) throw new Error("Zeitüberschreitung: " + f); await wait(15); } };
const post = async (p, b, headers) => { const r = await fetch(U + p, { method: "POST", body: JSON.stringify(b), headers }), t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {} return { status: r.status, text: t, ...j }; };
async function client(token, hi = true) {
  const ws = new WebSocket(U.replace("http", "ws") + "/api/ws", ["allorina", token]), c = { ents: new Map(), msgs: [], n: 0 };
  c.closed = new Promise((r) => { ws.onclose = (e) => r(e.code); });
  ws.onopen = () => ws.send(JSON.stringify({ t: "hi", since: 0 }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "sync") for (const x of m.ents) x.gone ? c.ents.delete(x.id) : c.ents.set(x.id, x.data); };
  c.send = (m) => ws.send(JSON.stringify(m));
  c.op = async (type, id, set) => { const n = ++c.n; c.send({ t: "op", n, type, id, set }); return until(() => c.msgs.find((m) => m.t === "ack" && m.n === n)); };
  c.ask = async (m, t) => { const n = c.msgs.length; c.send(m); return until(() => c.msgs.slice(n).find((x) => x.t === t)); };
  if (hi) c.hi = (await until(() => c.msgs.find((m) => m.hi))).hi;
  return c;
}
let X, Y, Z, x, y, z, inv;
test("Familien entstehen getrennt und sehen nichts voneinander", async () => {
  assert.deepEqual(await (await fetch(U + "/api/status")).json(), { setup: true, neu: 1 });
  [X, Y] = await Promise.all([post("/api/setup", { family: "Xaver", name: "Xenia" }), post("/api/setup", { family: "Yilmaz", name: "Yara" })]);
  assert.match(X.token, /^[0-9a-v]{16}\.[\w-]{32}$/); assert.notEqual(X.token.slice(0, 16), Y.token.slice(0, 16));
  x = await client(X.token); y = await client(Y.token);
  assert.equal(x.hi.family, "Xaver"); assert.equal(y.hi.family, "Yilmaz");
  const list = [...x.ents].find(([, e]) => e.kind === "einkauf")[0];
  await x.op("item", "nurbeix1", { list, title: "Geheimkram" }); await wait(200);
  assert.ok(!JSON.stringify(y.msgs).includes("Geheimkram")); assert.ok(!JSON.stringify(y.msgs).includes("Xenia"));
  assert.ok((await y.op("item", "nurbeix1", { list, title: "Klau" })).error); // Liste der anderen gibt es hier nicht
  assert.equal((await fetch(U + "/api/img/bildx1234", { method: "PUT", headers: { Authorization: "Bearer " + X.token, "Content-Type": "image/png" }, body: PNG })).status, 200);
  assert.equal((await fetch(U + "/api/img/bildx1234", { headers: { Authorization: "Bearer " + Y.token } })).status, 404);
  await x.op("item", "nurbeix1", { img: "bildx1234" });
});
test("Vertauschte und erfundene Kennungen öffnen nichts und legen nichts an", async () => {
  const born = () => readdirSync(dir + "/db", { recursive: true }).filter((f) => f.endsWith(".sqlite")).filter((f) => { const d = new DatabaseSync(join(dir, "db", f), { readOnly: true }), n = d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'ent'").get(); d.close(); return n; }).length, mix = Y.token.slice(0, 16) + X.token.slice(16), fake = "0".repeat(16) + X.token.slice(16);
  for (const t of [mix, fake, X.token.slice(17)]) {
    assert.equal(await (await client(t, false)).closed, 4001);
    assert.ok([401, 403].includes((await fetch(U + "/api/img/bildx1234", { headers: { Authorization: "Bearer " + t, "X-Fam": X.token.slice(0, 16) } })).status));
    assert.equal((await post("/api/siri", { text: "Milch" }, { Authorization: "Bearer " + t })).status, 401);
  }
  assert.equal((await post("/api/pair", { code: fake })).status, 403); assert.equal(born(), 3); // X, Y und die leere erste Familie
});
test("Einladen, Gerät koppeln und Siri bleiben in der eigenen Familie", async () => {
  inv = (await x.ask({ t: "einladung" }, "invite")).invite; assert.ok(inv.startsWith(X.token.slice(0, 17)));
  assert.equal((await (await fetch(U + "/api/invite", { headers: { "X-Invite": inv } })).json()).family, "Xaver");
  Z = await post("/api/join", { invite: inv, name: "Zoe" }); z = await client(Z.token); assert.equal(z.hi.family, "Xaver");
  const { code } = await z.ask({ t: "koppeln" }, "pair"); assert.equal((await post("/api/pair", { code })).me, Z.me);
  const key = X.token.slice(0, 17) + "s".repeat(32);
  await x.ask({ t: "siri", key }, "siri");
  assert.match((await post("/api/siri", { text: "Butter" }, { Authorization: "Bearer " + key })).text, /Butter steht auf/);
});
test("Mitteilungen an die iPhone-App tragen Apples Nachweis, tote Geräte fliegen raus", async () => {
  const token = "ab".repeat(32), list = [...x.ents].find(([, e]) => e.kind === "einkauf")[0]; assert.equal(z.hi.push.apns, true);
  assert.equal((await z.ask({ t: "push", apns: { token: "../boese" } }, "push")).on, false);
  assert.equal((await z.ask({ t: "push", apns: { token, dev: true } }, "push")).on, true);
  x.send({ t: "laden", list }); const m = await until(() => apple[0], 6000);
  assert.equal(m.url, "/3/device/" + token); assert.equal(m.h["apns-topic"], "com.example.allorina"); assert.equal(m.h["apns-push-type"], "alert");
  assert.match(m.b.aps.alert.title, /Xenia ist im Laden/); assert.equal(typeof m.b.aps.badge, "number"); assert.equal(m.b.url, "/#/l/" + list);
  const [h, c, s] = m.h.authorization.replace("bearer ", "").split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "ES256", kid: "KEY1234567" }); assert.equal(JSON.parse(Buffer.from(c, "base64url")).iss, "TEAM123456");
  assert.ok(verify("sha256", Buffer.from(h + "." + c), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
  answer = 410; z.send({ t: "probe" }); await until(() => apple[1], 9000); await wait(300);
  assert.equal(apple[1].h.authorization, m.h.authorization); // derselbe Nachweis, Apple mag keinen ständigen Wechsel
  assert.equal((await client(Z.token)).hi.push.on, 0);
});
test("Konto löschen: Name, Geräte und private Listen sind weg, Gemeinsames bleibt, Admin geht über", async () => {
  const list = [...x.ents].find(([, e]) => e.kind === "einkauf")[0];
  await x.op("list", "privatx1", { name: "Tagebuch", members: [X.me] }); await x.op("item", "privati1", { list: "privatx1", title: "Kummer" });
  await x.op("list", "zuzweit1", { name: "Zu zweit", members: [X.me, Z.me] });
  await x.op("item", "gemeins1", { list, title: "Salz", who: X.me });
  assert.equal(z.ents.get(Z.me).admin, 0);
  x.send({ t: "konto-weg" }); assert.equal(await x.closed, 4001);
  await until(() => z.ents.get(X.me)?.deleted);
  assert.ok(!JSON.stringify([...z.ents]).includes("Xenia")); assert.equal(z.ents.get("gemeins1").who, null); assert.equal(z.ents.get(Z.me).admin, 1);
  assert.deepEqual(z.ents.get("zuzweit1").members, [Z.me]);
  assert.equal(await (await client(X.token, false)).closed, 4001);
  assert.equal((await fetch(U + "/api/invite", { headers: { "X-Invite": inv } })).status, 403);
  assert.ok(!JSON.stringify((await client(Z.token)).msgs).match(/Tagebuch|Kummer|Xenia/));
});
test("Familie löschen: nur Admin, danach ist nichts mehr da", async () => {
  const i2 = (await z.ask({ t: "einladung" }, "invite")).invite, W = await post("/api/join", { invite: i2, name: "Willi" }), w = await client(W.token);
  w.send({ t: "familie-weg" }); await wait(300); assert.equal((await client(Z.token)).hi.family, "Xaver");
  z.send({ t: "familie-weg" }); assert.equal(await z.closed, 4001); assert.equal(await w.closed, 4001);
  for (const t of [Z.token, W.token]) assert.equal(await (await client(t, false)).closed, 4001);
  assert.equal((await fetch(U + "/api/img/bildx1234", { headers: { Authorization: "Bearer " + Z.token } })).status, 403);
  assert.equal((await client(Y.token)).hi.family, "Yilmaz"); // andere Familie unberührt
});
test("Letztes Mitglied löscht sich: Familie verschwindet", async () => {
  y.send({ t: "konto-weg" }); assert.equal(await y.closed, 4001); assert.equal(await (await client(Y.token, false)).closed, 4001);
});
test("Neue Familien sind gebremst", async () => {
  const s = []; for (let i = 0; i < 5; i++) s.push((await post("/api/setup", { family: "F" + i, name: "N" })).status);
  assert.deepEqual(s, [200, 200, 200, 429, 429]);
});
