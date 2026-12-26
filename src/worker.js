// Allorina – Sync-Server. Jede Familie = ein Durable Object mit eigener SQLite-Datenbank.
// Schlüssel und Links beginnen mit der Kennung der Familie („kennung.geheimnis“). Ohne Kennung ist die erste Familie „familie“ gemeint.
import { DurableObject } from "cloudflare:workers";
import { apnsJwt, b64, cleanApns, cleanSub, deliver, dueAt, newKeys, todayAt, unb64 } from "./push.js";
import { adder } from "../public/add.js";
import { dueLabel } from "../public/smart.js";

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (!path.startsWith("/api/")) return new Response("Nicht gefunden", { status: 404 });
    // Nur die eigene App darf aus einem Browser heraus zugreifen.
    const origin = req.headers.get("Origin");
    if (origin && origin.replace(/^https?:\/\//, "") !== req.headers.get("Host")) return json({ error: "Fremde Herkunft" }, 403);
    // Bremse je Anschluss, bevor überhaupt die Datenbank geweckt wird. IPv6 zählt je /64-Netz.
    const ip = req.headers.get("CF-Connecting-IP") || "lokal", key = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
    const door = /^\/api\/(setup|join|invite|pair|import)$/.test(path);
    if (!(await (door ? env.TUER : env.ALLES).limit({ key })).success) return json({ error: "Zu viele Versuche. Bitte warte eine Minute." }, 429);
    if (req.method === "POST" || req.method === "PUT") {
      const n = req.headers.get("Content-Length"), max = path === "/api/import" ? 20_000_000 : req.method === "PUT" ? MAX_IMG : 4000;
      if (n === null) return json({ error: "Längenangabe fehlt" }, 411);
      if (!(+n <= max)) return json({ error: "Zu groß" }, 413);
    }
    const many = env.FAMILIES === "1", h = new Headers(req.headers);
    if (many && path === "/api/status") return json({ setup: true, neu: 1 });
    // Zu welcher Familie gehört die Anfrage? Das steht vorn im Schlüssel, in der Einladung oder im Code.
    let text, key_ = h.get("X-Invite") || (h.get("Authorization") || "").replace(/^Bearer /, "").trim() || (h.get("Sec-WebSocket-Protocol") || "").split(/,\s*/)[1];
    if (/^\/api\/(join|pair)$/.test(path) && req.method === "POST") { text = await req.text(); try { const b = JSON.parse(text); key_ = b.invite || b.code; } catch { key_ = ""; } }
    let fam = path === "/api/setup" ? "" : famOf(key_); // beim Gründen vergibt nur der Server die Kennung
    if (many && path === "/api/setup" && req.method === "POST") {
      const no = await home(env, "zentrale").admit(await sha(key + todayAt()));
      if (no) return json({ error: no }, 429);
      fam = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 32).toString(32)).join("");
      await home(env, "zentrale").enlist(fam); // zuerst eintragen, damit keine Familie ohne Sicherung bleibt
    }
    if (fam) h.set("X-Fam", fam); else h.delete("X-Fam"); // nie aus dem Netz übernehmen
    try { return await home(env, fam || "familie").fetch(new Request(req, { headers: h, ...(text !== undefined && { body: text }) })); }
    catch (e) { console.error("Fehler", req.method, path.replace(/[\w-]{8,}$/, "…"), e.name, e.message); return json({ error: "Da ist etwas schiefgelaufen. Bitte versuch es gleich noch einmal." }, 500); } // bewusst ohne Inhalte
  },
  // Nächtliche Sicherung (triggers in wrangler.jsonc). shortcut: nur die erste Familie, erweitern, sobald FAMILIES auf „1“ geht.
  async scheduled(_, env) { await home(env, "familie").sichern(); },
};
const famOf = (k) => String(k || "").match(/^([0-9a-v]{16})\./)?.[1] || "";
const home = (env, name) => { const ns = env.EU === "1" ? env.FAMILY.jurisdiction("eu") : env.FAMILY; return ns.get(ns.idFromName(name)); }; // Daten bleiben in der EU

const MAX_IMG = 1_900_000;          // SQLite-Zellen fassen höchstens 2 MB
const KEEP = 90 * 864e5;            // gelöschte Einträge nach 90 Tagen endgültig entfernen
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp"];
const INVITE = 48 * 36e5;           // Einladung gilt zwei Tage
const PAIR = 30 * 6e4;              // Einmal-Code für ein weiteres Gerät: 30 Minuten
const IDLE = 180 * 864e5;           // Geräte, die ein halbes Jahr weg waren, müssen neu gekoppelt werden
const YEAR = 365 * 864e5;           // Familien ohne jede Nutzung werden nach einem Jahr gelöscht (nicht die erste)
const NEW = { each: 5, all: 300 };  // neue Familien am Tag: je Anschluss und insgesamt
const MAX = { members: 12, devices: 10, ents: 30_000, imgs: 2000, perMin: 3000 };
const UNDO = 10_000;                // Zuteilungen kurz abwarten: vertippt und zurückgenommen meldet nichts
const RETRY = [6e4, 5 * 6e4, 30 * 6e4]; // Push-Dienst gestört: später noch einmal
const CONTACT = "https://allorina.example.workers.dev"; // Absender gegenüber Apple und Google, bewusst keine E-Mail
const ASK_AGAIN = 5 * 6e4;          // „Fehlt noch was?“ höchstens alle fünf Minuten je Liste
const ID = /^[\w-]{4,40}$/;

const SAFE = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'", "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "no-referrer" };
const json = (data, status = 200) => Response.json(data, { status, headers: { ...SAFE, "Cache-Control": "no-store" } });
class Nein extends Error {}         // Meldungen, die der Nutzer sehen darf
const device = (ua = "") => [["iPhone-App", /AllorinaApp.*iPhone|iPhone.*AllorinaApp/], ["iPad-App", /AllorinaApp/], ["iPhone", /iPhone/], ["iPad", /iPad/], ["Android", /Android/], ["Windows-PC", /Windows/], ["Mac", /Macintosh/]].find(([, re]) => re.test(ua))?.[0] || "Gerät";
// Der Inhalt muss wirklich ein Bild sein, nicht nur so heißen.
const isImage = (mime, buf) => {
  const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength)), t = String.fromCharCode(...b);
  return mime === "image/jpeg" ? t.startsWith("\xff\xd8\xff") : mime === "image/png" ? t.startsWith("\x89PNG\r\n\x1a\n") : t.startsWith("RIFF") && t.slice(8) === "WEBP";
};
const secret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, "-").replace(/\//g, "_");
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))))].map((b) => b.toString(16).padStart(2, "0")).join("");

// Verschlüsselung der Sicherung (AES-GCM). what bindet den Inhalt an seinen Platz. Leerzeichen und Striche im Schlüssel zählen nicht, damit er sich vom Papier abtippen lässt.
const sealKey = async (s, use) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s.replace(/[\s-]/g, "").toLowerCase())), "AES-GCM", false, [use]);
async function seal(key, what, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(what) }, await sealKey(key, "encrypt"), data);
  const out = new Uint8Array(12 + c.byteLength); out.set(iv); out.set(new Uint8Array(c), 12); return out;
}
async function unseal(key, what, data) {
  try { return await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: new TextEncoder().encode(what) }, await sealKey(key || "", "decrypt"), data.slice(12)); } catch { return null; }
}

