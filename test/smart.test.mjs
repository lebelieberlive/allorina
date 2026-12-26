import test from "node:test";
import assert from "node:assert/strict";
import { adder } from "../public/add.js";
import { categorize, sameKey, parse, parseWhen, nextDue } from "../public/smart.js";
const now = "2026-12-24"; // Donnerstag

test("Warengruppen", () => {
  const cases = { Apfelsaft: "getraenke", Äpfel: "obst", Basmatireis: "vorrat", "Vanilleeis": "tk", Olivenöl: "backen", Schweinefilet: "fleisch", Kartoffelchips: "snacks",
    Toilettenpapier: "papier", Zahnpasta: "zahn", "Rote Zwiebeln": "obst", "Passierte Tomaten": "vorrat", Vollmilch: "kuehl", Kokosmilch: "vorrat", Sonnenmilch: "koerper",
    Eier: "kuehl", Windeln: "baby", Kamillentee: "fruehstueck", Handcreme: "koerper", Bananen: "obst", Hackfleisch: "fleisch", Katzenfutter: "tier", Spülmaschinentabs: "putzen",
    Vollkornbrot: "brot", Tomaten: "obst", Frischkäse: "kuehl", Weihnachtsbaum: null, Schrauben: "bau", Steckdose: "bau", Nasentropfen: "gesund", Salbei: null, Glasur: null, Schokotropfen: "backen", Backpinsel: "haushalt", "Haferflocken": "fruehstueck", Rotwein: "getraenke", Nudeln: "vorrat",
    Preiselbeeren: null, Shampoo: "haare", Kirschtomaten: "obst", Butter: "kuehl", Erdnussbutter: "fruehstueck", Gesichtscreme: "gesicht", Eiscreme: "tk", Reinigung: null, Steuererklärung: null };
  const bad = Object.entries(cases).filter(([k, v]) => categorize(k) !== v).map(([k, v]) => `${k}: ${categorize(k)} statt ${v}`);
  assert.deepEqual(bad, []);
});
const P = (t, o) => parse(t, { now, ...o }).map((i) => [i.title, i.qty ?? null]);
test("Mengen und Aufteilen", () => {
  assert.deepEqual(P("2 kg Kartoffeln, Milch 3 l, 1,5 l Cola und Brot"), [["Kartoffeln", "2 kg"], ["Milch", "3 l"], ["Cola", "1,5 l"], ["Brot", null]]);
  assert.deepEqual(P("6 Eier"), [["Eier", "6×"]]);
  assert.deepEqual(P("2x Butter\n- 500g Mehl\n[ ] Salz"), [["Butter", "2×"], ["Mehl", "500 g"], ["Salz", null]]);
  assert.deepEqual(P("Schere und Kleber"), [["Schere und Kleber", null]]);
  assert.deepEqual(P("3-lagiges Klopapier"), [["3-lagiges Klopapier", null]]);
});
test("Termine", () => {
  assert.deepEqual(parseWhen("Müll raus morgen um 18 Uhr", now), ["Müll raus", { due: "2026-12-25", time: "18:00" }]);
  assert.deepEqual(parseWhen("Blumen gießen jeden Montag", now), ["Blumen gießen", { rep: "1w", due: "2026-12-28" }]);
  assert.deepEqual(parseWhen("Zahnarzt 3.1. 14:30", now), ["Zahnarzt", { due: "2027-01-03", time: "14:30" }]);
  assert.deepEqual(parseWhen("Filter wechseln alle 3 Monate", now), ["Filter wechseln", { rep: "3m", due: now }]);
  assert.deepEqual(parseWhen("Sonntagsbraten planen am Freitag", now), ["Sonntagsbraten planen", { due: "2026-12-25" }]);
  assert.deepEqual(parseWhen("Version 31.2. prüfen", now)[1], {});
  assert.deepEqual(parseWhen("Oma anrufen am Donnerstag", now)[1], { due: "2026-12-31" });
});
test("Personen und Wichtig", () => {
  const [i] = parse("Rasen mähen Samstag @mia !", { now, members: [{ id: "m1", name: "Mia" }] });
  assert.deepEqual([i.title, i.who, i.star, i.due], ["Rasen mähen", "m1", 1, "2026-12-26"]);
  assert.equal(parse("Morgen", { now, shopping: false })[0].title, "Morgen");
});
test("Wiederholung", () => {
  assert.equal(nextDue("2026-12-24", "1w", now), "2026-12-31");
  assert.equal(nextDue("2026-11-01", "1w", now), "2026-12-27");
  assert.equal(nextDue("2026-10-31", "1m", "2026-11-01"), "2026-11-30");
  assert.equal(nextDue("2026-12-25", "wd", "2026-12-25"), "2026-12-28");
  assert.equal(nextDue("2024-02-29", "1y", "2024-03-01"), "2025-02-28");
});

