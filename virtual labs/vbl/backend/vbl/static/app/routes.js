import * as home from "./view-home.js";
import * as acc from "./view-accounting.js";
import * as trade from "./view-trade.js";
import * as assess from "./view-assess.js";
import * as account from "./view-account.js";
import * as learn from "./view-learn.js";
import * as scen from "./view-scenarios.js";
import * as team from "./view-team.js";
import * as ops from "./view-ops.js";
import * as study from "./view-study.js";
import * as admin from "./view-admin.js";
import * as post from "./view-post.js";
import * as sales from "./view-sales.js";
import * as books from "./view-books.js";
import * as regs from "./view-registers.js";
import * as manage from "./view-manage.js";
import * as more from "./view-more.js";
import * as mgmt from "./view-mgmt.js";
import * as audit from "./view-audit.js";
import * as sys from "./view-system.js";
import * as prac from "./view-practice.js";
import * as asst from "./view-assist.js";
import * as anl from "./view-analytics.js";
import * as ctl from "./view-controls.js";
import * as b41 from "./view-batch41.js";
import * as b42 from "./view-batch42.js";
import * as b43 from "./view-batch43.js";
import * as b44 from "./view-batch44.js";
import * as b46 from "./view-batch46.js";
import * as b47 from "./view-batch47.js";
import * as b51 from "./view-batch51.js";
import * as b51b from "./view-batch51b.js";
import * as b51c from "./view-batch51c.js";
import * as b54 from "./view-batch54.js";
import * as b52 from "./view-batch52.js";
import * as b55 from "./view-batch55.js";
import { login } from "./view-login.js";

