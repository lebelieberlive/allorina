// Datenhaltung: erst aufs Gerät (IndexedDB), dann zum Server. So geht im Supermarkt ohne Netz nichts verloren.
const DB = "allorina";
let dbp;
const open = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("out", { autoIncrement: true }); r.result.createObjectStore("img"); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
const tx = async (store, mode, fn) => {
  const t = (await open()).transaction(store, mode), rq = fn(t.objectStore(store));
  return new Promise((ok, no) => { t.oncomplete = () => ok(rq?.result); t.onerror = t.onabort = () => no(t.error); });
};
const quiet = (p) => p.catch((e) => console.warn("Lokaler Speicher:", e));

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("") + Date.now().toString(36);

export const S = {
  auth: null, family: "", invite: null, pair: null, devices: [], ready: false, online: false, synced: false, here: [], bye: false,
  view: new Map(), pending: 0, push: false, pushKey: null, siri: null,
};
const base = new Map();      // Stand des Servers
let v = 0;
let out = [];                // noch nicht bestätigte Änderungen: {key, n, op}
let flushed = false;         // erst nach dem Nachreichen alter Änderungen neue senden, sonst stimmt die Reihenfolge nicht
let ws, tries = 0, timer, seq = 0, at = null;
const subs = new Set();
export const subscribe = (f) => (subs.add(f), () => subs.delete(f));
let queued = false;
const emit = () => {
  if (queued) return; queued = true;
  queueMicrotask(() => { queued = false; build(); subs.forEach((f) => f()); });
};

const K = (type, id) => type + "/" + id;
function build() {
  const m = new Map(base);
  for (const { op } of out) m.set(K(op.type, op.id), { ...m.get(K(op.type, op.id)), ...op.set });
  S.view = m; S.pending = out.length;
}
export function all(type) {
  const r = [], p = type + "/";
  for (const [k, d] of S.view) if (k.startsWith(p) && !d.deleted) r.push({ id: k.slice(p.length), ...d });
  return r;
}
export const get = (type, id) => { const d = S.view.get(K(type, id)); return d && { id, ...d }; };

let saveT;
const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 250); };
const saveNow = () => quiet(tx("kv", "readwrite", (s) => s.put({ v, ents: [...base], family: S.family }, "base")));
// Bewusst kein Speichern bei „pagehide“: iOS friert die alte Seite mitten im Schreiben ein, und die nächste wartet endlos auf den Speicher. Was fehlt, schickt der Server neu.

export async function boot() {
  try { S.auth = JSON.parse(localStorage.getItem("allorina-auth")); } catch {}
  if (S.auth) {
    S.lost = Date.now(); setTimeout(emit, 3200);
    const b = await quiet(tx("kv", "readonly", (s) => s.get("base")));
    if (b) { v = b.v; b.ents.forEach(([k, d]) => base.set(k, d)); S.family = b.family; }
    const keys = await quiet(tx("out", "readonly", (s) => s.getAllKeys())), ops = await quiet(tx("out", "readonly", (s) => s.getAll()));
    out = [...(ops || []).map((op, i) => ({ key: keys[i], n: ++seq, op })), ...out];
    build(); connect();
  }
  S.ready = true; emit();
}
export async function login(auth) {
  await wipe();
  S.lost = Date.now(); S.auth = auth; S.bye = false; localStorage.setItem("allorina-auth", JSON.stringify(auth));
  navigator.storage?.persist?.().catch(() => {});
  emit(); connect();
}
async function wipe() {
  clearTimeout(saveT); base.clear(); out = []; v = 0; S.synced = S.online = flushed = false; S.here = []; S.invite = S.pair = null; S.devices = [];
  for (const s of ["kv", "out", "img"]) await quiet(tx(s, "readwrite", (o) => o.clear()));
}
export async function logout() {
  send({ t: "abmelden" }); // Schlüssel auch auf dem Server ungültig machen
  S.auth = null; localStorage.removeItem("allorina-auth"); S.push = false; S.siri = null; native("siri", { key: null }).catch(() => {});
  registration().then((r) => r?.pushManager?.getSubscription()).then((s) => s?.unsubscribe()).catch(() => {});
  const w = ws; ws = null; w?.close(); clearTimeout(timer);
  await wipe(); emit();
}

// ---------- Änderungen ----------
export function change(type, id, set) {
  const e = { n: ++seq, op: { type, id, set } };
  out.push(e); emit();
  // Schlüssel erst nach dem Schreiben bekannt; bis dahin bestätigte Änderungen wieder löschen
  e.saved = quiet(tx("out", "readwrite", (s) => s.add(e.op)).then((k) => { e.key = k; }));
  push(e);
}
const push = (e) => { if (flushed && ws?.readyState === 1) ws.send(JSON.stringify({ t: "op", n: e.n, ...e.op })); };
async function acked(n, error) {
  const e = out.find((x) => x.n === n); if (!e) return;
  out = out.filter((x) => x !== e); emit();
  if (error) S.onError?.(error);
  await e.saved;
  if (e.key != null) quiet(tx("out", "readwrite", (s) => s.delete(e.key)));
}

