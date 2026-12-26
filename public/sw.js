// Die App startet immer sofort vom Gerät, auch bei schlechtem Empfang. Eine neue Fassung wird im Hintergrund komplett geladen.
// Passt eine Datei nicht zu ihrer Prüfsumme (etwa mitten in einer Veröffentlichung), bleibt die alte Fassung, der nächste Start versucht es erneut.
const CACHE = "allorina-b394a08d0f"; // wird von version.mjs gesetzt
const FILES = {"/":"sha256-O6/AlJYeJvreRsWdo+Czu8br8fc3NrWbadhvdyyWF4E=","/style.css":"sha256-VHyL9lxj6/BC/XRdrn6hhB7Vd84mzFFMZZ5Z4jWH044=","/app.js":"sha256-OL5QCyurMGKWLfCY38jYT+Nh5GFQX8vICixccuw+bqc=","/store.js":"sha256-F1wTe/zSEMEFUivBYeXmUBIPckcUK5nwp/ZlqyD/DAc=","/smart.js":"sha256-GiRAlLZj0eFgGicDVistmo+jK5jiGMOHTz3ZY/kiHE0=","/add.js":"sha256-9IdsrnZxkBD4hVvE3gBx3y+fbdj1kDWkBqrpHiW5xcU=","/icons.js":"sha256-UGqD4N+e1/mQn4m4RpCgRsK7cex83ewZp0xQoN9tqck=","/vendor/preact.js":"sha256-cihOjpB5yHgXFF3xEQ906KKqBAsvw4SSLhjfy0b8H9c=","/vendor/qrcode.js":"sha256-6pHXEYpTlSiRcNqEi3xnWLmWFjv7zPMSWRq2WkkRt8A=","/manifest.webmanifest":"sha256-L+pYcMZb/rZQtK4b9ZIl3VYZMLw1XMh95qi4qYTwALI=","/icons/icon-192.png":"sha256-NT2inY7F7H2IZtDBpLPJ2Q+0cc2gPF4FfACynFy8sVg=","/icons/apple-touch-icon.png":"sha256-oKrbuvPkMTHn5b/+3+GVXn7lEz8ghS53g+/QdmPC23Q="};
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(Object.entries(FILES).map(([f, integrity]) => new Request(f, { cache: "reload", integrity }))))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.endsWith(".shortcut") || (e.request.mode === "navigate" && u.pathname !== "/")) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request.mode === "navigate" ? "/" : e.request)).then((hit) => hit || fetch(e.request)));
});
// Erinnerungen. iOS verlangt, dass jede Nachricht sichtbar wird, darum notfalls eine ohne Inhalt.
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data.json(); } catch {}
  if (typeof m.n === "number") navigator.setAppBadge?.(m.n).catch(() => {});
  e.waitUntil(self.registration.showNotification(m.title || "Allorina", { body: m.body || "Es gibt etwas Neues.", icon: "/icons/icon-192.png", lang: "de", data: { url: m.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", location.origin).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(async ([c]) => {
    if (!c) return clients.openWindow(url);
    c.postMessage({ go: new URL(url).hash || "#/" });
    return c.focus();
  }));
});
