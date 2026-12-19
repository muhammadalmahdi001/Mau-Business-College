import { deadlinesPanel } from "./view-batch41.js";
import { nextStepsPanel } from "./view-batch51c.js";
import { workloadPanel } from "./view-batch43.js";
import { queueAgeingPanel } from "./view-batch44.js";
import { html } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  empty,
  stat,
  field,
  errorView,
  statusBadge,
  can,
} from "./components.js";
import { companyTabs, companyHref } from "./layout.js";
import { label, date } from "./format.js";
import { onSubmit } from "./dom.js";
import { progressByUnit } from "./view-learn.js";
import { loadInsight, insightPanels } from "./view-batch47.js";
import { t } from "./i18n.js";

const enc = encodeURIComponent;

const settled = (r) => (r.status === "fulfilled" ? r.value : null);

// Batch 47: one load (view-batch47.js loadInsight) feeds the progress table, the recommendations and the heatmap.

export async function dashboard(ctx) {
  const { api, me } = ctx;
  const jobs = [
    api.get("/companies", { limit: 6 }),
    can(me, "assessment.decide") ? api.get("/assessments/pending") : Promise.resolve(null),
    me.role === "student"
      ? api.get(`/students/${encodeURIComponent(me.user_id)}/portfolio`)
      : Promise.resolve(null),
  ];
  const staffView = me.role !== "student" && can(me, "assessment.read_all");
  jobs.push(me.role === "student" ? loadInsight(api, me) : Promise.resolve(null));
  jobs.push(staffView ? api.get("/cohorts", { limit: 50 }) : Promise.resolve(null));
  jobs.push(staffView ? api.get("/students", { limit: 1 }) : Promise.resolve(null));
  const [companiesR, pendingR, portfolioR, insightR, cohortsR, studentsR] = (
    await Promise.allSettled(jobs)
  ).map(settled);
  const companies = companiesR?.items || [];
  const pending = Array.isArray(pendingR) ? pendingR : null;
  const progressR = insightR
    ? progressByUnit(insightR.units, insightR.comps, insightR.statuses)
    : null;
  const items = portfolioR?.items || null;

  const tiles = [];
  tiles.push(
    html`<section class="panel" aria-labelledby="h-co">
      <h2 id="h-co">${me.role === "student" ? t("Your companies") : t("Companies")}</h2>
      ${companies.length
        ? html`<ul class="plain">
              ${companies.map(
                (c) =>
                  html`<li>
                    <a href="${companyHref(c.id)}">${c.name}</a>
                    <span class="muted">${c.industry} &middot; ${c.currency}</span>
                  </li>`,
              )}
            </ul>
            <p><a href="#/companies">${t("See all companies")}</a></p>`
        : empty(
            t("No company yet"),
            can(me, "company.create")
              ? t("Generate a company to start posting entries and building evidence.")
              : t("Companies you can see will appear here."),
            can(me, "company.create")
              ? html`<a class="btn btn-primary" href="#/companies/new"
                  >${t("Generate a company")}</a
                >`
              : "",
          )}
    </section>`,
  );
  if (me.role === "student") {
    // FE-DASH-02: what is due, across every company the student works in
    try {
      tiles.push(await deadlinesPanel(api));
    } catch (e) {
      tiles.push(
        html`<section class="panel" aria-labelledby="h-dl">
          <h2 id="h-dl">Deadlines and tasks</h2>
          <p class="hint">They could not be loaded just now. Reload the page to try again.</p>
        </section>`,
      );
    }
  }
  if (me.role === "student") {
    try {
      tiles.push(await nextStepsPanel(api, me));
    } catch {
      /* never hide the rest of the dashboard */
    }
  }
  if (me.role === "student") {
    // FE-DASH-01: open scenario runs with clashing deadlines flagged
    try {
      tiles.push(await workloadPanel(api, me));
    } catch {
      /* a missing panel must not hide the rest of the dashboard */
    }
  }
  if (pending) {
    tiles.push(
      html`<section class="panel" aria-labelledby="h-q">
        <h2 id="h-q">${t("Assessment queue")}</h2>
        <dl class="stats">${stat(t("Waiting for a decision"), pending.length)}</dl>
        <p>
          <a class="btn" href="#/assessments"
            >${pending.length ? t("Review submissions") : t("Open the queue")}</a
          >
        </p>
      </section>`,
    );
    tiles.push(queueAgeingPanel(pending)); // FE-DASH-04: how long they have waited
  }
  if (items) {
    const by = (s) => items.filter((i) => i.status === s).length;
    tiles.push(
      html`<section class="panel" aria-labelledby="h-p">
        <h2 id="h-p">${t("Your evidence portfolio")}</h2>
        ${items.length
          ? html`<dl class="stats">
              ${stat(t("Competencies with evidence"), items.length)}${stat(
                t("Competent"),
                by("COMPETENT"),
              )}${stat(t("In progress"), by("IN_PROGRESS"))}
            </dl>`
          : html`<p>
              ${t(
                "No evidence yet. Evidence you capture from activities is collected here for your assessor.",
              )}
            </p>`}
        <p><a class="btn" href="#/portfolio">${t("Open portfolio")}</a></p>
      </section>`,
    );
  }
  if (progressR && progressR.length) {
    tiles.push(
      html`<section class="panel wide" aria-labelledby="h-prog">
        <h2 id="h-prog">${t("Competency progress by unit")}</h2>
        ${table({
          caption: t("Competency progress by unit"),
          rows: progressR,
          columns: [
            { label: t("Unit"), rowHeader: true, render: (r) => `${r.unit.code} ${r.unit.name}` },
            {
              label: t("Competent"),
              num: true,
              render: (r) => t("{n} of {total}", { n: r.competent, total: r.total }),
            },
            { label: t("Waiting"), num: true, key: "pending" },
            { label: t("Not yet competent"), num: true, key: "notYet" },
            {
              label: t("Progress"),
              render: (r) =>
                html`<progress
                    max="100"
                    value="${r.share}"
                    aria-label="${r.unit.name}: ${r.share}% competent"
                  >
                    ${r.share}%
                  </progress>
                  ${r.share}%`,
            },
          ],
        })}
        <p><a href="#/competencies">${t("Open competencies")}</a></p>
      </section>`,
    );
  }
  if (insightR) tiles.push(...insightPanels(insightR)); // FE-DASH-01: what to do next, and the heatmap (also when there are no units yet)
  if (staffView && (cohortsR || studentsR)) {
    const cohorts = cohortsR?.items || [];
    tiles.push(
      html`<section class="panel wide" aria-labelledby="h-class">
        <h2 id="h-class">${t("Class overview")}</h2>
        <dl class="stats">
          ${stat(t("Students"), studentsR ? studentsR.total : "")}${stat(
            t("Cohorts"),
            cohortsR ? (cohortsR.total ?? cohorts.length) : "",
          )}${pending ? stat(t("Evidence waiting"), pending.length) : ""}
        </dl>
        ${table({
          caption: "Cohorts",
          rows: cohorts,
          emptyText: t("No cohorts have been set up yet."),
          columns: [
            { label: t("Cohort"), rowHeader: true, key: "name" },
            { label: t("Students"), num: true, key: "members" },
          ],
        })}
      </section>`,
    );
  }
  const failed = [companiesR].some((x) => x === null);
  return {
    title: t("Dashboard"),
    nav: "home",
    body: html`${pageHeader(t("Dashboard"), {
        sub: t("Signed in as {role}", { role: label(me.role) }),
      })}
      ${failed
        ? notice("error", t("Some of the dashboard couldn't load. Refresh the page to try again."))
        : ""}
      ${me.mfa?.required && !me.mfa?.enabled
        ? notice(
            "warn",
            t("Your institution asks for two-step sign-in."),
            html`<a href="#/security">${t("Set it up")}</a>`,
          )
        : ""}
      <div class="grid">${tiles}</div>`,
  };
}

