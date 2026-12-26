// Die „intelligenten" Teile: Mengen, Termine und Warengruppen erkennen. Läuft komplett auf dem Gerät.

export const CATS = {
  obst: "Obst & Gemüse", brot: "Brot & Backwaren", kuehl: "Milch, Käse & Eier", fleisch: "Fleisch, Wurst & Fisch", tk: "Tiefkühl",
  vorrat: "Nudeln, Reis & Konserven", backen: "Backen & Gewürze", fruehstueck: "Frühstück & Aufstrich", snacks: "Süßes & Knabbern", getraenke: "Getränke",
  haare: "Haare", zahn: "Zähne", koerper: "Körperpflege", gesicht: "Gesicht & Kosmetik", gesund: "Gesundheit", papier: "Papier & Hygiene",
  putzen: "Putzen & Waschen", baby: "Baby & Kind", tier: "Tierbedarf", haushalt: "Haushalt", bau: "Heimwerken & Garten", sonst: "Sonstiges",
};
export const CAT_ORDER = Object.keys(CATS);
const DROGERIE = new Set(["haare", "zahn", "koerper", "gesicht", "gesund", "papier", "putzen", "baby"]);
export const isDrogerie = (c) => DROGERIE.has(c);

const WORDS = {
  obst: "apfel äpfel birne banane orange mandarine clementine zitrone limette traube weintraube erdbeere himbeere blaubeere heidelbeere brombeere kirsche pflaume pfirsich nektarine aprikose mango ananas kiwi melone avocado granatapfel feige obst gemüse salat kopfsalat eisbergsalat feldsalat rucola spinat tomate gurke paprika zucchini aubergine karotte möhre kartoffel süßkartoffel zwiebel schalotte knoblauch ingwer lauch porree sellerie brokkoli blumenkohl rotkohl weißkohl grünkohl wirsing kohlrabi rosenkohl chicorée fenchel spargel kürbis pilz champignon radieschen rettich rote_bete mais chili kräuter basilikum petersilie schnittlauch dill koriander minze frühlingszwiebel suppengrün pastinake kohl",
  brot: "brot brötchen toast toastbrot baguette croissant brezel laugenstange ciabatta fladenbrot wrap tortilla knäckebrot semmel hefezopf kuchen berliner zwieback burgerbrötchen aufbackbrötchen pita",
  kuehl: "milch hafermilch sojamilch mandelmilch h-milch buttermilch butter margarine käse gouda emmentaler mozzarella feta parmesan camembert frischkäse schmelzkäse reibekäse streukäse hüttenkäse bergkäse halloumi quark joghurt skyr sahne schmand crème_fraîche creme_fraiche saure_sahne kefir ei eier pudding hefe blätterteig pizzateig tofu hummus mascarpone ricotta",
  fleisch: "fleisch hackfleisch hack rinderhack hähnchen hähnchenbrust huhn pute putenbrust rind rindfleisch schwein schweinefleisch schnitzel steak kotelett gulasch braten wurst bratwurst salami schinken speck bacon leberwurst mett aufschnitt würstchen wiener lyoner fisch lachs forelle garnele shrimps matjes hering",
  tk: "pizza tiefkühlpizza pommes fischstäbchen eis eiscreme eiswürfel tk tiefkühl rahmspinat kroketten",
  vorrat: "nudel spaghetti penne lasagne lasagneplatten reis couscous bulgur quinoa linse kichererbse kidneybohne bohne erbse dose konserve passierte_tomaten gehackte_tomaten tomatenmark pesto ketchup senf mayo mayonnaise soße sauce sojasoße brühe suppe thunfisch oliven gewürzgurke essiggurke sauerkraut kokosmilch apfelmus gnocchi spätzle maultaschen knödel ravioli tortellini",
  backen: "mehl zucker puderzucker vanillezucker backpulver natron salz pfeffer paprikapulver currypulver curry zimt gewürz oregano muskat öl olivenöl rapsöl sonnenblumenöl essig balsamico speisestärke stärke gelatine kakao kuvertüre schokotropfen mandeln haselnüsse rosinen paniermehl semmelbrösel trockenhefe kokosraspeln",
  fruehstueck: "müsli cornflakes haferflocken marmelade honig nutella nussnougatcreme erdnussbutter konfitüre granola porridge ahornsirup kaffee kaffeebohnen kaffeepads kaffeekapseln espresso tee",
  snacks: "schokolade chips kekse gummibärchen haribo bonbon nüsse erdnüsse cashews popcorn salzstangen cracker riegel müsliriegel lebkuchen kaugummi süßigkeiten flips waffeln",
  getraenke: "wasser mineralwasser sprudel saft apfelsaft orangensaft cola limo limonade fanta sprite bier wein rotwein weißwein sekt prosecco glühwein schorle apfelschorle eistee getränke rum gin wodka aperol energy sirup",
  haare: "shampoo spülung conditioner haarspray haargel haarkur haarfarbe haargummi haarbürste kamm trockenshampoo haarwachs haaröl",
  zahn: "zahnpasta zahncreme zahnbürste zahnbürsten zahnseide mundspülung mundwasser aufsteckbürsten interdentalbürsten",
  koerper: "duschgel seife handseife flüssigseife deo deodorant bodylotion handcreme sonnencreme sonnenmilch after_sun rasierer rasierklinge rasierschaum rasiergel badesalz schaumbad badeschaum fußcreme körperlotion labello lippenpflege creme",
  gesicht: "gesichtscreme mascara wimperntusche lippenstift make-up makeup concealer puder nagellack nagellackentferner abschminktücher mizellenwasser wattepads wattestäbchen parfum parfüm lidschatten gesichtsmaske nagelfeile",
  gesund: "pflaster ibuprofen paracetamol nasenspray hustensaft vitamine vitamin magnesium taschenapotheke halsbonbons fieberthermometer desinfektionsmittel verband kondome medikament tabletten aspirin nasentropfen augentropfen ohrentropfen hustenbonbons salbe wundsalbe mückenspray elektrolyte",
  papier: "klopapier toilettenpapier küchenrolle küchenpapier taschentücher tempos kosmetiktücher servietten tampons binden slipeinlagen feuchtes_toilettenpapier",
  putzen: "waschmittel colorwaschmittel vollwaschmittel weichspüler spülmittel spülmaschinentabs geschirrspültabs spülmaschinensalz klarspüler putzmittel allzweckreiniger badreiniger glasreiniger reiniger entkalker wc-reiniger schwamm schwämme putzlappen putztuch müllbeutel müllsäcke fleckenentferner wc-stein staubsaugerbeutel",
  baby: "windel feuchttücher babynahrung babybrei schnuller pre-milch folgemilch babyöl wundschutzcreme hipp quetschies babyflasche",
  tier: "katzenfutter hundefutter katzenstreu leckerli tierfutter vogelfutter hamsterfutter kauknochen nassfutter trockenfutter",
  haushalt: "alufolie frischhaltefolie backpapier gefrierbeutel batterie batterien glühbirne kerze teelichter streichhölzer feuerzeug geschenkpapier tesa klebeband kaffeefilter grillkohle backpinsel",
  bau: "schraube nägel dübel holzleim wandfarbe pinsel farbrolle malerkrepp schleifpapier sandpapier abdeckfolie silikon montagekleber spachtelmasse zement holzlasur bohrer kabelbinder steckdose verlängerungskabel blumenerde dünger rasensamen grassamen",
};
const DICT = [];
for (const [cat, words] of Object.entries(WORDS)) for (const w of words.split(" ")) DICT.push([w.replace(/_/g, " "), cat]);
const EXACT = new Set(["ei", "tee", "eis", "rum", "gin", "tk", "hack", "wein", "kamm", "mais", "dose", "wrap", "creme", "energy", "curry", "öl", "dill", "kohl", "wiener", "berliner", "binden", "hefe", "rind", "saft", "bier", "salbe", "tabletten", "silikon"]);
const SUFFIX = new Set(["öl", "tee", "eis", "wein", "kohl", "creme", "saft", "bier", "hack", "salbe"]);

