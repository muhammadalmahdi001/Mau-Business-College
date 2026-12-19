// The screens around the exercises: dashboard, labs, an area, my practice, my portfolio, staff tools and about.
import { html, $, $$ } from "./html.js";
import { pageHeader, notice, empty, badge, stat, bar, crumbs } from "./ui.js";
import { loadAttempts, loadPortfolio, loadTask, statusKind, pool } from "./data.js";
import { when, dateTime, plural, humanize, ROLE_LABEL } from "./labels.js";
import { renderResult, recordsTable } from "./results.js";

const tried = (attempts) => new Map(attempts.map((a) => [a.ex.id, a]));
const soft = (p) => p.catch(() => null);

/* ------------------------------------------------------------------ dashboard */
export async function dashboard({ model, me }) {
  const [attempts, pf] = await Promise.all([
    soft(loadAttempts(model)).then((a) => a || []),
    soft(loadPortfolio(model)),
  ]);
  const done = tried(attempts),
    staff = me.role !== "student";
  const runs = attempts.reduce((n, a) => n + a.attempts, 0),
    started = new Set(attempts.map((a) => a.ex.areaId)).size;
  const starter =
    model.catalogue.starters?.map((id) => model.byId.get(id)).find((e) => e && !done.has(e.id)) ||
    model.learner.find((e) => !done.has(e.id));
  const recs = [];
  if (!attempts.length && starter)
    recs.push({
      kind: "good",
      title: "Start your first exercise",
      text: `“${starter.title}” is a good place to begin.`,
      href: model.href(starter),
      cta: "Open it",
    });
  if (attempts.length && pf && !pf.tasks.length)
    recs.push({
      kind: "info",
      title: "Add your work to your portfolio",
      text: `Your result for “${attempts[0].ex.title}” can be added so your trainer can review it.`,
      href: model.href(attempts[0].ex),
      cta: "Open the exercise",
    });
  if (attempts.length) {
    const area = model.areas.find((a) => a.id === attempts[0].ex.areaId),
      next = area?.exercises.find((e) => e.audience === "learner" && !done.has(e.id));
    if (next)
      recs.push({
        kind: "info",
        title: `Try something new in ${area.name}`,
        text: `“${next.title}” is next in this area.`,
        href: model.href(next),
        cta: "Open it",
      });
  }
  if (!recs.length)
    recs.push({
      kind: "muted",
      title: "You are up to date",
      text: "Browse the labs for more to practise.",
      href: "#/labs",
      cta: "Browse the labs",
    });
  const rows = model.groups
    .flatMap((g) => g.areas)
    .map((a) => {
      const total = a.exercises.filter((e) => e.audience === "learner").length,
        n = a.exercises.filter((e) => e.audience === "learner" && done.has(e.id)).length;
      return { a, total, n };
    });
  const recent = attempts.slice(0, 5);
  const body = html`${pageHeader({
      title: "Dashboard",
      sub: `Signed in as ${ROLE_LABEL[me.role] || me.role}`,
    })}
    <div class="grid">
      <section class="panel" aria-labelledby="h-cont">
        <h2 id="h-cont">Continue practising</h2>
        ${recent.length
          ? html`<ul class="plain">
                ${recent.map(
                  (a) =>
                    html`<li>
                      <a href="${model.href(a.ex)}">${a.ex.title}</a>
                      <span class="muted"
                        >${a.ex.area} · ${plural(a.attempts, "run")} · ${when(a.lastAt)}</span
                      >
                    </li>`,
                )}
              </ul>
              <p><a href="#/practice">See all my practice</a></p>`
          : html`<p class="muted">You have not run an exercise yet.</p>
              <p><a class="btn btn-primary" href="#/labs">Browse the labs</a></p>`}
      </section>
      <section class="panel" aria-labelledby="h-next">
        <h2 id="h-next">What to do next</h2>
        <ul class="recs">
          ${recs.map(
            (r) =>
              html`<li class="rec rec-${r.kind}">
                <strong>${r.title}</strong>
                <p>${r.text}</p>
                <a class="btn" href="${r.href}">${r.cta}</a>
              </li>`,
          )}
        </ul>
      </section>
      <section class="panel" aria-labelledby="h-prog">
        <h2 id="h-prog">Your practice</h2>
        <dl class="stats">
          ${stat("Exercises tried", attempts.length.toLocaleString())}${stat(
            "Times run",
            runs.toLocaleString(),
          )}${stat("Areas started", `${started} of ${rows.length}`)}${stat(
            "In your portfolio",
            pf ? pf.tasks.length.toLocaleString() : "–",
          )}
        </dl>
        <p><a class="btn" href="#/portfolio">Open my portfolio</a></p>
      </section>
      ${staff
        ? html`<section class="panel" aria-labelledby="h-staff">
            <h2 id="h-staff">Staff tools</h2>
            <p class="muted">
              ${plural(model.staff.length, "tool")} for
              ${me.role === "admin" ? "administrators and trainers" : "trainers"}.
            </p>
            <ul class="plain">
              ${["timetable", "seating"]
                .map((t) => model.tool(t))
                .filter(Boolean)
                .map((e) => html`<li><a href="${model.href(e)}">${e.title.split(":")[0]}</a></li>`)}
            </ul>
            <p><a class="btn" href="#/staff">All staff tools</a></p>
          </section>`
        : ""}
    </div>
    <section class="panel wide" aria-labelledby="h-area">
      <h2 id="h-area">Progress by area</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col" class="num">Tried</th>
              <th scope="col" class="num">Available</th>
              <th scope="col">Progress</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              ({ a, total, n }) =>
                html`<tr>
                  <th scope="row"><a href="#/labs/${a.slug}">${a.name}</a></th>
                  <td class="num">${n}</td>
                  <td class="num">${total}</td>
                  <td>
                    ${bar(n, total, `${a.name}: ${n} of ${total} tried`)}
                    <span class="muted">${Math.round((100 * n) / Math.max(1, total))}%</span>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      <p><a href="#/labs">Open the labs</a></p>
    </section>`;
  return { title: "Dashboard", body };
}

/* ------------------------------------------------------------------ labs and areas */
export async function labs({ model }) {
  const done = tried((await soft(loadAttempts(model))) || []);
  const card = (a) => {
    const l = a.exercises.filter((e) => e.audience === "learner"),
      n = l.filter((e) => done.has(e.id)).length;
    return html`<li class="card">
      <h3><a href="#/labs/${a.slug}">${a.name}</a></h3>
      <p>${a.blurb}</p>
      <p class="muted">${plural(l.length, "exercise")}${n ? ` · ${n} tried` : ""}</p>
    </li>`;
  };
  const body = html`${pageHeader({
      title: "Labs",
      sub: "Practise real workplace tasks. Pick an area, or search all exercises.",
    })}
    <form class="inline-form" role="search" data-nosubmit>
      <div class="field">
        <label for="lab-search">Search all exercises</label
        ><input
          id="lab-search"
          type="search"
          autocomplete="off"
          placeholder="For example: subnet, risk, budget"
        />
      </div>
    </form>
    <div id="lab-results" aria-live="polite"></div>
    <div id="lab-groups">
      ${model.groups.map(
        (g) =>
          html`<section aria-labelledby="g-${g.id}">
            <h2 id="g-${g.id}">${g.name}</h2>
            <ul class="cards">
              ${g.areas.map(card)}
            </ul>
          </section>`,
      )}
    </div>`;
  return {
    title: "Labs",
    body,
    after(root) {
      const q = $("#lab-search", root),
        res = $("#lab-results", root),
        groups = $("#lab-groups", root);
      q.addEventListener("input", () => {
        const hits = model.search(q.value).filter((e) => e.audience === "learner");
        groups.hidden = !!q.value.trim();
        res.innerHTML = q.value.trim()
          ? String(
              hits.length
                ? html`<p class="muted">${plural(hits.length, "exercise")} found.</p>
                    <ul class="plain results">
                      ${hits
                        .slice(0, 40)
                        .map(
                          (e) =>
                            html`<li>
                              <a href="${model.href(e)}">${e.title}</a> ${badge(e.area, "muted")}<br /><span
                                class="muted"
                                >${e.summary}</span
                              >
                            </li>`,
                        )}
                    </ul>
                    ${hits.length > 40
                      ? html`<p class="hint">Showing 40. Narrow the search to see the rest.</p>`
                      : ""}`
                : empty({
                    title: "Nothing matches that",
                    text: "Try a shorter word, or browse by area below.",
                  }),
            )
          : "";
      });
    },
  };
}
export async function area({ model, me }, slug) {
  const a = model.areaBySlug.get(slug);
  if (!a)
    return {
      title: "Not found",
      body: html`${pageHeader({ title: "We could not find that area" })}${notice(
        "warn",
        html`<p><a href="#/labs">Back to the labs</a></p>`,
      )}`,
    };
  const done = tried((await soft(loadAttempts(model))) || []),
    list = a.exercises.filter((e) => e.audience === "learner" || me.role !== "student");
  const body = html`${crumbs([{ text: "Labs", href: "#/labs" }, { text: a.name }])}${pageHeader({
      title: a.name,
      sub: a.blurb,
    })}
    <form class="inline-form" role="search" data-nosubmit>
      <div class="field">
        <label for="area-filter">Filter these exercises</label
        ><input id="area-filter" type="search" autocomplete="off" />
      </div>
      <p class="muted" data-count></p>
    </form>
    ${list.length
      ? html`<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Exercise</th>
                <th scope="col">Your progress</th>
              </tr>
            </thead>
            <tbody id="area-rows">
              ${list.map((e) => {
                const d = done.get(e.id);
                return html`<tr data-text="${`${e.title} ${e.summary}`.toLowerCase()}">
                  <th scope="row">
                    <a href="${model.href(e)}">${e.title}</a>${e.audience === "staff"
                      ? html` ${badge("Staff", "neutral")}`
                      : ""}<br /><span class="muted summary">${e.summary}</span>
                  </th>
                  <td>
                    ${d
                      ? badge(`Tried ${plural(d.attempts, "time")}`, "good")
                      : badge("Not tried", "muted")}${d
                      ? html`<br /><span class="muted">${when(d.lastAt)}</span>`
                      : ""}
                  </td>
                </tr>`;
              })}
            </tbody>
          </table>
        </div>`
      : empty({ title: "Nothing here yet" })}`;
  return {
    title: a.name,
    body,
    after(root) {
      const f = $("#area-filter", root),
        rows = $$("#area-rows tr", root),
        c = $("[data-count]", root);
      const upd = () => {
        const t = f.value.toLowerCase().split(/\s+/).filter(Boolean);
        let n = 0;
        rows.forEach((r) => {
          const ok = t.every((w) => r.dataset.text.includes(w));
          r.hidden = !ok;
          if (ok) n++;
        });
        c.textContent = t.length ? `Showing ${n} of ${rows.length}.` : "";
      };
      f?.addEventListener("input", upd);
    },
  };
}

/* ------------------------------------------------------------------ my practice, my portfolio */
export async function practice({ model }) {
  const att = await soft(loadAttempts(model));
  const body = html`${pageHeader({
    title: "My practice",
    sub: "Every exercise you have run, newest first. Opening one brings back your last inputs.",
  })}
  ${att === null
    ? notice("error", html`<p>We could not load your practice just now. Try again in a moment.</p>`)
    : att.length
      ? html`<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Exercise</th>
                <th scope="col">Area</th>
                <th scope="col" class="num">Times run</th>
                <th scope="col">Last run</th>
              </tr>
            </thead>
            <tbody>
              ${att.map(
                (a) =>
                  html`<tr>
                    <th scope="row"><a href="${model.href(a.ex)}">${a.ex.title}</a></th>
                    <td><a href="#/labs/${a.ex.areaSlug}">${a.ex.area}</a></td>
                    <td class="num">${a.attempts}</td>
                    <td>${when(a.lastAt)}</td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>`
      : empty({
          title: "Nothing here yet",
          text: "Run an exercise and it will appear here.",
          action: html`<a class="btn btn-primary" href="#/labs">Browse the labs</a>`,
        })}`;
  return { title: "My practice", body };
}
export async function portfolio({ model }) {
  let pf = null,
    failed = false;
  try {
    pf = await loadPortfolio(model);
  } catch {
    failed = true;
  }
  const tasks = pf?.tasks || [],
    details = new Map();
  if (tasks.length)
    (await pool(tasks, 6, (t) => loadTask(t.id))).forEach((d, i) => details.set(tasks[i].id, d));
  const row = (t) => {
    const d = details.get(t.id),
      last = d?.versions?.at(-1),
      fb = d?.feedback || [];
    return html`<tr>
      <th scope="row">
        ${t.ex
          ? html`<a href="${model.href(t.ex)}">${t.ex.title}</a>`
          : "Other submitted work"}${t.ex
          ? html`<br /><span class="muted">${t.ex.area}</span>`
          : ""}
      </th>
      <td>${badge(humanize(d?.status || t.status), statusKind(d?.status || t.status))}</td>
      <td class="num">${t.versions}</td>
      <td>
        ${last ? dateTime(last.at) : ""}${last?.note
          ? html`<br /><span class="muted">${last.note}</span>`
          : ""}
      </td>
      <td>
        ${fb.length
          ? html`<details>
              <summary>${plural(fb.length, "comment")}</summary>
              ${renderResult(fb)}
            </details>`
          : html`<span class="muted">None yet</span>`}
      </td>
    </tr>`;
  };
  const body = html`${pageHeader({
    title: "My portfolio",
    sub: "The work you have added for your trainer to review.",
    actions: tasks.length
      ? html`<button type="button" class="btn" data-download>Download my portfolio record</button>`
      : "",
  })}
  ${failed
    ? notice(
        "error",
        html`<p>We could not load your portfolio just now. Try again in a moment.</p>`,
      )
    : tasks.length
      ? html`<div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Exercise</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Versions</th>
                  <th scope="col">Latest</th>
                  <th scope="col">Feedback</th>
                </tr>
              </thead>
              <tbody>
                ${tasks.map(row)}
              </tbody>
            </table>
          </div>
          <p class="hint">
            To send a newer version, run the exercise again and choose “Add to my portfolio”.
          </p>`
      : empty({
          title: "Your portfolio is empty",
          text: "Run an exercise, then choose “Add to my portfolio” on the result.",
          action: html`<a class="btn btn-primary" href="#/labs">Browse the labs</a>`,
        })}`;
  return {
    title: "My portfolio",
    body,
    after(root) {
      $("[data-download]", root)?.addEventListener("click", () => {
        const a = document.createElement("a"),
          u = URL.createObjectURL(
            new Blob([JSON.stringify(pf.manifest, null, 2)], { type: "application/json" }),
          );
        a.href = u;
        a.download = "my-portfolio-record.json";
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
      });
    },
  };
}

/* ------------------------------------------------------------------ staff tools, about */
export function staffTools({ model, me }) {
  if (me.role === "student")
    return {
      title: "Staff tools",
      body: html`${pageHeader({ title: "Staff tools" })}${notice(
        "warn",
        html`<p>These tools are for trainers and administrators.</p>`,
      )}`,
    };
  const feature = ["timetable", "seating"].map((t) => model.tool(t)).filter(Boolean),
    rest = model.staff.filter((e) => !feature.includes(e));
  const by = new Map();
  for (const e of rest) (by.get(e.area) || by.set(e.area, []).get(e.area)).push(e);
  const body = html`${pageHeader({
    title: "Staff tools",
    sub: "Planning and set-up tools for trainers and administrators.",
  })}
  ${feature.length
    ? html`<ul class="cards">
        ${feature.map(
          (e) =>
            html`<li class="card">
              <h2><a href="${model.href(e)}">${e.title.split(":")[0]}</a></h2>
              <p>${e.summary}</p>
            </li>`,
        )}
      </ul>`
    : ""}
  ${rest.length
    ? html`<h2>More tools</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Tool</th>
                <th scope="col">Area</th>
                <th scope="col">For</th>
              </tr>
            </thead>
            <tbody>
              ${rest.map(
                (e) =>
                  html`<tr>
                    <th scope="row">
                      <a href="${model.href(e)}">${e.title}</a><br /><span class="muted summary"
                        >${e.summary}</span
                      >
                    </th>
                    <td>${e.area}</td>
                    <td>${e.audience === "staff" ? "Staff" : ""}</td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>`
    : ""}`;
  return { title: "Staff tools", body };
}
export const about = () => ({
  title: "About this Lab",
  body: html`${pageHeader({ title: "About this Lab" })}
    <section class="panel">
      <p>
        The Virtual Technology Lab is a place to practise technical and workplace skills safely.
        Everything here is practice: no real systems are touched and no real money moves.
      </p>
      <p>
        Each exercise gives you realistic data to start from. Change it, run it, and read the
        result. When you are pleased with a result, add it to your portfolio so your trainer can
        review it.
      </p>
    </section>
    <section class="panel">
      <h2>Good to know</h2>
      <ul class="plain">
        <li>
          Your last inputs for each exercise are remembered, so you can carry on where you left off.
        </li>
        <li>
          Results come from the same working as the real calculation. Where a result is advice, a
          person decides what it means.
        </li>
        <li>
          The <strong>MAU</strong> button at the bottom of the screen takes you back to the platform
          home or to the Virtual Business Lab.
        </li>
      </ul>
    </section>`,
});