// ---------- Verbindung ----------
let pongT, helloT;
export function connect() {
  clearTimeout(timer);
  if (!S.auth || (ws && ws.readyState < 2)) return;
  const w = (ws = new WebSocket(location.origin.replace(/^http/, "ws") + "/api/ws", ["allorina", S.auth.token]));
  // Hängt der Aufbau (Funkloch), nach 10 s neu versuchen statt ewig zu warten.
  clearTimeout(helloT); helloT = setTimeout(() => { if (w === ws && !S.synced) { drop(); clearTimeout(timer); timer = setTimeout(connect, 1000); } }, 10000);
  w.onopen = () => w.send(JSON.stringify({ t: "hi", since: v, list: at }));
  w.onmessage = (ev) => {
    if (w !== ws) return;
    clearTimeout(pongT); pongT = 0;
    if (ev.data === "pong") return;
    const m = JSON.parse(ev.data);
    if (m.t === "sync") {
      if (m.reset) base.clear();
      for (const e of m.ents) {
        if (e.gone) { base.delete(K(e.type, e.id)); if (e.type === "list") for (const [k, d] of base) if (d.list === e.id) base.delete(k); }
        else if (e.data.deleted && e.type !== "member") base.delete(K(e.type, e.id));
        else base.set(K(e.type, e.id), e.data);
      }
      v = m.v;
      if (m.hi) { S.family = m.hi.family; S.synced = S.online = true; S.lost = 0; tries = 0; flush(); S.pushKey = m.hi.push?.key; S.apns = m.hi.push?.apns; checkPush(m.hi.push?.on); if (m.hi.push && NATIVE) S.push = !!m.hi.push.on; S.siri = m.hi.siri; nativeSiri(); }
      save(); emit();
    } else if (m.t === "ack") acked(m.n, m.error);
    else if (m.t === "here") { S.here = m.here; emit(); }
    else if (m.t === "invite") { S.invite = m.invite ? m : null; emit(); }
    else if (m.t === "pair") { S.pair = m; emit(); }
    else if (m.t === "devices") { S.devices = m.devices; emit(); }
    else if (m.t === "push") { S.push = m.on; emit(); }
    else if (m.t === "siri") { S.siri = m.siri; emit(); }
    else if (m.t === "note") S.onError?.(m.text);
    else if (m.t === "bye") { S.bye = true; logout(); }
  };
  w.onclose = () => {
    if (w !== ws) return;
    if (S.online) setTimeout(emit, 3200);
    S.online = S.synced = flushed = false; S.lost ||= Date.now(); S.here = []; emit();
    if (S.auth) timer = setTimeout(connect, Math.min(15000, 500 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
  };
}
async function flush() {
  const w = ws;
  await uploadPending();
  if (w !== ws || !S.synced) return;
  flushed = true; out.forEach(push);
}
export const send = (m) => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true);
export const setPlace = (list) => { if (at !== list) { at = list; send({ t: "at", list }); } };
const drop = () => { const w = ws; if (w) { w.onclose?.(); w.onclose = null; w.close(); if (w === ws) ws = null; } };
const probe = () => { if (ws?.readyState === 1 && !pongT) { ws.send("ping"); pongT = setTimeout(() => { pongT = 0; drop(); tries = 0; clearTimeout(timer); connect(); }, 6000); } };
setInterval(probe, 25000);
const wake = () => { if (!S.auth) return; if (ws?.readyState === 1) probe(); else { tries = 0; if (ws?.readyState !== 0) connect(); } };
addEventListener("online", wake); addEventListener("offline", () => { drop(); clearTimeout(timer); timer = setTimeout(connect, 4000); });
document.addEventListener("visibilitychange", () => { send({ t: "at", list: document.hidden ? null : at }); if (!document.hidden) wake(); });

// ---------- Erinnerungen ----------
const registration = async () => navigator.serviceWorker?.getRegistration();
// iPhone-App: Brücke zu Swift (ios/Allorina/WebView.swift). Antwortet mit einem Versprechen.
const bridge = window.webkit?.messageHandlers?.allorina;
export const NATIVE = !!bridge;
export const native = (t, x) => (bridge ? bridge.postMessage({ t, ...x }) : Promise.reject(new Error("nur in der App")));
// Die App bekommt ihren Siri-Schlüssel von selbst, ohne Kurzbefehl und Kopieren.
async function nativeSiri() {
  if (!NATIVE || S.siri) return;
  const key = siriKey(); if (send({ t: "siri", key })) await native("siri", { key }).catch(() => {});
}
export const canPush = () => NATIVE ? !!S.apns : "PushManager" in window && "Notification" in window && !!navigator.serviceWorker;
const subscribePush = async () => {
  const r = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(no, 8000, new Error("Service Worker fehlt")))]);
  const o = { userVisibleOnly: true, applicationServerKey: S.pushKey };
  try { return await r.pushManager.subscribe(o); }
  catch (e) { const old = await r.pushManager.getSubscription(); if (!old) throw e; await old.unsubscribe(); return r.pushManager.subscribe(o); } // Anmeldung mit altem Schlüssel
};
const tellPush = (s, neu) => { const { endpoint, keys } = s.toJSON(); return send({ t: "push", sub: { endpoint, ...keys }, neu }); };
const tellApns = async (ask) => { const a = await native("push", { ask }); return a && send({ t: "push", apns: a }); };
// Beim Start abgleichen: Das System kann die Anmeldung jederzeit erneuern oder wegwerfen.
async function checkPush(on) {
  if (!canPush()) return;
  if (NATIVE) return void (on && tellApns(false).catch(() => {}));
  try {
    let s = await (await registration())?.pushManager.getSubscription();
    if (!s && on && Notification.permission === "granted") s = await subscribePush();
    if (s) tellPush(s); else if (on) send({ t: "push", sub: null });
  } catch (e) { console.warn("Erinnerungen:", e); }
}
export async function setPush(on) {
  if (NATIVE) { if (!on) return void send({ t: "push", sub: null }); if (!(await tellApns(true))) throw new Error("verboten"); return; }
  if (!on) { send({ t: "push", sub: null }); await (await (await registration())?.pushManager.getSubscription())?.unsubscribe(); return; }
  if ((await Notification.requestPermission()) !== "granted") throw new Error("verboten");
  if (!tellPush(await subscribePush(), 1)) throw new Error("offline");
}