// Erlaubte Felder je Art. Alles andere wird verworfen.
const str = (n) => (v) => (v == null ? null : String(v).slice(0, n));
const num = (v) => (Number.isFinite(+v) ? +v : 0);
const ref = (v) => (typeof v === "string" && ID.test(v) ? v : null);
const match = (re) => (v) => (typeof v === "string" && re.test(v) ? v : null);
const FIELDS = {
  list: { name: str(80), kind: str(20), icon: str(30), color: str(20), pos: num, by: ref, deleted: num,
    members: (v) => (Array.isArray(v) ? v.filter((x) => ref(x)).slice(0, 50) : null) },
  item: { list: ref, title: str(300), qty: str(40), note: str(4000), cat: str(20), due: match(/^\d{4}-\d\d-\d\d$/), time: match(/^\d\d:\d\d$/),
    rep: str(20), star: num, day: match(/^\d{4}-\d\d-\d\d$/), who: ref, img: ref, done: num, doneBy: ref, by: ref, created: num, deleted: num,
    steps: (v) => (Array.isArray(v) ? v.slice(0, 100).map((s) => ({ id: String(s?.id).slice(0, 40), t: String(s?.t ?? "").slice(0, 300), d: s?.d ? 1 : 0 })) : null) },
  learn: { list: ref, name: str(300), cat: str(20), n: num, last: num, img: ref },
  member: { name: str(40), color: str(20) },
};

