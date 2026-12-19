// Navigation definitions shared by the shell and the tests. `needs` = any one of these permissions shows the item;
// the server still decides what is allowed (a hidden link is a convenience, never the control).
import { html, token, raw } from "./html.js";
import { buildHash } from "./router.js";
import { t } from "./i18n.js";

export const MAIN_NAV = [
  { id: "home", text: "Dashboard", href: "#/" },
  { id: "companies", text: "Companies", href: "#/companies", hideFor: ["employer_supervisor"] },
  { id: "portfolio", text: "My portfolio", href: "#/portfolio", roles: ["student"] },
  { id: "competencies", text: "Competencies", href: "#/competencies" },
  { id: "scenarios", text: "Scenarios", href: "#/scenarios", hideFor: ["employer_supervisor"] },
  {
    id: "scenario-editor",
    text: "Scenario editor",
    href: "#/scenarios/editor",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "scenario-tools",
    text: "Scenario tools",
    href: "#/scenarios/tools",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "scenario-director",
    text: "Scenario director",
    href: "#/scenarios/director",
    roles: ["institution_admin", "trainer"],
  },
  { id: "assistants", text: "Assistants", href: "#/assistant", hideFor: ["employer_supervisor"] },
  {
    id: "analytics",
    text: "Analytics",
    href: "#/analytics",
    roles: ["institution_admin", "trainer", "assessor", "qa"],
  },
  { id: "learning", text: "Learning", href: "#/learning", hideFor: ["employer_supervisor"] },
  {
    id: "reading",
    text: "Reading and library",
    href: "#/reading",
    hideFor: ["employer_supervisor"],
  },
  { id: "videos", text: "Teaching videos", href: "#/videos", hideFor: ["employer_supervisor"] },
  { id: "my-library", text: "My library", href: "#/library/mine", roles: ["student"] },
  {
    id: "decided",
    text: "Decided attempts",
    href: "#/assessments/decided",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "my-results",
    text: "My assessment results",
    href: "#/assessments/decided",
    roles: ["student"],
  },
  {
    id: "assessment-events",
    text: "Assessment events",
    href: "#/assessments/events",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "trainer-dashboard",
    text: "Trainer dashboard",
    href: "#/trainer-dashboard",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "lending",
    text: "Library lending",
    href: "#/library/lending",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "fines",
    text: "Library fines",
    href: "#/library/fines",
    roles: ["institution_admin", "trainer", "assessor"],
  },
  {
    id: "attachment",
    text: "Industrial attachment",
    href: "#/attachments",
    roles: ["student", "institution_admin", "trainer", "assessor", "employer_supervisor"],
  },
  {
    id: "employer",
    text: "Employer inbox",
    href: "#/employer",
    roles: ["employer_supervisor", "institution_admin", "trainer", "assessor"],
  },
  { id: "results", text: "Results", href: "#/results", hideFor: ["employer_supervisor"] },
  { id: "files", text: "My files", href: "#/files", hideFor: ["employer_supervisor"] },
  {
    id: "assessments",
    text: "Assessment queue",
    href: "#/assessments",
    needs: ["assessment.decide"],
  },
  { id: "quality", text: "Assessment quality", href: "#/quality", needs: ["assessment.read_all"] },
  {
    id: "registers",
    text: "Registers",
    href: "#/registers",
    roles: ["institution_admin", "trainer", "assessor", "qa"],
  },
  { id: "admin", text: "Users", href: "#/admin/users", needs: ["user.manage"] },
  {
    id: "admin-cohorts",
    text: "Cohorts",
    href: "#/admin/cohorts",
    needs: ["programme.manage", "user.manage"],
  },
  {
    id: "admin-prog",
    text: "Programmes and units",
    href: "#/admin/programmes",
    needs: ["programme.manage"],
  },
  {
    id: "admin-curriculum",
    text: "Rename programmes and units",
    href: "#/admin/curriculum",
    needs: ["programme.manage"],
  },
  {
    id: "admin-versions",
    text: "Competency versions",
    href: "#/admin/curriculum/versions",
    roles: ["institution_admin", "trainer", "assessor", "qa"],
  },
  {
    id: "admin-mappings",
    text: "Task mappings",
    href: "#/admin/curriculum/mappings",
    roles: ["institution_admin", "trainer", "assessor", "qa"],
  },
  { id: "system", text: "System administration", href: "#/admin/system", needs: ["user.manage"] },
  {
    id: "admin-connections",
    text: "Outside connections",
    href: "#/admin/connections",
    needs: ["user.manage"],
  },
  { id: "admin-keys", text: "API keys", href: "#/admin/api-keys", needs: ["user.manage"] },
  {
    id: "admin-more-tools",
    text: "Platform tools",
    href: "#/admin/more-tools",
    needs: ["user.manage"],
  },
  { id: "verify", text: "Verify a printout", href: "#/verify" },
  { id: "security", text: "Account and security", href: "#/security" },
  { id: "privacy", text: "Privacy and data", href: "#/privacy" },
  { id: "about", text: "About this Lab", href: "#/about" },
];