export async function companies(ctx) {
  const { api, me, query } = ctx;
  const page = await api.get("/companies", { limit: 100 });
  const rows = page.items;
  return {
    title: "Companies",
    nav: "companies",
    body: html`${pageHeader("Companies", {
      sub: `${page.total} ${page.total === 1 ? "company" : "companies"}`,
      actions: can(me, "company.create")
        ? html`<a class="btn btn-primary" href="#/companies/new">Generate a company</a>
            <a class="btn" href="#/companies/create">Create a company by hand</a>`
        : "",
    })}
    ${query.created
      ? notice("success", "Company generated. Open it from the list to start work.")
      : ""}
    ${table({
      caption: "Companies",
      rows,
      emptyText: "No companies yet.",
      columns: [
        {
          label: "Name",
          rowHeader: true,
          render: (c) => html`<a href="${companyHref(c.id)}">${c.name}</a>`,
        },
        { label: "Industry", key: "industry" },
        { label: "Currency", key: "currency" },
        { label: "Status", render: (c) => statusBadge(c.status) },
        { label: "Created", render: (c) => date(c.created_at) },
      ],
    })}`,
  };
}

export async function newCompany(ctx) {
  const { api, me } = ctx;
  if (!can(me, "company.create"))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Only students and trainers can generate companies.",
    });
  return {
    title: "Generate a company",
    nav: "companies",
    body: html`${pageHeader("Generate a company", {
        sub: "The same seed always produces the same company, so classmates can compare results.",
      })}
      <form id="new-co" class="stack" novalidate>
        ${field({
          id: "seed",
          label: "Seed",
          type: "number",
          required: true,
          value: "7",
          hint: "Any whole number.",
          attrs: ' inputmode="numeric" step="1"',
        })}
        ${field({
          id: "industry",
          label: "Industry",
          hint: "Leave blank to let the Lab choose one.",
        })}
        ${field({
          id: "currency",
          label: "Currency code",
          hint: "For example KES, UGX or USD. Leave blank for the default.",
          attrs: ' maxlength="3" autocapitalize="characters"',
        })}
        <div class="actions">
          <button class="btn btn-primary" type="submit">Generate company</button
          ><a class="btn btn-quiet" href="#/companies">Cancel</a>
        </div>
      </form>`,
    mount(root) {
      onSubmit(root, "#new-co", async (d) => {
        if (!/^-?\d+$/.test(d.seed || "")) throw new Error("Seed must be a whole number.");
        const body = { seed: Number(d.seed) };
        if (d.industry?.trim()) body.industry = d.industry.trim();
        if (d.currency?.trim()) body.currency = d.currency.trim().toUpperCase();
        const res = await api.post("/companies/generate", body);
        ctx.session.list = null;
        const id = res?.id || res?.company_id;
        ctx.nav(id ? companyHref(id) + "?created=1" : "#/companies?created=1");
      });
    },
  };
}

