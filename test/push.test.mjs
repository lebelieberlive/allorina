// Erinnerungen: spielt selbst Push-Dienst und Handy und entschlüsselt, was der Server schickt.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createDecipheriv, createECDH, hkdfSync, createPublicKey, randomBytes, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanSub, dueAt } from "../src/push.js";

const URL_ = "http://127.0.0.1:8796", FAKE = "http://127.0.0.1:8795", dir = mkdtempSync(join(tmpdir(), "allorina-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let proc, service, pushKey; const got = [], answer = {}, phones = {};
const phone = (name) => { const dh = createECDH("prime256v1"); dh.generateKeys(); const auth = randomBytes(16); phones[name] = { dh, auth }; return { endpoint: `${FAKE}/${name}`, p256dh: dh.getPublicKey("base64url"), auth: auth.toString("base64url") }; };
function open({ dh, auth }, b) {
  const salt = b.subarray(0, 16), n = b[20], theirs = b.subarray(21, 21 + n), data = b.subarray(21 + n);
  const ikm = hkdfSync("sha256", dh.computeSecret(theirs), auth, Buffer.concat([Buffer.from("WebPush: info\0"), dh.getPublicKey(), theirs]), 32);
  const d = createDecipheriv("aes-128-gcm", Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16)), Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12)));
  d.setAuthTag(data.subarray(-16)); const t = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  assert.equal(t.at(-1), 2); return JSON.parse(t.subarray(0, -1));
}
before(async () => {
  service = createServer(async (q, r) => { const c = []; for await (const x of q) c.push(x); const name = q.url.slice(1); got.push({ name, h: q.headers, at: Date.now(), msg: open(phones[name], Buffer.concat(c)) }); r.writeHead(answer[name] || 201).end(); }).listen(8795);
  proc = spawn("node_modules/.bin/wrangler", ["dev", "--port", "8796", "--inspector-port", "0", "--persist-to", dir, "--var", `PUSH_TEST:${FAKE}`], { stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(URL_ + "/api/status")).ok) return; } catch {} await wait(250); }
  throw new Error("Server startet nicht");
});
after(() => { proc.kill("SIGINT"); service.close(); rmSync(dir, { recursive: true, force: true }); });
const until = async (f, ms = 5000) => { const end = Date.now() + ms; for (;;) { const r = f(); if (r) return r; if (Date.now() > end) throw new Error("Zeitüberschreitung: " + f); await wait(20); } };
const post = async (p, b) => (await fetch(URL_ + p, { method: "POST", body: JSON.stringify(b) })).json();
async function client(token) {
  const ws = new WebSocket(URL_.replace("http", "ws") + "/api/ws", ["allorina", token]), c = { msgs: [], n: 0, ws };
  ws.onopen = () => ws.send(JSON.stringify({ t: "hi", since: 0 })); ws.onmessage = (e) => c.msgs.push(JSON.parse(e.data));
  c.op = async (id, set, type = "item") => { const n = ++c.n; ws.send(JSON.stringify({ t: "op", n, type, id, set })); const a = await until(() => c.msgs.find((m) => m.t === "ack" && m.n === n)); assert.equal(a.error, null); };
  c.push = async (sub, neu) => { const k = c.msgs.length; ws.send(JSON.stringify({ t: "push", sub, neu })); return (await until(() => c.msgs.slice(k).find((m) => m.t === "push"))).on; };
  c.first = await until(() => c.msgs.find((m) => m.hi)); return c;
}
const of = (name) => got.filter((g) => g.name === name).map((g) => g.msg);