export const COMPANY_TABS = [
  { id: "overview", text: "Overview", path: "" },
  { id: "accounts", text: "Chart of accounts", path: "/accounts" },
  { id: "periods", text: "Period locks", path: "/periods" },
  { id: "journals", text: "Journals", path: "/journals" },
  { id: "trial-balance", text: "Trial balance", path: "/trial-balance" },
  { id: "profit-and-loss", text: "Profit and loss", path: "/profit-and-loss" },
  { id: "charts", text: "Monthly charts", path: "/charts" },
  { id: "compare", text: "Compare periods", path: "/compare" },
  { id: "balance-sheet", text: "Balance sheet", path: "/balance-sheet" },
  { id: "customers", text: "Customers", path: "/customers" },
  { id: "receivables", text: "Receivables", path: "/receivables" },
  { id: "payments", text: "Customer payments", path: "/payments" },
  { id: "suppliers", text: "Suppliers", path: "/suppliers" },
  { id: "payables", text: "Payables", path: "/payables" },
  { id: "inventory", text: "Inventory", path: "/inventory" },
  { id: "stock-checks", text: "Stock checks", path: "/stock-checks" },
  { id: "inventory-moves", text: "Transfers and write-offs", path: "/inventory-moves" },
  { id: "people", text: "People", path: "/people" },
  { id: "sales", text: "Sales", path: "/sales" },
  { id: "crm", text: "Customer relationships", path: "/crm" },
  { id: "purchasing", text: "Purchasing", path: "/purchasing" },
  { id: "payroll", text: "Payroll", path: "/payroll" },
  { id: "petty-cash", text: "Petty cash", path: "/petty-cash" },
  { id: "assets", text: "Fixed assets", path: "/assets" },
  { id: "budgets", text: "Budgets", path: "/budgets" },
  { id: "tax", text: "Tax", path: "/tax" },
  { id: "tax-check", text: "Tax reconciliation", path: "/tax-check" },
  { id: "management", text: "Management accounting", path: "/management" },
  { id: "audit", text: "Audit", path: "/audit" },
  { id: "negotiations", text: "Negotiations", path: "/negotiations" },
  { id: "roleplay", text: "Role-play", path: "/roleplay" },
  { id: "ledgertools", text: "Ledger tools", path: "/ledger-tools" },
  { id: "world", text: "Simulated world", path: "/world" },
  { id: "bank", text: "Bank reconciliation", path: "/bank" },
  { id: "treasury", text: "Treasury", path: "/treasury" },
  { id: "calendar", text: "Calendar", path: "/calendar" },
  { id: "deadlines", text: "Deadlines", path: "/deadlines" },
  { id: "structure", text: "Company structure", path: "/structure" },
  { id: "org", text: "Organisation chart", path: "/org" },
  { id: "history", text: "Profile history", path: "/history" },
  { id: "reports", text: "Reports", path: "/reports" },
  { id: "tools", text: "Business tools", path: "/tools" },
  { id: "more-actions", text: "More actions", path: "/more-actions" },
  { id: "more-tools", text: "More tools", path: "/more-tools" },
  { id: "adjustments", text: "Adjustments", path: "/adjustments" },
  { id: "journal-setup", text: "Templates and recurring", path: "/journal-setup" },
  { id: "projects", text: "Projects", path: "/projects" },
  { id: "work-projects", text: "Project records", path: "/work/projects" },
  { id: "operations", text: "Operations", path: "/operations" },
  { id: "inbox", text: "Inbox", path: "/inbox" },
  { id: "controls", text: "Ledger controls", path: "/controls" },
  { id: "closing", text: "Year-end closing", path: "/closing" },
  { id: "records", text: "Records", path: "/records" },
  { id: "errors", text: "Errors", path: "/errors" },
  { id: "documents", text: "Documents", path: "/documents" },
  { id: "work-documents", text: "Document records", path: "/work/documents" },
  { id: "work-writing", text: "Workplace writing", path: "/work/writing" },
  { id: "team", text: "Team", path: "/team" },
  { id: "import", text: "Import", path: "/import" },
  { id: "exports", text: "Exports", path: "/exports" },
];

