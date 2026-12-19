// FE-FND-25: interface text lives in one catalogue. English is the source: a string with no entry in another language is shown in English,
// so a half-finished translation never leaves a blank. Only the app shell (menus, tabs, top bar, shortcuts help, offline notices) is translated
// so far; screens still write their own English and move into the catalogue one at a time.
// The Kiswahili below needs review by a native speaker before it is shown to students; that is the first thing to do with this file.
//
// t(text, vars)   -> the text in the current language, with {name} placeholders filled from vars
// setLang(code)   -> remembers the choice (a preference, never a secret, so localStorage is fine) and updates <html lang>
export const LANGS = [
  { code: "en", name: "English" },
  { code: "sw", name: "Kiswahili" },
];

export const CATALOGUE = {
  sw: {
    // main navigation
    Dashboard: "Dashibodi",
    Companies: "Kampuni",
    "My portfolio": "Jalada langu",
    Competencies: "Umahiri",
    Scenarios: "Matukio ya mazoezi",
    Assistants: "Wasaidizi",
    Analytics: "Uchambuzi",
    Learning: "Kujifunza",
    "Reading and library": "Usomaji na maktaba",
    "Teaching videos": "Video za kufundishia",
    Results: "Matokeo",
    "My files": "Faili zangu",
    "Assessment queue": "Foleni ya tathmini",
    "Assessment quality": "Ubora wa tathmini",
    Registers: "Madaftari",
    Users: "Watumiaji",
    Cohorts: "Makundi",
    "Programmes and units": "Programu na vitengo",
    "System administration": "Usimamizi wa mfumo",
    "Verify a printout": "Thibitisha nakala iliyochapishwa",
    "Account and security": "Akaunti na usalama",
    "About this Lab": "Kuhusu Maabara hii",
    // company tabs
    Overview: "Muhtasari",
    "Chart of accounts": "Chati ya akaunti",
    Journals: "Majarida ya hesabu",
    "Trial balance": "Mizania ya majaribio",
    "Profit and loss": "Faida na hasara",
    "Monthly charts": "Chati za kila mwezi",
    "Compare periods": "Linganisha vipindi",
    "Balance sheet": "Mizania",
    Customers: "Wateja",
    Receivables: "Madeni ya wateja",
    Suppliers: "Wasambazaji",
    Payables: "Madeni ya wasambazaji",
    Inventory: "Hesabu ya bidhaa",
    People: "Watu",
    Sales: "Mauzo",
    Purchasing: "Manunuzi",
    Payroll: "Mishahara",
    "Petty cash": "Fedha ndogo",
    "Fixed assets": "Mali za kudumu",
    Budgets: "Bajeti",
    Tax: "Kodi",
    "Management accounting": "Uhasibu wa usimamizi",
    Audit: "Ukaguzi",
    Negotiations: "Majadiliano",
    "Bank reconciliation": "Usuluhishi wa benki",
    Treasury: "Hazina",
    Calendar: "Kalenda",
    Deadlines: "Tarehe za mwisho",
    "Company structure": "Muundo wa kampuni",
    Reports: "Ripoti",
    "Business tools": "Zana za biashara",
    Adjustments: "Marekebisho",
    "Templates and recurring": "Violezo na marudio",
    Projects: "Miradi",
    Operations: "Shughuli",
    Inbox: "Kikasha",
    "Ledger controls": "Udhibiti wa leja",
    "Year-end closing": "Kufunga mwaka",
    Records: "Kumbukumbu",
    Errors: "Makosa",
    Documents: "Nyaraka",
    Team: "Timu",
    Import: "Leta data",
    Exports: "Hamisha data",
    "Organisation chart": "Chati ya shirika",
    "Profile history": "Historia ya wasifu",
    "Stock checks": "Ukaguzi wa bidhaa",
    "Tax reconciliation": "Usuluhishi wa kodi",
    "Scenario editor": "Kihariri cha matukio",
    "Rename programmes and units": "Badilisha majina ya programu na vitengo",
    // top bar and shell
    "Sign out": "Toka",
    Menu: "Menyu",
    "Skip to content": "Ruka hadi maudhui",
    Language: "Lugha",
    "Switch company": "Badilisha kampuni",
    "Loading the Lab\u2026": "Inapakia Maabara\u2026",
    "You are offline. Changes can't be saved until you reconnect.":
      "Huna mtandao. Mabadiliko hayawezi kuhifadhiwa hadi uunganishwe tena.",
    "{title} loaded": "{title} imepakiwa",
    // offline reading
    "You are offline. This is the copy of this screen saved at {time}. Nothing here can be changed until you reconnect.":
      "Huna mtandao. Hii ni nakala ya skrini hii iliyohifadhiwa saa {time}. Hakuna kinachoweza kubadilishwa hadi uunganishwe tena.",
    "Install the Lab on this device": "Weka Maabara kwenye kifaa hiki",
    // shortcuts help
    "Keyboard shortcuts": "Njia za mkato za kibodi",
    Close: "Funga",
    "Show this list": "Onyesha orodha hii",
    "Go to the dashboard": "Nenda kwenye dashibodi",
    "Go to companies": "Nenda kwenye kampuni",
    "Go to the assessment queue": "Nenda kwenye foleni ya tathmini",
    "Focus the first search or pick box": "Weka mshale kwenye kisanduku cha kwanza cha utafutaji",
    "Add a line to the journal or order being typed":
      "Ongeza mstari kwenye jarida au oda inayoandikwa",
    "Save or post the form you are typing in": "Hifadhi au chapisha fomu unayoandika",
    "Remove the last empty line": "Ondoa mstari wa mwisho usio na kitu",
  },
};

// Batch 47: the strings of the new screens, the dashboard and the shared components live in their own file so this one stays readable.
import { SW47 } from "./i18n-sw47.js";
Object.assign(CATALOGUE.sw, SW47);

let lang = "en";
const KEY = "vbl.lang";

export function getLang() {
  return lang;
}
export function isLang(code) {
  return LANGS.some((l) => l.code === code);
}

export function setLang(code, { remember = true } = {}) {
  lang = isLang(code) ? code : "en";
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  if (remember) {
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* storage blocked: the choice lasts until the page closes */
    }
  }
  return lang;
}

// The saved choice, else the device language when we have it, else English.
export function initLang(
  deviceLanguages = typeof navigator !== "undefined"
    ? navigator.languages || [navigator.language]
    : [],
) {
  let saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* blocked */
  }
  if (saved && isLang(saved)) return setLang(saved, { remember: false });
  const hit = (deviceLanguages || [])
    .map((x) =>
      String(x || "")
        .slice(0, 2)
        .toLowerCase(),
    )
    .find((x) => isLang(x));
  return setLang(hit || "en", { remember: false });
}

export function t(text, vars) {
  const s = String(text ?? "");
  let out =
    lang !== "en" && CATALOGUE[lang] && Object.prototype.hasOwnProperty.call(CATALOGUE[lang], s)
      ? CATALOGUE[lang][s]
      : s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out;
}

// Which English strings have no translation yet: the to-do list for a translator. Pure, so a test or a script can print it.
export function missing(code, strings) {
  const c = CATALOGUE[code] || {};
  return [...new Set(strings)].filter((s) => !(s in c));
}
