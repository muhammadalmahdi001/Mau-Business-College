// Interface language: English and Kiswahili for the shell, navigation, dashboard and common actions.
// Lab content (feature titles, summaries, quiz text, glossary) is English only in this build.
// NOTE: the Kiswahili strings are a first pass by the build author. Have a Swahili speaker review
// them before release; wording that sounds natural to a learner matters more than literal accuracy.

export const LANGS = { en: "English", sw: "Kiswahili" };

const en = {
  "nav.learn": "Learn",
  "nav.mywork": "My work",
  "nav.progress": "Progress",
  "nav.account": "Account",
  "nav.dashboard": "Dashboard",
  "nav.labs": "Labs",
  "nav.tracks": "Learning tracks",
  "nav.tasks": "Tasks",
  "nav.review": "Spaced review",
  "nav.quizzes": "Quizzes",
  "nav.glossary": "Glossary",
  "nav.terminal": "Lab terminal",
  "nav.journal": "Journal",
  "nav.history": "Run history",
  "nav.portfolio": "Portfolio",
  "nav.planner": "Study planner",
  "nav.helpRequests": "Help requests",
  "nav.achievements": "Achievements",
  "nav.skills": "Skills map",
  "nav.insights": "Insights",
  "nav.summary": "Practice summary",
  "nav.inbox": "Inbox",
  "nav.settings": "Settings",
  "nav.help": "Help & shortcuts",
  "nav.search": "Search everything",
  "nav.collections": "Collections",
  "nav.snapshots": "Saved results",
  "nav.reference": "Reference sheets",
  "nav.streak": "Streak calendar",
  "common.search": "Search labs, tracks, pages…",
  "common.signOut": "Sign out",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.run": "Run",
  "common.reset": "Reset",
  "common.delete": "Delete",
  "common.edit": "Edit",
  "common.add": "Add",
  "common.back": "Back",
  "common.next": "Next",
  "common.previous": "Previous",
  "common.start": "Start",
  "common.resume": "Resume",
  "common.retake": "Retake",
  "common.submit": "Submit",
  "common.loading": "Loading…",
  "common.viewAll": "View all",
  "common.none": "Nothing here yet.",
  "greet.late": "Working late",
  "greet.morning": "Good morning",
  "greet.afternoon": "Good afternoon",
  "greet.evening": "Good evening",
  "dash.welcomeNew": "Welcome to the lab. Pick a feature, run it, and your progress starts here.",
  "dash.tried": "You have tried {n} of {total} features across {labs} labs.",
  "dash.xpToLevel": "{n} XP to level {level}",
  "dash.totalRuns": "Total runs",
  "dash.featuresTried": "Features tried",
  "dash.reviewsDue": "Reviews due",
  "dash.openTasks": "Open tasks",
  "dash.suggested": "Suggested next",
  "dash.recent": "Recent runs",
  "dash.thisWeek": "This week",
  "dash.activity": "Activity",
  "dash.coverage": "Lab coverage",
  "dash.yourTracks": "Your tracks",
  "dash.favourites": "Favourites",
  "dash.achievements": "Achievements",
  "dash.challenge": "Today’s challenge",
  "dash.level": "Level {n}",
  "dash.streak": "{n} day streak",
  "dash.restDay": "Take today as a rest day",
  "dash.restOn": "Rest day set. Your streak is safe.",
  "dash.challengeDone": "Challenge complete",
  "dash.challengeGo": "Open the feature",
  "set.language": "Language",
  "set.appearance": "Appearance",
  "set.theme": "Theme",
  "set.density": "Density",
  "set.fontSize": "Text size",
  "set.contrast": "Contrast",
  "set.font": "Typeface",
  "set.readable": "Easy to read",
  "set.systemFont": "Standard",
  "set.highContrast": "High contrast",
  "set.normalContrast": "Normal",
  "help.ask": "Ask for help",
  "help.title": "Help requests",
  "offline.bar": "You are offline. Browsing cached pages works.",
};

