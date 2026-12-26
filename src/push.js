// Web Push ohne Zusatzdienst: Uhrzeiten, Verschlüsselung (RFC 8291) und Absender-Nachweis (VAPID, RFC 8292).
const enc = new TextEncoder();
export const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { r.set(x, o); o += x.length; } return r; };

// ---------- Uhrzeit ----------
const ZONE = "Europe/Berlin", MORNING = "08:00"; // Aufgaben ohne Uhrzeit melden sich morgens
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
const offset = (ts) => { const p = Object.fromEntries(clock.formatToParts(ts).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ts; };
export function dueAt(due, time) {
  const [y, m, d] = due.split("-").map(Number), [h, min] = (time || MORNING).split(":").map(Number), t = Date.UTC(y, m - 1, d, h, min);
  return t - offset(t - offset(t)); // zweimal, damit es auch am Tag der Zeitumstellung stimmt
}

export const todayAt = (ts = Date.now()) => new Date(ts + offset(ts)).toISOString().slice(0, 10);

// ---------- Empfänger ----------
// Nur echte Push-Dienste. Sonst könnte ein Gerät den Server beliebige Adressen aufrufen lassen.
const HOSTS = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;
export function cleanSub(s, testOrigin) {
  try {
    const u = new URL(s.endpoint), pub = unb64(s.p256dh), auth = unb64(s.auth);
    const ok = (u.protocol === "https:" && !u.port && !u.username && HOSTS.test(u.hostname)) || (!!testOrigin && u.origin === testOrigin);
    return ok && u.href.length < 1000 && pub.length === 65 && pub[0] === 4 && auth.length === 16 ? { endpoint: u.href, p256dh: b64(pub), auth: b64(auth) } : null;
  } catch { return null; }
}

// iPhone-App: Kennung, die Apple der App gegeben hat. „dev“ sind Fassungen direkt aus Xcode.
export const cleanApns = (a) => (typeof a?.token === "string" && /^[0-9a-f]{64,200}$/i.test(a.token) ? { endpoint: "apns:" + a.token.toLowerCase(), p256dh: "", auth: a.dev ? "dev" : "" } : null);
const part = (o) => b64(enc.encode(JSON.stringify(o)));
const signed = async (key, head, claims) => { const t = part(head) + "." + part(claims); return t + "." + b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(t))); };
export async function apnsJwt(env) {
  const key = await crypto.subtle.importKey("pkcs8", unb64(env.APNS_KEY.replace(/-----[^-]+-----|\s|\\n/g, "")), EC, false, ["sign"]);
  return signed(key, { alg: "ES256", kid: env.APNS_KEY_ID }, { iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
}
async function toApple(sub, text, ttl, env, jwt) {
  const m = JSON.parse(text), base = env.APNS_TEST || `https://api.${sub.auth === "dev" ? "sandbox." : ""}push.apple.com`;
  const r = await fetch(`${base}/3/device/${sub.endpoint.slice(5)}`, { method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { authorization: "bearer " + (await jwt()), "apns-topic": env.APNS_TOPIC, "apns-push-type": "alert", "apns-priority": "10", "apns-expiration": String(Math.floor(Date.now() / 1000) + ttl) },
    body: JSON.stringify({ aps: { alert: { title: m.title, body: m.body }, sound: "default", badge: m.n }, url: m.url }) });
  const why = r.ok ? "" : await r.text();
  return /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(why) ? 410 : r.status;
}

// ---------- Versand ----------
const EC = { name: "ECDSA", namedCurve: "P-256" }, DH = { name: "ECDH", namedCurve: "P-256" };
export async function newKeys() {
  const k = await crypto.subtle.generateKey(EC, true, ["sign", "verify"]);
  return { pub: b64(await crypto.subtle.exportKey("raw", k.publicKey)), jwk: await crypto.subtle.exportKey("jwk", k.privateKey) };
}
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), len * 8));
async function seal(sub, text) {
  const theirs = unb64(sub.p256dh), mine = await crypto.subtle.generateKey(DH, true, ["deriveBits"]), pub = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, DH, false, []) }, mine.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), shared, join(enc.encode("WebPush: info\0"), theirs, pub), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, data); // Satzgröße 4096, Schlüssellänge 65
}
export async function deliver(sub, text, keys, contact, ttl = 43200, env = {}, apns) {
  if (sub.endpoint.startsWith("apns:")) return toApple(sub, text, ttl, env, apns);
  const key = await crypto.subtle.importKey("jwk", keys.jwk, EC, false, ["sign"]);
  const jwt = await signed(key, { typ: "JWT", alg: "ES256" }, { aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact });
  const r = await fetch(sub.endpoint, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), body: await seal(sub, text),
    headers: { Authorization: `vapid t=${jwt}, k=${keys.pub}`, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(ttl), Urgency: "high" } });
  await r.body?.cancel();
  return r.status;
}