export const norm = (s) => String(s || "").toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim();
// Gleiches Produkt trotz Einzahl/Mehrzahl: „Apfel" = „Äpfel", „Tomate" = „Tomaten". Nur zum Vergleichen, nie zum Anzeigen.
const UMLAUT = { ä: "a", ö: "o", ü: "u" };
export const sameKey = (s) => norm(s).split(" ").map((w) => (/^(kohle|schale)n?$/.test(w) ? w.replace(/n$/, "") // nicht Kohl, nicht Schal
  : w.replace(/eier$/, "ei").replace(/tücher$/, "tuch").replace(/[äöü]/g, (c) => UMLAUT[c]).replace(/(?<=...)s$/, "").replace(/(?<=...)(?:en|e|n)$/, "").replace(/(?<=...)s$/, ""))).join(" ");
const stems = (w) => [w, ...["n", "en", "s", "e", "er"].filter((x) => w.endsWith(x) && w.length - x.length > 3).map((x) => w.slice(0, -x.length))];

export function categorize(name) {
  const text = norm(name);
  let best = 0, cat = null;
  const words = text.split(" ");
  for (const [k, c] of DICT) {
    let s = 0;
    if (k.includes(" ")) { if ((" " + text + " ").includes(" " + k + " ")) s = 500; }
    else words.forEach((w, i) => {
      for (const v of stems(w)) {
        if (v === k) s = Math.max(s, 300 + i);
        else if (v.endsWith(k) && (!EXACT.has(k) || SUFFIX.has(k))) s = Math.max(s, 200 + i);
        else if (v.startsWith(k) && k.length > 3 && !EXACT.has(k)) s = Math.max(s, 100);
      }
    });
    if (s && s + k.length > best) { best = s + k.length; cat = c; }
  }
  return cat;
}