test("Ohne Liste: Produkt oder Aufgabe?", () => {
  const T = (t) => parse(t, { now }).map((i) => [i.title, i.task]);
  assert.deepEqual(T("Milch kaufen"), [["Milch", false]]);
  assert.deepEqual(T("Kuchen bringen"), [["Kuchen bringen", true]]);
  assert.deepEqual(T("Oma anrufen, wegen Geburtstag"), [["Oma anrufen, wegen Geburtstag", true]]);
  assert.deepEqual(T("rote zwiebeln, Zahnpasta"), [["Rote zwiebeln", false], ["Zahnpasta", false]]);
  assert.deepEqual(T("Zahnarzt morgen"), [["Zahnarzt", true]]);
});

test("Gleiches Produkt trotz Einzahl und Mehrzahl", () => {
  for (const [a, b] of [["Apfel", "Äpfel"], ["Tomate", "Tomaten"], ["Ei", "Eier"], ["Keks", "Kekse"], ["Nuss", "Nüsse"], ["Rote Zwiebel", "rote Zwiebeln"], ["Joghurt", "Joghurts"], ["Taschentuch", "Taschentücher"], ["Batterie", "Batterien"], ["Creme", "Cremes"]]) assert.equal(sameKey(a), sameKey(b), `${a} / ${b}`);
  for (const [a, b] of [["Ei", "Eis"], ["Kohl", "Kohle"], ["Brot", "Brötchen"], ["Apfel", "Apfelsaft"], ["Milch", "Hafermilch"], ["Toast", "Toaster"], ["Butter", "Buttermilch"], ["Rote Zwiebeln", "Zwiebeln"], ["Schal", "Schale"]]) assert.notEqual(sameKey(a), sameKey(b), `${a} / ${b}`);
});

test("Listen werden am Namen erkannt und angesagt", () => {
  const L = (name, kind, pos) => ({ id: name, name, kind, pos }), base = [L("Einkauf", "einkauf", 1), L("dm", "drogerie", 2), L("Zuhause", "aufgaben", 3)];
  const themed = [...base, L("Apotheke", "einkauf", 0), L("Baumarkt", "einkauf", 4), L("Geschenke", "frei", 5), L("Schule & Kita", "aufgaben", 0)];
  const to = (ls, text, { learn = [], spoken } = {}) => { const all = (t) => ({ list: ls, learn })[t] || []; return adder({ all, get: (t, id) => all(t).find((x) => x.id === id) }).plan(text, null, { now, spoken }).map((i) => `${i.title} → ${i.to.name}`).join(", "); };
  const check = (ls, cases, o) => { for (const [text, want] of Object.entries(cases)) assert.equal(to(ls, text, o), want); };
  check(base, { "Nasenspray, Milch": "Nasenspray → dm, Milch → Einkauf", "Geschenk für Oma": "Geschenk für Oma → Zuhause", "Rezept abholen": "Rezept abholen → Zuhause" });
  check(themed, { "Nasenspray, Milch": "Nasenspray → Apotheke, Milch → Einkauf", "Rezept abholen": "Rezept abholen → Apotheke", "Rezept abholen morgen": "Rezept abholen → Zuhause", "10 Schrauben": "Schrauben → Baumarkt",
    "Schraube festziehen": "Schraube festziehen → Zuhause", "Geschenk für Oma": "Geschenk für Oma → Geschenke", Geschenkpapier: "Geschenkpapier → Einkauf", "Sofa verschenken": "Sofa verschenken → Zuhause",
    "Elternabend 3.1. 19 Uhr": "Elternabend → Schule & Kita", Schultermassage: "Schultermassage → Zuhause", "Apotheke: Tee\nMilch": "Tee → Apotheke, Milch → Einkauf", "Apotheke Tee": "Apotheke Tee → Einkauf" });
  check(themed, { "Apotheke Tee": "Tee → Apotheke", "Apotheke anrufen": "Apotheke anrufen → Zuhause", "Milch auf die dm-Liste": "Milch → dm" }, { spoken: true });
  check(themed, { Nasenspray: "Nasenspray → dm" }, { learn: [{ id: "dm:nasenspray", list: "dm", name: "Nasenspray", last: 1 }] }); // Gelerntes hat Vorrang
});

test("Überlanger Text wird gekürzt und steht ganz in der Notiz", () => {
  const db = adder({ all: (t) => (t === "list" ? [{ id: "z", name: "Zuhause", kind: "aufgaben" }] : []), get: () => undefined }), long = "Wort ".repeat(200).trim();
  const [i] = db.plan(long, null, { now }); assert.equal(i.title.length, 300); assert.equal(i.note, long);
  assert.equal(db.plan("Kurz", null, { now })[0].note, undefined);
});
