// Text → Einträge. Läuft in der App und, für Siri, auf dem Server. db: { all, get, change, uid, me }
import { isDrogerie, norm, sameKey, parse, today } from "./smart.js";

export const isShop = (l) => l?.kind === "einkauf" || l?.kind === "drogerie";
// Waren gibt es je Liste nur einmal; Aufgaben dürfen mehrfach offen sein (andere Termine).
export const isGoods = (l) => isShop(l) || l?.kind === "packen";
// Beim Zurückholen gelten diese Angaben nicht mehr; Foto, Notiz und Abteilung bleiben.
const FRESH = { done: 0, doneBy: null, qty: null, due: null, time: null, rep: null, day: null, star: 0, who: null };

// Listen, die Allorina am Namen erkennt: [Name der Liste, passende Ware, passender Satz]
const THEMES = {
  apotheke: [/apothe|medikament|arznei/, "gesund", /^(?:rezept|medikament|tablette)\S*\s(?:.*\s)?(?:abholen|holen|einlösen)$/],
  baumarkt: [/baumarkt|bauhaus|hornbach|^(?:obi|toom|hagebau)$/, "bau"],
  geschenke: [/geschenk/, null, /geschenke?(?!\p{L})|(?<!\p{L})schenken(?!\p{L})/u],
  schule: [/schule|(?<!\p{L})kita(?!\p{L})|kindergarten/u, null, /(?<!\p{L})(?:schul(?!ter|d)|kita(?!\p{L})|kindergarten|elternabend|elternbeirat|hausaufgabe|klassen(?:fahrt|kasse|arbeit)|turnbeutel)/u],
};
export const themeOf = (l) => Object.keys(THEMES).find((k) => THEMES[k][0].test(norm(l.name)));
const fits = (it, k) => (!it.task && it.cat && it.cat === THEMES[k][1]) || THEMES[k][2]?.test(norm(it.title));

// Genannte Liste erkennen: „Apotheke: Nasenspray“, gesprochen auch „Apotheke Nasenspray“ und „Milch auf die dm-Liste“
function namedList(text, lists, spoken) {
  const bare = (s) => norm(s).replace(/[\s-]*(?:liste|zettel)$/, "").replace(/s$/, ""), find = (s) => lists.find((l) => bare(l.name) === bare(s));
  let m = text.match(/^\s*([^:]{2,80}):\s*(\S.*)$/), l = m && find(m[1]);
  if (l) return [m[2], l];
  if (!spoken) return [text];
  m = text.match(/^(.+?)\s+(?:auf|in)\s+(?:(?:die|den|das|der|meine|unsere|unseren)\s+)?(.{2,60}?)[.!]?$/i); l = m && find(m[2]);
  if (l) return [m[1].replace(/^(?:bitte\s+)?(?:setze?|schreibe?|packe?|füge?|tue?)\s+/i, ""), l];
  const rest = (l) => text.slice(l.name.length + 1); // klein weiter heißt Satz: „Apotheke anrufen“
  l = lists.find((l) => text.toLowerCase().startsWith(l.name.toLowerCase() + " ") && /^[\p{Lu}\d]/u.test(rest(l)));
  return l ? [rest(l), l] : [text];
}

export function adder({ all, get, change, uid, me }) {
  const lists = () => all("list").sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || a.name.localeCompare(b.name));
  const learnId = (list, title) => {
    const id = (list + ":" + norm(title)).slice(0, 390), k = sameKey(title);
    return get("learn", id) ? id : all("learn").find((l) => l.list === list && sameKey(l.name) === k)?.id || id;
  };
  const twinsOf = (l, title) => { const key = isGoods(l) ? sameKey : norm, k = key(title); return all("item").filter((i) => i.list === l.id && key(i.title) === k).sort((a, b) => (b.done || 0) - (a.done || 0)); };
  const bump = (list, title) => { const id = learnId(list.id, title), k = get("learn", id); change("learn", id, { list: list.id, name: title, n: (k?.n || 0) + 1, last: Date.now() }); };

  function routeFor(it, ls) {
    const by = (k) => ls.find((l) => l.kind === k && !themeOf(l)) || ls.find((l) => l.kind === k);
    const own = ls.find((l) => { const k = themeOf(l); return k && fits(it, k) && !((it.due || it.rep) && isShop(l)); }); // Termine nicht im Einkaufszettel verstecken
    const tasks = by("aufgaben") || by("frei"), shop = by("einkauf"), drug = by("drogerie");
    if (!it.task) {
      const known = ls.filter(isShop).map((l) => get("learn", learnId(l.id, it.title))).filter(Boolean).sort((a, b) => (b.last || 0) - (a.last || 0))[0];
      if (known) return ls.find((l) => l.id === known.list);
      if (own) return own;
      return (it.cat && isDrogerie(it.cat) ? drug || shop : shop || drug) || tasks || ls[0];
    }
    return own || tasks || ls[0];
  }
  function plan(text, target, { now = today(), spoken = false } = {}) {
    const ls = lists();
    return text.split(/\n+/).flatMap((line) => {
      const [t, to] = target ? [line, target] : namedList(line, ls, spoken);
      return parse(t, { shopping: to ? isShop(to) : null, members: all("member"), now, spoken }).map((it) => ({ ...it, ...(it.title.length > 300 && { title: it.title.slice(0, 299) + "…", note: it.title.slice(0, 4000) }), to: to || routeFor(it, ls) })); // Überlanges steht ganz in der Notiz
    }).filter((x) => x.to);
  }
  // Liefert, was wo gelandet ist: names { Liste: [Titel] }, already (stand schon drauf), undo()
  function add(text, target, extra = {}, opts) {
    const made = [], back = [], names = {}, already = [];
    const items = plan(text, target, opts);
    for (const { to, title, task, ...f } of items) {
      // Schon mal da gewesen? Dann rutscht der erledigte Eintrag zurück, statt doppelt zu entstehen.
      const goods = isGoods(to), twins = twinsOf(to, title), same = (goods && twins.find((i) => !i.done)) || twins.find((i) => i.done);
      if (same) {
        const { cat, ...rest } = f;
        const set = { ...rest, ...(same.done && { ...FRESH, ...rest, title, created: Date.now(), by: me(), steps: same.steps?.map((s) => ({ ...s, d: 0 })) ?? null }), ...extra };
        const put = (id, s) => { const old = get("item", id); back.unshift([id, Object.fromEntries(Object.keys(s).map((k) => [k, old[k] ?? (k === "done" || k === "deleted" ? 0 : null)]))]); change("item", id, s); };
        put(same.id, set);
        if (goods) for (const t of twins) if (t.done && t.id !== same.id) put(t.id, { deleted: Date.now() });
        if (!same.done) already.push({ title: same.title, qty: f.qty });
        else if (isShop(to)) bump(to, title);
        (names[to.name] ||= []).push(title); continue;
      }
      const known = isShop(to) && get("learn", learnId(to.id, title));
      const id = uid();
      if (isShop(to)) f.cat = known?.cat || f.cat || "sonst"; else delete f.cat;
      change("item", id, { list: to.id, title, created: Date.now(), by: me(), ...f, ...(known?.img && { img: known.img }), ...extra });
      if (isShop(to)) bump(to, title);
      made.push(id); (names[to.name] ||= []).push(title);
    }
    return { items, names, already, undo: () => { made.forEach((id) => change("item", id, { deleted: Date.now() })); back.forEach(([id, s]) => change("item", id, s)); } };
  }
  return { lists, learnId, twinsOf, bump, plan, add };
}
