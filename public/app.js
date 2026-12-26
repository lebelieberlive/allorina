import { html, render, useState, useEffect, useLayoutEffect, useRef, useMemo, useErrorBoundary } from "/vendor/preact.js";
import { ICONS } from "/icons.js";
import { S, subscribe, all, get, change, boot, login, logout, uid, addImage, imageUrl, setPlace, send, canPush, setPush, siriKey, famKey, NATIVE, native } from "/store.js";
import { adder, isShop, isGoods, themeOf } from "/add.js";
import { CATS, CAT_ORDER, isDrogerie, categorize, norm, sameKey, today, addDays, dueLabel, nextDue, REPS, repLabel } from "/smart.js";

// ---------- Grundlagen ----------
const COLORS = { tomate: "Tomate", koralle: "Koralle", sonne: "Sonne", minze: "Minze", petrol: "Petrol", himmel: "Himmel", pflaume: "Pflaume", beere: "Beere" };
const KINDS = {
  einkauf: ["Einkauf", "shopping-basket", "Sortiert nach Supermarkt-Abteilung, merkt sich eure Produkte"],
  drogerie: ["Drogerie", "spray-can", "Für dm & Co., sortiert nach Regal"],
  aufgaben: ["Aufgaben", "list-checks", "Mit Terminen, Wiederholungen und Zuständigen"],
  packen: ["Packliste", "luggage", "Zum Abhaken und Wiederverwenden"],
  frei: ["Freie Liste", "sticky-note", "Wünsche, Ideen, was auch immer"],
};
const LIST_ICONS = ["shopping-basket", "spray-can", "list-checks", "house", "luggage", "sticky-note", "gift", "heart", "paw-print", "book-open", "hammer", "cake", "baby"];
const STARTER = {
  einkauf: ["Milch", "Brot", "Eier", "Butter", "Äpfel", "Bananen", "Nudeln", "Kaffee"],
  drogerie: ["Toilettenpapier", "Zahnpasta", "Duschgel", "Shampoo", "Spülmittel", "Waschmittel", "Taschentücher"],
  apotheke: ["Pflaster", "Ibuprofen", "Nasenspray", "Halsbonbons", "Salbe"],
  baumarkt: ["Schrauben", "Dübel", "Malerkrepp", "Kabelbinder", "Blumenerde"],
};
// Vorlagen für neue Listen: Name, Art, Symbol, Farbe, nur für mich
const TEMPLATES = [["Apotheke", "einkauf", "heart", "tomate"], ["Baumarkt", "einkauf", "hammer", "sonne"], ["Geschenke", "frei", "gift", "beere", true], ["Packliste", "packen", "luggage", "petrol"], ["Schule & Kita", "aufgaben", "book-open", "himmel"]];
const SMART = { heute: ["Heute", "sun", "himmel"], geplant: ["Geplant", "calendar-days", "tomate"], mir: ["Für mich", "user", "minze"], wichtig: ["Wichtig", "star", "sonne"] };
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const INAPP = NATIVE ? "#app" : ""; // öffnet in einem Fenster mit X, dort ist „Zurück“ überflüssig
const standalone = () => NATIVE || matchMedia("(display-mode: standalone)").matches || navigator.standalone;

const Icon = ({ n, fill }) => html`<svg class="ic" viewBox="0 0 24 24" fill=${fill ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[n] || "" }}></svg>`;
const Btn = ({ icon, label, fill, ...p }) => html`<button type="button" class="ib" aria-label=${label} title=${label} ...${p}><${Icon} n=${icon} fill=${fill} /></button>`;
const me = () => S.auth?.me;
const members = () => all("member").sort((a, b) => a.name.localeCompare(b.name));
const nameOf = (id) => (id === me() ? "dir" : S.view.get("member/" + id)?.name || "jemand");
const Avatar = ({ id, live }) => { const m = S.view.get("member/" + id); return m ? html`<span class=${"av c-" + m.color + (live ? " live" : "")} title=${m.name + (live ? " ist gerade da" : "")}>${m.name.slice(0, 1).toUpperCase()}</span>` : null; };
const vibrate = (n) => { try { navigator.vibrate?.(n); } catch {} };
const go = (h) => { location.hash = h; };
const reveal = (el) => el && requestAnimationFrame(() => el.scrollIntoView({ block: "end", behavior: CALM.matches ? "auto" : "smooth" }));

// ---------- Bewegung ----------
const CALM = matchMedia("(prefers-reduced-motion: reduce)"), WIDE = matchMedia("(min-width: 860px)");
const EASE = "cubic-bezier(.32,.72,0,1)"; // Kurve, mit der iOS Fenster und Seiten schiebt
// Verlauf mitführen: „Zurück“ geht wirklich zurück, statt neue Schritte anzuhäufen.
const trail = [location.hash || "#/"];
addEventListener("hashchange", () => { const h = location.hash || "#/"; if (trail.at(-2) === h) trail.pop(); else trail.push(h); });
const up = (h) => { if (trail.at(-2) === h) history.back(); else { trail.pop(); location.replace(h); } };
// Wischt das System selbst schon zurück (iOS, Android), nicht noch einmal animieren.
let systemMoved = false; addEventListener("popstate", (e) => { systemMoved = !!e.hasUAVisualTransition; });
document.addEventListener("touchstart", () => {}, { passive: true }); // schaltet :active in Safari frei

// Tick beim Abhaken: Android vibriert, iOS tickt beim Umlegen eines (unsichtbaren) Schalters.
let ticker;
function tick() {
  if (NATIVE) return void native("tick").catch(() => {});
  if (navigator.vibrate) return vibrate(10);
  if (!ticker) { ticker = document.createElement("label"); ticker.className = "ticker"; ticker.setAttribute("aria-hidden", "true"); ticker.innerHTML = '<input type="checkbox" switch tabindex="-1">'; document.body.append(ticker); }
  ticker.click();
}

const played = (a, ms) => Promise.race([a.finished.catch(() => {}), new Promise((r) => setTimeout(r, ms + 80))]);
// Fenster, das von unten kommt, sich mit dem Finger wegziehen lässt und beim Schließen wieder hinausgleitet.
const open = [];
const dismiss = () => open.at(-1)?.() || Promise.resolve();
function useSheet(ref, onClose) {
  const cb = useRef(); cb.current = onClose;
  const hide = useRef();
  useLayoutEffect(() => {
    const el = ref.current, dialog = el.tagName === "DIALOG", pop = el.classList.contains("pop"); let busy = false, y0, x0, t0, dy = 0, drag = false, may = false;
    const shade = (from, to, ms) => dialog ? el.animate([{ opacity: from }, { opacity: to }], { duration: ms, pseudoElement: "::backdrop", fill: "forwards" }) : el.previousElementSibling?.animate([{ opacity: from }, { opacity: to }], { duration: ms, fill: "forwards" });
    const close = (hide.current = async () => {
      if (busy) return; busy = true;
      if (!CALM.matches && el.isConnected) {
        const ms = pop ? 150 : 280, small = pop || (WIDE.matches && dialog);
        const end = small ? { transform: pop ? "scale(.7)" : "scale(.96)", opacity: 0 } : { transform: WIDE.matches ? "translateX(100%)" : "translateY(100%)" };
        try { shade(Math.max(0, 1 - dy / el.offsetHeight), 0, ms); } catch {}
        await played(el.animate([{ transform: dy ? `translateY(${dy}px)` : "none", opacity: 1 }, { opacity: 1, ...end }], { duration: ms, easing: EASE, fill: "forwards" }), ms);
      }
      cb.current();
    });
    open.push(close);
    const start = (e) => {
      if (e.touches.length > 1 || pop || WIDE.matches) { may = false; return; }
      const box = e.target.closest(".sheet-in,.dscroll");
      may = !e.target.closest("textarea:focus,input:focus,.nodrag") && (!box || box.scrollTop <= 0 || !!e.target.closest("header"));
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = e.timeStamp; dy = 0; drag = false;
    };
    const move = (e) => {
      if (!may) return;
      const y = e.touches[0].clientY - y0, x = e.touches[0].clientX - x0;
      if (!drag) { if (Math.abs(x) > 8 || y < -4) { may = false; return; } if (y < 6) return; drag = true; }
      if (e.cancelable) e.preventDefault();
      dy = Math.max(0, y - 6); el.style.transform = `translateY(${dy}px)`;
    };
    const stop = (e) => {
      if (!drag) return; drag = may = false;
      const fast = dy / Math.max(1, e.timeStamp - t0) > 0.6; el.style.transform = "";
      if (dy > el.offsetHeight * 0.3 || (fast && dy > 24)) return close();
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 320, easing: EASE }); dy = 0;
    };
    el.addEventListener("touchstart", start, { passive: true }); el.addEventListener("touchmove", move, { passive: false }); el.addEventListener("touchend", stop); el.addEventListener("touchcancel", stop);
    return () => { open.splice(open.indexOf(close), 1); };
  }, []);
  return () => hide.current();
}
// Verschieben sich Einträge, gleiten sie an ihren neuen Platz; neue blenden sich ein.
function useGlide(ref) {
  const was = useRef(null);
  useLayoutEffect(() => {
    const now = new Map(), els = [...ref.current.querySelectorAll("[data-k]")];
    for (const el of els) now.set(el.dataset.k, el.offsetTop);
    const old = was.current; was.current = now;
    if (!old || CALM.matches || document.hidden || els.length > 400) return;
    const shift = (el) => (old.has(el.dataset.k) ? old.get(el.dataset.k) - now.get(el.dataset.k) : 0);
    for (const el of els) {
      const g = el.matches(".row") && el.closest(".group[data-k]"), d = shift(el) - (g ? shift(g) : 0);
      if (!old.has(el.dataset.k)) el.animate([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE });
      else if (Math.abs(d) > 1) el.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 400, easing: EASE });
    }
  });
}
// Merkt sich die Leseposition und blendet die Kopfleiste ein, sobald Inhalt darunter liegt.
const spots = {};
function useScroll(key) {
  const ref = useRef();
  const mark = () => { const e = ref.current; spots[key] = e.scrollTop; const d = e.parentElement.dataset; e.scrollTop > 6 ? (d.under = 1) : delete d.under; e.scrollTop > 44 ? (d.mini = 1) : delete d.mini; };
  useLayoutEffect(() => { ref.current.scrollTop = spots[key] || 0; mark(); }, []);
  return [ref, mark, () => ref.current.scrollTo({ top: 0, behavior: "smooth" })];
}