// public: reachable signed out. limitedOk: reachable in an MFA-enrolment-only session. company: the view needs :cid loaded.
export const ROUTES = [
  { path: "/login", view: login, public: true },
  { path: "/forgot-password", view: b41.forgotPassword, public: true },
  { path: "/reset-password", view: b41.resetPassword, public: true },
  { path: "/", view: async (ctx) => (ctx.me.role === "employer_supervisor" ? (ctx.nav("#/employer"), { title: "Employer inbox", nav: "employer", body: "" }) : home.dashboard(ctx)) },          // supervisors have no dashboard: their inbox is home
  { path: "/companies", view: home.companies },
  { path: "/companies/new", view: home.newCompany },
  { path: "/companies/create", view: manage.companyManual },
  { path: "/c/:cid", view: home.companyOverview, company: true },
  { path: "/c/:cid/edit", view: manage.companyEdit, company: true },
  { path: "/c/:cid/sales", view: sales.sales, company: true },
  { path: "/c/:cid/sales/new", view: sales.newSale, company: true },
  { path: "/c/:cid/purchasing", view: sales.purchasing, company: true },
  { path: "/c/:cid/purchasing/new", view: sales.newPurchase, company: true },
  { path: "/c/:cid/trade/:docid", view: sales.tradeDoc, company: true },
  { path: "/c/:cid/petty-cash", view: books.pettyCash, company: true },
  { path: "/c/:cid/petty-cash/:fid", view: books.pettyCashFloat, company: true },
  { path: "/c/:cid/assets", view: books.assets, company: true },
  { path: "/c/:cid/assets/:aid", view: books.asset, company: true },
  { path: "/c/:cid/budgets", view: books.budgets, company: true },
  { path: "/c/:cid/budgets/cash", view: b47.cashBudget, company: true },                       // before :bid, or "cash" would be read as a budget id
  { path: "/c/:cid/budgets/:bid", view: books.budget, company: true },
  { path: "/c/:cid/tax", view: books.tax, company: true },
  { path: "/c/:cid/bank", view: books.bank, company: true },
  { path: "/c/:cid/bank/disputes", view: more.disputes, company: true },
  { path: "/c/:cid/bank/:rid", view: books.reconciliation, company: true },
  { path: "/c/:cid/purchasing/rfqs/new", view: more.newRfq, company: true },
  { path: "/c/:cid/purchasing/rfqs/:rfqid", view: more.rfq, company: true },
  { path: "/c/:cid/records", view: regs.company.list, company: true },
  { path: "/c/:cid/records/new", view: regs.company.create, company: true },
  { path: "/c/:cid/records/:rid", view: regs.company.detail, company: true },
  { path: "/registers", view: regs.institution.list },
  { path: "/registers/new", view: regs.institution.create },
  { path: "/registers/:rid", view: regs.institution.detail },
  { path: "/c/:cid/management", view: mgmt.overview, company: true },
  { path: "/c/:cid/management/tools", view: mgmt.calculators, company: true },
  { path: "/c/:cid/audit", view: audit.engagements, company: true },
  { path: "/c/:cid/audit/:eid", view: audit.engagement, company: true },
  { path: "/c/:cid/negotiations", view: prac.negotiations, company: true },
  { path: "/c/:cid/negotiations/:nid", view: prac.negotiation, company: true },
  { path: "/c/:cid/world", view: prac.worlds, company: true },
  { path: "/c/:cid/world/:wid", view: prac.world, company: true },
  { path: "/runs/:id/replay", view: prac.replay },
  { path: "/students/:sid/difficulty", view: prac.difficulty },
  { path: "/analytics", view: anl.overview },
  { path: "/analytics/quality", view: anl.quality },
  { path: "/analytics/cohorts/:id", view: anl.cohort },
  { path: "/analytics/programmes/:id", view: anl.programme },
  { path: "/c/:cid/charts", view: anl.charts, company: true },
  { path: "/c/:cid/calendar", view: b41.calendar, company: true },
  { path: "/c/:cid/structure", view: b41.structure, company: true },
  { path: "/c/:cid/deadlines", view: b41.deadlines, company: true },
  { path: "/c/:cid/reports", view: b41.reports, company: true },
  { path: "/c/:cid/reports/builder", view: b47.reportBuilder, company: true },
  { path: "/c/:cid/crm", view: b47.crmHub, company: true },
  { path: "/c/:cid/work/:area", view: b47.workArea, company: true },
  { path: "/c/:cid/tools", view: b41.tools, company: true },
  { path: "/c/:cid/more-actions", view: b54.moreActions, company: true },
  { path: "/c/:cid/more-tools", view: b55.moreTools, company: true },
  { path: "/admin/more-tools", view: b55.platformTools },
  { path: "/assist/socratic", view: b54.socratic },
  { path: "/c/:cid/controls", view: ctl.controls, company: true },
  { path: "/c/:cid/compare", view: ctl.compare, company: true },
  { path: "/c/:cid/closing", view: ctl.closing, company: true },
  { path: "/c/:cid/treasury", view: ctl.treasury, company: true },
  { path: "/assistant", view: asst.assistant },
  { path: "/assist", view: asst.assist },
  { path: "/admin/users", view: manage.users },
  { path: "/admin/programmes", view: manage.programmes },
  { path: "/password", view: manage.changePassword },
  { path: "/admin/system", view: sys.hub },
  { path: "/admin/config", view: b41.systemConfig },
  { path: "/admin/audit", view: b41.auditExplorer },
  { path: "/quality", view: b41.quality },
  { path: "/admin/security", view: sys.security },
  { path: "/admin/roles", view: sys.roles },
  { path: "/admin/email", view: sys.email },
  { path: "/admin/integration", view: sys.integration },
  { path: "/admin/webhooks", view: sys.webhooks },
  { path: "/admin/ai", view: sys.aiAdmin },
  { path: "/admin/lms", view: sys.lms },
  { path: "/admin/roster", view: sys.roster },
  { path: "/admin/roster-sync", view: b51b.rosterSync },
  { path: "/admin/lms/grades", view: b51b.lmsGrades },
  { path: "/admin/backups", view: b51b.backups },
  { path: "/admin/security-ops", view: b51b.securityOps },
  { path: "/admin/ai-governance", view: b51b.aiGovernance },
  { path: "/privacy", view: b51.privacy },
  { path: "/admin/connections", view: b52.connections },
  { path: "/admin/oneroster", view: b52.oneroster },
  { path: "/admin/lti", view: b52.lti },
  { path: "/library/fines", view: b52.fines },
  { path: "/library/isbn", view: b52.isbn },
  { path: "/admin/curriculum/references", view: b52.references },
  { path: "/admin/curriculum/rubric-map", view: b52.rubricMap },
  { path: "/videos/:vid/attendance-import", view: b52.attendanceImport },
  { path: "/security/identities", view: b52.identities },
  { path: "/auth/callback", view: b52.oidcCallback, public: true },
  { path: "/c/:cid/payments", view: b52.payments, company: true },
  { path: "/c/:cid/write-offs", view: b52.writeOffs, company: true },
  { path: "/admin/platform-tools", view: b51c.platformTools },
  { path: "/trainer-dashboard", view: b51c.trainerDashboard },
  { path: "/library/catalogue", view: b51c.catalogue },
  { path: "/c/:cid/ledger-tools", view: b51c.ledgerTools, company: true },
  { path: "/library/lending", view: b51b.lending },
  { path: "/library/mine", view: b51b.myLibrary },
  { path: "/videos/:vid/attendance", view: b51b.attendance },
  { path: "/c/:cid/roleplay", view: b51.roleplays, company: true },
  { path: "/c/:cid/roleplay/:sid", view: b51.roleplay, company: true },

  { path: "/c/:cid/accounts", view: acc.accounts, company: true },
  { path: "/c/:cid/journals", view: acc.journals, company: true },
  { path: "/c/:cid/journals/new", view: post.newJournal, company: true },
  { path: "/c/:cid/journals/drafts", view: post.drafts, company: true },
  { path: "/c/:cid/journals/:jid", view: acc.journal, company: true },
  { path: "/c/:cid/trial-balance", view: acc.trialBalance, company: true },
  { path: "/c/:cid/profit-and-loss", view: acc.profitAndLoss, company: true },
  { path: "/c/:cid/balance-sheet", view: acc.balanceSheet, company: true },
  { path: "/c/:cid/ledger/:code", view: acc.ledger, company: true },
  { path: "/c/:cid/customers", view: trade.customers, company: true },
  { path: "/c/:cid/receivables", view: trade.receivables, company: true },
  { path: "/c/:cid/suppliers", view: trade.suppliers, company: true },
  { path: "/c/:cid/payables", view: trade.payables, company: true },
  { path: "/c/:cid/inventory", view: trade.inventory, company: true },
  { path: "/c/:cid/people", view: trade.people, company: true },
  { path: "/c/:cid/payroll", view: trade.payroll, company: true },
  { path: "/c/:cid/payroll/:rid", view: trade.payrollRun, company: true },
  { path: "/c/:cid/exports", view: b42.exportsPage, company: true },
  { path: "/c/:cid/adjustments", view: b42.adjustments, company: true },
  { path: "/c/:cid/people/:eid", view: b42.employee, company: true },
  { path: "/c/:cid/operations", view: b42.operations, company: true },
  { path: "/c/:cid/inbox", view: b42.inbox, company: true },
  { path: "/c/:cid/journal-setup", view: b43.journalSetup, company: true },
  { path: "/c/:cid/projects", view: b43.projects, company: true },
  { path: "/admin/cohorts", view: b43.cohorts },
  { path: "/admin/curriculum", view: b44.curriculum },
  { path: "/admin/curriculum/versions", view: b47.competencyVersions },
  { path: "/admin/curriculum/mappings", view: b47.competencyMappings },
  { path: "/c/:cid/org", view: b44.orgChart, company: true },
  { path: "/c/:cid/history", view: b44.profileHistory, company: true },
  { path: "/c/:cid/stock-checks", view: b44.stockChecks, company: true },
  { path: "/c/:cid/tax-check", view: b44.taxCheck, company: true },
  { path: "/admin/api-keys", view: b46.apiKeys },
  { path: "/attachments", view: b46.attachments },
  { path: "/attachments/:pid", view: b46.placementDetail },
  { path: "/employer", view: b46.employerInbox },
  { path: "/c/:cid/periods", view: b46.periods, company: true },
  { path: "/c/:cid/inventory-moves", view: b46.inventoryMoves, company: true },
  { path: "/learning", view: b42.learning },
  { path: "/learning/units/:uid", view: b42.unitWorkspace },
  { path: "/c/:cid/errors", view: ops.errors, company: true },
  { path: "/c/:cid/errors/:eid", view: b44.errorDetail, company: true },
  { path: "/c/:cid/documents", view: ops.documents, company: true },
  { path: "/c/:cid/commitments", view: ops.commitments, company: true },
  { path: "/c/:cid/inventory/reorder", view: ops.reorder, company: true },
  { path: "/c/:cid/inventory/:pid", view: ops.stockCard, company: true },
  { path: "/c/:cid/suppliers/:sid", view: ops.scorecard, company: true },
  { path: "/verify", view: ops.verify },
  { path: "/print-log", view: ops.printLog },
  { path: "/c/:cid/team", view: team.overview, company: true },
  { path: "/c/:cid/team/messages", view: team.messages, company: true },
  { path: "/c/:cid/team/messages/:tid", view: team.thread, company: true },
  { path: "/c/:cid/team/requests", view: team.requests, company: true },
  { path: "/c/:cid/team/requests/:rid", view: team.request, company: true },
  { path: "/competencies", view: learn.competencies },
  { path: "/competencies/:id", view: learn.competency },
  { path: "/evidence/new", view: learn.newEvidence },
  { path: "/files", view: learn.files },
  { path: "/results", view: learn.results },
  { path: "/scenarios", view: scen.scenarios },
  { path: "/scenarios/editor", view: b44.scenarioEditor },
  { path: "/scenarios/library", view: sys.library },
  { path: "/scenarios/tools", view: b51c.scenarioTools },
  { path: "/scenarios/director", view: b51.director },                                  // before :id, or "director" would be read as a scenario id
  { path: "/scenarios/:id", view: scen.scenario },
  { path: "/runs/:id", view: scen.run },
  { path: "/reading", view: study.reading },
  { path: "/videos", view: study.videos },
  { path: "/c/:cid/import", view: b44.importMapped, company: true },
  { path: "/portfolio", view: assess.portfolio },
  { path: "/evidence/:id", view: assess.evidence },
  { path: "/assessments", view: assess.queue },
  { path: "/assessments/events", view: b51c.assessmentEvents },
  { path: "/assessments/decided", view: b51c.decidedAttempts },
  { path: "/assessments/:id", view: assess.decide },
  { path: "/security", view: account.security, limitedOk: true },
  { path: "/about", view: account.about, public: false },
];