const und = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " und " + a.at(-1) : a[0] || "");
const say = (text, status = 200) => new Response(text, { status, headers: { ...SAFE, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const NO_SIRI = "Siri ist nicht mehr mit Allorina verbunden. Richte es in der App unter Familie neu ein.";
const NO_SEAL = "Der Notfallschlüssel (BACKUP_SEAL) passt nicht zu dieser Sicherung.";
const body = async (req) => { const b = await req.json(); return b && typeof b === "object" ? b : {}; };

export class Family extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.rate = new Map(); this.asked = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    // Erfundene Kennungen legen nichts an: Tabellen entstehen erst beim Einrichten.
    this.born = this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'meta'").toArray().length > 0;
    if (this.born) ctx.blockConcurrencyWhile(() => this.init());
  }
  async init() {
    this.born = true;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS dev (h TEXT PRIMARY KEY, member TEXT, name TEXT, created INTEGER, seen INTEGER);
      CREATE TABLE IF NOT EXISTS pair (h TEXT PRIMARY KEY, member TEXT, exp INTEGER);
      CREATE TABLE IF NOT EXISTS ent (type TEXT, id TEXT, v INTEGER, list TEXT, ts INTEGER, data TEXT, PRIMARY KEY (type, id));
      CREATE INDEX IF NOT EXISTS ent_v ON ent (v);
      CREATE INDEX IF NOT EXISTS ent_list ON ent (list);
      CREATE TABLE IF NOT EXISTS img (id TEXT PRIMARY KEY, mime TEXT, data BLOB, ts INTEGER, owner TEXT);
      CREATE INDEX IF NOT EXISTS ent_img ON ent (json_extract(data, '$.img')) WHERE json_extract(data, '$.img') IS NOT NULL;
      CREATE TABLE IF NOT EXISTS push (h TEXT PRIMARY KEY, endpoint TEXT, p256dh TEXT, auth TEXT);
      CREATE TABLE IF NOT EXISTS siri (dev TEXT PRIMARY KEY, h TEXT, used INTEGER);
      CREATE TABLE IF NOT EXISTS remind (k TEXT PRIMARY KEY, item TEXT, at INTEGER, who TEXT, by TEXT);
      CREATE TABLE IF NOT EXISTS post (n INTEGER PRIMARY KEY, h TEXT, text TEXT, at INTEGER, tries INTEGER);`);
    if (this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'tokens'").toArray().length) {
      this.sql.exec("INSERT OR IGNORE INTO dev SELECT h, member, 'Gerät', ?1, ?1 FROM tokens", Date.now());
      this.sql.exec("DROP TABLE tokens");
    }
    // push: letzter Stand der Erinnerungen auf diesem Gerät (an, aus, Antwort des Push-Dienstes oder Fehler)
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('dev') WHERE name = 'push'").toArray().length) this.sql.exec("ALTER TABLE dev ADD COLUMN push TEXT");
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('img') WHERE name = 'owner'").toArray().length) this.sql.exec("ALTER TABLE img ADD COLUMN owner TEXT");
    if (this.meta("push_keys")) return;
    const keys = await newKeys();
    this.meta("push_keys", JSON.stringify(keys));
    for (const r of this.sql.exec("SELECT id, data FROM ent WHERE type = 'item'").toArray()) this.plan(r.id, JSON.parse(r.data)); // schon vorhandene Termine
  }
  key() { const f = this.meta("fam"); return (f ? f + "." : "") + secret(); }

  // ---------- Zentrale (eigene Instanz ohne Familiendaten) ----------
  // Bremst neue Familien. Der Anschluss ist nur als Prüfsumme gespeichert und am nächsten Tag weg.
  admit(who) {
    const day = todayAt(), n = (q, ...a) => this.sql.exec(q, ...a).one().n;
    this.sql.exec("CREATE TABLE IF NOT EXISTS gate (day TEXT, who TEXT)"); this.sql.exec("DELETE FROM gate WHERE day <> ?", day);
    if (n("SELECT COUNT(*) AS n FROM gate WHERE who = ?", who) >= NEW.each || n("SELECT COUNT(*) AS n FROM gate") >= NEW.all) return "Heute sind schon zu viele neue Familien entstanden. Bitte versuch es morgen wieder.";
    this.sql.exec("INSERT INTO gate VALUES (?, ?)", day, who);
    this.ctx.storage.setAlarm(Date.now() + 864e5);
    return null;
  }
  // Verzeichnis aller Familien außer der ersten, damit die Sicherung sie findet. Nur Kennungen, keine Namen.
  enlist(fam) { this.sql.exec("CREATE TABLE IF NOT EXISTS fams (id TEXT PRIMARY KEY)"); this.sql.exec("INSERT OR IGNORE INTO fams VALUES (?)", fam); }
  delist(fam) { this.sql.exec("CREATE TABLE IF NOT EXISTS fams (id TEXT PRIMARY KEY)"); this.sql.exec("DELETE FROM fams WHERE id = ?", fam); }
  fams() { this.sql.exec("CREATE TABLE IF NOT EXISTS fams (id TEXT PRIMARY KEY)"); return this.sql.exec("SELECT id FROM fams ORDER BY id").toArray().map((r) => r.id); }
  // Apple möchte den Absender-Nachweis höchstens alle 20 Minuten neu sehen, darum einer für alle Familien.
  async apns() {
    let t = await this.ctx.storage.get("apns");
    if (!t || t.at < Date.now() - 40 * 6e4) await this.ctx.storage.put("apns", (t = { at: Date.now(), jwt: await apnsJwt(this.env) }));
    return t.jwt;
  }

  meta(k, v) {
    if (v !== undefined) this.sql.exec("INSERT OR REPLACE INTO meta VALUES (?, ?)", k, String(v));
    return this.sql.exec("SELECT v FROM meta WHERE k = ?", k).toArray()[0]?.v;
  }
  get(type, id) {
    const r = this.sql.exec("SELECT data FROM ent WHERE type = ? AND id = ?", type, id).toArray()[0];
    return r && JSON.parse(r.data);
  }
  put(type, id, data) {
    const v = +(this.meta("v") || 0) + 1;
    this.meta("v", v);
    this.sql.exec("INSERT OR REPLACE INTO ent VALUES (?, ?, ?, ?, ?, ?)", type, id, v, data.list ?? null, Date.now(), JSON.stringify(data));
    if (type === "item") this.plan(id, data);
    return { type, id, data };
  }
  count(table) { return this.sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n; }
  members() { return this.sql.exec("SELECT id, data FROM ent WHERE type = 'member'").toArray().map((r) => ({ id: r.id, ...JSON.parse(r.data) })).filter((m) => !m.deleted); }
  addDevice(h, member, ua) {
    this.sql.exec("INSERT INTO dev (h, member, name, created, seen) VALUES (?, ?, ?, ?, ?)", h, member, device(ua), Date.now(), Date.now());
    this.wake();
    // Zu viele Geräte: das am längsten ungenutzte fliegt raus.
    for (const d of this.sql.exec("SELECT h FROM dev WHERE member = ? ORDER BY seen DESC, created DESC LIMIT -1 OFFSET ?", member, MAX.devices).toArray()) this.dropDevice(d.h);
  }
  dropDevice(h, tell = true) {
    if (!this.born) return;
    this.sql.exec("DELETE FROM dev WHERE h = ?", h);
    this.setPush(h, null);
    this.sql.exec("DELETE FROM siri WHERE dev = ?", h);
    if (!this.count("dev")) { this.meta("leer", Date.now() - YEAR + 30 * 864e5); this.wake(); } // niemand mehr angemeldet: noch 30 Tage
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.dev === h) { if (tell) this.send(ws, { t: "bye" }); ws.serializeAttachment(null); ws.close(4001, "abgemeldet"); }
  }
  devices(member) {
    const list = this.sql.exec("SELECT h, name, created, seen, COALESCE(dev.push, (SELECT 'an' FROM push p WHERE p.h = dev.h)) AS push FROM dev WHERE member = ? ORDER BY seen DESC", member).toArray();
    for (const [ws, a] of this.sockets()) if (a.member === member) this.send(ws, { t: "devices", devices: list.map(({ h, ...d }) => ({ id: h.slice(0, 16), ...d, mine: h === a.dev })) });
  }
  isAdmin(id) { const m = this.get("member", id); return !!m?.admin && !m.deleted; }
  invite() { return +(this.meta("invite_exp") || 0) > Date.now() ? { invite: this.meta("invite"), exp: +this.meta("invite_exp") } : null; }
  newInvite() { this.meta("invite", this.key()); this.meta("invite_exp", Date.now() + INVITE); }
  sendInvite() { for (const [ws, a] of this.sockets()) if (this.isAdmin(a.member)) this.send(ws, { t: "invite", ...this.invite() }); }
  async invited(code) { const i = this.invite(); return !!i && typeof code === "string" && (await sha(code)) === (await sha(i.invite)); }
  async knows(name, code) { const s = this.env[name] || ""; return s.length >= 20 && typeof code === "string" && (await sha(code)) === (await sha(s)); }
  master(code) { return this.knows("SETUP_CODE", code); }
  newPair(member, code, h, ms = PAIR) {
    const exp = Date.now() + ms;
    this.sql.exec("DELETE FROM pair WHERE exp < ? OR member = ?", Date.now(), member);
    this.sql.exec("INSERT INTO pair VALUES (?, ?, ?)", h, member, exp);
    return { code, exp };
  }
  addMember(name, color, tokenHash, admin, ua) {
    const id = crypto.randomUUID().slice(0, 13);
    this.addDevice(tokenHash, id, ua);
    return this.put("member", id, { name: String(name).trim().slice(0, 40), color: String(color).slice(0, 20), admin: admin ? 1 : 0 });
  }
  who(tokenHash) {
    const d = this.sql.exec("SELECT member, seen FROM dev WHERE h = ?", tokenHash).toArray()[0], now = Date.now();
    if (!d) return;
    if (d.seen < now - IDLE) { this.dropDevice(tokenHash); return; }
    if (d.seen < now - 6 * 36e5) this.sql.exec("UPDATE dev SET seen = ? WHERE h = ?", now, tokenHash);
    return d.member;
  }

  // ---------- Löschen ----------
  bye(ws) { this.send(ws, { t: "bye" }); ws.serializeAttachment(null); ws.close(4001, "abgemeldet"); }
  async eraseFamily() {
    const fam = this.meta("fam");
    for (const ws of this.ctx.getWebSockets()) this.bye(ws);
    this.born = false; this.rate.clear(); this.asked.clear();
    await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll();
    if (fam) await home(this.env, "zentrale").delist(fam).catch((e) => console.error("Fehler Verzeichnis", e.name)); // gelöscht ist sie trotzdem, die Sicherung überspringt sie
  }
  // Mitglied samt Geräten, Namen und allen Listen, die nur es selbst sieht, entfernen.
  async eraseMember(id) {
    const old = this.get("member", id), rest = this.members().filter((m) => m.id !== id), out = [];
    if (!old || old.deleted) return;
    if (!rest.length) return this.eraseFamily();
    if (old.admin && !rest.some((m) => m.admin)) { // jemand muss einladen können: wer am längsten dabei ist
      const next = this.sql.exec("SELECT member FROM dev WHERE member <> ? ORDER BY created LIMIT 1", id).toArray()[0]?.member || rest[0].id;
      out.push(this.put("member", next, { ...this.get("member", next), admin: 1 }));
    }
    this.sql.exec("DELETE FROM pair WHERE member = ?", id);
    for (const d of this.sql.exec("SELECT h FROM dev WHERE member = ?", id).toArray()) this.dropDevice(d.h);
    const pics = new Set();
    for (const r of this.sql.exec("SELECT id, data FROM ent WHERE type = 'list'").toArray()) {
      const l = JSON.parse(r.data); if (!Array.isArray(l.members) || !l.members.includes(id)) continue;
      const left = l.members.filter((m) => rest.some((x) => x.id === m));
      if (left.length) { out.push(this.put("list", r.id, { ...l, members: left })); continue; }
      for (const e of this.sql.exec("DELETE FROM ent WHERE list = ? RETURNING type, id, data", r.id).toArray()) { this.sql.exec("DELETE FROM remind WHERE item = ?", e.id); const d = JSON.parse(e.data); if (d.img) pics.add(d.img); }
      this.sql.exec("DELETE FROM ent WHERE type = 'list' AND id = ?", r.id);
    }
    const all = this.sql.exec("SELECT id, data FROM ent WHERE type = 'item'").toArray().map((r) => [r.id, JSON.parse(r.data)]);
    for (const [k, i] of all) if (i.who === id) out.push(this.put("item", k, { ...i, who: null }));
    const used = new Set(this.sql.exec("SELECT data FROM ent").toArray().map((r) => JSON.parse(r.data).img));
    for (const p of pics) if (!used.has(p)) this.sql.exec("DELETE FROM img WHERE id = ?", p);
    out.push(this.put("member", id, { name: "Ehemaliges Mitglied", color: "grau", admin: 0, deleted: Date.now() }));
    this.newInvite(); // alter Link darf nicht wieder hereinführen
    this.broadcast(out); this.sendInvite(); this.presence();
  }

  // ---------- Sichtbarkeit ----------
  canList(member, list) {
    return !!list && (!Array.isArray(list.members) || list.members.includes(member));
  }
  // Ein Foto sieht, wer eine Liste sieht, in der es vorkommt.
  canImg(member, id) {
    return this.sql.exec("SELECT DISTINCT list FROM ent WHERE json_extract(data, '$.img') = ?", id).toArray().some((r) => this.canList(member, this.get("list", r.list)));
  }
  // Was darf dieses Mitglied sehen? Liefert die Nachricht oder null.
  view(member, e) {
    if (e.type === "member") return e;
    const ok = this.canList(member, e.type === "list" ? e.data : this.get("list", e.data.list));
    if (ok) return e;
    return e.type === "learn" ? null : { type: e.type, id: e.id, gone: 1 };
  }
  sockets() {
    return this.ctx.getWebSockets().map((ws) => [ws, ws.deserializeAttachment() || {}]).filter(([, a]) => a.member && a.ready);
  }
  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch {} }
  broadcast(ents) {
    const v = +this.meta("v");
    for (const [ws, a] of this.sockets()) {
      const out = ents.map((e) => this.view(a.member, e)).filter(Boolean);
      this.send(ws, { t: "sync", v, ents: out });
    }
  }
  presence() {
    const all = this.sockets();
    for (const [ws, a] of all) {
      const here = all.map(([, b]) => ({ m: b.member, l: b.list && this.canList(a.member, this.get("list", b.list)) ? b.list : null }));
      this.send(ws, { t: "here", here });
    }
  }

  // ---------- HTTP ----------
  async fetch(req) {
    const path = new URL(req.url).pathname, fam = req.headers.get("X-Fam");
    if (!this.born && fam && path.startsWith("/api/backup")) return json({ error: "Hier gibt es keine Familie" }, 409);
    let back; if (!this.born && fam && path === "/api/import" && req.method === "POST") { back = await body(req); if (!(await this.master(back.code))) return json({ error: "Nicht erlaubt" }, 403); }
    if (!this.born && (!fam || back || path === "/api/setup")) await this.ctx.blockConcurrencyWhile(() => this.init());
    if (!this.born && path !== "/api/ws") return path === "/api/siri" ? say(NO_SIRI, 401) : json({ error: "Dieser Link gilt nicht mehr." }, 403);
    try {
      if (path === "/api/ws") {
        if (req.headers.get("Upgrade") !== "websocket") return json({ error: "WebSocket erwartet" }, 426);
        const [client, server] = Object.values(new WebSocketPair());
        // Der Schlüssel kommt schon beim Verbinden mit. Unbekannte bekommen gar keine dauerhafte Verbindung.
        const [proto, token] = (req.headers.get("Sec-WebSocket-Protocol") || "").split(/,\s*/);
        if (proto !== "allorina" || !token) return json({ error: "Anmeldung fehlt" }, 401);
        const dev = await sha(token), member = this.born && this.who(dev);
        if (member) { this.ctx.acceptWebSocket(server); server.serializeAttachment({ member, dev }); }
        else { server.accept(); this.send(server, { t: "bye" }); server.close(4001, "unbekannt"); }
        return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "allorina" } });
      }
      if (path === "/api/status") return json({ setup: !!this.meta("family"), ...(!this.meta("family") && this.env.OPEN_SETUP !== "1" && { code: 1 }) });
      if (path === "/api/setup" && req.method === "POST") return await this.setup(await body(req), req.headers.get("User-Agent"), fam);
      if (path === "/api/import" && req.method === "POST") return await this.import(back || (await body(req)), fam);
      if (path.startsWith("/api/backup")) return await this.backup(req, path.split("/")[3], fam);
      if (path === "/api/siri" && req.method === "POST") return await this.siri(req);
      if (path === "/api/pair" && req.method === "POST") return await this.pair(await body(req), req.headers.get("User-Agent"));
      if (path === "/api/invite") {
        const ok = await this.invited(req.headers.get("X-Invite"));
        return ok ? json({ family: this.meta("family") }) : json({ error: "Diese Einladung gilt nicht mehr." }, 403);
      }
      if (path === "/api/join" && req.method === "POST") return await this.join(await body(req), req.headers.get("User-Agent"));
      const img = path.match(/^\/api\/img\/([\w-]{8,40})$/);
      if (img) return await this.image(req, img[1]);
      return json({ error: "Nicht gefunden" }, 404);
    } catch (e) {
      if (e instanceof SyntaxError) return json({ error: "Ungültige Anfrage" }, 400);
      throw e;
    }
  }
  async setup(b, ua, fam) {
    // Im Internet darf nicht der Erstbeste die leere App übernehmen: ohne Einrichtungscode geht nichts.
    if (!fam && this.env.OPEN_SETUP !== "1" && !(await this.master(b.code))) return json({ error: "Der Einrichtungscode stimmt nicht." }, 403);
    if (fam) this.meta("fam", fam);
    if (!String(b.name || "").trim() || !String(b.family || "").trim()) { if (fam && !this.meta("family")) await this.eraseFamily(); return json({ error: "Bitte beide Namen angeben." }, 400); }
    const token = this.key(), h = await sha(token);
    if (this.meta("family")) return json({ error: "Diese App ist schon eingerichtet. Lass dich einladen." }, 409);
    this.meta("family", String(b.family).trim().slice(0, 60));
    const me = this.addMember(b.name, b.color, h, true, ua);
    const start = [["Einkauf", "einkauf", "shopping-basket", "tomate"], ["Drogerie", "drogerie", "spray-can", "himmel"], ["Zuhause", "aufgaben", "house", "sonne"]];
    start.forEach(([name, kind, icon, color], pos) => this.put("list", crypto.randomUUID(), { name, kind, icon, color, pos, members: null, by: me.id }));
    return json({ token, me: me.id });
  }
  // Sicherung für sicherung.mjs: alle Einträge einer Familie, Bilder einzeln. „kennung.code“ holt eine andere als die erste.
  // Erste Familie: ohne Geräte. Alle anderen: vollständig verschlüsselt, samt Prüfsummen ihrer Geräte, damit sie nach dem Zurückspielen angemeldet bleiben. Der Betreiber kann sie ja nicht anschreiben.
  // Was nicht die ganze Familie sieht, verlässt den Server nur verschlüsselt (BACKUP_SEAL). Fehlt der Schlüssel, gibt es keine Sicherung.
  async backup(req, id, fam) {
    if (!(await this.knows("BACKUP_CODE", (req.headers.get("Authorization") || "").replace(/^Bearer ([0-9a-v]{16}\.)?/, "")))) return json({ error: "Nicht erlaubt" }, 403);
    if (id === "familien") return json({ familien: await home(this.env, "zentrale").fams() });
    return this.stand(id, fam);
  }
  // Legt den Stand samt Bildern in R2 ab, im selben Aufbau wie auf dem Mac. Eine Regel am Speicher löscht alles nach 30 Tagen.
  // shortcut: alle Bilder jede Nacht neu, damit sie nicht vor ihrem Stand ablaufen. Reicht bis knapp 1000 Bilder (Grenze je Aufruf), danach aufteilen.
  async sichern() {
    if (!this.born || !this.env.SICHERUNG) return; // ohne R2-Speicher keine Sicherung bei Cloudflare
    const get = async (id) => { const r = await this.stand(id); if (!r.ok) throw new Error(`Sicherung: ${r.status}`); return r; };
    const all = await (await get()).json(), box = this.env.SICHERUNG;
    for (const i of all.imgs) await box.put("bilder/" + i.id + (i.sealed ? ".geheim" : ""), await (await get(i.id)).arrayBuffer());
    await box.put(`stand-${new Date().toISOString().slice(0, 10)}.json.gz`, await new Response(new Blob([JSON.stringify(all)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
    this.meta("cloud", Date.now()); // der Mac meldet sich, wenn das zu lange her ist
  }
  async stand(id, fam) {
    if ((this.env.BACKUP_SEAL || "").length < 20) return json({ error: "BACKUP_SEAL fehlt" }, 503);
    if (!this.meta("family")) return json({ error: "Hier gibt es keine Familie" }, 409);
    const all = this.sql.exec("SELECT type, id, data FROM ent ORDER BY v").toArray().map((e) => ({ ...e, data: JSON.parse(e.data) }));
    const lists = new Map(all.filter((e) => e.type === "list" && !e.data.deleted).map((e) => [e.id, !!fam || Array.isArray(e.data.members)])); // Liste → privat?
    const open = [], hidden = [];
    for (const e of all) {
      if (e.type === "member") { (fam ? hidden : open).push(e); continue; }
      const secret_ = lists.get(e.type === "list" ? e.id : e.data.list);
      if (secret_ !== undefined && !e.data.deleted) (secret_ ? hidden : open).push(e);
    }
    const seen = new Set(open.map((e) => e.data.img)), used = new Set(hidden.map((e) => e.data.img));
    if (id) {
      const r = (seen.has(id) || used.has(id)) && this.sql.exec("SELECT mime, data FROM img WHERE id = ?", id).toArray()[0];
      return r ? new Response(seen.has(id) ? r.data : await seal(this.env.BACKUP_SEAL, id, r.data), { headers: { ...SAFE, "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } }) : json({ error: "Bild fehlt" }, 404);
    }
    const imgs = this.sql.exec("SELECT id, mime FROM img").toArray().filter((i) => seen.has(i.id) || used.has(i.id)).map((i) => ({ ...i, sealed: !seen.has(i.id) }));
    if (fam) hidden.push({ type: "familie", data: { name: this.meta("family"), v: +this.meta("v"), dev: this.sql.exec("SELECT h, member, name, created, seen FROM dev").toArray(), siri: this.sql.exec("SELECT dev, h FROM siri").toArray() } });
    return json({ fam, cloud: +this.meta("cloud") || null, family: fam ? null : this.meta("family"), ents: open, sealed: b64(await seal(this.env.BACKUP_SEAL, "ents", new TextEncoder().encode(JSON.stringify(hidden)))), imgs });
  }
  // Zurückspielen: nur in eine leere App und nur mit Einrichtungscode. Der letzte Schritt (family) schließt die Tür.
  async import(b, fam) {
    if (!(await this.master(b.code)) || this.meta("family")) return json({ error: "Nicht erlaubt" }, 403);
    if (b.img) {
      const raw = unb64(b.img.data), data = b.img.sealed ? await unseal(this.env.BACKUP_SEAL, b.img.id, raw) : raw.buffer;
      if (!data) return json({ error: NO_SEAL }, 400);
      if (!ID.test(b.img.id) || !IMG_TYPES.includes(b.img.mime) || !isImage(b.img.mime, data)) return json({ error: "Kein Bild" }, 415);
      this.sql.exec("INSERT OR REPLACE INTO img VALUES (?, ?, ?, ?, NULL)", b.img.id, b.img.mime, data, Date.now());
      return json({ ok: 1 });
    }
    if (b.sealed) { const x = await unseal(this.env.BACKUP_SEAL, "ents", unb64(b.sealed)); if (!x) return json({ error: NO_SEAL }, 400); b.ents.push(...JSON.parse(new TextDecoder().decode(x))); }
    const rest = fam && b.ents.find((e) => e.type === "familie")?.data;
    if (fam && !rest) return json({ error: "Diese Datei gehört nicht zu dieser Familie" }, 400);
    const people = await Promise.all(b.ents.filter((e) => e.type === "member" && !e.data.deleted).map(async (e) => { const code = secret(); return { id: e.id, name: e.data.name, admin: e.data.admin, code, h: await sha(code) }; }));
    if (!people.some((p) => p.admin) || this.meta("family")) return json({ error: "Kein Admin in den Daten" }, 400);
    if (rest) this.meta("v", rest.v + 1e6); // höher als alles, was die Handys kennen: sie laden neu statt zu mischen
    for (const e of b.ents) if (Object.hasOwn(FIELDS, e.type)) this.put(e.type, e.id, e.data);
    if (rest) {
      await home(this.env, "zentrale").enlist(fam);
      for (const d of rest.dev) this.sql.exec("INSERT OR REPLACE INTO dev (h, member, name, created, seen) VALUES (?, ?, ?, ?, ?)", d.h, d.member, d.name, d.created, d.seen);
      for (const s of rest.siri) this.sql.exec("INSERT OR REPLACE INTO siri VALUES (?, ?, NULL)", s.dev, s.h);
      this.meta("purged", this.meta("v")); this.meta("fam", fam); this.meta("family", rest.name); this.wake();
      return json({ ents: b.ents.length, people: [] });
    }
    this.meta("family", String(b.family).slice(0, 60));
    for (const p of people) this.newPair(p.id, p.code, p.h, INVITE); // alle Handys sind abgemeldet: jeder kommt als er selbst zurück
    return json({ ents: b.ents.length, people: people.map(({ name, code }) => ({ name, code })) });
  }
  // Weiteres Gerät koppeln. Der Code gilt genau einmal. Mit dem Einrichtungscode kommt der Admin nach einem Handyverlust wieder hinein.
  async pair(b, ua) {
    const token = this.key(), h = await sha(token), code = await sha(b.code), master = !this.meta("fam") && (await this.master(b.code));
    const p = this.sql.exec("DELETE FROM pair WHERE h = ? RETURNING member, exp", code).toArray()[0];
    const member = p && p.exp > Date.now() ? p.member : master ? this.members().find((m) => m.admin)?.id : null;
    if (!member || !this.get("member", member) || this.get("member", member).deleted) return json({ error: "Dieser Geräte-Code ist abgelaufen oder wurde schon benutzt." }, 403);
    this.addDevice(h, member, ua);
    for (const [ws, a] of this.sockets()) if (a.member === member) { this.send(ws, { t: "note", text: `Neues Gerät angemeldet: ${device(ua)}` }); this.send(ws, { t: "pair", code: null, exp: 0 }); }
    this.devices(member);
    return json({ token, me: member });
  }
  async join(b, ua) {
    if (!String(b.name || "").trim()) return json({ error: "Wie heißt du?" }, 400);
    const token = this.key(), h = await sha(token);
    if (!(await this.invited(b.invite))) return json({ error: "Diese Einladung gilt nicht mehr." }, 403);
    if (this.members().length >= MAX.members) return json({ error: "Die Familie ist voll." }, 403);
    const me = this.addMember(b.name, b.color, h, false, ua);
    this.broadcast([me]);
    for (const [ws] of this.sockets()) this.send(ws, { t: "note", text: `${me.data.name} ist jetzt dabei` });
    return json({ token, me: me.id });
  }
  // ---------- Siri ----------
  siriState(dev) { return this.sql.exec("SELECT used FROM siri WHERE dev = ?", dev).toArray()[0] || null; }
  // Der Siri-Schlüssel darf nur hinzufügen. Die Antwort liest Siri vor, darum einfacher Text.
  async siri(req) {
    const h = await sha((req.headers.get("Authorization") || "").replace(/^Bearer /, "").trim()), b = await body(req);
    const dev = this.sql.exec("SELECT dev FROM siri WHERE h = ?", h).toArray()[0]?.dev, member = dev && this.who(dev);
    if (!member) return say(NO_SIRI, 401);
    this.sql.exec("UPDATE siri SET used = ? WHERE dev = ?", Date.now(), dev);
    // Sicht dieses Mitglieds, mit denselben Regeln wie in der App
    const see = new Map(), out = [], K = (type, id) => type + "/" + id;
    for (const r of this.sql.exec("SELECT type, id, data FROM ent").toArray()) { const e = this.view(member, { type: r.type, id: r.id, data: JSON.parse(r.data) }); if (e && !e.gone) see.set(K(r.type, r.id), { id: r.id, ...e.data }); }
    const db = adder({ me: () => member, uid: () => crypto.randomUUID(), get: (type, id) => see.get(K(type, id)),
      all: (type) => [...see].filter(([k, d]) => k.startsWith(type + "/") && !d.deleted).map(([, d]) => d),
      change: (type, id, set) => { for (const e of this.apply(member, { type, id, set })) { see.set(K(e.type, e.id), { id: e.id, ...e.data }); out.push(e); } } });
    const now = todayAt(), text = String(b.text ?? "").trim().slice(0, 500);
    let r; try { r = db.add(text, null, {}, { now, spoken: true }); } catch (e) { return say(e instanceof Nein ? e.message : "Das ließ sich nicht speichern."); } finally { if (out.length) this.broadcast(out); }
    const names = Object.entries(r.names), [i] = r.items;
    if (!names.length) return say(db.lists().length ? "Ich habe nichts verstanden." : "Es gibt noch keine Liste.");
    const when = r.items.length === 1 && i.due ? `, ${dueLabel(i.due, now)}${i.time ? ` um ${i.time} Uhr` : ""}` : "";
    return say(names.map(([l, t]) => `${und(t)} ${t.length > 1 ? "stehen" : "steht"} auf „${l}“`).join(", ") + when + ".");
  }
  // „Ich bin im Laden, fehlt noch was?“
  askFamily(ws, a, id) {
    const list = this.get("list", id), note = (text) => this.send(ws, { t: "note", text }), k = a.member + "/" + id, now = Date.now();
    if (!list || list.deleted || !this.canList(a.member, list)) return;
    if (now - (this.asked.get(k) || 0) < ASK_AGAIN) return note("Du hast gerade erst gefragt.");
    const title = `${this.get("member", a.member).name} ist im Laden`, reached = [];
    for (const m of this.members()) if (m.id !== a.member && this.canList(m.id, list)) {
      const phones = this.sql.exec("SELECT push.h FROM push JOIN dev ON dev.h = push.h WHERE member = ?", m.id).toArray().map((d) => d.h);
      for (const h of phones) this.queue(h, { title, body: `Fehlt noch was auf „${list.name}“?`, url: "/#/l/" + id, ttl: 1800 });
      const live = this.sockets().filter(([, b]) => b.member === m.id && !phones.includes(b.dev));
      for (const [w] of live) this.send(w, { t: "note", text: `${title}. Fehlt noch was auf „${list.name}“?` });
      if (phones.length || live.length) reached.push(m.name);
    }
    if (!reached.length) return note("Noch hat niemand sonst Erinnerungen eingeschaltet.");
    this.asked.set(k, now); this.wake(); note(`${und(reached)} ${reached.length > 1 ? "wissen" : "weiß"} Bescheid.`);
  }
  async image(req, id) {
    const member = this.who(await sha((req.headers.get("Authorization") || "").replace(/^Bearer /, "")));
    if (!member) return json({ error: "Nicht angemeldet" }, 401);
    if (req.method === "PUT") {
      const mime = req.headers.get("Content-Type");
      if (!IMG_TYPES.includes(mime)) return json({ error: "Nur JPEG, PNG oder WebP" }, 415);
      if (+req.headers.get("Content-Length") > MAX_IMG) return json({ error: "Bild zu groß" }, 413);
      const data = await req.arrayBuffer();
      if (!data.byteLength || data.byteLength > MAX_IMG) return json({ error: "Bild zu groß" }, 413);
      if (!isImage(mime, data)) return json({ error: "Das ist kein Bild" }, 415);
      if (this.count("img") >= (this.meta("fam") ? 300 : MAX.imgs)) return json({ error: "Der Bilderspeicher ist voll." }, 507);
      this.sql.exec("INSERT OR IGNORE INTO img VALUES (?, ?, ?, ?, ?)", id, mime, data, Date.now(), member);
      return json({ ok: 1 });
    }
    const r = this.canImg(member, id) && this.sql.exec("SELECT mime, data FROM img WHERE id = ?", id).toArray()[0];
    if (!r) return json({ error: "Bild fehlt" }, 404);
    return new Response(r.data, { headers: { ...SAFE, "Content-Type": r.mime, "Cache-Control": "private, max-age=31536000, immutable" } });
  }

  // ---------- Live-Verbindung ----------
  async webSocketMessage(ws, raw) {
    if (!this.born || typeof raw !== "string" || raw.length > 200_000) return;
    const a = ws.deserializeAttachment(), now = Date.now();
    if (!a?.member) return;
    let r = this.rate.get(a.dev); if (!r || now - r.t > 6e4) this.rate.set(a.dev, (r = { t: now, n: 0 }));
    if (++r.n > MAX.perMin) return ws.close(4008, "zu schnell");
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.t === "hi") return this.hello(ws, m, a);
    if (!a.ready) return;
    if (m.t === "op") {
      let error = null;
      try { this.broadcast(this.apply(a.member, m)); } catch (e) { error = e instanceof Nein ? e.message : "Das ließ sich nicht speichern."; }
      this.send(ws, { t: "ack", n: m.n, error });
    } else if (m.t === "at") {
      ws.serializeAttachment({ ...a, list: ref(m.list) });
      this.presence();
    } else if (m.t === "invite-neu") {
      if (!this.isAdmin(a.member)) return;
      this.newInvite(); this.sendInvite();
    } else if (m.t === "einladung") {
      if (!this.isAdmin(a.member)) return;
      if (!this.invite()) this.newInvite();
      this.sendInvite();
    } else if (m.t === "koppeln") {
      const code = this.key(), h = await sha(code);
      if (ws.deserializeAttachment()?.member === a.member) this.send(ws, { t: "pair", ...this.newPair(a.member, code, h) });
    } else if (m.t === "push") {
      const s = m.apns ? this.env.APNS_KEY && cleanApns(m.apns) : m.sub ? cleanSub(m.sub, this.env.PUSH_TEST) : null;
      this.setPush(a.dev, s);
      if (s && m.neu) { this.queue(a.dev, { title: "Erinnerungen sind an", body: "So sehen sie auf diesem Gerät aus.", url: "/" }); this.wake(); }
      if (!s) this.pushNote(a.dev, m.fehler ? "Fehler: " + String(m.fehler).slice(0, 200) : m.sub ? "Fehler: Push-Adresse abgelehnt" : "aus");
      this.devices(a.member);
      this.send(ws, { t: "push", on: !!s });
    } else if (m.t === "siri") {
      const h = typeof m.key === "string" && /^([0-9a-v]{16}\.)?[\w-]{32}$/.test(m.key) && famOf(m.key) === (this.meta("fam") || "") ? await sha(m.key) : null;
      if (this.who(a.dev) !== a.member) return;
      if (h) this.sql.exec("INSERT OR REPLACE INTO siri VALUES (?, ?, NULL)", a.dev, h); else this.sql.exec("DELETE FROM siri WHERE dev = ?", a.dev);
      this.send(ws, { t: "siri", siri: this.siriState(a.dev) });
    } else if (m.t === "laden") {
      if (ref(m.list)) this.askFamily(ws, a, m.list);
    } else if (m.t === "probe") {
      // Kurz warten, damit man das Handy vorher sperren kann.
      if (this.sql.exec("SELECT COUNT(*) AS n FROM post WHERE h = ?", a.dev).one().n < 3) { this.queue(a.dev, { title: "Probe von Allorina", body: "Die Erinnerungen kommen an.", url: "/" }, 5000); this.wake(); }
    } else if (m.t === "geraete") {
      this.devices(a.member);
    } else if (m.t === "geraet-ab") {
      const d = this.sql.exec("SELECT h FROM dev WHERE member = ?", a.member).toArray().find((d) => d.h.slice(0, 16) === m.id);
      if (d) { this.dropDevice(d.h); this.devices(a.member); this.presence(); }
    } else if (m.t === "abmelden") {
      this.dropDevice(a.dev, false); this.devices(a.member); this.presence();
    } else if (m.t === "entfernen") {
      if (!ref(m.id) || m.id === a.member || !this.isAdmin(a.member)) return;
      await this.eraseMember(m.id);
    } else if (m.t === "konto-weg") {
      await this.eraseMember(a.member);
    } else if (m.t === "familie-weg") {
      if (this.isAdmin(a.member)) await this.eraseFamily();
    }
  }
  hello(ws, m, { member, dev }) {
    this.purge();
    const v = +(this.meta("v") || 0);
    let since = typeof m.since === "number" ? m.since : 0;
    const reset = since === 0 || since > v || since < +(this.meta("purged") || 0);
    if (reset) since = 0;
    const ents = this.sql.exec("SELECT type, id, data FROM ent WHERE v > ? ORDER BY v", since).toArray()
      .map((r) => this.view(member, { type: r.type, id: r.id, data: JSON.parse(r.data) }))
      .filter((e) => e && !(reset && (e.gone || (e.data.deleted && e.type !== "member"))));
    ws.serializeAttachment({ member, dev, ready: 1, list: ref(m.list) });
    this.send(ws, { t: "sync", v, reset, ents, hi: { family: this.meta("family"), me: member, push: { key: JSON.parse(this.meta("push_keys")).pub, on: this.sql.exec("SELECT 1 FROM push WHERE h = ?", dev).toArray().length, apns: !!this.env.APNS_KEY }, siri: this.siriState(dev) } });
    this.presence();
  }
  apply(member, m) {
    const fields = Object.hasOwn(FIELDS, m.type) && FIELDS[m.type];
    if (!fields || typeof m.id !== "string" || !m.id || m.id.length > 400 || !m.set || typeof m.set !== "object") throw new Nein("Ungültige Änderung");
    if (m.type !== "learn" && !ID.test(m.id)) throw new Nein("Ungültige Kennung");
    const old = this.get(m.type, m.id);
    if (!old && this.count("ent") >= MAX.ents) throw new Nein("Der Speicher ist voll. Bitte alte Listen löschen.");
    const next = { ...old };
    for (const k in m.set) if (Object.hasOwn(fields, k)) next[k] = fields[k](m.set[k]);
    if (!next.deleted && !String((m.type === "item" ? next.title : next.name) ?? "").trim()) throw new Nein("Der Name fehlt"); // namenlose Einträge brächten die App bei allen zum Absturz

    if (m.type === "member") {
      if (m.id !== member || !old) throw new Nein("Nur das eigene Profil lässt sich ändern");
      return [this.put("member", m.id, next)];
    }
    if (m.type === "list") {
      if (old && !this.canList(member, old)) throw new Nein("Kein Zugriff auf diese Liste");
      const out = [this.put("list", m.id, next)];
      // Neue Mitlesende brauchen auch alle Einträge, die es schon gibt.
      if (old && JSON.stringify(old.members ?? null) !== JSON.stringify(next.members ?? null))
        for (const r of this.sql.exec("SELECT type, id, data FROM ent WHERE list = ?", m.id).toArray()) out.push(this.put(r.type, r.id, JSON.parse(r.data)));
      return out;
    }
    if (old && !this.canList(member, this.get("list", old.list))) throw new Nein("Kein Zugriff auf diese Liste");
    if (!this.canList(member, this.get("list", next.list))) throw new Nein("Kein Zugriff auf diese Liste");
    // Fremde Fotos lassen sich nicht über einen eigenen Eintrag wieder freischalten.
    if (next.img && next.img !== old?.img) {
      const pic = this.sql.exec("SELECT owner FROM img WHERE id = ?", next.img).toArray()[0];
      if (pic && pic.owner !== member && !this.canImg(member, next.img)) throw new Nein("Kein Zugriff auf dieses Foto");
    }
    if (m.type === "item" && next.who && next.who !== member && next.who !== old?.who && !next.done && !next.deleted) {
      this.sql.exec("INSERT OR REPLACE INTO remind VALUES (?, ?, ?, ?, ?)", "neu:" + m.id, m.id, Date.now() + UNDO, next.who, member);
      this.wake();
    }
    return [this.put(m.type, m.id, next)];
  }

  // ---------- Erinnerungen ----------
  setPush(h, s) {
    const old = this.sql.exec("SELECT endpoint FROM push WHERE h = ?", h).toArray()[0]?.endpoint;
    if (s && s.endpoint === old) return;
    this.sql.exec("DELETE FROM push WHERE h = ? OR endpoint = ?", h, s?.endpoint ?? "");
    if (s) { this.sql.exec("INSERT INTO push VALUES (?, ?, ?, ?)", h, s.endpoint, s.p256dh, s.auth); this.pushNote(h, "an"); }
    else this.sql.exec("DELETE FROM post WHERE h = ?", h);
  }
  pushNote(h, text) { this.sql.exec("UPDATE dev SET push = ? WHERE h = ?", text, h); }
  // Merkt sich, wann ein Eintrag fällig wird. Vergangenes meldet sich nicht nachträglich.
  plan(id, i) {
    const at = i.due && !i.done && !i.deleted ? dueAt(i.due, i.time) : 0, had = this.sql.exec("DELETE FROM remind WHERE k = ? RETURNING at", "due:" + id).toArray()[0]?.at;
    const next = at > Date.now() ? at : undefined;
    if (next) this.sql.exec("INSERT INTO remind VALUES (?, ?, ?, NULL, NULL)", "due:" + id, id, next);
    if (next !== had) this.wake();
  }
  // Wann eine ungenutzte Familie gelöscht wird
  end() { return this.meta("fam") ? (this.sql.exec("SELECT MAX(seen) AS s FROM dev").one().s ?? +(this.meta("leer") || Date.now())) + YEAR : null; }
  wake() {
    const at = this.sql.exec("SELECT MIN(at) AS at FROM (SELECT at FROM remind UNION ALL SELECT at FROM post UNION ALL SELECT ?1 WHERE ?1 IS NOT NULL)", this.end()).one().at;
    if (at) this.ctx.storage.setAlarm(Math.max(at, Date.now())); else this.ctx.storage.deleteAlarm();
  }
  // Zahl am App-Symbol: dieselbe Zählung wie „Heute“ in der App
  dueToday(member) {
    const t = todayAt();
    return this.sql.exec("SELECT data FROM ent WHERE type = 'item'").toArray().map((r) => JSON.parse(r.data))
      .filter((i) => !i.done && !i.deleted && ((i.due && i.due <= t) || i.day === t) && (!i.who || i.who === member) && this.listOk(member, i.list)).length;
  }
  listOk(member, id) { const l = this.get("list", id); return !!l && !l.deleted && this.canList(member, l); }
  queue(h, msg, later = 0) { const member = this.sql.exec("SELECT member FROM dev WHERE h = ?", h).toArray()[0]?.member; msg = { ...msg, n: this.dueToday(member) }; this.sql.exec("INSERT INTO post (h, text, at, tries) VALUES (?, ?, ?, 0)", h, JSON.stringify(msg), Date.now() + later); }
  async alarm() {
    if (!this.born) return void this.sql.exec("DROP TABLE IF EXISTS gate");
    if (this.end() && this.end() <= Date.now()) return this.eraseFamily();
    this.compose(Date.now());
    const keys = JSON.parse(this.meta("push_keys")), now = Date.now();
    const jobs = this.sql.exec("SELECT n, tries, text, push.* FROM post JOIN push ON push.h = post.h WHERE at <= ?", now).toArray();
    // Erst den nächsten Versuch vormerken, dann senden: So geht auch bei einem Absturz nichts verloren.
    for (const j of jobs) this.sql.exec("UPDATE post SET at = ?, tries = tries + 1 WHERE n = ?", now + (RETRY[j.tries] || 0), j.n);
    await Promise.all(jobs.map(async (j) => {
      let status = 0; try { status = await deliver(j, j.text, keys, CONTACT, JSON.parse(j.text).ttl, this.env, () => home(this.env, "zentrale").apns()); } catch (e) { console.error("Fehler Push", e.name, e.message); }
      this.pushNote(j.h, status >= 200 && status < 300 ? "an" : `Fehler: Push-Dienst antwortet ${status || "nicht"}`);
      if (status === 404 || status === 410) this.sql.exec("DELETE FROM push WHERE endpoint = ?", j.endpoint); // Gerät hat Mitteilungen abgeschaltet
      if (!(status === 0 || status === 429 || status >= 500) || !RETRY[j.tries]) this.sql.exec("DELETE FROM post WHERE n = ?", j.n);
    }));
    this.sql.exec("DELETE FROM post WHERE h NOT IN (SELECT h FROM push)");
    this.wake();
  }
  // Aus allem, was jetzt dran ist, je Person eine Meldung machen.
  compose(now) { // Zuteilungen kurz hintereinander kommen als eine Meldung
    const all = this.members(), out = new Map();
    for (const r of this.sql.exec("DELETE FROM remind WHERE at <= ? OR (who IS NOT NULL AND at <= ?) RETURNING *", now, now + 2000).toArray()) {
      const i = this.get("item", r.item), list = i && this.get("list", i.list);
      if (!list || list.deleted || i.done || i.deleted || (r.who ? i.who !== r.who : now - r.at > 6 * 36e5)) continue;
      const to = all.some((m) => m.id === i.who) ? [i.who] : r.who ? [] : all.map((m) => m.id); // niemand zuständig: alle, die die Liste sehen
      for (const m of to) if (this.canList(m, list)) { const k = m + "/" + (r.by || ""); if (!out.has(k)) out.set(k, { m, by: r.by, items: [] }); out.get(k).items.push({ ...i, id: r.item, listName: list.name }); }
    }
    for (const { m, by, items } of out.values()) {
      const [i] = items, one = items.length === 1, who = by && (this.get("member", by)?.name || "Jemand");
      const msg = { url: one ? `/#/l/${i.list}/${i.id}` : by ? "/#/s/mir" : "/#/s/heute",
        title: by ? `${who} hat dir ${one ? "etwas" : items.length + " Aufgaben"} zugeteilt` : one ? i.title : `${items.length} Aufgaben sind fällig`,
        body: (one ? `${by ? i.title : i.time ? `Fällig um ${i.time} Uhr` : "Heute fällig"} · ${i.listName}` : items.map((x) => x.title).join(", ")).slice(0, 400) };
      for (const d of this.sql.exec("SELECT push.h FROM push JOIN dev ON dev.h = push.h WHERE member = ?", m).toArray()) this.queue(d.h, msg);
    }
  }
  // Höchstens einmal am Tag: alte Löschungen und verwaiste Bilder entfernen.
  purge() {
    const now = Date.now();
    if (now - +(this.meta("cleaned") || 0) < 864e5) return;
    this.meta("cleaned", now);
    const dead = new Set(), used = new Set();
    const rows = this.sql.exec("SELECT type, id, v, list, ts, data FROM ent").toArray().map((r) => ({ ...r, data: JSON.parse(r.data) }));
    for (const r of rows) if (r.type === "list" && r.data.deleted && r.ts < now - KEEP) dead.add(r.id);
    let max = +(this.meta("purged") || 0);
    for (const r of rows) {
      if (r.type !== "member" && (dead.has(r.id) || dead.has(r.list) || (r.data.deleted && r.ts < now - KEEP))) {
        this.sql.exec("DELETE FROM ent WHERE type = ? AND id = ?", r.type, r.id);
        max = Math.max(max, r.v);
      } else if (r.data.img) used.add(r.data.img);
    }
    this.meta("purged", max);
    for (const { id } of this.sql.exec("SELECT id FROM img WHERE ts < ?", now - 7 * 864e5).toArray()) if (!used.has(id)) this.sql.exec("DELETE FROM img WHERE id = ?", id);
  }
  webSocketClose(ws) { ws.serializeAttachment(null); if (this.born) this.presence(); }
  webSocketError(ws) { this.webSocketClose(ws); }
}