let showToast = () => {};
const toast = (text, undo) => showToast({ text, undo, k: Math.random() });
S.onError = (e) => toast(e);
async function clip(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { const t = document.createElement("textarea"); t.value = text; (document.querySelector("dialog[open]") || document.body).append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok; }
}
const copy = async (text) => toast((await clip(text)) ? "Kopiert" : "Kopieren ging nicht. Bitte lange auf den Text tippen.");
async function share(data) {
  if (navigator.share) { try { await navigator.share(data); return; } catch (e) { if (e.name === "AbortError") return; } }
  copy([data.text, data.url].filter(Boolean).join("\n"));
}

// ---------- Logik für Einträge ----------
const { lists, learnId, twinsOf, bump, plan, add } = adder({ all, get, change, uid, me: () => S.auth?.me });
const tidy = (l, i) => { if (isGoods(l)) for (const t of twinsOf(l, i.title)) if (t.done && t.id !== i.id) change("item", t.id, { deleted: Date.now() }); };
const catOf = (i) => i.cat || "sonst";
function addItems(text, target, extra) {
  const { items, names, already, undo } = add(text, target, extra), n = Object.entries(names);
  if (already.length && items.length === 1) return toast(already[0].qty ? `${already[0].title}: jetzt ${already[0].qty}` : `${already[0].title} steht schon drauf`);
  if (n.length && (!target || items.length > 1)) toast(n.map(([l, t]) => `${t.length > 2 ? t.length + " Einträge" : t.join(", ")} → ${l}`).join(" · "), undo);
}
function toggle(i) {
  tick();
  if (!i.done && i.rep) {
    const due = nextDue(i.due, i.rep);
    change("item", i.id, { due, day: null, steps: i.steps?.map((s) => ({ ...s, d: 0 })) ?? null });
    toast(`Erledigt. Nächstes Mal: ${dueLabel(due)}`, () => change("item", i.id, { due: i.due ?? null, day: i.day ?? null, steps: i.steps ?? null }));
    return;
  }
  change("item", i.id, i.done ? { done: 0, doneBy: null } : { done: Date.now(), doneBy: me() });
  const l = get("list", i.list);
  if (!i.done) tidy(l, i);
  if (!i.done && isShop(l) && !all("item").some((x) => x.list === i.list && !x.done && x.id !== i.id)) toast("Alles im Wagen!");
}
function remove(i) { change("item", i.id, { deleted: Date.now() }); toast(`„${i.title}" gelöscht`, () => change("item", i.id, { deleted: 0 })); }
const smartItems = (key) => {
  const t = today(), open = all("item").filter((i) => !i.done && S.view.get("list/" + i.list));
  if (key === "heute") return open.filter((i) => ((i.due && i.due <= t) || i.day === t) && (!i.who || i.who === me()));
  if (key === "geplant") return open.filter((i) => i.due);
  if (key === "mir") return open.filter((i) => i.who === me());
  return open.filter((i) => i.star);
};
const byTask = (a, b) => (b.star || 0) - (a.star || 0) || (a.due || "9").localeCompare(b.due || "9") || (a.time || "99").localeCompare(b.time || "99") || (a.created || 0) - (b.created || 0);

// ---------- Bausteine ----------
// Textfeld, das beim Tippen nicht von fremden Änderungen überschrieben wird und auch beim Schließen speichert.
function Field({ value, onSave, multi, ...p }) {
  const ref = useRef(), cur = useRef({}), focus = useRef(false);
  cur.current.onSave = onSave; cur.current.value = value || "";
  const commit = () => { const el = cur.current.el; if (el && focus.current && el.value.trim() !== cur.current.value) cur.current.onSave(el.value.trim()); };
  const grow = () => { const e = ref.current; if (multi && e) { e.style.height = "auto"; e.style.height = e.scrollHeight + "px"; } };
  useLayoutEffect(() => { cur.current.el = ref.current; if (!focus.current) { ref.current.value = value || ""; grow(); } }, [value]);
  useEffect(() => { addEventListener("pagehide", commit); return () => { removeEventListener("pagehide", commit); commit(); }; }, []);
  const ev = { ref, onFocus: () => (focus.current = true), onBlur: () => { commit(); focus.current = false; if (!ref.current?.value.trim()) ref.current.value = cur.current.value; }, onInput: grow, onKeyDown: (e) => { if (e.key === "Enter" && multi !== "lines") { e.preventDefault(); e.target.blur(); } } };
  return multi ? html`<textarea rows="1" ...${ev} ...${p}></textarea>` : html`<input ...${ev} ...${p} />`;
}
function Sheet({ title, onClose, children, cls = "" }) {
  const ref = useRef(), close = useSheet(ref, onClose);
  useLayoutEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return html`<dialog autofocus ref=${ref} class=${"sheet " + cls} aria-label=${title} onCancel=${(e) => { e.preventDefault(); close(); }} onClick=${(e) => e.target === ref.current && close()}>
    <div class="sheet-in"><header><h2>${title}</h2><button type="button" class="shut" aria-label="Schließen" onClick=${close}><${Icon} n="x" /></button></header>${children}</div></dialog>`;
}
const Disc = ({ n, c, children }) => html`<i class=${"disc c-" + c}>${children || html`<${Icon} n=${n} />`}</i>`;
const Chev = () => html`<svg class="chev" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" /></svg>`;
const Cell = ({ icon, c, label, children }) => html`<label class="cell">${icon && html`<${Disc} n=${icon} c=${c} />`}<span>${label}</span>${children}</label>`;
const Toggle = ({ icon, c, label, on, onClick }) => html`<button type="button" class="cell" role="switch" aria-checked=${!!on} onClick=${() => { tick(); onClick(); }}><${Disc} n=${icon} c=${c} /><span>${label}</span><i class="switch"></i></button>`;
const switchPush = (on, say = toast) => {
  if (!S.online) return say("Dafür brauchst du eine Verbindung.");
  say === toast || say("");
  setPush(on).catch((e) => {
    const why = e.message === "verboten" ? "nicht erlaubt" : `${e.name}: ${e.message}`; send({ t: "push", sub: null, fehler: why });
    say(e.message === "verboten" ? "Bitte erlaube Allorina die Mitteilungen in den Einstellungen des Geräts." : `Das hat nicht geklappt. Bitte versuch es gleich noch einmal. (${why})`);
  });
};
function Reminders() {
  const [err, setErr] = useState(""), [probe, setProbe] = useState(false);
  const no = !canPush() && (NATIVE ? "Mitteilungen sind für die iPhone-App noch nicht freigeschaltet." : IOS && !standalone() ? "Auf dem iPhone geht das nur in der App auf dem Home-Bildschirm." : "Dieser Browser kann keine Mitteilungen anzeigen.");
  return html`<fieldset><legend>Erinnerungen</legend><div class="card">${no ? html`<p class="cell">${no}</p>` : html`<${Toggle} icon="bell" c="tomate" label="Auf diesem Gerät" on=${S.push} onClick=${() => switchPush(!S.push, setErr)} />${S.push && html`<button type="button" class="cell" disabled=${probe || !S.online} onClick=${() => { send({ t: "probe" }); setProbe(true); setTimeout(() => setProbe(false), 8000); }}><${Disc} n="smartphone" c="grau" /><span>${probe ? "Kommt in 5 Sekunden, du kannst das Handy sperren" : "Probe-Meldung senden"}</span></button>`}`}</div>
    ${err && html`<p class="hint warn" role="alert">${err}</p>`}
    ${!no && html`<p class="hint">Bei fälligen Aufgaben, wenn dir jemand etwas zuteilt oder im Laden fragt, ob noch was fehlt. Mit Uhrzeit pünktlich, sonst morgens um 8 Uhr.</p>`}</fieldset>`;
}
const APPLE = IOS || /Macintosh/.test(navigator.userAgent);
function Siri() {
  const [step, setStep] = useState(0), [err, setErr] = useState("");
  const start = async () => {
    setErr("");
    if (!S.online) return setErr("Dafür brauchst du eine Verbindung.");
    const key = siriKey(); // entsteht hier, damit er sofort in die Zwischenablage darf
    if (!(await clip(key)) || !send({ t: "siri", key })) return setErr("Kopieren ging nicht. Bitte versuch es noch einmal.");
    setStep(1);
  };
  if (NATIVE) return html`<fieldset><legend>Siri</legend><div class="card"><div class="cell"><${Disc} n="mic" c="pflaume" /><span>„Hey Siri, Einkauf mit Allorina“<small>Danach sagen, was auf die Liste soll, zum Beispiel „Milch und Brot“</small></span></div></div><p class="hint">Siri kann nur Einträge hinzufügen, nichts lesen oder löschen.</p></fieldset>`;
  if (!APPLE || (IOS && !standalone())) return null;
  return html`<fieldset><legend>Siri</legend>${S.siri?.used && !step ? html`<div class="card"><div class="cell"><${Disc} n="mic" c="pflaume" /><span>Eingerichtet<small>Zuletzt benutzt: ${new Date(S.siri.used).toLocaleDateString("de-DE", { day: "numeric", month: "long" })}</small></span></div>
      <button type="button" class="cell" onClick=${start}><span>Neu einrichten</span></button><button type="button" class="cell danger" disabled=${!S.online} onClick=${() => send({ t: "siri", key: null })}><span>Siri trennen</span></button></div>`
    : html`<ol class="card todo"><li class="cell"><i class="av">1</i><span>Schlüssel für Siri mitnehmen<button type="button" class="primary" onClick=${start}><${Icon} n=${step ? "check" : "copy"} />${step ? "Kopiert" : "Siri-Schlüssel kopieren"}</button></span></li>
      <li class="cell"><i class="av">2</i><span>Kurzbefehl hinzufügen und dort den Schlüssel einsetzen${step > 0 && html`<small>${IOS ? "Gleich auf „In Kurzbefehle öffnen“ tippen. Allorina danach einmal ganz schließen und neu öffnen." : "Die geladene Datei per Doppelklick öffnen."}</small><a class="primary" href="/Allorina.shortcut"><${Icon} n="plus" />Kurzbefehl holen</a>`}</span></li>
      <li class="cell"><i class="av">3</i><span>Sag <b>„Hey Siri, auf die Liste“</b> und dann zum Beispiel <b>„Milch und Brot“</b><small>Beim ersten Mal auf „Erlauben“ tippen.</small></span></li></ol>`}
    ${err && html`<p class="hint warn" role="alert">${err}</p>`}
    <p class="hint">Der Schlüssel kann nur Einträge hinzufügen, nichts lesen oder löschen. Sperrst du dieses Gerät, gilt er nicht mehr.</p></fieldset>`;
}
function Photo({ id, ...p }) {
  const [src, set] = useState(null), [bad, setBad] = useState(false);
  useEffect(() => {
    let on = true, t, n = 0; set(null); setBad(false);
    const load = () => imageUrl(id).then((u) => on && (set(u), setBad(false)), () => { if (on) { setBad(true); if (n++ < 5) t = setTimeout(load, 4000 * n); } });
    load(); return () => { on = false; clearTimeout(t); };
  }, [id]);
  return src ? html`<img src=${src} alt="" ...${p} />` : html`<span class=${"ph " + (bad ? "bad" : "")} ...${p}><${Icon} n="image" /></span>`;
}
function Swatches({ value, onPick }) {
  return html`<div class="swatches card" role="radiogroup" aria-label="Farbe">${Object.entries(COLORS).map(([k, n]) => html`<button type="button" key=${k} role="radio" aria-checked=${value === k} aria-label=${n} title=${n} class=${"sw c-" + k} onClick=${() => onPick(k)}>${value === k && html`<${Icon} n="check" />`}</button>`)}</div>`;
}