const sw = {
  "nav.learn": "Jifunze",
  "nav.mywork": "Kazi yangu",
  "nav.progress": "Maendeleo",
  "nav.account": "Akaunti",
  "nav.dashboard": "Dashibodi",
  "nav.labs": "Maabara",
  "nav.tracks": "Njia za kujifunza",
  "nav.tasks": "Majukumu",
  "nav.review": "Mapitio ya mara kwa mara",
  "nav.quizzes": "Majaribio",
  "nav.glossary": "Msamiati",
  "nav.terminal": "Terminali ya maabara",
  "nav.journal": "Shajara",
  "nav.history": "Historia ya uendeshaji",
  "nav.portfolio": "Jalada la ushahidi",
  "nav.planner": "Ratiba ya masomo",
  "nav.helpRequests": "Maombi ya msaada",
  "nav.achievements": "Mafanikio",
  "nav.skills": "Ramani ya ujuzi",
  "nav.insights": "Uchambuzi",
  "nav.summary": "Muhtasari wa mazoezi",
  "nav.inbox": "Kikasha",
  "nav.settings": "Mipangilio",
  "nav.help": "Msaada na njia za mkato",
  "nav.search": "Tafuta kila kitu",
  "nav.collections": "Makusanyo",
  "nav.snapshots": "Matokeo yaliyohifadhiwa",
  "nav.reference": "Karatasi za marejeo",
  "nav.streak": "Kalenda ya mfululizo",
  "common.search": "Tafuta maabara, njia, kurasa…",
  "common.signOut": "Toka",
  "common.save": "Hifadhi",
  "common.cancel": "Ghairi",
  "common.close": "Funga",
  "common.run": "Endesha",
  "common.reset": "Weka upya",
  "common.delete": "Futa",
  "common.edit": "Hariri",
  "common.add": "Ongeza",
  "common.back": "Rudi",
  "common.next": "Inayofuata",
  "common.previous": "Iliyotangulia",
  "common.start": "Anza",
  "common.resume": "Endelea",
  "common.retake": "Fanya tena",
  "common.submit": "Wasilisha",
  "common.loading": "Inapakia…",
  "common.viewAll": "Tazama zote",
  "common.none": "Bado hakuna kitu hapa.",
  "greet.late": "Unafanya kazi usiku",
  "greet.morning": "Habari za asubuhi",
  "greet.afternoon": "Habari za mchana",
  "greet.evening": "Habari za jioni",
  "dash.welcomeNew":
    "Karibu maabara. Chagua kipengele, kiendeshe, na maendeleo yako yataanzia hapa.",
  "dash.tried": "Umejaribu vipengele {n} kati ya {total} katika maabara {labs}.",
  "dash.xpToLevel": "Pointi {n} za XP hadi kiwango cha {level}",
  "dash.totalRuns": "Jumla ya uendeshaji",
  "dash.featuresTried": "Vipengele ulivyojaribu",
  "dash.reviewsDue": "Mapitio yanayosubiri",
  "dash.openTasks": "Majukumu wazi",
  "dash.suggested": "Inayopendekezwa",
  "dash.recent": "Uendeshaji wa karibuni",
  "dash.thisWeek": "Wiki hii",
  "dash.activity": "Shughuli",
  "dash.coverage": "Ufikiaji wa maabara",
  "dash.yourTracks": "Njia zako",
  "dash.favourites": "Vipendwa",
  "dash.achievements": "Mafanikio",
  "dash.challenge": "Changamoto ya leo",
  "dash.level": "Kiwango cha {n}",
  "dash.streak": "Mfululizo wa siku {n}",
  "dash.restDay": "Chukua leo kama siku ya mapumziko",
  "dash.restOn": "Siku ya mapumziko imewekwa. Mfululizo wako uko salama.",
  "dash.challengeDone": "Changamoto imekamilika",
  "dash.challengeGo": "Fungua kipengele",
  "set.language": "Lugha",
  "set.appearance": "Mwonekano",
  "set.theme": "Mandhari",
  "set.density": "Msongamano",
  "set.fontSize": "Ukubwa wa maandishi",
  "set.contrast": "Utofautishaji",
  "set.font": "Aina ya herufi",
  "set.readable": "Rahisi kusoma",
  "set.systemFont": "Ya kawaida",
  "set.highContrast": "Utofautishaji wa juu",
  "set.normalContrast": "Kawaida",
  "help.ask": "Omba msaada",
  "help.title": "Maombi ya msaada",
  "offline.bar": "Huna mtandao. Kurasa zilizohifadhiwa bado zinafanya kazi.",
};

export const DICTS = { en, sw };
let lang = "en";

export const getLang = () => lang;
export function setLang(l) {
  lang = DICTS[l] ? l : "en";
  document.documentElement.lang = lang;
  return lang;
}

/** t('dash.tried', { n: 3, total: 400, labs: 2 }). Falls back to English, then to the key. */
export function t(key, vars) {
  const raw = DICTS[lang][key] ?? en[key] ?? key;
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : raw;
}

export const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Used by the tests: every English key exists in every language with the same placeholders. */
export function missing() {
  const problems = [];
  for (const [code, d] of Object.entries(DICTS)) {
    for (const k of Object.keys(en)) {
      if (!(k in d)) problems.push(`${code}: missing ${k}`);
      else if (placeholders(d[k]).join() !== placeholders(en[k]).join())
        problems.push(`${code}: placeholders differ for ${k}`);
    }
    for (const k of Object.keys(d)) if (!(k in en)) problems.push(`${code}: extra key ${k}`);
  }
  return problems;
}