// Eigener Schlüssel nur für Siri
export const famKey = () => S.auth?.token.match(/^[0-9a-v]{16}\./)?.[0] || ""; // Kennung der Familie, steht vorn in jedem Schlüssel
export const siriKey = () => famKey() + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/[+/]/g, "x"); // nur Buchstaben und Ziffern, damit beim Einfügen nichts „verbessert“ wird

// ---------- Bilder ----------
const urls = new Map();
const auth = () => ({ Authorization: "Bearer " + S.auth.token });
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    for (const [max, q] of [[1400, 0.82], [1100, 0.7], [800, 0.6]]) {
      const f = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas"); c.width = Math.round(im.naturalWidth * f); c.height = Math.round(im.naturalHeight * f);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      const b = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
      if (b && b.size < 1_500_000) return b;
    }
    throw new Error("zu groß");
  } finally { URL.revokeObjectURL(url); }
}
export async function addImage(file) {
  const blob = await shrink(file), id = uid();
  await tx("img", "readwrite", (s) => s.put({ buf: blob, up: 1 }, id)).catch(() => {});
  urls.set(id, Promise.resolve(URL.createObjectURL(blob)));
  mem.set(id, blob);
  if (S.online) await uploadPending();
  return id;
}
const mem = new Map();       // Bilder, die noch hochgeladen werden müssen
async function uploadPending() {
  const keys = (await quiet(tx("img", "readonly", (s) => s.getAllKeys()))) || [], vals = (await quiet(tx("img", "readonly", (s) => s.getAll()))) || [];
  keys.forEach((k, i) => vals[i].up && !mem.has(k) && mem.set(k, vals[i].buf));
  for (const [id, blob] of [...mem]) {
    try {
      const r = await fetch("/api/img/" + id, { method: "PUT", headers: { ...auth(), "Content-Type": "image/jpeg" }, body: blob, signal: AbortSignal.timeout(25000) });
      if (r.status >= 500) return;
      if (!r.ok) S.onError?.("Ein Bild konnte nicht hochgeladen werden.");
      mem.delete(id);
      quiet(tx("img", "readwrite", (s) => s.put({ buf: blob }, id)));
    } catch { return; }
  }
}
export function imageUrl(id) {
  if (!urls.has(id)) {
    const p = (async () => {
      const hit = await quiet(tx("img", "readonly", (s) => s.get(id)));
      if (hit) return URL.createObjectURL(hit.buf);
      const r = await fetch("/api/img/" + id, { headers: auth() });
      if (!r.ok) throw new Error("Bild fehlt");
      const b = await r.blob();
      quiet(tx("img", "readwrite", (s) => s.put({ buf: b }, id)));
      return URL.createObjectURL(b);
    })();
    urls.set(id, p); p.catch(() => urls.delete(id));
  }
  return urls.get(id);
}