// ---------- Eingabezeile ----------
function AddBar({ target, extra, placeholder }) {
  const [text, set] = useState(""), ref = useRef();
  const preview = useMemo(() => (text.trim() ? plan(text, target) : []), [text, target?.id]);
  const submit = (e) => { e?.preventDefault(); if (!text.trim()) return; addItems(text, target, extra); set(""); ref.current.focus(); };
  useLayoutEffect(() => { const e = ref.current; e.style.height = "auto"; e.style.height = Math.min(e.scrollHeight, 140) + "px"; }, [text]);
  const box = useRef();
  useLayoutEffect(() => { box.current.parentElement.style.setProperty("--addh", box.current.offsetHeight + "px"); });
  const bits = (i) => [i.qty, i.due && dueLabel(i.due), i.time, i.rep && repLabel(i.rep), i.who && "für " + nameOf(i.who), i.star && "wichtig"].filter(Boolean).join(" · ");
  const useful = preview.length > 1 || preview.some((i) => !target || bits(i));
  return html`<form class="add" ref=${box} onSubmit=${submit}>
    ${useful && html`<div class="preview" aria-live="polite">${preview.slice(0, 12).map((i, k) => html`<span key=${k}><b>${i.title}</b>${bits(i) && html` <em>${bits(i)}</em>`}${!target && html` <span class=${"to c-" + i.to.color}>${i.to.name}</span>`}</span>`)}${preview.length > 12 && html`<span>+ ${preview.length - 12}</span>`}</div>`}
    <div class="addrow">
      <textarea ref=${ref} rows="1" enterkeyhint="done" autocomplete="off" aria-label=${placeholder} placeholder=${placeholder} value=${text} onInput=${(e) => set(e.target.value)}
        onKeyDown=${(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) submit(e); }}></textarea>
      <button class="go" aria-label="Hinzufügen" onPointerDown=${(e) => e.preventDefault()} disabled=${!text.trim()}><${Icon} n="plus" /></button>
    </div></form>`;
}