export function visible(item, me) {
  if (!me) return false;
  if (item.roles && !item.roles.includes(me.role)) return false;
  if (item.hideFor && item.hideFor.includes(me.role)) return false;
  if (
    item.needs &&
    !(me.permissions || []).includes("*") &&
    !item.needs.some((p) => (me.permissions || []).includes(p))
  )
    return false;
  return true;
}

// The side menu groups the 40-odd screens the way the main portal groups its own menu (collapsible sections with a count).
export const NAV_GROUPS = [
  { label: "Overview", icon: "grid", ids: ["home", "trainer-dashboard", "analytics"] },
  {
    label: "Practice",
    icon: "brief",
    ids: [
      "companies",
      "scenarios",
      "scenario-editor",
      "scenario-tools",
      "scenario-director",
      "assistants",
    ],
  },
  {
    label: "Learning",
    icon: "book",
    ids: [
      "learning",
      "reading",
      "videos",
      "my-library",
      "lending",
      "fines",
      "attachment",
      "employer",
    ],
  },
  {
    label: "Assessment & results",
    icon: "check",
    ids: [
      "portfolio",
      "competencies",
      "my-results",
      "decided",
      "assessment-events",
      "assessments",
      "quality",
      "results",
      "registers",
      "files",
      "verify",
    ],
  },
  {
    label: "Administration",
    icon: "cog",
    ids: [
      "admin",
      "admin-cohorts",
      "admin-prog",
      "admin-curriculum",
      "admin-versions",
      "admin-mappings",
      "system",
      "admin-connections",
      "admin-keys",
      "admin-more-tools",
    ],
  },
  { label: "My account", icon: "chat", ids: ["security", "privacy", "about"] },
];

export function mainNav(me, active) {
  const items = MAIN_NAV.filter((i) => visible(i, me));
  const M = typeof window !== "undefined" ? window.MAU : null;
  if (!M) {
    return html`<ul>
      ${items.map(
        (i) =>
          html`<li>
            <a href="${i.href}" ${i.id === active ? html` aria-current="page"` : ""}
              >${t(i.text)}</a
            >
          </li>`,
      )}
    </ul>`;
  }
  const seen = new Set();
  const groups = NAV_GROUPS.map((g) => {
    const list = g.ids.map((id) => items.find((i) => i.id === id)).filter(Boolean);
    list.forEach((i) => seen.add(i.id));
    return {
      label: t(g.label),
      icon: g.icon,
      items: list.map((i) => ({ href: i.href, label: t(i.text), on: i.id === active })),
    };
  }).filter((g) => g.items.length);
  const rest = items.filter((i) => !seen.has(i.id));
  if (rest.length)
    groups.push({
      label: t("More tools"),
      icon: "cog",
      items: rest.map((i) => ({ href: i.href, label: t(i.text), on: i.id === active })),
    });
  return raw(M.groupMenu(groups));
}

export function companyTabs(company, active) {
  const base = `#/c/${encodeURIComponent(company.id)}`;
  return html`<nav class="company-tabs" aria-label="${company.name} sections">
    <ul>
      ${COMPANY_TABS.map(
        (tab) =>
          html`<li>
            <a href="${base + tab.path}" ${tab.id === active ? html` aria-current="page"` : ""}
              >${t(tab.text)}</a
            >
          </li>`,
      )}
    </ul>
  </nav>`;
}

export const companyHref = (cid, path = "", query) =>
  buildHash(`/c/${encodeURIComponent(cid)}${path}`, query);
export const tabId = (s) => token(s);

// FE-CO-08: company switcher. Swapping the company keeps the section you are in (journals stay journals). Pure, so it can be tested.
export function switchHash(hash, newId) {
  const m = /^#\/c\/[^/?]+(.*)$/.exec(hash || "");
  let rest = m
    ? m[1].replace(
        /^\/(journals|inventory|suppliers|payroll|people|team\/messages|team\/requests|negotiations|world)\/[^/?]+/,
        "/$1",
      )
    : "";
  if (/^\/ledger\//.test(rest)) rest = "/accounts";
  return `#/c/${encodeURIComponent(newId)}${rest.split("?")[0]}`;
}

export function companySwitcher(companies, currentId) {
  if (!companies || companies.length < 2) return "";
  return html`<label class="sr-only" for="co-switch">${t("Switch company")}</label
    ><select id="co-switch" class="co-switch">
      ${companies.map(
        (c) =>
          html`<option value="${c.id}" ${c.id === currentId ? html` selected` : ""}>
            ${c.name}
          </option>`,
      )}
    </select>`;
}
