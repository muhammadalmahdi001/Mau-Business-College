// INT-156 (PRD-UXA-05): platform page strings in English and Kiswahili. Strings are data, not code: add a language by adding one object.
// Static text carries data-i18n="key" (or data-i18n-aria / data-i18n-title / data-i18n-placeholder for attributes); script text uses t(key, vars).
// The choice is a per-browser convenience kept in localStorage; with nothing stored the browser language decides. Kiswahili wording is
// flagged "needs native-speaker review" in the register: it is a working translation, not a signed-off one.
export const LANGS = { en: "English", sw: "Kiswahili" };
export const DICT = {
  en: {
    "nav.overview": "Overview",
    "nav.labs": "Practical labs",
    "nav.records": "Records",
    "nav.help": "Help & support",
    "nav.dashboard": "Dashboard",
    "nav.activity": "Recent activity",
    "nav.notifications": "Notifications",
    "nav.results": "Results",
    "nav.status": "Platform status",
    "nav.back": "\u2190 Back to MAU portal",
    "signout.short": "Sign out",
    "menu.search": "Search menu...",
    "role.label": "Practical platform",
    "signin.kicker": "Student & staff sign in",
    "signin.welcome": "Welcome back",
    "photo.title": "Pick up where you left off.",
    "photo.text": "Your practical labs, simulations and evidence are all in your account.",
    forgot: "Trouble signing in? Contact your programme's helpdesk.",
    "brand.sub": "Virtual Learning & Practical Training",
    "lang.label": "Language",
    "help.link": "Help",
    skip: "Skip to main content",
    "banner.demo": "Demonstration environment: not for real learner data.",
    "signin.title": "Sign in once",
    "signin.lead":
      "One account opens both the Virtual Business Lab and the Virtual Technology Lab.",
    "signin.portal": "Sign in with the portal",
    "signin.portalTitle": "Sign in with your portal account",
    "field.email": "Email",
    "field.password": "Password",
    "field.code": "Authenticator code",
    "signin.submit": "Sign in",
    "notice.title": "Privacy notice",
    "notice.accept": "I have read and accept this notice",
    "notice.required": "Please accept the privacy notice to sign in.",
    "err.signin": "Sign-in failed",
    "err.rate": "Too many attempts. Wait a moment and try again.",
    "err.unreachable": "The platform could not be reached. Try again shortly.",
    "err.portal": "Portal sign-in failed.",
    "err.newtab": "Could not open a new tab. Sign in again.",
    "home.title": "Your practical environments",
    "tile.vbl.title": "Virtual Business Lab",
    "tile.vbl.text":
      "Accounting, business operations, simulations, assessments, portfolio of evidence.",
    "tile.vtl.title": "Virtual Technology Lab",
    "tile.vtl.text": "ICT, networking, cybersecurity, programming and technical assessments.",
    "pill.open": "Open",
    "pill.reauth": "Sign in again to enable",
    "pill.unavailable": "Not available for your programme",
    "newtab.vbl": "Open Business Lab in a new tab",
    "newtab.vtl": "Open Technology Lab in a new tab",
    signout: "Sign out of both labs",
    "dash.title": "My progress",
    "dash.official": "Official results",
    "dash.lab": "Lab decisions",
    "dash.competent": "Competent",
    "dash.notyet": "Not yet competent",
    "dash.evidence": "Evidence items",
    "dash.awaiting": "awaiting a decision",
    "dash.attendance": "Attendance",
    "dash.next": "Next sessions",
    "dash.nonext": "No upcoming sessions.",
    "dash.calendar": "Download my timetable (.ics)",
    "dash.none": "Nothing yet.",
    "work.title": "Staff worklist",
    "work.awaiting": "Evidence awaiting a decision",
    "work.stale": "waiting {n}+ days",
    "work.resubmit": "Awaiting resubmission",
    "work.empty": "Nothing is waiting.",
    "search.title": "Search",
    "search.label": "Search units, competencies, timetable and notifications",
    "search.go": "Search",
    "search.none": "No matches.",
    "search.short": "Type at least two characters.",
    "search.open": "Open",
    "tl.title": "Recent activity",
    "tl.all": "Everything",
    "tl.result": "Results",
    "tl.evidence": "Evidence",
    "tl.attendance": "Attendance",
    "tl.notification": "Notifications",
    "tl.timetable": "Timetable",
    "tl.filter": "Show",
    "res.title": "Results",
    "res.official": "Official (from the portal)",
    "res.lab": "Practice and lab decisions (not official)",
    "notes.title": "Notifications",
    "notes.none": "No notifications.",
    "status.title": "Platform status",
    "state.up": "up",
    "state.down": "down",
    "state.degraded": "degraded",
    "state.unknown": "unknown",
    "help.title": "How to use the platform",
    "help.learner": "For learners",
    "help.trainer": "For trainers and assessors",
    "help.admin": "For administrators",
    "help.back": "Back to the platform home",
    "help.l1":
      "Sign in once on the platform home. The same session opens the Virtual Business Lab and the Virtual Technology Lab: you are not asked again.",
    "help.l2":
      "Your home page shows which labs apply to your programme, your progress, your next sessions and your notifications.",
    "help.l3":
      "Official results come from the portal. Anything a lab shows you as a practice or lab decision is not official until the portal publishes it.",
    "help.l4":
      'Use "Open in a new tab" to keep both labs side by side. Use the MAU button at the bottom left of any lab page to come back here or to sign out of both labs.',
    "help.l5": "Your timetable can be downloaded as an .ics file and added to any calendar app.",
    "help.t1":
      "The worklist on the home page lists evidence waiting for a decision, oldest first, and evidence waiting for a learner to resubmit.",
    "help.t2":
      "Decisions are made in the Virtual Business Lab; they appear on the platform as lab decisions within minutes.",
    "help.t3":
      "Search finds units, competencies and sessions across both labs, and opens the right lab page.",
    "help.a1":
      "The administration console shows service health, event delivery, publishers and identities. Dangerous actions ask you to confirm your password again.",
    "help.a2":
      "Use the console to end a person's sessions, export a person's data, archive the audit log, and reload secrets without a restart.",
    "help.a3":
      "If a lab is down, learners see a friendly page and the home page says which service is affected.",
    "help.admin.open": "Open the administration console",
  },
  sw: {
    "nav.overview": "Muhtasari",
    "nav.labs": "Maabara za vitendo",
    "nav.records": "Rekodi",
    "nav.help": "Msaada",
    "nav.dashboard": "Dashibodi",
    "nav.activity": "Shughuli za hivi karibuni",
    "nav.notifications": "Arifa",
    "nav.results": "Matokeo",
    "nav.status": "Hali ya mfumo",
    "nav.back": "Rudi kwenye tovuti ya MAU",
    "signout.short": "Toka",
    "menu.search": "Tafuta menyu...",
    "role.label": "Jukwaa la vitendo",
    "signin.kicker": "Ingia kwa wanafunzi na wafanyakazi",
    "signin.welcome": "Karibu tena",
    "photo.title": "Endelea ulipoishia.",
    "photo.text": "Maabara zako za vitendo, masimulizi na ushahidi vyote viko kwenye akaunti yako.",
    forgot: "Una tatizo la kuingia? Wasiliana na dawati la msaada la programu yako.",
    "brand.sub": "Mafunzo ya Kidijitali na Vitendo",
    "lang.label": "Lugha",
    "help.link": "Msaada",
    skip: "Ruka hadi maudhui makuu",
    "banner.demo": "Mazingira ya majaribio: si kwa data halisi ya wanafunzi.",
    "signin.title": "Ingia mara moja",
    "signin.lead": "Akaunti moja hufungua Maabara ya Biashara na Maabara ya Teknolojia.",
    "signin.portal": "Ingia kupitia lango kuu",
    "signin.portalTitle": "Ingia kwa akaunti ya lango kuu",
    "field.email": "Barua pepe",
    "field.password": "Nenosiri",
    "field.code": "Msimbo wa kithibitishaji",
    "signin.submit": "Ingia",
    "notice.title": "Taarifa ya faragha",
    "notice.accept": "Nimesoma na ninakubali taarifa hii",
    "notice.required": "Tafadhali kubali taarifa ya faragha ili uingie.",
    "err.signin": "Kuingia kumeshindikana",
    "err.rate": "Majaribio mengi mno. Subiri kidogo kisha ujaribu tena.",
    "err.unreachable": "Jukwaa halikupatikana. Jaribu tena baadaye kidogo.",
    "err.portal": "Kuingia kupitia lango kuu kumeshindikana.",
    "err.newtab": "Imeshindikana kufungua kichupo kipya. Ingia tena.",
    "home.title": "Mazingira yako ya vitendo",
    "tile.vbl.title": "Maabara ya Biashara",
    "tile.vbl.text": "Uhasibu, uendeshaji wa biashara, uigaji, tathmini, na jalada la ushahidi.",
    "tile.vtl.title": "Maabara ya Teknolojia",
    "tile.vtl.text": "TEHAMA, mitandao, usalama wa mtandao, programu na tathmini za kiufundi.",
    "pill.open": "Fungua",
    "pill.reauth": "Ingia tena ili kuwezesha",
    "pill.unavailable": "Haipatikani kwa programu yako",
    "newtab.vbl": "Fungua Maabara ya Biashara kwenye kichupo kipya",
    "newtab.vtl": "Fungua Maabara ya Teknolojia kwenye kichupo kipya",
    signout: "Toka kwenye maabara zote mbili",
    "dash.title": "Maendeleo yangu",
    "dash.official": "Matokeo rasmi",
    "dash.lab": "Maamuzi ya maabara",
    "dash.competent": "Mwenye uwezo",
    "dash.notyet": "Bado hana uwezo",
    "dash.evidence": "Vipengele vya ushahidi",
    "dash.awaiting": "vinasubiri uamuzi",
    "dash.attendance": "Mahudhurio",
    "dash.next": "Vipindi vijavyo",
    "dash.nonext": "Hakuna vipindi vijavyo.",
    "dash.calendar": "Pakua ratiba yangu (.ics)",
    "dash.none": "Bado hakuna.",
    "work.title": "Orodha ya kazi ya wafanyakazi",
    "work.awaiting": "Ushahidi unaosubiri uamuzi",
    "work.stale": "unasubiri siku {n}+",
    "work.resubmit": "Unasubiri kuwasilishwa tena",
    "work.empty": "Hakuna kinachosubiri.",
    "search.title": "Tafuta",
    "search.label": "Tafuta vitengo, umahiri, ratiba na arifa",
    "search.go": "Tafuta",
    "search.none": "Hakuna kilichopatikana.",
    "search.short": "Andika angalau herufi mbili.",
    "search.open": "Fungua",
    "tl.title": "Shughuli za hivi karibuni",
    "tl.all": "Yote",
    "tl.result": "Matokeo",
    "tl.evidence": "Ushahidi",
    "tl.attendance": "Mahudhurio",
    "tl.notification": "Arifa",
    "tl.timetable": "Ratiba",
    "tl.filter": "Onyesha",
    "res.title": "Matokeo",
    "res.official": "Rasmi (kutoka lango kuu)",
    "res.lab": "Mazoezi na maamuzi ya maabara (si rasmi)",
    "notes.title": "Arifa",
    "notes.none": "Hakuna arifa.",
    "status.title": "Hali ya jukwaa",
    "state.up": "inafanya kazi",
    "state.down": "imezimika",
    "state.degraded": "inasuasua",
    "state.unknown": "haijulikani",
    "help.title": "Jinsi ya kutumia jukwaa",
    "help.learner": "Kwa wanafunzi",
    "help.trainer": "Kwa wakufunzi na watathmini",
    "help.admin": "Kwa wasimamizi",
    "help.back": "Rudi kwenye ukurasa mkuu wa jukwaa",
    "help.l1":
      "Ingia mara moja kwenye ukurasa mkuu. Kipindi hicho hicho hufungua Maabara ya Biashara na Maabara ya Teknolojia: hutaombwa kuingia tena.",
    "help.l2":
      "Ukurasa wako mkuu unaonyesha maabara zinazohusu programu yako, maendeleo yako, vipindi vijavyo na arifa zako.",
    "help.l3":
      "Matokeo rasmi hutoka kwenye lango kuu. Chochote maabara inachokuonyesha kama zoezi au uamuzi wa maabara si rasmi hadi lango kuu lilipochapishe.",
    "help.l4":
      'Tumia "Fungua kwenye kichupo kipya" kuweka maabara zote mbili kando kwa kando. Tumia kitufe cha MAU chini kushoto kwenye ukurasa wowote wa maabara kurudi hapa au kutoka kwenye maabara zote mbili.',
    "help.l5":
      "Ratiba yako inaweza kupakuliwa kama faili ya .ics na kuongezwa kwenye programu yoyote ya kalenda.",
    "help.t1":
      "Orodha ya kazi kwenye ukurasa mkuu inaorodhesha ushahidi unaosubiri uamuzi, wa zamani zaidi kwanza, na ushahidi unaosubiri mwanafunzi awasilishe tena.",
    "help.t2":
      "Maamuzi hufanyika kwenye Maabara ya Biashara; huonekana kwenye jukwaa kama maamuzi ya maabara ndani ya dakika chache.",
    "help.t3":
      "Utafutaji hupata vitengo, umahiri na vipindi katika maabara zote mbili, na hufungua ukurasa sahihi wa maabara.",
    "help.a1":
      "Kiweko cha usimamizi kinaonyesha afya ya huduma, uwasilishaji wa matukio, wachapishaji na utambulisho. Hatua hatarishi zitakuomba uthibitishe nenosiri lako tena.",
    "help.a2":
      "Tumia kiweko kumaliza vipindi vya mtu, kusafirisha data ya mtu, kuhifadhi kumbukumbu za ukaguzi, na kupakia upya siri bila kuanzisha upya.",
    "help.a3":
      "Maabara ikizimika, wanafunzi huona ukurasa wa kirafiki na ukurasa mkuu unasema huduma ipi imeathirika.",
    "help.admin.open": "Fungua kiweko cha usimamizi",
  },
};
const KEY = "mau.lang";
export function currentLang() {
  let s = null;
  try {
    s = localStorage.getItem(KEY);
  } catch {
    /* blocked */
  }
  if (s && DICT[s]) return s;
  return (navigator.language || "en").toLowerCase().startsWith("sw") ? "sw" : "en";
}
export function t(key, vars = {}) {
  const d = DICT[currentLang()];
  let s = d[key] ?? DICT.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
export function applyI18n(root = document) {
  document.documentElement.lang = currentLang();
  for (const [attr, set] of [
    [
      "data-i18n",
      (e, v) => {
        e.textContent = v;
      },
    ],
    ["data-i18n-aria", (e, v) => e.setAttribute("aria-label", v)],
    ["data-i18n-title", (e, v) => e.setAttribute("title", v)],
    ["data-i18n-placeholder", (e, v) => e.setAttribute("placeholder", v)],
  ])
    for (const e of root.querySelectorAll(`[${attr}]`)) set(e, t(e.getAttribute(attr)));
}
export function mountSwitcher(select, onChange = () => {}) {
  select.replaceChildren(
    ...Object.entries(LANGS).map(([k, v]) => {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = v;
      return o;
    }),
  );
  select.value = currentLang();
  select.addEventListener("change", () => {
    try {
      localStorage.setItem(KEY, select.value);
    } catch {
      /* blocked */
    }
    applyI18n();
    onChange(select.value);
  });
}
