// Siri-Schlüssel und „Ich bin im Laden“
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, addDays } from "../public/smart.js";

const URL_ = "http://127.0.0.1:8794", dir = mkdtempSync(join(tmpdir(), "allorina-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let proc, a, b, A, B; const key = () => randomBytes(24).toString("base64url");
const until = async (f, ms = 5000) => { const end = Date.now() + ms; for (;;) { const r = f(); if (r) return r; if (Date.now() > end) throw new Error("Zeitüberschreitung: " + f); await wait(20); } };
const post = async (p, b) => (await fetch(URL_ + p, { method: "POST", body: JSON.stringify(b) })).json();
const siri = async (k, text) => { const r = await fetch(URL_ + "/api/siri", { method: "POST", headers: { Authorization: "Bearer " + k }, body: JSON.stringify({ text }) }); return [r.status, await r.text()]; };
async function client(token) {
  const ws = new WebSocket(URL_.replace("http", "ws") + "/api/ws", ["allorina", token]), c = { msgs: [], n: 0, ents: new Map() };
  ws.onopen = () => ws.send(JSON.stringify({ t: "hi", since: 0 })); ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); for (const x of m.ents || []) c.ents.set(x.id, x); };
  c.send = (m) => ws.send(JSON.stringify(m)); c.next = async (t, m) => { const k = c.msgs.length; c.send(m); return until(() => c.msgs.slice(k).find((x) => x.t === t)); };
  c.op = async (id, set, type = "item") => { const n = ++c.n; c.send({ t: "op", n, type, id, set }); assert.equal((await until(() => c.msgs.find((m) => m.t === "ack" && m.n === n))).error, null); };
  c.items = (title) => [...c.ents.values()].filter((e) => e.type === "item" && e.data?.title === title && !e.data.deleted).map((e) => e.data);
  c.first = await until(() => c.msgs.find((m) => m.hi)); return c;
}
before(async () => {
  proc = spawn("node_modules/.bin/wrangler", ["dev", "--port", "8794", "--inspector-port", "0", "--persist-to", dir], { stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(URL_ + "/api/status")).ok) break; } catch {} await wait(250); }
  A = await post("/api/setup", { family: "Test", name: "Anna", color: "tomate" }); a = await client(A.token);
  const { invite } = await a.next("invite", { t: "einladung" }); B = await post("/api/join", { invite, name: "Ben", color: "himmel" }); b = await client(B.token);
});
after(() => { proc.kill("SIGINT"); rmSync(dir, { recursive: true, force: true }); });

test("Gesprochenes ohne Kommas wird an „und“ getrennt, Getipptes nicht", () => {
  assert.deepEqual(parse("Milch und Knusperdinger", { shopping: true, spoken: true }).map((i) => i.title), ["Milch", "Knusperdinger"]);
  assert.equal(parse("Milch und Knusperdinger", { shopping: true }).length, 1);
  assert.equal(parse("Oma anrufen und Müll raus", { spoken: true }).length, 1);
});
test("Siri fügt hinzu, sortiert ein und verdoppelt nichts", async () => {
  const k = key(); assert.equal(a.first.hi.siri, null);
  assert.equal((await a.next("siri", { t: "siri", key: k })).siri.used, null);
  let [s, t] = await siri(k, "Milch und Brot"); assert.equal(s, 200); assert.match(t, /^Milch und Brot stehen auf „.+“\.$/);
  await until(() => b.items("Milch").length && b.items("Brot").length); assert.equal(b.items("Milch")[0].by, A.me); assert.equal(b.items("Milch")[0].cat, "kuehl");
  await siri(k, "zwei Liter Milch"); await wait(200); assert.equal(b.items("Milch").length, 1);
  const list = b.items("Milch")[0].list, id = [...b.ents.values()].find((e) => e.data?.title === "Milch").id;
  await b.op(id, { done: Date.now() }); await siri(k, "Milch"); await until(() => !b.items("Milch")[0].done); assert.equal(b.items("Milch").length, 1);
  await a.op("dmliste", { name: "dm Liste", kind: "frei" }, "list"); [, t] = await siri(k, "setz Geschenkpapier auf die dm-Liste"); assert.match(t, /Geschenkpapier steht auf „dm Liste“/);
  [, t] = await siri(k, "Zahnarzt morgen 14 Uhr"); assert.match(t, /Zahnarzt steht auf „.+“, Morgen um 14:00 Uhr\./);
  const now = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", dateStyle: "short" }).format(new Date()); await until(() => b.items("Zahnarzt").length); assert.equal(b.items("Zahnarzt")[0].due, addDays(now, 1));
  assert.equal((await siri(k, ""))[1], "Ich habe nichts verstanden."); assert.ok(list);
});
test("Siri-Schlüssel kann nichts anderes und sieht keine fremden Listen", async () => {
  const k = key(), k2 = key(); await b.next("siri", { t: "siri", key: k });
  await a.op("geheim", { name: "Geheim", kind: "frei", members: [A.me] }, "list");
  await siri(k, "Ring auf die Geheim-Liste"); await wait(200); assert.ok(![...a.ents.values()].some((e) => e.data?.list === "geheim"));
  const ws = new WebSocket(URL_.replace("http", "ws") + "/api/ws", ["allorina", k]); assert.equal(await new Promise((r) => { ws.onclose = (e) => r(e.code); }), 4001);
  assert.equal((await siri(B.token, "Milch"))[0], 401); assert.equal((await siri("", "Milch"))[0], 401);
  await b.next("siri", { t: "siri", key: k2 }); assert.equal((await siri(k, "Milch"))[0], 401); assert.equal((await siri(k2, "Milch"))[0], 200);
  assert.equal((await b.next("siri", { t: "siri", key: null })).siri, null); assert.equal((await siri(k2, "Milch"))[0], 401);
});
test("„Ich bin im Laden“ erreicht nur, wer die Liste sieht, und bremst Wiederholungen", async () => {
  const list = b.items("Milch")[0].list, n = b.msgs.length;
  assert.match((await a.next("note", { t: "laden", list })).text, /^Ben weiß Bescheid\.$/);
  assert.match((await until(() => b.msgs.slice(n).find((m) => m.t === "note"))).text, /^Anna ist im Laden\. Fehlt noch was auf „.+“\?$/);
  assert.match((await a.next("note", { t: "laden", list })).text, /gerade erst/);
  const m = b.msgs.length; assert.match((await a.next("note", { t: "laden", list: "geheim" })).text, /niemand/); await wait(150); assert.ok(!b.msgs.slice(m).some((x) => x.t === "note"));
  b.send({ t: "laden", list: "geheim" }); await wait(200); assert.ok(!b.msgs.slice(m).some((x) => x.t === "note"));
});
test("Gesperrtes Gerät: Siri-Schlüssel gilt nicht mehr", async () => {
  const k = key(); await b.next("siri", { t: "siri", key: k }); assert.equal((await siri(k, "Eier"))[0], 200);
  b.send({ t: "abmelden" }); await wait(300); assert.equal((await siri(k, "Eier"))[0], 401);
});