export async function companyOverview(ctx) {
  const { api, company } = ctx;
  const [full, org] = await Promise.all([
    api.get(`/companies/${encodeURIComponent(company.id)}`),
    api.get(`/companies/${encodeURIComponent(company.id)}/org`).catch(() => []),
  ]);
  const c = full.counts || {};
  const tiles = [
    ["Journals", c.journals, "journals"],
    ["Customers", c.customers, "customers"],
    ["Suppliers", c.suppliers, "suppliers"],
    ["Products", c.products, "inventory"],
    ["Employees", c.employees, "people"],
  ];
  return {
    title: company.name,
    company,
    tab: "overview",
    nav: "companies",
    body: html`${pageHeader(company.name, {
        sub: `${company.industry} · ${company.currency}`,
        actions: html`<a class="btn btn-quiet" href="${companyHref(company.id, "/edit")}"
          >Edit company</a
        >`,
      })}
      ${ctx.query.created ? notice("success", "Company generated.") : ""}
      <dl class="stats">
        ${tiles.map(
          ([n, v, p]) =>
            html`<div class="stat">
              <dt>${n}</dt>
              <dd><a href="${companyHref(company.id, "/" + p)}">${v ?? 0}</a></dd>
            </div>`,
        )}
      </dl>
      <section class="panel">
        <h2>Objectives and policies</h2>
        <p>${full.objectives || company.objectives || "None recorded."}</p>
        <p>${full.policies || company.policies || ""}</p>
      </section>
      <section class="panel" aria-labelledby="h-org">
        <h2 id="h-org">Departments and positions</h2>
        ${Array.isArray(org) && org.length
          ? html`<ul class="plain org">
              ${org.map(
                (d) =>
                  html`<li>
                    <strong>${d.name}</strong>
                    <ul>
                      ${(d.positions || []).map((p) => html`<li>${p.title}</li>`)}
                    </ul>
                  </li>`,
              )}
            </ul>`
          : html`<p>No departments yet.</p>`}
      </section>`,
  };
}

export async function notFound() {
  return {
    title: "Not found",
    nav: "home",
    body: html`${pageHeader("Page not found")}${errorView({ status: 404 })}`,
  };
}