// ---------- Eintrag ----------
function Row({ i, base, showList, ghost, onToggle }) {
  const l = S.view.get("list/" + i.list), late = i.due && !i.done && i.due < today();
  const steps = i.steps?.length ? `${i.steps.filter((s) => s.d).length} von ${i.steps.length}` : null;
  const meta = [showList && l?.name, i.note && i.note.split("\n")[0]].filter(Boolean);
  const ref = useRef(), cur = useRef(); cur.current = { i, onToggle: onToggle || toggle };
  useEffect(() => swipe(ref.current, cur), []);
  return html`<li ref=${ref} data-k=${i.id} class=${"row" + (i.done || ghost ? " done" : "")}>
    <div class="under" aria-hidden="true"><span class=${"yes c-" + (l?.color || "himmel")}><${Icon} n=${i.done ? "refresh-cw" : "check"} /></span><button type="button" tabindex="-1" class="mark"><${Icon} n="star" fill=${!i.star} /></button><button type="button" tabindex="-1" class="kill"><${Icon} n="trash-2" /></button></div>
    <div class="face"><button type="button" class=${"check c-" + (l?.color || "himmel")} role="checkbox" aria-checked=${!!(i.done || ghost)} aria-label=${i.title + " abhaken"} onClick=${() => (onToggle || toggle)(i)}><svg viewBox="0 0 26 26" aria-hidden="true"><path d="M7 13.5l4.2 4.3L19.5 8.6" /></svg></button>
    <a class="body" href=${base + "/" + i.id}>
      <span class="t"><span class="tt">${i.title}</span>${i.qty && html`<span class="qty">${i.qty}</span>`}</span>
      ${(meta.length > 0 || i.due || steps || i.rep) && html`<span class="meta">${i.due && html`<span class=${late ? "late" : ""}>${dueLabel(i.due)}${i.time ? ", " + i.time : ""}</span>`}${i.rep && html`<span class="rep"><${Icon} n="repeat" />${repLabel(i.rep)}</span>`}${steps && html`<span>${steps}</span>`}${meta.map((m) => html`<span class="cut">${m}</span>`)}</span>`}
    </a>
    ${i.who && html`<${Avatar} id=${i.who} />`}
    ${i.img && html`<a class="thumb" href=${base + "/" + i.id} aria-label=${"Foto von " + i.title}><${Photo} id=${i.img} /></a>`}
    ${!i.done && html`<${Btn} icon="star" label=${i.star ? "Nicht mehr wichtig" : "Wichtig"} fill=${i.star} aria-pressed=${!!i.star} class=${"ib star" + (i.star ? " on" : "")} onClick=${() => change("item", i.id, { star: i.star ? 0 : 1 })} />`}
  </div></li>`;
}
// Wischen: nach rechts hakt ab, nach links zeigt Stern und Löschen, ganz durchgezogen löscht (mit Rückgängig).
let shutRow = null;
document.addEventListener("touchstart", (e) => { if (shutRow && !shutRow.el.contains(e.target)) shutRow(); }, { passive: true });
function swipe(el, cur) {
  const face = el.querySelector(".face"), REST = -136; let x0, y0, t0, from = 0, x = 0, on = 0, armed = false, eat = false;
  const put = (v) => { x = v; face.style.transform = v ? `translateX(${v}px)` : ""; el.classList.toggle("left", v < 0); el.classList.toggle("right", v > 0); };
  const glide = (to, ms = 340) => { const a = x; put(to); el.classList.toggle("left", to < 0 || a < 0); el.classList.toggle("right", to > 0 || a > 0); const an = face.animate([{ transform: `translateX(${a}px)` }, { transform: to ? `translateX(${to}px)` : "none" }], { duration: CALM.matches ? 1 : ms, easing: EASE }); return played(an, ms).then(() => { if (!x && !on) el.classList.remove("left", "right"); }); };
  const shut = () => { if (x) glide(0); if (shutRow === shut) shutRow = null; }; shut.el = el;
  const gone = async () => { shutRow = null; await glide(-el.offsetWidth, 220); remove(cur.current.i); };
  const arm = (v) => { if (armed !== v) { armed = v; el.classList.toggle("armed", v); if (v) tick(); } };
  const start = (e) => { on = 0; if (e.touches.length > 1 || e.touches[0].clientX < 26) { on = -1; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = e.timeStamp; from = x; eat = false; };
  const move = (e) => {
    if (on < 0) return; const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (!on) { if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { on = -1; return; } if (Math.abs(dx) < 9) return; on = 1; eat = true; x0 += Math.sign(dx) * 9; if (shutRow && shutRow !== shut) shutRow(); return; }
    if (e.cancelable) e.preventDefault();
    let v = from + dx; const w = el.offsetWidth; if (v > 96) v = 96 + (v - 96) * 0.3; put(v); arm(v > 72 || v < -w * 0.58);
  };
  const end = (e) => {
    if (on !== 1) return; on = 0; const v = (x - from) / Math.max(1, e.timeStamp - t0), was = armed; armed = false; el.classList.remove("armed");
    if (was && x < 0) return gone();
    if (was) { glide(0); shutRow = null; return cur.current.onToggle(cur.current.i); }
    if (x < 0 && (x < REST / 2 || v < -0.4) && v < 0.4) { glide(REST); shutRow = shut; } else shut();
  };
  el.addEventListener("touchstart", start, { passive: true }); el.addEventListener("touchmove", move, { passive: false }); el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
  el.addEventListener("click", (e) => {
    if (e.target.closest(".kill")) return gone();
    if (e.target.closest(".mark")) { const { i } = cur.current; shut(); return change("item", i.id, { star: i.star ? 0 : 1 }); }
    if (eat || x) { eat = false; e.preventDefault(); e.stopPropagation(); shut(); }
  }, true);
  return () => { if (shutRow === shut) shutRow = null; };
}
// Abgehaktes bleibt kurz stehen, damit man den Haken sieht und sich nicht vertippt.
function useLinger() {
  const [held, set] = useState({});
  const timers = useRef([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const onToggle = (i) => {
    if (!i.done && !i.rep) { set((h) => ({ ...h, [i.id]: 1 })); timers.current.push(setTimeout(() => set(({ [i.id]: _, ...h }) => h), 650)); }
    else set(({ [i.id]: _, ...h }) => h);
    toggle(i);
  };
  return [held, onToggle];
}

// ---------- Listenansicht ----------
function ListView({ list, base }) {
  const [held, onToggle] = useLinger();
  const [shop, setShop] = useState(false), [showDone, setDone] = useState(false), [edit, setEdit] = useState(false), [menu, setMenu] = useState(false);
  useEffect(() => { setPlace(list.id); return () => setPlace(null); }, [list.id]);
  useEffect(() => {
    if (!shop) return; let lock, on = true;
    const get = () => !document.hidden && navigator.wakeLock?.request("screen").then((l) => (on ? (lock = l) : l.release()), () => {});
    get(); document.addEventListener("visibilitychange", get);
    return () => { on = false; document.removeEventListener("visibilitychange", get); lock?.release().catch(() => {}); };
  }, [shop]);
  const items = all("item").filter((i) => i.list === list.id);
  const open = items.filter((i) => !i.done || held[i.id]), done = items.filter((i) => i.done && !held[i.id]).sort((a, b) => b.done - a.done);
  const left = items.filter((i) => !i.done).length;
  const groups = [];
  if (isShop(list)) for (const c of [...new Set([...(list.kind === "drogerie" ? CAT_ORDER.filter(isDrogerie) : []), ...CAT_ORDER])]) { const g = open.filter((i) => (CATS[i.cat] ? i.cat : "sonst") === c).sort((a, b) => a.title.localeCompare(b.title, "de")); if (g.length) groups.push([CATS[c], g]); }
  else if (open.length) groups.push([null, open.sort(list.kind === "packen" ? (a, b) => (a.created || 0) - (b.created || 0) : byTask)]);
  const here = [...new Set(S.here.filter((h) => h.l === list.id && h.m !== me()).map((h) => h.m))];
  const sug = useMemo(() => {
    if (!isShop(list)) return [];
    const on = new Set(items.filter((i) => !i.done).map((i) => sameKey(i.title)));
    const known = all("learn").filter((k) => k.list === list.id).sort((a, b) => (b.n || 0) - (a.n || 0) || (b.last || 0) - (a.last || 0)).map((k) => k.name);
    return [...new Map([...known, ...(known.length < 8 ? STARTER[themeOf(list)] || STARTER[list.kind] : [])].map((n) => [sameKey(n), n]).reverse()).entries()].reverse().filter(([k]) => !on.has(k)).map(([, n]) => n).slice(0, 10);
  }, [S.view]);
  const asText = () => `${list.name}\n` + open.map((i) => `- ${i.title}${i.qty ? ` (${i.qty})` : ""}`).join("\n");
  const clear = () => { const t = Date.now(), ids = done.map((i) => i.id); ids.forEach((id) => change("item", id, { deleted: t })); toast(`${ids.length} erledigte entfernt`, () => ids.forEach((id) => change("item", id, { deleted: 0 }))); };
  const reuse = () => { const ids = done.map((i) => i.id); ids.forEach((id) => change("item", id, { done: 0, doneBy: null })); };
  const act = (f) => () => dismiss().then(f);
  const [box, mark, top] = useScroll(list.id); useGlide(box);
  return html`<section class=${"view c-" + list.color + (shop ? " shop" : "")}>
    <header class="bar"><a class="ib back" href="#/" aria-label="Zurück zur Übersicht" onClick=${(e) => { e.preventDefault(); up("#/"); }}><${Icon} n="chevron-left" /></a>
      <button type="button" class="mini" tabindex="-1" aria-hidden="true" onClick=${top}>${list.name}</button>
      ${here.map((m) => html`<${Avatar} key=${m} id=${m} live />`)}
      ${isShop(list) && html`<button type="button" class="pill" aria-pressed=${shop} onClick=${() => setShop(!shop)}><${Icon} n=${shop ? "check" : "shopping-cart"} />${shop ? "Fertig" : "Einkaufen"}</button>`}
      <${Btn} icon="ellipsis" label="Mehr" aria-haspopup="menu" onClick=${() => setMenu(true)} />
    </header>
    <div class="scroll" ref=${box} onScroll=${mark}><div class="fill">
      <div class="hero"><h1>${list.name}</h1>
      <p>${left ? `${left} offen` : items.length ? "Alles erledigt" : "Noch leer"}${left && done.length ? `, ${done.length} erledigt` : ""}${Array.isArray(list.members) ? html` · <${Icon} n="lock" /> ${list.members.length === 1 ? "nur für dich" : `mit ${list.members.filter((m) => m !== me()).map(nameOf).join(", ")}`}` : ""}${here.length ? ` · ${here.map(nameOf).join(" und ")} ${here.length > 1 ? "sind" : "ist"} gerade hier` : ""}</p>
      ${shop && html`<div class="prog" aria-hidden="true"><i style=${{ transform: `scaleX(${items.length ? (items.length - left) / items.length : 0})` }}></i></div>`}
      ${shop && members().some((m) => m.id !== me() && (!Array.isArray(list.members) || list.members.includes(m.id))) && html`<button type="button" class="pill ask" disabled=${!S.online} onClick=${() => { vibrate(8); send({ t: "laden", list: list.id }); }}><${Icon} n="bell" />Fragen, ob noch was fehlt</button>`}</div>
      ${sug.length > 0 && !shop && html`<div class="sug" aria-label="Vorschläge">${sug.map((n) => html`<button type="button" key=${n} onClick=${() => { vibrate(8); addItems(n, list); }}><${Icon} n="plus" />${n}</button>`)}</div>`}
      ${groups.map(([n, g]) => html`<div class="group" key=${n || "alle"} data-k=${"g:" + (n || "alle")}>${n && html`<h2>${n}</h2>`}<ul class="card">${g.map((i) => html`<${Row} key=${i.id} i=${i} base=${base} ghost=${held[i.id]} onToggle=${onToggle} />`)}</ul></div>`)}
      ${!open.length && html`<div class="empty"><${Icon} n=${items.length ? "check" : list.icon || "sticky-note"} /><p>${items.length ? "Alles erledigt." : isShop(list) ? "Tippe unten los, zum Beispiel „2 l Milch, Brot und Eier“. Auch ein ganzes Rezept lässt sich einfügen." : "Tippe unten los, zum Beispiel „Müll raus jeden Montag 18 Uhr“."}</p></div>`}
      ${done.length > 0 && html`<div class="group donebox" data-k="g:done"><button type="button" class="fold" aria-expanded=${showDone} onClick=${() => setDone(!showDone)}><${Icon} n="chevron-down" />Erledigt<b>${done.length}</b></button>
        ${showDone && html`<ul class="card">${done.slice(0, 200).map((i) => html`<${Row} key=${i.id} i=${i} base=${base} onToggle=${onToggle} />`)}</ul>`}
        ${showDone && html`<button type="button" class="text" onClick=${clear}><${Icon} n="eraser" />Erledigte entfernen</button>`}</div>`}
    </div></div>
    ${!shop && html`<${AddBar} key=${list.id} target=${list} placeholder=${isShop(list) ? "Was fehlt?" : "Neuer Eintrag"} />`}
    ${menu && html`<${Sheet} title=${list.name} cls="pop" onClose=${() => setMenu(false)}><div class="menu">
      <button onClick=${act(() => setEdit(true))}><${Icon} n="pencil" />Bearbeiten und teilen</button>
      <button onClick=${act(() => share({ title: list.name, text: asText() }))}><${Icon} n="share-2" />Als Text verschicken</button>
      ${done.length > 0 && html`<button onClick=${act(reuse)}><${Icon} n="refresh-cw" />Alle wieder öffnen</button><button onClick=${act(clear)}><${Icon} n="eraser" />Erledigte entfernen</button>`}
      <button class="danger" onClick=${act(() => { change("list", list.id, { deleted: Date.now() }); up("#/"); toast(`„${list.name}“ gelöscht`, () => change("list", list.id, { deleted: 0 })); })}><${Icon} n="trash-2" />Liste löschen</button></div><//>`}
    ${edit && html`<${ListEdit} list=${list} onClose=${() => setEdit(false)} />`}
  </section>`;
}

function SmartView({ k, base }) {
  const [held, onToggle] = useLinger();
  useEffect(() => setPlace(null), []);
  const t = today(), items = [...new Map([...smartItems(k), ...all("item").filter((i) => held[i.id])].map((i) => [i.id, i])).values()].sort(byTask);
  let groups;
  if (k === "heute") groups = [["Überfällig", items.filter((i) => i.due && i.due < t && i.day !== t)], ["Heute dran", items.filter((i) => !(i.due && i.due < t && i.day !== t))]];
  else if (k === "geplant") { const m = new Map(); for (const i of items.sort((a, b) => (a.due || "").localeCompare(b.due || ""))) { const n = i.due < t ? "Überfällig" : dueLabel(i.due); m.set(n, [...(m.get(n) || []), i]); } groups = [...m]; }
  else groups = [[null, items]];
  const doneToday = k === "heute" ? all("item").filter((i) => i.done && i.doneBy === me() && new Date(i.done).toDateString() === new Date().toDateString()).length : 0;
  const empty = { heute: "Heute ist nichts dran. Öffne einen Eintrag und tippe auf „Für heute vormerken“, wenn du etwas vorhast.", geplant: "Noch keine Termine. Schreib einfach „Zahnarzt Freitag 14 Uhr“.", mir: "Dir ist gerade nichts zugeteilt.", wichtig: "Noch nichts mit Stern markiert." }[k];
  const extra = { heute: { day: t }, mir: { who: me() }, wichtig: { star: 1 } }[k];
  const [box, mark, top] = useScroll("s/" + k); useGlide(box);
  return html`<section class=${"view smart c-" + SMART[k][2]}>
    <header class="bar"><a class="ib back" href="#/" aria-label="Zurück zur Übersicht" onClick=${(e) => { e.preventDefault(); up("#/"); }}><${Icon} n="chevron-left" /></a><button type="button" class="mini" tabindex="-1" aria-hidden="true" onClick=${top}>${SMART[k][0]}</button><span class="ib"></span></header>
    <div class="scroll" ref=${box} onScroll=${mark}><div class="fill"><div class="hero"><h1>${SMART[k][0]}</h1><p>${k === "heute" ? new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }) + (doneToday ? ` · ${doneToday} schon geschafft` : "") : `${items.length} offen`}</p></div>
      ${groups.filter(([, g]) => g.length).map(([n, g]) => html`<div class="group" key=${n || "alle"} data-k=${"g:" + (n || "alle")}>${n && html`<h2>${n}</h2>`}<ul class="card">${g.map((i) => html`<${Row} key=${i.id} i=${i} base=${base} showList ghost=${held[i.id]} onToggle=${onToggle} />`)}</ul></div>`)}
      ${!items.length && html`<div class="empty"><${Icon} n=${SMART[k][1]} /><p>${empty}</p></div>`}</div></div>
    <${AddBar} key=${k} extra=${extra} placeholder="Neuer Eintrag" /></section>`;
}

// ---------- Details ----------
function Detail({ i, close }) {
  const list = get("list", i.list), set = (s) => change("item", i.id, s), [big, setBig] = useState(false), [busy, setBusy] = useState(false), [step, setStep] = useState("");
  const t = today(), steps = i.steps || [];
  useEffect(() => { const f = (e) => e.key === "Escape" && !document.querySelector("dialog[open]") && dismiss(); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, []);
  const learn = (s) => isShop(list) && change("learn", learnId(i.list, i.title), { list: i.list, name: i.title, ...s });
  const pick = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return; setBusy(true);
    try { const img = await addImage(f); set({ img }); learn({ img }); } catch { toast("Dieses Bild ließ sich nicht lesen."); } setBusy(false);
  };
  const move = (id) => { const to = get("list", id); set({ list: id, ...(isShop(to) && { cat: categorize(i.title) || "sonst" }) }); if (isShop(to)) bump(to, i.title); tidy(to, i); go(`#/l/${id}/${i.id}`); };
  const addStep = (e) => { e.preventDefault(); if (step.trim()) { set({ steps: [...steps, { id: uid(), t: step.trim(), d: 0 }] }); setStep(""); } };
  const box = useRef(), hide = useSheet(box, close), c = list?.color || "himmel";
  return html`<div class="scrim" onClick=${hide}></div><aside ref=${box} class=${"detail c-" + c} aria-label=${"Details zu " + i.title}>
    <header class="dhead"><button type="button" class="check big" role="checkbox" aria-checked=${!!i.done} aria-label="Abhaken" onClick=${() => { toggle(i); if (!i.done) setTimeout(hide, 260); }}><svg viewBox="0 0 26 26"><path d="M7 13.5l4.2 4.3L19.5 8.6" /></svg></button>
      <${Field} multi value=${i.title} onSave=${(title) => title && set({ title })} class="dtitle" aria-label="Titel" maxlength="300" />
      <button type="button" class="shut" aria-label="Schließen" onClick=${hide}><${Icon} n="x" /></button></header>
    <div class="dscroll">
      <div class="card">
        ${isShop(list) && html`<${Cell} label="Menge"><${Field} value=${i.qty} onSave=${(qty) => set({ qty })} placeholder="z. B. 2 l" maxlength="40" /><//>
        <${Cell} label="Abteilung"><select value=${catOf(i)} onChange=${(e) => { set({ cat: e.target.value }); learn({ cat: e.target.value }); }}>${CAT_ORDER.map((c) => html`<option value=${c}>${CATS[c]}</option>`)}</select><//>`}
        <div class="cell note"><${Field} multi="lines" value=${i.note} onSave=${(note) => set({ note })} aria-label="Notiz" placeholder=${isShop(list) ? "Marke, Sorte, Hinweise …" : "Notiz"} maxlength="4000" /></div></div>
      ${i.img ? html`<div class="pic"><button type="button" onClick=${() => setBig(true)} aria-label="Foto groß anzeigen"><${Photo} id=${i.img} /></button><div class="picbar"><label class="pill"><${Icon} n="camera" />Ersetzen<input type="file" accept="image/*" onChange=${pick} /></label><button type="button" class="pill" onClick=${() => { set({ img: null }); learn({ img: null }); }}><${Icon} n="trash-2" />Entfernen</button></div></div>`
        : html`<div class="card"><label class="cell drop"><${Disc} n="camera" c="grau" /><span>${busy ? "Wird vorbereitet …" : "Foto hinzufügen"}${isShop(list) && !busy && html`<small>Damit alle das richtige Produkt greifen</small>`}</span><input type="file" accept="image/*" onChange=${pick} /></label></div>`}
      ${!isShop(list) && html`<div class="card steps">${steps.map((s) => html`<div class=${"cell step" + (s.d ? " done" : "")} key=${s.id}><button type="button" class="check" role="checkbox" aria-checked=${!!s.d} aria-label=${s.t} onClick=${() => { tick(); set({ steps: steps.map((x) => (x.id === s.id ? { ...x, d: x.d ? 0 : 1 } : x)) }); }}><svg viewBox="0 0 26 26"><path d="M7 13.5l4.2 4.3L19.5 8.6" /></svg></button><span>${s.t}</span><button type="button" class="ib" aria-label="Schritt entfernen" onClick=${() => set({ steps: steps.filter((x) => x.id !== s.id) })}><${Icon} n="x" /></button></div>`)}
        <form onSubmit=${addStep} class="cell stepadd"><${Icon} n="plus" /><input value=${step} onInput=${(e) => setStep(e.target.value)} placeholder="Schritt hinzufügen" aria-label="Schritt hinzufügen" maxlength="300" /></form></div>`}
      <div class="card"><${Toggle} icon="sun" c="himmel" label="Für heute vormerken" on=${i.day === t} onClick=${() => set({ day: i.day === t ? null : t })} />
        <${Toggle} icon="star" c="sonne" label="Wichtig" on=${i.star} onClick=${() => set({ star: i.star ? 0 : 1 })} /></div>
      <div class="card"><${Cell} icon="calendar-days" c="tomate" label="Fällig"><input type="date" value=${i.due || ""} onChange=${(e) => set({ due: e.target.value || null, ...(!e.target.value && { time: null, rep: null }) })} /><//>
        <div class="cell quick">${[["Heute", t], ["Morgen", addDays(t, 1)], ["In 1 Woche", addDays(t, 7)]].map(([n, d]) => html`<button type="button" aria-pressed=${i.due === d} onClick=${() => set({ due: i.due === d ? null : d, ...(i.due === d && { time: null, rep: null }) })}>${n}</button>`)}</div>
        <${Cell} icon="clock" c="himmel" label="Uhrzeit"><input type="time" value=${i.time || ""} onChange=${(e) => set({ time: e.target.value || null, ...(e.target.value && !i.due && { due: t }) })} /><//>
        <${Cell} icon="repeat" c="grau" label="Wiederholen"><select value=${i.rep || ""} onChange=${(e) => set({ rep: e.target.value || null, ...(e.target.value && !i.due && { due: t }) })}><option value="">Nie</option>${Object.entries({ ...REPS, ...(i.rep && !REPS[i.rep] && { [i.rep]: repLabel(i.rep) }) }).map(([k, n]) => html`<option value=${k}>${n}</option>`)}</select><//>
        ${i.due && !S.push && S.online && canPush() && window.Notification?.permission !== "denied" && html`<button type="button" class="cell" onClick=${() => switchPush(true)}><${Disc} n="bell" c="tomate" /><span>Erinnerungen einschalten</span><${Chev} /></button>`}</div>
      <div><h3>Wer kümmert sich?</h3><div class="chips people">${members().filter((m) => !Array.isArray(list?.members) || list.members.includes(m.id)).map((m) => html`<button type="button" key=${m.id} aria-pressed=${i.who === m.id} onClick=${() => set({ who: i.who === m.id ? null : m.id })}><${Avatar} id=${m.id} />${m.id === me() ? "Ich" : m.name}</button>`)}</div></div>
      <div class="card"><${Cell} icon=${list?.icon || "sticky-note"} c=${c} label="Liste"><select value=${i.list} onChange=${(e) => move(e.target.value)}>${lists().map((l) => html`<option value=${l.id}>${l.name}</option>`)}</select><//></div>
      <div class="card"><button type="button" class="cell solo danger" onClick=${() => hide().then(() => remove(i))}>Eintrag löschen</button></div>
      <p class="foot">${i.done ? `Erledigt von ${nameOf(i.doneBy)}` : i.by ? `Hinzugefügt von ${nameOf(i.by)}` : ""}</p>
    </div></aside>
    ${big && html`<${Sheet} title=${i.title} cls="photo" onClose=${() => setBig(false)}><${Photo} id=${i.img} /><//>`}`;
}

function ListEdit({ list, onClose }) {
  const [d, set] = useState(() => list ? { name: list.name, kind: list.kind, icon: list.icon, color: list.color, members: list.members ?? null } : { name: "", kind: "einkauf", icon: "shopping-basket", color: Object.keys(COLORS)[lists().length % 8], members: null });
  const up = (x) => set({ ...d, ...x }), ms = members();
  const save = (e) => {
    e.preventDefault(); const name = d.name.trim() || KINDS[d.kind][0];
    if (list) { change("list", list.id, { ...d, name }); if (isShop(d) && !isShop(list)) all("item").filter((i) => i.list === list.id && !i.cat).forEach((i) => change("item", i.id, { cat: categorize(i.title) || "sonst" })); dismiss(); }
    else { const id = uid(); change("list", id, { ...d, name, by: me(), pos: Math.max(-1, ...lists().map((l) => l.pos || 0)) + 1 }); dismiss().then(() => go("#/l/" + id)); }
  };
  return html`<${Sheet} title=${list ? "Liste bearbeiten" : "Neue Liste"} onClose=${onClose}><form class="form" onSubmit=${save}>
    ${!list && html`<fieldset><legend>Vorlagen</legend><div class="chips">${TEMPLATES.map(([name, kind, icon, color, mine]) => html`<button type="button" key=${name} aria-pressed=${d.name === name} onClick=${() => up({ name, kind, icon, color, members: mine ? [me()] : null })}><${Icon} n=${icon} />${name}</button>`)}</div>
      <p class="hint">Apotheke, Baumarkt, Geschenke und Schule erkennt Allorina am Namen und sortiert Passendes dort ein.${d.name === "Geschenke" && d.members ? " Geschenke siehst zunächst nur du." : ""}</p></fieldset>`}
    <div class="card badge"><i class=${"disc c-" + d.color}><${Icon} n=${d.icon} /></i><input aria-label="Name der Liste" value=${d.name} onInput=${(e) => up({ name: e.target.value })} placeholder=${KINDS[d.kind][0]} maxlength="80" /></div>
    <fieldset><legend>Art</legend><div class="card">${Object.entries(KINDS).map(([k, [n, ic, desc]]) => html`<button type="button" class="cell kind" key=${k} aria-pressed=${d.kind === k} onClick=${() => up({ kind: k, icon: ic })}><${Icon} n=${ic} /><span>${n}<small>${desc}</small></span>${d.kind === k && html`<${Icon} n="check" />`}</button>`)}</div></fieldset>
    <fieldset><legend>Farbe</legend><${Swatches} value=${d.color} onPick=${(color) => up({ color })} /></fieldset>
    <fieldset><legend>Symbol</legend><div class="icons card">${LIST_ICONS.map((n) => html`<button type="button" key=${n} aria-pressed=${d.icon === n} aria-label=${"Symbol " + n} onClick=${() => up({ icon: n })}><${Icon} n=${n} /></button>`)}</div></fieldset>
    <fieldset><legend>Wer sieht die Liste?</legend><div class="chips people"><button type="button" aria-pressed=${!d.members} onClick=${() => up({ members: null })}><${Icon} n="users" />Ganze Familie</button><button type="button" aria-pressed=${!!d.members} onClick=${() => up({ members: d.members || [me()] })}><${Icon} n="lock" />Nur bestimmte</button></div>
      ${d.members && html`<div class="chips people">${ms.map((m) => html`<button type="button" key=${m.id} disabled=${m.id === me()} aria-pressed=${d.members.includes(m.id)} onClick=${() => up({ members: d.members.includes(m.id) ? d.members.filter((x) => x !== m.id) : [...d.members, m.id] })}><${Avatar} id=${m.id} />${m.id === me() ? "Ich" : m.name}</button>`)}</div><p class="hint">Alle anderen sehen diese Liste nicht, auch nicht in der Suche. Gut für Geschenke.</p>`}</fieldset>
    <button class="primary">${list ? "Speichern" : "Liste anlegen"}</button></form><//>`;
}

// ---------- Familie & Einstellungen ----------
const isLocal = () => ["localhost", "127.0.0.1"].includes(location.hostname);
function QR({ text }) {
  const [svg, set] = useState("");
  useEffect(() => { import("/vendor/qrcode.js").then(({ qrcode }) => { const q = qrcode(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(); let p = ""; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c} ${r}h1v1h-1z`; set({ n, p }); }); }, [text]);
  return svg && html`<svg class="qr" role="img" aria-label="QR-Code" viewBox=${`-3 -3 ${svg.n + 6} ${svg.n + 6}`} shape-rendering="crispEdges"><path d=${svg.p} /></svg>`;
}
// Alles, was dieses Mitglied sieht, als Datei zum Mitnehmen
function exportData() {
  const pick = (t) => all(t).map(({ ...d }) => d), day = today();
  const file = new File([JSON.stringify({ app: "Allorina", stand: new Date().toISOString(), familie: S.family, mitglieder: pick("member"), listen: pick("list"), eintraege: pick("item") }, null, 2)], `allorina-${day}.json`, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch((e) => { if (e.name !== "AbortError") toast("Das hat nicht geklappt."); });
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function Goodbye({ admin }) {
  const [what, set] = useState(null), alone = members().length < 2, all_ = what === "familie-weg" || alone;
  if (!what) return html`<div class="card"><button type="button" class="cell danger" disabled=${!S.online} onClick=${() => set("konto-weg")}><span>Mein Konto löschen</span></button>${admin && !alone && html`<button type="button" class="cell danger" disabled=${!S.online} onClick=${() => set("familie-weg")}><span>Ganze Familie löschen</span></button>`}</div>`;
  return html`<div ref=${reveal} class="card sure" role="alert"><p><b>${all_ ? "Die ganze Familie löschen?" : "Dein Konto löschen?"}</b> ${all_ ? "Alle Listen, Einträge und Fotos werden sofort gelöscht, für alle." : `Dein Name, deine Geräte und alle Listen, die nur du siehst, werden sofort gelöscht. Einträge in gemeinsamen Listen bleiben den anderen, ohne deinen Namen.${admin ? " Jemand anderes aus der Familie wird Admin." : ""}`} Das lässt sich nicht rückgängig machen.</p>
    <button type="button" class="primary kill" disabled=${!S.online} onClick=${() => { S.erased = true; send({ t: what }); }}>Endgültig löschen</button><button type="button" class="text" onClick=${() => set(null)}>Abbrechen</button></div>`;
}
function Family({ onClose }) {
  const mine = get("member", me()), admin = !!mine?.admin, [tab, setTab] = useState(admin ? "ein" : "ger"), [ask, setAsk] = useState(null);
  useEffect(() => { if (!S.online) return; send({ t: "geraete" }); if (admin) send({ t: "einladung" }); }, [S.online, admin]);
  useEffect(() => { if (S.online && tab === "ger") send({ t: "koppeln" }); }, [S.online, tab]);
  const code = tab === "ein" ? S.invite : S.pair, link = code && code.exp > Date.now() && (tab === "ein" ? `${location.origin}/#einladung=${code.invite}` : `${location.origin}/#geraet=${code.code}`);
  const until = link && new Date(code.exp).toLocaleString("de-DE", tab === "ein" ? { weekday: "long", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
  return html`<${Sheet} title=${S.family || "Familie"} onClose=${onClose}><div class="form">
    <div class="tabs" role="tablist">${admin && html`<button role="tab" aria-selected=${tab === "ein"} onClick=${() => setTab("ein")}>Familie einladen</button>`}<button role="tab" aria-selected=${tab === "ger"} onClick=${() => setTab("ger")}>Mein zweites Gerät</button></div>
    <div class="card invite">${link ? html`<${QR} text=${link} />` : ""}<div><p>${!link ? (tab === "ger" && S.pair && !S.pair.code ? "Fertig, das neue Gerät ist angemeldet." : S.online ? "Einen Moment …" : "Dafür brauchst du eine Verbindung.") : tab === "ein" ? `Mit der Handykamera scannen oder den Link verschicken. Wer ihn hat, gehört dazu. Gültig bis ${until}.` : `Nur für deine eigenen Geräte: Dieser Code meldet dich dort als du selbst an. Er gilt genau einmal, bis ${until}.`}</p>
      ${isLocal() && html`<p class="warn">Diese Adresse gilt nur auf diesem Rechner. Öffne die App über ihre Netzwerk- oder Internetadresse, bevor du einlädst.</p>`}
      ${link && html`<div class="chips">${tab === "ein" && html`<button type="button" onClick=${() => share({ title: "Allorina", text: `Komm in unsere Familienlisten „${S.family}“:`, url: link })}><${Icon} n="share-2" />Teilen</button>`}<button type="button" onClick=${() => copy(link)}><${Icon} n="copy" />Link kopieren</button>
      ${tab === "ein" ? html`<button type="button" onClick=${() => { send({ t: "invite-neu" }); toast("Neuer Einladungslink. Der alte gilt nicht mehr."); }}><${Icon} n="refresh-cw" />Link erneuern</button>` : ""}</div>`}</div></div>
    <${Reminders} />
    <${Siri} />
    <fieldset><legend>Dabei sind</legend><ul class="card mlist">${members().map((m) => html`<li key=${m.id}><${Avatar} id=${m.id} live=${S.here.some((h) => h.m === m.id)} /><span>${m.name}${m.id === me() ? " (du)" : ""}</span>${admin && m.id !== me() ? html`<button type="button" class="text danger" disabled=${!S.online} onClick=${() => { if (ask !== m.id) return setAsk(m.id); send({ t: "entfernen", id: m.id }); setAsk(null); }}>${ask === m.id ? "Wirklich entfernen?" : "Entfernen"}</button>` : ""}</li>`)}</ul></fieldset>
    ${S.devices.length > 0 && html`<fieldset><legend>Deine Geräte</legend><ul class="card mlist">${S.devices.map((d) => html`<li key=${d.id}><${Icon} n="smartphone" /><span>${d.name}${d.mine ? " (dieses hier)" : `, zuletzt ${new Date(d.seen).toLocaleDateString("de-DE", { day: "numeric", month: "long" })}`}${d.push && html`<small>Erinnerungen: ${d.push}</small>`}</span>${!d.mine ? html`<button type="button" class="text danger" disabled=${!S.online} onClick=${() => { if (ask !== d.id) return setAsk(d.id); send({ t: "geraet-ab", id: d.id }); setAsk(null); }}>${ask === d.id ? "Wirklich sperren?" : "Sperren"}</button>` : ""}</li>`)}</ul><p class="hint">Handy verloren? Hier sperren. Die Daten darauf werden gelöscht, sobald es wieder online ist.</p></fieldset>`}
    ${mine && html`<div class="card"><${Cell} label="Dein Name"><${Field} value=${mine.name} onSave=${(name) => name && change("member", me(), { name })} maxlength="40" /><//></div><fieldset><legend>Deine Farbe</legend><${Swatches} value=${mine.color} onPick=${(color) => change("member", me(), { color })} /></fieldset>`}
    ${!standalone() && html`<${Install} />`}
    <fieldset><legend>Deine Daten</legend><div class="card"><button type="button" class="cell" onClick=${exportData}><span>Daten als Datei sichern</span></button><a class="cell" href=${"/datenschutz" + INAPP}><span>Datenschutz</span><${Chev} /></a><a class="cell" href=${"/hilfe" + INAPP}><span>Hilfe und Kontakt</span><${Chev} /></a></div></fieldset>
    <${Goodbye} admin=${admin} />
    <div class="card"><button type="button" class="cell solo danger" onClick=${() => (ask === "out" ? logout() : setAsk("out"))}>${ask === "out" ? admin && S.devices.length < 2 ? "Wirklich abmelden? Das ist dein einziges Gerät. " + (famKey() ? "Danach kommst du nicht mehr hinein." : "Danach kommst du nur noch mit dem Einrichtungscode hinein.") : "Wirklich abmelden? Ohne zweites Gerät brauchst du dann eine neue Einladung." : "Auf diesem Gerät abmelden"}</button></div></div><//>`;
}
let installEvent; addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; });
function Install() {
  const [show, set] = useState(false);
  return html`<fieldset class="install"><legend>Als App aufs Handy</legend>${IOS && show ? html`<${InstallIOS} />` : IOS ? html`<button type="button" class="primary" onClick=${() => set(true)}><${Icon} n="smartphone" />Zum Home-Bildschirm hinzufügen</button>` : installEvent ? html`<button type="button" class="primary" onClick=${() => installEvent.prompt()}><${Icon} n="smartphone" />Installieren</button>` : html`<p>Im Browsermenü „App installieren“ oder „Zum Startbildschirm“ wählen.</p>`}</fieldset>`;
}
function InstallIOS() {
  const [done, setDone] = useState(null);
  const code = S.pair?.exp > Date.now() ? S.pair.code : null;
  // iOS trennt den Speicher von Safari und Home-Bildschirm. Solange die Anleitung offen ist, steht ein Einmal-Code in der Adresse und wandert so mit.
  useEffect(() => {
    if (!code) { send({ t: "koppeln" }); return; }
    const old = location.hash, man = document.querySelector('link[rel="manifest"]'); man?.remove();
    history.replaceState(null, "", `#geraet=${code}`);
    return () => { history.replaceState(null, "", old || "#/"); man && document.head.append(man); };
  }, [code, S.online]);
  return !code ? html`<p>${S.online ? "Einen Moment …" : "Dafür brauchst du eine Verbindung."}</p>` : html`<ol class="card todo"><li class="cell"><i class="av">1</i><span>Anmeldung für die neue App mitnehmen<button type="button" class="primary" onClick=${async () => { try { await navigator.clipboard.writeText(`${location.origin}/#geraet=${code}`); setDone(true); } catch { setDone(false); } }}><${Icon} n=${done ? "check" : "copy"} />${done ? "Kopiert" : "Anmeldung kopieren"}</button>${done === false && html`<small>Kopieren ging nicht. Nimm den Link unter „Mein zweites Gerät“.</small>`}</span></li>
    <li class="cell"><i class="av">2</i><span>In Safari auf <b>Teilen</b> tippen, dann auf <b>Zum Home-Bildschirm</b></span></li>
    <li class="cell"><i class="av">3</i><span>Allorina über das neue Symbol öffnen. Fragt es nach der Anmeldung, auf <b>Anmeldung einfügen</b> tippen</span></li></ol>
    <p class="hint">Die Anmeldung gilt einmal und 30 Minuten lang. Nur für dich, bitte nicht weitergeben.</p>`;
}

// ---------- Übersicht ----------
function Home({ route }) {
  const [fam, setFam] = useState(false), [neu, setNeu] = useState(false), [inst, setInst] = useState(false), [q, setQ] = useState(null);
  const items = all("item"), here = new Set(S.here.map((h) => h.m)), nq = norm(q);
  const hits = nq ? items.filter((i) => S.view.get("list/" + i.list) && norm(i.title + " " + (i.note || "")).includes(nq)).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0)).slice(0, 40) : [];
  const [box, mark, top] = useScroll("home");
  return html`<nav class="home" aria-label="Übersicht">
    <header class="bar"><button type="button" class="mini" tabindex="-1" aria-hidden="true" onClick=${top}>${S.family || "Allorina"}</button><button type="button" class="avs" onClick=${() => setFam(true)} aria-label="Familie und Einstellungen">${members().slice(0, 5).map((m) => html`<${Avatar} key=${m.id} id=${m.id} live=${here.has(m.id) && m.id !== me()} />`)}<span class="av plus"><${Icon} n=${members().length > 1 ? "settings" : "plus"} /></span></button></header>
    <div class="scroll" ref=${box} onScroll=${mark}><div class="fill">
    <div class="hero"><h1>${S.family || "Allorina"}</h1></div>
    ${!S.online && S.lost && Date.now() - S.lost > 3000 && html`<p class="off" role="status"><${Icon} n="cloud-off" />Offline${S.pending ? `. ${S.pending === 1 ? "Eine Änderung wird" : S.pending + " Änderungen werden"} nachgereicht` : ", du kannst trotzdem weitermachen"}</p>`}
      <div class="search"><${Icon} n="search" /><input type="search" placeholder="Suchen" aria-label="Alle Listen durchsuchen" value=${q || ""} onInput=${(e) => setQ(e.target.value)} /></div>
      ${nq ? html`<ul class="hits card">${hits.map((i) => html`<${Row} key=${i.id} i=${i} base=${"#/l/" + i.list} showList />`)}${!hits.length && html`<li class="none">Nichts gefunden</li>`}</ul>` : html`
      ${IOS && !standalone() && html`<button type="button" class="card cell toapp" onClick=${() => setInst(true)}><${Disc} n="smartphone" c="tomate" /><span>Auf den Home-Bildschirm<small>Als richtige App, mit Erinnerungen</small></span><${Chev} /></button>`}
      <div class="smarts">${Object.entries(SMART).map(([k, [n, ic, c]]) => { const m = smartItems(k).length; return html`<a key=${k} class="card" href=${"#/s/" + k} aria-current=${route.s === k ? "page" : null}><${Disc} n=${ic} c=${c}>${k === "heute" && html`<b>${new Date().getDate()}</b>`}<//><b>${m}</b><span>${n}</span></a>`; })}</div>
      <h2 class="big">Listen</h2>
      <ul class="card lists">${lists().map((l) => { const o = items.filter((i) => i.list === l.id && !i.done), w = [...new Set(S.here.filter((h) => h.l === l.id && h.m !== me()).map((h) => h.m))];
        return html`<li key=${l.id}><a href=${"#/l/" + l.id} aria-current=${route.l === l.id ? "page" : null}><${Disc} n=${l.icon || "sticky-note"} c=${l.color} /><span class="lt"><strong>${l.name}</strong>${o.length > 0 && html`<small>${o.sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 4).map((i) => i.title).join(", ")}</small>`}</span>${w.map((m) => html`<${Avatar} key=${m} id=${m} live />`)}${Array.isArray(l.members) && html`<span class="lk" title="Nicht für alle sichtbar"><${Icon} n="lock" /></span>`}<b>${o.length || ""}</b><${Chev} /></a></li>`; })}
        <li><button type="button" class="newt" onClick=${() => setNeu(true)}><i class="disc"><${Icon} n="plus" /></i><span class="lt">Neue Liste</span></button></li></ul>`}
    </div></div>
    <${AddBar} placeholder="Milch, Zahnpasta, Brot …" />
    ${inst && html`<${Sheet} title="Als App aufs iPhone" onClose=${() => setInst(false)}><${InstallIOS} /><//>`}${fam && html`<${Family} onClose=${() => setFam(false)} />`}${neu && html`<${ListEdit} onClose=${() => setNeu(false)} />`}
  </nav>`;
}

// ---------- Anmeldung ----------
// Die iOS-App startet immer mit dieser Adresse. Der Code gilt nur einmal, ein schon angemeldetes Gerät beachtet ihn nicht.
const devCode = location.hash.match(/^#geraet=([\w.-]+)/)?.[1];
function Welcome() {
  const [st, setSt] = useState(null), [err, setErr] = useState(""), [d, set] = useState({ family: "", name: "", color: "himmel" }), [paste, setPaste] = useState(""), [busy, setBusy] = useState(false), [code, setCode] = useState(devCode), [inv, setInv] = useState(() => location.hash.match(/^#einladung=([\w.-]+)/)?.[1]);
  const load = async () => {
    setErr("");
    try {
      if (code) {
        const r = await fetch("/api/pair", { method: "POST", body: JSON.stringify({ code }) }), j = await r.json();
        if (r.ok) return await login({ token: j.token, me: j.me });
        if (r.status === 429) { setErr(j.error); return setSt({ offline: 1 }); }
        setCode(null); setErr(j.error); return;
      }
      if (inv) { const r = await fetch("/api/invite", { headers: { "X-Invite": inv } }), j = await r.json(); if (r.ok) return setSt({ join: j.family }); setErr(j.error); }
      const s = await (await fetch("/api/status")).json(); setSt(s.setup ? { closed: 1, neu: s.neu } : { fresh: 1, code: s.code });
    } catch { setErr("Keine Verbindung zum Server."); setSt({ offline: 1 }); }
  };
  useEffect(() => { load(); }, [inv, code]);
  useEffect(() => { const f = () => { const m = location.hash.match(/^#einladung=([\w.-]+)/); if (m) setInv(m[1]); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { const r = await fetch(st.fresh ? "/api/setup" : "/api/join", { method: "POST", body: JSON.stringify({ ...d, invite: inv }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); history.replaceState(null, "", "#/"); await login({ token: j.token, me: j.me }); }
    catch (x) { setErr(x instanceof TypeError ? "Keine Verbindung zum Server." : x.message); setBusy(false); }
  };
  const take = (text) => { setErr(""); const m = text.match(/#(einladung|geraet)=([\w.-]+)/); if (!m) return setErr("Das ist kein Allorina-Link."); if (m[1] === "geraet") setCode(m[2]); else setInv(m[2]); };
  const usePaste = (e) => { e.preventDefault(); take(paste); };
  const fromClip = async () => { let t; try { t = await navigator.clipboard.readText(); } catch { return setErr("Bitte füge den Link von Hand in das Feld ein."); } setPaste(t.slice(0, 300)); take(t); };
  const app = IOS && standalone() && !NATIVE; // frisch auf dem Home-Bildschirm: iOS nimmt die Anmeldung aus Safari nicht mit
  return html`<main class="welcome"><div class="wbox">
    <img class="logo" src="/icons/icon-192.png" alt="" />
    <h1>${st?.join ? `Willkommen bei ${st.join}` : "Allorina"}</h1>
    <p>${S.erased ? "Deine Daten sind gelöscht. Schön, dass du da warst." : S.bye ? "Dieses Gerät ist nicht mehr angemeldet. Mit einer neuen Einladung kommst du wieder hinein." : st?.join ? "Gemeinsame Listen für alles, was ihr einkauft und erledigt." : st?.neu ? "Listen für die ganze Familie. Einer schreibt, alle sehen es sofort." : st?.closed && app ? "Fast fertig! Öffne Allorina noch einmal in Safari, tippe dort auf „Auf den Home-Bildschirm“ und dann auf „Anmeldung kopieren“. Danach hier einfügen." : st?.closed ? "Diese Familie gibt es schon. Bitte jemanden daraus um den Einladungslink und füge ihn hier ein." : "Listen für die ganze Familie. Einer schreibt, alle sehen es sofort."}</p>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    ${st?.offline && html`<button class="primary" onClick=${load}>Erneut versuchen</button>`}
    ${(st?.fresh || st?.join) && html`<form onSubmit=${submit}>${st.code && html`<label>Einrichtungscode<input value=${d.code || ""} onInput=${(e) => set({ ...d, code: e.target.value.trim() })} required autocomplete="off" /></label>`}${st.fresh && html`<label>Wie heißt eure Familie?<input value=${d.family} onInput=${(e) => set({ ...d, family: e.target.value })} required maxlength="60" placeholder="z. B. Familie Sommer" /></label>`}
      <label>Dein Vorname<input value=${d.name} onInput=${(e) => set({ ...d, name: e.target.value })} required maxlength="40" autocomplete="given-name" /></label>
      <fieldset><legend>Deine Farbe</legend><${Swatches} value=${d.color} onPick=${(color) => set({ ...d, color })} /></fieldset><button class="primary" disabled=${busy}>${st.fresh ? "Los geht’s" : "Mitmachen"}</button>${st.back && html`<button type="button" class="text" onClick=${load}>Zurück</button>`}</form>`}
    ${st?.neu && html`<button type="button" class="primary found" onClick=${() => { setErr(""); setSt({ fresh: 1, back: 1 }); }}>Neue Familie gründen</button><p class="or">Oder du wurdest eingeladen:</p>`}
    ${st?.closed && html`<form onSubmit=${usePaste}>${app && html`<button type="button" class="primary" onClick=${fromClip}><${Icon} n="copy" />Anmeldung einfügen</button>`}<label>${app ? "Oder Link von Hand einfügen" : "Einladungslink"}<input value=${paste} onInput=${(e) => setPaste(e.target.value)} placeholder="https://…" /></label>${((!app && !st.neu) || paste) && html`<button class="primary">Weiter</button>`}</form>`}
    <p class="legal"><a href=${"/datenschutz" + INAPP}>Datenschutz</a> · <a href=${"/hilfe" + INAPP}>Hilfe</a></p>
  </div></main>`;
}

// ---------- Rahmen ----------
const parseRoute = () => { const [, a, b, c] = location.hash.split("/"); return a === "l" ? { l: b, i: c } : a === "s" && SMART[b] ? { s: b, i: c } : {}; };
function App() {
  const [, tick] = useState(0), [route, setRoute] = useState(parseRoute), [t, setT] = useState(null), [wide, setWide] = useState(matchMedia("(min-width: 860px)").matches);
  useEffect(() => {
    let cur = parseRoute();
    const un = subscribe(() => tick((n) => n + 1)), h = () => {
      const next = parseRoute(), deep = (r) => (r.l || r.s ? 1 : 0), from = deep(cur), to = deep(next), root = document.documentElement, moved = systemMoved; cur = next; systemMoved = false;
      if (from === to || WIDE.matches || CALM.matches || moved || document.hidden || !document.startViewTransition) return setRoute(next);
      root.dataset.nav = to > from ? "push" : "pop";
      const vt = document.startViewTransition(() => { setRoute(next); return new Promise((r) => setTimeout(r)); });
      vt.ready.catch(() => {}); vt.finished.catch(() => {}).then(() => delete root.dataset.nav);
    }, mq = matchMedia("(min-width: 860px)"), w = () => setWide(mq.matches);
    addEventListener("hashchange", h); mq.addEventListener("change", w); showToast = setT;
    const min = setInterval(() => tick((n) => n + 1), 60000); // Mitternacht: „Heute“ wandert mit
    return () => { un(); removeEventListener("hashchange", h); mq.removeEventListener("change", w); clearInterval(min); };
  }, []);
  useEffect(() => { if (!t) return; const x = setTimeout(() => setT(null), t.undo ? 6000 : 3000); return () => clearTimeout(x); }, [t]);
  const today_ = S.ready && S.auth ? smartItems("heute").length : 0;
  useEffect(() => { if (!S.ready) return; if (NATIVE) native("badge", { n: today_ }).catch(() => {}); else navigator.setAppBadge?.(today_).catch(() => {}); }, [today_, S.ready]); // Zahl am App-Symbol: heute dran
  if (!S.ready) return null;
  const T = t && html`<div class="toast" role="status" key=${t.k}><span>${t.text}</span>${t.undo && html`<button type="button" onClick=${() => { t.undo(); setT(null); }}>Rückgängig</button>`}</div>`;
  if (!S.auth) return html`<${Welcome} />${T}`;
  const list = route.l && get("list", route.l), ok = list && !list.deleted, s = route.s || (wide && !ok ? "heute" : null);
  const base = ok ? "#/l/" + list.id : "#/s/" + s, item = route.i && get("item", route.i);
  const inner = ok || s;
  return html`<div class=${"app" + (inner && (ok || route.s) ? " in" : "")}>
    ${(wide || !inner) && html`<${Home} route=${{ ...route, s: ok ? null : s }} />`}
    ${ok ? html`<${ListView} key=${list.id} list=${list} base=${base} />` : s ? html`<${SmartView} key=${s} k=${s} base=${base} />` : null}
    ${item && !item.deleted && html`<${Detail} key=${item.id} i=${item} close=${() => up(base)} />`}
  </div>${T}`;
}

// iOS schiebt die Tastatur über die Seite, darum die sichtbare Höhe selbst nachführen.
const vv = window.visualViewport;
const fit = () => { document.documentElement.style.setProperty("--h", (vv ? vv.height : innerHeight) + "px"); if (vv && vv.offsetTop) scrollTo(0, 0); };
vv?.addEventListener("resize", fit); fit();

if (devCode) history.replaceState(null, "", "#/");
await boot();
if (S.auth && location.hash.startsWith("#einladung=")) { history.replaceState(null, "", "#/"); setTimeout(() => toast("Du bist schon dabei."), 300); }
// Stürzt die Oberfläche ab, bleibt keine leere Seite. Die Daten liegen sicher auf Gerät und Server.
function Safe() {
  const [err] = useErrorBoundary((e) => console.error(e));
  return err ? html`<main class="welcome"><div class="wbox"><img class="logo" src="/icons/icon-192.png" alt="" /><h1>Da ist etwas schiefgelaufen</h1><p>Deine Listen sind sicher gespeichert. Starte Allorina einfach neu.</p><button class="primary" onClick=${() => { history.replaceState(null, "", "#/"); location.reload(); }}>Neu starten</button></div></main>` : html`<${App} />`;
}
render(html`<${Safe} />`, document.getElementById("app"));
// Neue Fassung: beim Zurückkehren prüfen, erst neu laden, wenn die App im Hintergrund ist und nichts getippt wurde.
const sw = navigator.serviceWorker;
if (sw) {
  const had = !!sw.controller; let fresh = false;
  sw.register("/sw.js").then((r) => document.addEventListener("visibilitychange", () => {
    if (!document.hidden) r.update().catch(() => {});
    else if (fresh && !document.querySelector("dialog[open], .detail") && ![...document.querySelectorAll(".add textarea")].some((t) => t.value)) location.reload();
  }), () => {});
  sw.addEventListener("message", (e) => { if (typeof e.data?.go === "string" && e.data.go.startsWith("#/")) dismiss().then(() => go(e.data.go)); }); // Tipp auf eine Erinnerung
  sw.addEventListener("controllerchange", () => { fresh = had; });
}