// ---------- Datum ----------
const p2 = (n) => String(n).padStart(2, "0");
export const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = fromIso(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
const DAYS = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];
const nextDay = (from, i, min = 0) => { let d = (i - fromIso(from).getDay() + 7) % 7; if (d < min) d += 7; return addDays(from, d); };

export function dueLabel(s, now = today()) {
  const n = Math.round((fromIso(s) - fromIso(now)) / 864e5);
  if (n === 0) return "Heute"; if (n === 1) return "Morgen"; if (n === -1) return "Gestern";
  const d = fromIso(s);
  if (n > 1 && n < 7) return d.toLocaleDateString("de-DE", { weekday: "long" });
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== fromIso(now).getFullYear() && { year: "numeric" }) });
}
export const REPS = { "1d": "Täglich", "wd": "Werktags", "1w": "Wöchentlich", "2w": "Alle 2 Wochen", "1m": "Monatlich", "1y": "Jährlich" };
export const repLabel = (r) => REPS[r] || (r && `Alle ${parseInt(r)} ${{ d: "Tage", w: "Wochen", m: "Monate", y: "Jahre" }[r.slice(-1)]}`);
export function nextDue(due, rep, now = today()) {
  const n = parseInt(rep) || 1, u = rep.slice(-1), start = due || now;
  let d = start, i = 0;
  do {
    i++;
    if (rep === "wd") { do d = addDays(d, 1); while ([0, 6].includes(fromIso(d).getDay())); }
    else if (u === "d") d = addDays(start, n * i);
    else if (u === "w") d = addDays(start, 7 * n * i);
    else d = addMonths(start, n * i * (u === "y" ? 12 : 1));
  } while (d <= now && i < 5000);
  return d;
}