test("Uhrzeiten stimmen in Sommer, Winter und bei der Zeitumstellung", () => {
  const z = (d, t) => new Date(dueAt(d, t)).toISOString().slice(0, 16);
  assert.equal(z("2026-01-15"), "2026-01-15T07:00"); assert.equal(z("2026-07-15"), "2026-07-15T06:00");
  assert.equal(z("2026-07-15", "00:15"), "2026-07-14T22:15");
  assert.equal(z("2027-03-28"), "2027-03-28T06:00"); assert.equal(z("2027-03-28", "01:30"), "2027-03-28T00:30");
  assert.equal(z("2026-10-25"), "2026-10-25T07:00"); assert.equal(z("2026-10-25", "00:30"), "2026-10-24T22:30");
});
test("Nur echte Push-Dienste kommen als Ziel infrage", () => {
  const k = phone("x"), s = (endpoint) => !!cleanSub({ ...k, endpoint });
  for (const ok of ["https://web.push.apple.com/abc", "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?t=x"]) assert.ok(s(ok), ok);
  for (const no of ["http://web.push.apple.com/a", "https://web.push.apple.com.boese.de/", "https://boese.de/web.push.apple.com", "https://web.push.apple.com:8443/", "https://u@web.push.apple.com/", "https://127.0.0.1/", FAKE + "/x", "", null]) assert.ok(!s(no), no);
  assert.equal(cleanSub({ ...k, endpoint: "https://web.push.apple.com/a", auth: "kurz" }), null); assert.equal(cleanSub(null), null);
});
test("Zuteilen und Fälligkeit melden sich genau bei den Richtigen", { timeout: 110_000 }, async () => {
  const A = await post("/api/setup", { family: "Test", name: "Anna", color: "tomate" }), a = await client(A.token);
  a.ws.send(JSON.stringify({ t: "einladung" })); const { invite } = await until(() => a.msgs.find((m) => m.t === "invite"));
  const B = await post("/api/join", { invite, name: "Ben", color: "himmel" }), b = await client(B.token), C = await post("/api/join", { invite, name: "Cleo", color: "minze" }), c = await client(C.token);
  pushKey = a.first.hi.push.key; assert.equal(a.first.hi.push.on, 0);
  const list = a.first.ents.find((e) => e.data.kind === "aufgaben").id;
  assert.equal(await b.push({ ...phone("boese"), endpoint: "https://boese.example/x" }), false);
  assert.ok(await a.push(phone("anna"))); assert.ok(await b.push(phone("ben"), 1)); assert.ok(await c.push(phone("cleo")));
  await until(() => of("ben").some((m) => m.title === "Erinnerungen sind an")); assert.equal(of("anna").length, 0);
  // Absender-Nachweis
  const { h } = got[0], [, jwt, k] = h.authorization.match(/^vapid t=(\S+), k=(\S+)$/), [p1, p2, sig] = jwt.split("."), raw = Buffer.from(k, "base64url"), claims = JSON.parse(Buffer.from(p2, "base64url"));
  const pub = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
  assert.equal(k, pushKey); assert.ok(verify("sha256", Buffer.from(p1 + "." + p2), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
  assert.equal(claims.aud, FAKE); assert.ok(claims.exp * 1000 - Date.now() < 24 * 36e5); assert.equal(h["content-encoding"], "aes128gcm");

  if (Date.now() % 6e4 > 48_000) await wait(6e4 - (Date.now() % 6e4) + 200); // genug Luft bis zur vollen Minute
  const next = new Date(Math.ceil(Date.now() / 6e4) * 6e4), f = (o) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", ...o }).format(next), due = f({ dateStyle: "short" }), time = f({ timeStyle: "short" });
  await a.op("geheim", { name: "Privat", members: [A.me, C.me] }, "list");
  await Promise.all([
    a.op("alle1", { list, title: "Müll raus", due, time }), a.op("ben01", { list, title: "Rasen mähen", due, time, who: B.me }), a.op("ben02", { list, title: "Auto waschen", who: B.me }),
    a.op("priv1", { list: "geheim", title: "Geschenk für Ben", due, time }), a.op("fertig", { list, title: "Schon fertig", due, time }), a.op("weg01", { list, title: "Gelöscht", due, time }),
    a.op("vertan", { list, title: "Vertippt", who: C.me }), b.op("selbst", { list, title: "Mach ich", who: B.me }), a.op("alt01", { list, title: "Alt", due: "2020-01-01" }), a.op("spaet", { list, title: "Später", due: "2030-01-01" }),
  ]);
  await a.op("vertan", { who: null }); await b.op("fertig", { done: Date.now() }); await a.op("weg01", { deleted: Date.now() });
  await until(() => of("ben").some((m) => m.title === "Anna hat dir 2 Aufgaben zugeteilt" && m.url === "/#/s/mir"), 13_000);
  await until(() => of("ben").some((m) => /^2 Aufgaben sind fällig$/.test(m.title)), 65_000); await wait(1500);
  const late = got.find((g) => /fällig/.test(g.msg.title)).at - next; console.log("Verspätung:", late, "ms"); assert.ok(late > -600 && late < 5000);
  assert.equal(of("ben").length, 3); assert.equal(of("anna").length, 1); assert.equal(of("cleo").length, 1);
  assert.deepEqual(of("ben")[2].body.split(", ").sort(), ["Müll raus", "Rasen mähen"]);
  assert.deepEqual(of("cleo")[0].body.split(", ").sort(), ["Geschenk für Ben", "Müll raus"]);
  assert.ok(!JSON.stringify(got.map((g) => g.msg)).match(/Schon fertig|Gelöscht|Vertippt|Mach ich|Alt"|Später/));
  // Gerät hat Mitteilungen abgeschaltet: Anmeldung verschwindet. Ausschalten in der App ebenso.
  answer.anna = 410; await a.push(phone("anna")); await a.push(null); await a.push(phone("anna"), 1);
  await until(() => of("anna").length === 2); await wait(300); assert.equal((await client(A.token)).first.hi.push.on, 0);
  const devs = async (c) => { const k = c.msgs.length; c.ws.send(JSON.stringify({ t: "geraete" })); return (await until(() => c.msgs.slice(k).find((m) => m.t === "devices"))).devices[0].push; };
  assert.equal(await devs(a), "Fehler: Push-Dienst antwortet 410"); assert.equal(await devs(b), "an");
  b.ws.send(JSON.stringify({ t: "probe" })); await until(() => of("ben").some((m) => m.title === "Probe von Allorina"), 7000);
  assert.equal(await b.push(null), false); assert.equal(await devs(b), "aus"); assert.equal((await client(B.token)).first.hi.push.on, 0);
});