// ---------- Eingabe verstehen ----------
const UNITS = "kg|g|gr|mg|l|liter|ml|cl|stück|stk|st|pck|pkg|packung|packungen|päckchen|pack|dose|dosen|glas|gläser|flasche|flaschen|kiste|kisten|kasten|bund|becher|tüte|tüten|beutel|tafel|tafeln|rolle|rollen|netz|scheiben|el|tl|prise|zehe|zehen|m|cm";
const NUM = "\\d+(?:[.,/]\\d+)?|½|¼|¾";
const Q_FRONT = new RegExp(`^(${NUM})\\s*(?:(${UNITS})\\.?|[x×])?\\s+(?=\\S)`, "iu");
const Q_BACK = new RegExp(`\\s+\\(?(${NUM})\\s*(${UNITS}|[x×])\\.?\\)?$`, "iu");
const qtyText = (n, u) => (u && !/^[x×]$/i.test(u) ? `${n} ${u}` : `${n}×`);

function parseQty(t) {
  let m = t.match(Q_FRONT);
  if (m) return [t.slice(m[0].length), qtyText(m[1], m[2])];
  m = t.match(Q_BACK);
  return m ? [t.slice(0, m.index), qtyText(m[1], m[2])] : [t, null];
}
const w = (re) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])`, "iu");

export function parseWhen(t, now = today()) {
  const r = {}; let m;
  const cut = (re, fn) => { if ((m = t.match(w(re))) && fn(m) !== false) t = t.replace(m[0], " "); };
  const D = DAYS.join("|");
  cut(`(?:jeden|jede|immer)\\s+(?:am\\s+)?(${D})s?`, (m) => { r.rep = "1w"; r.due = nextDay(now, DAYS.indexOf(m[1].toLowerCase())); });
  cut(`(${D})s`, (m) => { if (r.rep) return false; r.rep = "1w"; r.due = nextDay(now, DAYS.indexOf(m[1].toLowerCase())); });
  cut("täglich|jeden\\s+tag", () => { r.rep = "1d"; });
  cut("werktags|jeden\\s+werktag", () => { r.rep = "wd"; });
  cut("wöchentlich|jede\\s+woche", () => { r.rep = "1w"; });
  cut("monatlich|jeden\\s+monat", () => { r.rep = "1m"; });
  cut("jährlich|jedes\\s+jahr", () => { r.rep = "1y"; });
  cut("alle\\s+(\\d+)\\s+(tage|wochen|monate|jahre)", (m) => { if (!+m[1]) return false; r.rep = m[1] + { t: "d", w: "w", m: "m", j: "y" }[m[2][0].toLowerCase()]; });
  if (!r.due) {
    cut("(?:am\\s+|bis\\s+(?:zum\\s+)?)?(\\d{1,2})\\.(\\d{1,2})\\.?(\\d{4}|\\d{2})?", (m) => {
      const y = m[3] ? +m[3] + (m[3].length === 2 ? 2000 : 0) : fromIso(now).getFullYear();
      const make = (y) => { const d = new Date(y, m[2] - 1, +m[1]); return d.getMonth() === m[2] - 1 && d.getDate() === +m[1] ? iso(d) : null; };
      let d = make(y); if (!d) return false;
      if (!m[3] && d < now) d = make(y + 1) || d;
      r.due = d;
    });
    if (!r.due) cut("(?:bis\\s+)?übermorgen", () => { r.due = addDays(now, 2); });
    if (!r.due) cut("(?:bis\\s+)?heute(?:\\s+abend)?", () => { r.due = now; });
    if (!r.due) cut("(?:bis\\s+|ab\\s+)?morgen(?:\\s+(?:früh|abend))?", () => { r.due = addDays(now, 1); });
    if (!r.due) cut("in\\s+(\\d+|einem|einer|zwei|drei)\\s+(tag|tagen|woche|wochen|monat|monaten)", (m) => {
      const n = { einem: 1, einer: 1, zwei: 2, drei: 3 }[m[1].toLowerCase()] || +m[1], u = m[2][0].toLowerCase();
      r.due = u === "m" ? addMonths(now, n) : addDays(now, u === "w" ? 7 * n : n);
    });
    if (!r.due) cut(`(?:am\\s+|bis\\s+)?(?:(nächste[nr]?)\\s+)?(${D})`, (m) => { r.due = nextDay(now, DAYS.indexOf(m[2].toLowerCase()), 1); });
    if (!r.due) cut("(?:am\\s+)?wochenende", () => { r.due = nextDay(now, 6); });
  }
  const time = (h, min) => { if (h > 23 || min > 59) return false; r.time = `${p2(h)}:${p2(min)}`; r.due ||= now; };
  cut("(?:um\\s+|gegen\\s+)?(\\d{1,2})[:.](\\d{2})(?:\\s*uhr)?", (m) => time(+m[1], +m[2]));
  if (!r.time) cut("(?:um\\s+|gegen\\s+)?(\\d{1,2})\\s*uhr", (m) => time(+m[1], 0));
  if (r.rep && !r.due) r.due = r.rep === "wd" && [0, 6].includes(fromIso(now).getDay()) ? nextDay(now, 1) : now;
  return [t.replace(/\s+/g, " ").trim(), r];
}

// Rohtext → Liste erkannter Einträge. shopping: true = Produkte, false = Aufgaben, null = selbst entscheiden
export function parse(text, { shopping = null, members = [], now = today(), spoken = false } = {}) {
  const lines = text.split(/\n+/).map((s) => s.replace(/^\s*(?:[-*•▢☐✓]|\[[ x]?\])\s*/i, "").trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    let [plain, when] = parseWhen(line, now);
    const isTask = shopping === false || (shopping === null && !!(when.due || when.rep));
    let parts = isTask ? [line] : splitItems(line, spoken);
    // Ohne vorgegebene Liste: „Kuchen bringen" ist eine Aufgabe, „Milch kaufen" ein Produkt, unbekannte Sätze bleiben ganz.
    let known = shopping;
    if (shopping === null && !isTask) {
      known = parts.some((p) => { const [n, q] = parseQty(p); return (q || categorize(n)) && !VERB(n); });
      if (!known) parts = [line];
    }
    for (let t of parts) {
      const it = {};
      t = t.replace(/(?:^|\s)@([\p{L}-]+)/gu, (all, n) => {
        const m = members.find((m) => m.name.toLowerCase().startsWith(n.toLowerCase()));
        if (!m) return all; it.who = m.id; return " ";
      });
      t = t.replace(/(?:^|\s)!+(?=\s|$)|!!+$/g, () => { it.star = 1; return " "; }).trim();
      if (isTask) { const [rest, w] = parseWhen(t, now); if (rest) { t = rest; Object.assign(it, w); } }
      else { const [rest, q] = parseQty(t); t = known ? rest.replace(BUY, "") : rest; if (q) it.qty = q; it.cat = categorize(t); }
      t = t.replace(/\s+/g, " ").replace(/^[,;\s]+|[,;\s]+$/g, "");
      if (t) out.push({ ...it, task: isTask || known === false, title: t[0].toUpperCase() + t.slice(1) });
    }
  }
  return out;
}
const BUY = /\s+(?:ein)?(?:kaufen|besorgen|holen|mitbringen)$/i;
const VERB = (t) => { const w = t.replace(BUY, "").split(" "), l = w.at(-1); return w.length > 1 && /^\p{Ll}.*(?:en|ern|eln)$/u.test(l) && !categorize(l); };
function splitItems(line, spoken) { // gesprochen gibt es keine Kommas, darum reicht dort ein bekanntes Produkt zum Trennen
  const parts = line.split(/\s*;\s*|\s*,\s*(?!\d)|(?<!\d)\s*,\s*/).filter(Boolean);
  return parts.flatMap((p) => {
    const u = p.split(/\s+und\s+/i);
    return u.length > 1 && u[spoken ? "some" : "every"]((x) => categorize(parseQty(x.trim())[0])) ? u : [p];
  });
}
