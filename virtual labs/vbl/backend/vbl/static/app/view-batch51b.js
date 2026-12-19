// Batch 51 (part 2): the file-based integrations of batch 50 and the governance routes of batch 48, now with screens.
//   /videos/:vid/attendance     IN007  who attended a live session; mark or correct; CSV (staff). Students check in from /videos.
//   /library/lending            IN008  staff: loans, overdue, lend, take back, renew, add copies, availability
//   /library/mine               IN008  students: my loans and holds, renew, cancel a hold, join a queue
//   /admin/roster-sync          IN002  scheduled roster sync from the drop folder; run now; held bulk withdrawals
//   /admin/lms/grades           IN001  read an LMS grades file; reconcile LMS percentage with the Lab's
//   /admin/backups              SXSEC008/020, IN006  backups, verify, restore copy, seal stored files
//   /admin/security-ops         SXSEC  login alerts, suspicious-login scan, secret rotation inventory, upload scans
//   /admin/ai-governance        AI governance  prompt versions (draft, approve, activate), memory, evaluation set and runs
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, stat, badge, empty, can, field } from "./components.js";
import { toast, confirmAction, askText, onSubmit, saveBlob } from "./dom.js";
import { label, date, dateTime } from "./format.js";
import { wireActions } from "./forms.js";
import { lookupField, wireLookups } from "./inputs.js";
import { renderData } from "./view-batch41.js";
import * as h from "./helpers51.js";

const enc = encodeURIComponent;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const guard = (me, ...perms) => {
  if (!can(me, ...perms))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};
const btn = (text, act, data = {}, cls = "btn") =>
  html`<button
    class="${cls}"
    type="button"
    data-act="${act}"
    ${raw(
      Object.entries(data)
        .map(([k, v]) => ` data-${k}="${esc(v)}"`)
        .join(""),
    )}
  >
    ${text}
  </button>`;
const SR = (x) => html`<span class="sr-only"> ${x}</span>`;
const short = (id) => (id ? String(id).slice(0, 8) : "");
const result = (id) => html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const show = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus?.();
  }
};
const adminBack = html`<a class="btn btn-quiet" href="#/admin/system">System administration</a>`;
const STAFF = ["institution_admin", "trainer", "assessor"];
const guardStaff = (me) => {
  if (!STAFF.includes(me.role) && !can(me, "*"))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};

// ============================================================================================ IN007: attendance
export async function attendance(ctx) {
  const { api, me, params } = ctx;
  guardStaff(me);
  let rep;
  try {
    rep = await api.get(`/videos/${enc(params.vid)}/attendance`);
  } catch (e) {
    if (e.status === 409)
      return {
        title: "Attendance",
        nav: "videos",
        body: html`${pageHeader("Attendance", {
          actions: html`<a class="btn btn-quiet" href="#/videos">Teaching videos</a>`,
        })}${notice(
          "info",
          "Attendance is only kept for live sessions. This video is a recording, so there is nothing to mark.",
        )}`,
      };
    throw e;
  }
  const roster = asItems(await api.get("/students", { limit: 500 }).catch(() => null));
  const known = new Set((rep.items || []).map((r) => r.student_id));
  const share = h.attendanceShare(rep);
  return {
    title: "Attendance",
    nav: "videos",
    body: html`${pageHeader(rep.title || "Attendance", {
        sub: rep.starts_at ? `Live session on ${dateTime(rep.starts_at)}` : "",
        actions: html`<a class="btn btn-quiet" href="#/videos">Teaching videos</a>
          <a class="btn btn-quiet" href="#/videos/${enc(params.vid)}/attendance-import"
            >Import a report</a
          >
          ${btn("Download CSV", "att-csv", {}, "btn")}`,
      })}
      <dl class="stats">
        ${stat("Present", rep.present)}${stat("Absent", rep.absent)}${stat("Late", rep.late)}${stat(
          "Attendance",
          share === null ? "" : `${share}%`,
        )}
      </dl>
      ${table({
        caption: "Attendance",
        rows: rep.items || [],
        emptyText: "Nobody has checked in and nobody has been marked yet.",
        columns: [
          {
            label: "Student",
            rowHeader: true,
            render: (r) => r.name || r.email || short(r.student_id),
          },
          { label: "Attendance", render: (r) => badge(h.attendanceText(r), h.attendanceTone(r)) },
          { label: "How", render: (r) => (r.source === "SELF" ? "Checked in" : "Marked by staff") },
          { label: "First seen", render: (r) => (r.first_seen ? dateTime(r.first_seen) : "") },
          { label: "Minutes", num: true, key: "minutes" },
          { label: "Note", key: "note" },
          {
            label: "Change",
            render: (r) =>
              html`${btn(
                html`${r.present ? "Mark absent" : "Mark present"}${SR(r.name || r.email || "")}`,
                "att-mark",
                { sid: r.student_id, present: r.present ? "false" : "true" },
                "btn btn-quiet",
              )}`,
          },
        ],
      })}
      <section class="panel" aria-labelledby="h-mark">
        <h2 id="h-mark">Record a student</h2>
        <p class="hint">
          Use this for someone who joined by another route, or to correct a record. Marking a
          student replaces what was recorded for them.
        </p>
        <form id="f-mark" class="stack" novalidate>
          <div class="field">
            <label for="m-stu">Student<span class="req"> (required)</span></label
            ><select id="m-stu" name="student_id" required>
              <option value="">Choose a student</option>
              ${roster.map(
                (u) =>
                  html`<option value="${u.id}">
                    ${u.name || u.email || short(u.id)}${known.has(u.id)
                      ? " (already recorded)"
                      : ""}
                  </option>`,
              )}
            </select>
          </div>
          <div class="field">
            <label for="m-pres">Present?</label
            ><select id="m-pres" name="present">
              <option value="true">Present</option>
              <option value="false">Absent</option>
            </select>
          </div>
          ${field({ id: "m-note", name: "note", label: "Note (optional)" })}
          <div class="actions"><button class="btn btn-primary" type="submit">Save</button></div>
        </form>
      </section>`,
    mount(root) {
      wireActions(
        root,
        {
          "att-csv": async () => {
            saveBlob(await api.blob(`/videos/${enc(params.vid)}/attendance.csv`), "attendance.csv");
            return "Download started.";
          },
          "att-mark": async (d) => {
            await api.post(`/videos/${enc(params.vid)}/attendance/mark`, {
              student_id: d.sid,
              present: d.present === "true",
            });
            return "Saved.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      onSubmit(root, "#f-mark", async (d) => {
        if (!d.student_id) throw new Error("Choose a student.");
        const b = { student_id: d.student_id, present: d.present === "true" };
        if ((d.note || "").trim()) b.note = d.note.trim();
        await api.post(`/videos/${enc(params.vid)}/attendance/mark`, b);
        toast("Saved.");
        ctx.refresh();
      });
    },
  };
}

// A student's own attendance, drawn on /videos.
export function myAttendancePanel(rows) {
  return html`<section class="panel" aria-labelledby="h-myatt">
    <h2 id="h-myatt">My attendance at live sessions</h2>
    ${table({
      caption: "My attendance",
      rows,
      emptyText: "You have not been to a live session yet.",
      columns: [
        { label: "Session", rowHeader: true, key: "title" },
        { label: "When", render: (r) => dateTime(r.starts_at) },
        { label: "Attendance", render: (r) => badge(h.attendanceText(r), h.attendanceTone(r)) },
        { label: "Minutes", num: true, key: "minutes" },
      ],
    })}
  </section>`;
}

// ============================================================================================ IN008: lending (staff)
async function libraryItems(api) {
  return asItems(await api.get("/library/items", { limit: 200 }).catch(() => null));
}

export async function lending(ctx) {
  const { api, me, query } = ctx;
  guardStaff(me);
  const overdueOnly = query.overdue === "true";
  const [loans, items, students] = await Promise.all([
    api.get("/library/loans", overdueOnly ? { overdue: "true" } : {}),
    libraryItems(api),
    api.get("/students", { limit: 500 }).catch(() => null),
  ]);
  const stu = new Map(asItems(students).map((u) => [u.id, u.name || u.email || short(u.id)]));
  const rows = asItems(loans);
  const item = items.find((i) => i.id === query.item);
  const avail = item
    ? await api.get(`/library/items/${enc(item.id)}/availability`).catch(() => null)
    : null;
  const options = items.map((i) => ({ value: i.id, label: i.title }));
  return {
    title: "Library lending",
    nav: "reading",
    body: html`${pageHeader("Library lending", {
        sub: "Physical copies of books, standards and reports. A student can renew twice, never when overdue or when someone is waiting.",
        actions: html`<a class="btn btn-quiet" href="#/library/fines">My fines</a>
          <a class="btn btn-quiet" href="#/reading">Reading and library</a>`,
      })}
      <dl class="stats">
        ${stat("Open loans", rows.length)}${stat("Overdue", rows.filter((l) => l.overdue).length)}
      </dl>
      <section class="panel" aria-labelledby="h-loans">
        <h2 id="h-loans">Loans</h2>
        <p>
          <a
            class="btn btn-quiet"
            href="${overdueOnly ? "#/library/lending" : "#/library/lending?overdue=true"}"
            >${overdueOnly ? "Show all open loans" : "Show only overdue loans"}</a
          >
        </p>
        ${table({
          caption: "Open loans",
          rows,
          emptyText: overdueOnly ? "Nothing is overdue." : "Nothing is on loan.",
          columns: [
            { label: "Title", rowHeader: true, key: "title" },
            { label: "Copy", num: true, key: "copy_no" },
            { label: "Student", render: (l) => stu.get(l.student_id) || short(l.student_id) },
            { label: "Due", render: (l) => date(l.due_at) },
            { label: "State", render: (l) => badge(h.loanText(l), h.loanTone(l)) },
            { label: "Renewals", num: true, key: "renewals" },
            {
              label: "Change",
              render: (l) =>
                html`${btn(
                  html`Take back${SR(l.title)}`,
                  "ln-return",
                  { id: l.loan_id, title: l.title },
                  "btn btn-quiet",
                )}
                ${h.canRenew(l)
                  ? btn(html`Renew${SR(l.title)}`, "ln-renew", { id: l.loan_id }, "btn btn-quiet")
                  : ""}`,
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-out">
        <h2 id="h-out">Lend a copy</h2>
        <form id="f-out" class="stack" novalidate>
          ${lookupField({
            id: "o-item",
            name: "item_id",
            label: "Item",
            required: true,
            options,
            value: item?.id || "",
          })}
          <div class="field">
            <label for="o-stu">Student<span class="req"> (required)</span></label
            ><select id="o-stu" name="student_id" required>
              <option value="">Choose a student</option>
              ${[...stu].map(([id, n]) => html`<option value="${id}">${n}</option>`)}
            </select>
          </div>
          ${field({
            id: "o-days",
            name: "days",
            label: "Days (1 to 60, default 14)",
            type: "number",
            attrs: ' inputmode="numeric" min="1" max="60"',
          })}
          <div class="actions"><button class="btn btn-primary" type="submit">Lend it</button></div>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-copy">
        <h2 id="h-copy">Copies and availability</h2>
        <form class="inline-form" data-nav="/library/lending" aria-label="Choose an item">
          ${lookupField({
            id: "c-item",
            name: "item",
            label: "Item",
            options,
            value: item?.id || "",
          })}<button class="btn" type="submit">Show</button>
        </form>
        ${item
          ? html`<h3>${item.title}</h3>
              <p>
                ${h.copiesText(avail)}${avail?.earliest_due
                  ? html`. Next one is due back ${date(avail.earliest_due)}.`
                  : ""}
              </p>
              ${avail
                ? html`<dl class="stats">
                    ${stat("Copies", avail.copies)}${stat("On the shelf", avail.on_shelf)}${stat(
                      "On loan",
                      avail.on_loan,
                    )}${stat("Kept for holds", avail.reserved_for_holds)}${stat(
                      "Waiting",
                      avail.holds_waiting,
                    )}
                  </dl>`
                : ""}
              <form id="f-copies" class="inline-form" novalidate>
                ${field({
                  id: "cp-n",
                  name: "count",
                  label: "Add copies",
                  type: "number",
                  value: "1",
                  attrs: ' inputmode="numeric" min="1" max="50"',
                })}<button class="btn" type="submit">Add</button>
              </form>`
          : ""}
      </section>`,
    mount(root) {
      wireLookups(root);
      wireActions(
        root,
        {
          "ln-return": async (d) => {
            const r = await api.post(`/library/loans/${enc(d.id)}/return`, {});
            return `${d.title} is back${r.days_late ? `, ${r.days_late} day(s) late` : ""}${r.hold_ready_for ? `. A copy is now kept for the next student in line.` : "."}`;
          },
          "ln-renew": async (d) => {
            const r = await api.post(`/library/loans/${enc(d.id)}/renew`, {});
            return `Renewed. Now due ${date(r.due_at)}.`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
      onSubmit(root, "#f-out", async (d) => {
        if (!d.item_id) throw new Error("Choose one of the suggested items.");
        const r = await api.post(`/library/items/${enc(d.item_id)}/checkout`, h.checkoutBody(d));
        toast(`Lent. Due ${date(r.due_at)}.`);
        ctx.refresh();
      });
      onSubmit(root, "#f-copies", async (d) => {
        await api.post(`/library/items/${enc(item.id)}/copies`, h.copiesBody(d));
        toast("Copies added.");
        ctx.refresh();
      });
    },
  };
}

// ============================================================================================ IN008: lending (student)
export async function myLibrary(ctx) {
  const { api, query } = ctx;
  const [mine, items] = await Promise.all([api.get("/me/library"), libraryItems(api)]);
  const loans = mine.loans || [],
    holds = mine.holds || [];
  const item = items.find((i) => i.id === query.item);
  const avail = item
    ? await api.get(`/library/items/${enc(item.id)}/availability`).catch(() => null)
    : null;
  const options = items.map((i) => ({ value: i.id, label: i.title }));
  return {
    title: "My library",
    nav: "reading",
    body: html`${pageHeader("My library", {
        sub: "What you have borrowed and what you are waiting for.",
        actions: html`<a class="btn btn-quiet" href="#/reading">Reading and library</a>`,
      })}
      <section class="panel" aria-labelledby="h-ml">
        <h2 id="h-ml">On loan to you</h2>
        ${table({
          caption: "My loans",
          rows: loans,
          emptyText: "You have nothing on loan.",
          columns: [
            { label: "Title", rowHeader: true, key: "title" },
            { label: "Due", render: (l) => date(l.due_at) },
            { label: "State", render: (l) => badge(h.loanText(l), h.loanTone(l)) },
            { label: "Renewals used", num: true, key: "renewals" },
            {
              label: "Change",
              render: (l) =>
                h.canRenew(l)
                  ? btn(html`Renew${SR(l.title)}`, "my-renew", { id: l.loan_id }, "btn btn-quiet")
                  : html`<span class="hint"
                      >${l.overdue ? "Overdue: return it first" : "No renewals left"}</span
                    >`,
            },
          ],
        })}
        <p class="hint">
          A loan can be renewed twice. The server refuses a renewal when the loan is overdue or
          another student is waiting.
        </p>
      </section>
      <section class="panel" aria-labelledby="h-mh">
        <h2 id="h-mh">Your holds</h2>
        ${table({
          caption: "My holds",
          rows: holds,
          emptyText: "You are not waiting for anything.",
          columns: [
            { label: "Title", rowHeader: true, key: "title" },
            { label: "Since", render: (x) => date(x.placed_at) },
            {
              label: "State",
              render: (x) =>
                x.status === "READY"
                  ? badge("a copy is kept for you", "good")
                  : badge("waiting", "warn"),
            },
            {
              label: "Change",
              render: (x) =>
                btn(html`Cancel${SR(x.title)}`, "my-cancel", { id: x.hold_id }, "btn btn-quiet"),
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-mq">
        <h2 id="h-mq">Join the queue for an item</h2>
        <form class="inline-form" data-nav="/library/mine" aria-label="Choose an item">
          ${lookupField({
            id: "q-item",
            name: "item",
            label: "Item",
            options,
            value: item?.id || "",
          })}<button class="btn" type="submit">Check copies</button>
        </form>
        ${item
          ? html`<h3>${item.title}</h3>
              <p>${h.copiesText(avail)}</p>
              ${avail && avail.copies && !avail.can_borrow_now
                ? btn("Join the queue", "my-hold", { id: item.id }, "btn btn-primary")
                : html`<p class="hint">
                    ${avail && avail.can_borrow_now
                      ? "A copy is on the shelf. Ask library staff to lend it to you."
                      : "This item has no physical copies to wait for."}
                  </p>`}`
          : ""}
      </section>`,
    mount(root) {
      wireLookups(root);
      wireActions(
        root,
        {
          "my-renew": async (d) => {
            const r = await api.post(`/library/loans/${enc(d.id)}/renew`, {});
            return `Renewed. Now due ${date(r.due_at)}.`;
          },
          "my-cancel": async (d) => {
            if (
              !(await confirmAction("Cancel this hold? You lose your place in the queue.", {
                confirmText: "Cancel the hold",
              }))
            )
              return false;
            await api.del(`/library/holds/${enc(d.id)}`);
            return "Hold cancelled.";
          },
          "my-hold": async (d) => {
            const r = await api.post(`/library/items/${enc(d.id)}/holds`, {});
            return `You are number ${r.queue_position} in the queue.`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ IN002: roster schedule
export async function rosterSync(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const st = await api.get("/sis/schedule");
  return {
    title: "Scheduled roster sync",
    nav: "system",
    body: html`${pageHeader("Scheduled roster sync", {
        sub: "The Lab reads a roster file your student information system drops in a folder on the server. Nothing is fetched from the SIS itself.",
        actions: html`${adminBack}
          <a class="btn btn-quiet" href="#/admin/roster">Student roster</a>`,
      })}
      ${st.configured_folder
        ? ""
        : notice(
            "info",
            "No drop folder is set on the server (VBL_SIS_DROP_DIR), so a scheduled run finds nothing. You can still paste a file below and run it now.",
          )}
      <dl class="stats">
        ${stat("Schedule", st.enabled ? "On" : "Off")}${stat(
          "When a student is missing from the file",
          label(st.absent_policy),
        )}${stat("Last run", st.last_run_at ? dateTime(st.last_run_at) : "never")}${stat(
          "Last result",
          st.last_status ? badge(st.last_status, h.runTone(st.last_status)) : "none",
        )}
      </dl>
      ${st.last_detail ? html`<p>${st.last_detail}</p>` : ""}
      <p class="hint">The file it reads: <code>${st.file}</code></p>
      <section class="panel" aria-labelledby="h-sch">
        <h2 id="h-sch">Settings</h2>
        <form id="f-sch" class="stack" novalidate>
          <div class="field">
            <label for="s-on">Run on a schedule</label
            ><select id="s-on" name="enabled">
              <option value="false" ${st.enabled ? "" : raw(" selected")}>Off</option>
              <option value="true" ${st.enabled ? raw(" selected") : ""}>On</option>
            </select>
          </div>
          <div class="field">
            <label for="s-pol">When an active student is not in the file</label
            ><select id="s-pol" name="absent_policy">
              ${h.ABSENT_POLICIES.map(
                ([v, t]) =>
                  html`<option value="${v}" ${v === st.absent_policy ? raw(" selected") : ""}>
                    ${t}
                  </option>`,
              )}
            </select>
            <p class="hint">
              A file that would withdraw many students (30% of 10 or more) is held until you confirm
              it here. That guards against a half-written file.
            </p>
          </div>
          <div class="actions"><button class="btn btn-primary" type="submit">Save</button></div>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-run">
        <h2 id="h-run">Run it now</h2>
        <form id="f-run" class="stack" novalidate>
          ${field({
            id: "r-csv",
            name: "csv",
            label: "Roster file text (optional)",
            type: "textarea",
            hint: "Leave empty to read the file in the drop folder.",
          })}
          <div class="check">
            <input type="checkbox" id="r-bulk" name="confirm_bulk" value="yes" /><label for="r-bulk"
              >I have checked the file: allow a large number of withdrawals</label
            >
          </div>
          <div class="actions"><button class="btn btn-primary" type="submit">Run now</button></div>
        </form>
        ${result("run-out")}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-sch", async (d) => {
        await api.put("/sis/schedule", {
          enabled: d.enabled === "true",
          absent_policy: d.absent_policy || "REPORT",
        });
        toast("Saved.");
        ctx.refresh();
      });
      onSubmit(root, "#f-run", async (d) => {
        const body = {};
        if ((d.csv || "").trim()) body.csv = d.csv;
        if (d.confirm_bulk === "yes") body.confirm_bulk = true;
        const r = await api.post("/sis/schedule/run", body);
        const { status, detail, errors, ...rest } = r;
        show(
          root,
          "run-out",
          html`${notice(
            status === "APPLIED" || status === "UNCHANGED"
              ? "success"
              : status === "HELD"
                ? "info"
                : "error",
            `${label(status)}: ${detail}`,
          )}
          ${h.runNeedsConfirm(r)
            ? html`<p>Tick "I have checked the file" and run again to apply it.</p>`
            : ""}
          ${errors
            ? table({
                caption: "Rows with errors",
                rows: errors,
                columns: Object.keys(errors[0] || {})
                  .slice(0, 4)
                  .map((k, i) => ({ label: label(k), rowHeader: i === 0, key: k })),
              })
            : ""}${Object.keys(rest).length ? renderData(rest) : ""}`,
        );
      });
    },
  };
}

// ============================================================================================ IN001: LMS grades
export async function lmsGrades(ctx) {
  const { api, me, query } = ctx;
  guard(me, "programme.manage", "assessment.read_all");
  const links = asItems(await api.get("/lms/links", { limit: 200 }));
  const link = links.find((l) => l.unit_id === query.unit);
  const rec = link
    ? await api.get(`/lms/units/${enc(link.unit_id)}/grades/reconcile`).catch((e) => ({ error: e }))
    : null;
  const bad = rec && !rec.error ? h.mismatchRows(rec) : [];
  return {
    title: "LMS grades",
    nav: "system",
    body: html`${pageHeader("LMS grades", {
        sub: "Read the grades file exported from your learning system and compare it with what the Lab shows. An LMS grade never changes a competency: assessors decide.",
        actions: html`${adminBack} <a class="btn btn-quiet" href="#/admin/lms">LMS gradebooks</a>`,
      })}
      <section class="panel" aria-labelledby="h-u">
        <h2 id="h-u">Choose a unit</h2>
        ${links.length
          ? html`<form class="inline-form" data-nav="/admin/lms/grades" aria-label="Choose a unit">
              ${lookupField({
                id: "g-unit",
                name: "unit",
                label: "Unit linked to an LMS course",
                options: links.map((l) => ({
                  value: l.unit_id,
                  label: `${l.unit_code}${l.lms_name ? " " + l.lms_name : ""}`,
                })),
                value: link?.unit_id || "",
              })}<button class="btn" type="submit">Open</button>
            </form>`
          : empty(
              "No unit is linked to an LMS course",
              "Link a unit on the LMS gradebooks page first.",
              html`<a class="btn" href="#/admin/lms">LMS gradebooks</a>`,
            )}
      </section>
      ${link
        ? html`<section class="panel" aria-labelledby="h-imp">
              <h2 id="h-imp">Import a grades file for ${link.unit_code}</h2>
              <p class="hint">
                All or nothing: one bad grade (not a percentage from 0 to 100) refuses the whole
                file. Students who cannot be matched are listed and skipped.
              </p>
              <form id="f-imp" class="stack" novalidate>
                <div class="field">
                  <label for="i-lay">Layout</label
                  ><select id="i-lay" name="layout">
                    ${h.LMS_LAYOUTS.map(([v, t]) => html`<option value="${v}">${t}</option>`)}
                  </select>
                </div>
                ${field({
                  id: "i-col",
                  name: "grade_column",
                  label: "Grade column (optional)",
                  hint: "Only needed when the file has several grade columns.",
                })}
                <div class="field">
                  <label for="i-file">Choose a CSV file</label
                  ><input id="i-file" type="file" accept=".csv,text/csv" />
                </div>
                ${field({
                  id: "i-csv",
                  name: "csv",
                  label: "Or paste the file text",
                  type: "textarea",
                })}
                <div class="actions">
                  <button class="btn btn-primary" type="submit">Import</button>
                </div>
              </form>
              ${result("imp-out")}
            </section>
            <section class="panel" aria-labelledby="h-rec">
              <h2 id="h-rec">Lab and LMS side by side</h2>
              ${rec?.error
                ? notice("error", rec.error.detail || "Could not reconcile.")
                : rec
                  ? html` <dl class="stats">
                        ${stat("Agree", rec.counts?.MATCH || 0)}${stat(
                          "LMS is higher",
                          rec.counts?.LMS_HIGHER || 0,
                        )}${stat("Lab is higher", rec.counts?.LAB_HIGHER || 0)}${stat(
                          "Tolerance",
                          `${rec.tolerance_points} points`,
                        )}
                      </dl>
                      ${table({
                        caption: "Reconciliation",
                        rows: rec.items || [],
                        emptyText: "No grades have been imported for this unit yet.",
                        columns: [
                          { label: "Student", rowHeader: true, render: (r) => r.name || r.email },
                          { label: "LMS", num: true, render: (r) => `${r.lms_percent}%` },
                          { label: "Lab", num: true, render: (r) => `${r.lab_percent}%` },
                          {
                            label: "Difference",
                            num: true,
                            render: (r) => `${r.difference > 0 ? "+" : ""}${r.difference}`,
                          },
                          {
                            label: "Result",
                            render: (r) => badge(h.flagText(r.flag), h.flagTone(r.flag)),
                          },
                        ],
                      })}
                      ${bad.length
                        ? html`<p class="hint">
                            ${bad.length} student(s) differ by more than the tolerance. Check the
                            evidence before you trust either number.
                          </p>`
                        : ""}
                      ${(rec.lab_students_without_lms_grade || []).length
                        ? html`<p class="hint">
                            ${rec.lab_students_without_lms_grade.length} student(s) have evidence in
                            the Lab but no LMS grade.
                          </p>`
                        : ""}
                      <p class="hint">${rec.note || ""}</p>`
                  : ""}
            </section>`
        : ""}`,
    mount(root) {
      wireLookups(root);
      const file = root.querySelector("#i-file");
      file?.addEventListener("change", async () => {
        const f = file.files?.[0];
        if (!f) return;
        if (f.size > 2_000_000) {
          toast("That file is larger than 2 MB.", "error");
          file.value = "";
          return;
        }
        root.querySelector("#i-csv").value = await f.text();
      });
      onSubmit(root, "#f-imp", async (d) => {
        const r = await api.post(
          `/lms/units/${enc(link.unit_id)}/grades/import`,
          h.lmsImportBody(d),
        );
        show(
          root,
          "imp-out",
          html`${notice("success", `${r.imported} grade(s) imported.`)}${r.unmatched_count
            ? html`<p>${r.unmatched_count} student(s) could not be matched and were skipped.</p>
                ${table({
                  caption: "Not matched",
                  rows: r.unmatched,
                  columns: [
                    { label: "Line", num: true, key: "line" },
                    { label: "Student", key: "student" },
                  ],
                })}`
            : ""}`,
        );
        toast("Imported.");
        setTimeout(() => ctx.refresh(), 800);
      });
    },
  };
}

// ============================================================================================ backups and stored files
export async function backups(ctx) {
  const { api, me } = ctx;
  guard(me, "platform.backup", "integration.platform");
  const list = asItems(await api.get("/platform/backups"));
  return {
    title: "Backups",
    nav: "system",
    body: html`${pageHeader("Backups and stored files", {
        sub: "A backup is a checked copy of the whole database in the folder the server is configured for. A restore copy is a readable file for you to restore from; the live database is never touched here.",
        actions: adminBack,
      })}
      <section class="panel" aria-labelledby="h-bk">
        <h2 id="h-bk">Backups</h2>
        ${table({
          caption: "Backups",
          rows: list,
          emptyText: "No backup has been taken.",
          columns: [
            { label: "Taken", rowHeader: true, render: (b) => dateTime(b.created_at) },
            {
              label: "Sealed",
              render: (b) =>
                b.encrypted ? badge("encrypted", "good") : badge("plain copy", "warn"),
            },
            {
              label: "Size",
              num: true,
              render: (b) => `${Math.round((b.size || 0) / 1024).toLocaleString()} KB`,
            },
            { label: "Result", render: (b) => badge(b.status, h.backupTone(b)) },
            {
              label: "Last checked",
              render: (b) => (b.last_verified_at ? dateTime(b.last_verified_at) : "never"),
            },
            {
              label: "Change",
              render: (b) =>
                html`${btn(
                  html`Check again${SR(dateTime(b.created_at))}`,
                  "bk-verify",
                  { id: b.id },
                  "btn btn-quiet",
                )}
                ${btn(
                  html`Make a restore copy${SR(dateTime(b.created_at))}`,
                  "bk-restore",
                  { id: b.id },
                  "btn btn-quiet",
                )}`,
            },
          ],
        })}
        <form id="f-bk" class="inline-form" novalidate>
          <div class="field">
            <label for="b-enc">Seal with the data key</label
            ><select id="b-enc" name="encrypt">
              <option value="">As the server is set up</option>
              <option value="true">Yes, encrypt it</option>
              <option value="false">No, leave it plain</option>
            </select>
          </div>
          <button class="btn btn-primary" type="submit">Take a backup now</button>
        </form>
        ${result("bk-out")}
        <p class="hint">
          An encrypted backup can only be read with the server's data key. Keep that key safe and
          apart from the backups.
        </p>
      </section>
      <section class="panel" aria-labelledby="h-seal">
        <h2 id="h-seal">Seal stored files</h2>
        <p class="hint">
          Uploaded files are sealed at rest when the server has a data key (or
          VBL_STORAGE_ENCRYPT=1). Files stored before that stay plain until you seal them here.
        </p>
        <div class="actions">
          ${btn("Seal every stored file now", "seal-all", {}, "btn btn-danger")}
        </div>
        ${result("seal-out")}
      </section>`,
    mount(root) {
      wireActions(
        root,
        {
          "bk-verify": async (d) => {
            const r = await api.post(`/platform/backups/${enc(d.id)}/verify`, {});
            show(root, "bk-out", renderData(r));
            return r.ok === false || r.status === "FAILED"
              ? "The check found a problem. See the result below."
              : "Checked.";
          },
          "bk-restore": async (d) => {
            if (
              !(await confirmAction(
                "Write a readable copy of this backup into the backup folder? The live database is not touched.",
                { confirmText: "Make the copy", danger: false },
              ))
            )
              return false;
            const r = await api.post(`/platform/backups/${enc(d.id)}/restore-copy`, {});
            show(root, "bk-out", renderData(r));
            return "Restore copy written.";
          },
          "seal-all": async () => {
            if (
              !(await confirmAction(
                "Re-store every plain stored file in sealed form? Files can be read as before; the stored bytes change.",
                { confirmText: "Seal them", danger: false },
              ))
            )
              return false;
            const r = await api.post("/storage/encrypt-existing", {});
            show(root, "seal-out", renderData(r));
            return "Done.";
          },
        },
        { onDone: () => {} },
      );
      onSubmit(root, "#f-bk", async (d) => {
        const b = {};
        if (d.encrypt) b.encrypt = d.encrypt === "true";
        const r = await api.post("/platform/backups", b);
        show(root, "bk-out", renderData(r));
        toast("Backup taken.");
        setTimeout(() => ctx.refresh(), 900);
      });
    },
  };
}

// ============================================================================================ security operations
export async function securityOps(ctx) {
  const { api, me } = ctx;
  guard(me, "user.manage");
  const [alerts, due, uploads] = (
    await Promise.allSettled([
      api.get("/security/alerts"),
      api.get("/security/secrets/due"),
      api.get("/security/uploads"),
    ])
  ).map((r) => (r.status === "fulfilled" ? asItems(r.value) : []));
  const open = alerts.filter(h.alertOpen);
  return {
    title: "Security operations",
    nav: "system",
    body: html`${pageHeader("Security operations", {
        sub: "Login alerts, a scan for suspicious sign-ins, the secret rotation inventory and the results of upload scans.",
        actions: html`${adminBack}
          <a class="btn btn-quiet" href="#/admin/security">Security: MFA and events</a>`,
      })}
      <section class="panel" aria-labelledby="h-al">
        <h2 id="h-al">Login alerts</h2>
        <p class="hint">${open.length} waiting for someone to look at them.</p>
        ${table({
          caption: "Login alerts",
          rows: alerts,
          emptyText: "No alerts.",
          columns: [
            { label: "When", rowHeader: true, render: (a) => dateTime(a.created_at) },
            { label: "Kind", render: (a) => label(a.kind) },
            { label: "Detail", key: "detail" },
            {
              label: "State",
              render: (a) =>
                a.acknowledged ? badge("acknowledged", "muted") : badge("open", "warn"),
            },
            {
              label: "Change",
              render: (a) =>
                a.acknowledged
                  ? ""
                  : btn(
                      html`Acknowledge${SR(label(a.kind))}`,
                      "al-ack",
                      { id: a.id },
                      "btn btn-quiet",
                    ),
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-sc">
        <h2 id="h-sc">Scan for suspicious sign-ins</h2>
        <p class="hint">
          Flags people with many devices or many open sessions in a recent window. It is safe to
          repeat. Leave a box empty for its default (60 minutes, 3 devices, 10 sessions).
        </p>
        <form id="f-scan" class="inline-form" novalidate>
          ${field({
            id: "sc-w",
            name: "window_minutes",
            label: "Window (minutes)",
            type: "number",
            attrs: ' inputmode="numeric" min="1"',
          })}${field({
            id: "sc-d",
            name: "device_threshold",
            label: "Devices",
            type: "number",
            attrs: ' inputmode="numeric" min="1"',
          })}${field({
            id: "sc-s",
            name: "session_threshold",
            label: "Sessions",
            type: "number",
            attrs: ' inputmode="numeric" min="1"',
          })}<button class="btn btn-primary" type="submit">Scan now</button>
        </form>
        ${result("scan-out")}
      </section>
      <section class="panel" aria-labelledby="h-sec">
        <h2 id="h-sec">Secrets that are due for rotation</h2>
        ${table({
          caption: "Secrets due",
          rows: due,
          emptyText: "Nothing is due.",
          columns: [
            { label: "Name", rowHeader: true, key: "name" },
            { label: "Owner", key: "owner" },
            { label: "Rotate every (days)", num: true, key: "rotate_every_days" },
            {
              label: "Last rotated",
              render: (s) => (s.last_rotated_at ? date(s.last_rotated_at) : "never"),
            },
          ],
        })}
        <details class="panel">
          <summary><strong>Add a secret to the inventory</strong></summary>
          <form id="f-sec" class="stack" novalidate>
            <p class="hint">
              Only a short fingerprint is kept. The value itself is never stored. Adding a name that
              exists again records a rotation.
            </p>
            ${field({
              id: "se-name",
              name: "name",
              label: "Name",
              required: true,
              hint: "For example SMTP password.",
            })}${field({
              id: "se-val",
              name: "value",
              label: "Current value",
              type: "password",
              required: true,
              attrs: ' autocomplete="off"',
            })}
            ${field({
              id: "se-days",
              name: "rotate_every_days",
              label: "Rotate every (days)",
              type: "number",
              attrs: ' inputmode="numeric" min="1"',
              hint: "Default 90.",
            })}${field({ id: "se-own", name: "owner", label: "Owner (optional)" })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Add to the inventory</button>
            </div>
          </form>
        </details>
      </section>
      <section class="panel" aria-labelledby="h-up">
        <h2 id="h-up">Upload scans</h2>
        ${table({
          caption: "Upload scans",
          rows: uploads,
          emptyText: "No uploads have been scanned.",
          columns: [
            {
              label: "Scanned",
              rowHeader: true,
              render: (u) => (u.scanned_at ? dateTime(u.scanned_at) : ""),
            },
            { label: "File", render: (u) => u.filename || u.name || short(u.id) },
            {
              label: "Result",
              render: (u) => badge(u.status, u.status === "CLEAN" ? "good" : "bad"),
            },
            { label: "Found", render: (u) => u.detail || u.findings || "" },
          ],
        })}
      </section>`,
    mount(root) {
      wireActions(
        root,
        {
          "al-ack": async (d) => {
            const n = await askText("Acknowledge this alert", {
              label: "Note (optional)",
              confirmText: "Acknowledge",
            });
            if (n === null) return false;
            await api.post(`/security/alerts/${enc(d.id)}/acknowledge`, n ? { note: n } : {});
            return "Acknowledged.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      onSubmit(root, "#f-scan", async (d) => {
        const r = await api.post("/security/suspicious-logins/scan", h.scanBody(d));
        const f = r.flagged;
        show(
          root,
          "scan-out",
          Array.isArray(f) && !f.length
            ? notice("success", "Nobody was flagged.")
            : html`${notice(
                "info",
                "These people were flagged. Look at their devices on the Users page.",
              )}${renderData(f)}`,
        );
      });
      onSubmit(root, "#f-sec", async (d, form) => {
        await api.post("/security/secrets", h.secretBody(d));
        form.reset();
        toast("Added to the inventory.");
        ctx.refresh();
      });
    },
  };
}

// ============================================================================================ AI governance
export async function aiGovernance(ctx) {
  const { api, me, query } = ctx;
  guard(me, "user.manage");
  const key = query.key || "";
  const [prompts, actors] = await Promise.all([
    api.get("/ai/prompts", key ? { key } : {}),
    api.get("/ai/actors", { limit: 100 }).catch(() => null),
  ]);
  const list = asItems(prompts),
    keys = [...new Set(list.map((p) => p.key))].sort(),
    actorKeys = asItems(actors)
      .map((a) => a.key)
      .filter(Boolean);
  const actorSelect = (id, name) =>
    actorKeys.length
      ? html`<div class="field">
          <label for="${id}">AI actor<span class="req"> (required)</span></label
          ><select id="${id}" name="${name}" required>
            <option value="">Choose</option>
            ${actorKeys.map((k) => html`<option value="${k}">${k}</option>`)}
          </select>
        </div>`
      : field({
          id,
          name,
          label: "AI actor key",
          required: true,
          hint: "No AI actor is defined yet. Define one on the AI review and budget page, then type its key here.",
        });
  return {
    title: "AI governance",
    nav: "system",
    body: html`${pageHeader("AI governance", {
        sub: "Prompts are versioned: a person drafts one, a second person approves it, and only then can it go live. Evaluation cases replay through the live pipeline to catch regressions.",
        actions: html`${adminBack}
          <a class="btn btn-quiet" href="#/admin/ai">AI review and budget</a>`,
      })}
      <section class="panel" aria-labelledby="h-pr">
        <h2 id="h-pr">Prompt versions</h2>
        ${keys.length
          ? html`<form
              class="inline-form"
              data-nav="/admin/ai-governance"
              aria-label="Filter by key"
            >
              <div class="field">
                <label for="pf-key">Key</label
                ><select id="pf-key" name="key">
                  <option value="">All</option>
                  ${keys.map(
                    (k) =>
                      html`<option value="${k}" ${k === key ? raw(" selected") : ""}>${k}</option>`,
                  )}
                </select>
              </div>
              <button class="btn" type="submit">Show</button>
            </form>`
          : ""}
        ${table({
          caption: "Prompt versions",
          rows: list,
          emptyText: "No prompts have been drafted.",
          columns: [
            { label: "Key", rowHeader: true, key: "key" },
            { label: "Version", num: true, key: "version_no" },
            { label: "State", render: (p) => badge(p.status, h.promptTone(p.status)) },
            { label: "Drafted", render: (p) => dateTime(p.created_at) },
            {
              label: "Fingerprint",
              render: (p) => html`<code>${String(p.body_hash || "").slice(0, 10)}</code>`,
            },
            {
              label: "Change",
              render: (p) =>
                html`${h.promptMoves(p, me).includes("approve")
                  ? btn(
                      html`Approve${SR(`${p.key} version ${p.version_no}`)}`,
                      "pr-approve",
                      { id: p.id },
                      "btn btn-quiet",
                    )
                  : p.status === "DRAFT"
                    ? html`<span class="hint">A second person approves it</span>`
                    : ""}${h.promptMoves(p, me).includes("activate")
                  ? btn(
                      html`Make it live${SR(`${p.key} version ${p.version_no}`)}`,
                      "pr-activate",
                      { id: p.id, key: p.key, v: p.version_no },
                      "btn btn-quiet",
                    )
                  : ""}`,
            },
          ],
        })}
        <details class="panel">
          <summary><strong>Draft a new version</strong></summary>
          <form id="f-pr" class="stack" novalidate>
            ${field({
              id: "pr-key",
              name: "key",
              label: "Key",
              required: true,
              hint: "The prompt this is a version of, for example tutor_feedback (lower-case letters, digits, underscores). Use an existing key to draft its next version.",
            })}
            ${field({
              id: "pr-body",
              name: "body",
              label: "Prompt text",
              type: "textarea",
              required: true,
            })}${field({
              id: "pr-vars",
              name: "variables",
              label: "Variables (optional)",
              hint: "Names the text may use, separated by commas.",
            })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Save the draft</button>
            </div>
          </form>
        </details>
      </section>
      <section class="panel" aria-labelledby="h-ev">
        <h2 id="h-ev">Evaluation set</h2>
        <p class="hint">
          Each case sends an input to an AI actor and checks the answer. Running the set costs
          nothing and logs nothing. It reports what newly fails compared with the last run.
        </p>
        <div class="actions">${btn("Run the evaluation set", "ev-run", {}, "btn btn-primary")}</div>
        ${result("ev-out")}
        <details class="panel">
          <summary><strong>Add a case</strong></summary>
          <form id="f-ev" class="stack" novalidate>
            ${field({ id: "ev-name", name: "name", label: "Name", required: true })}${actorSelect(
              "ev-actor",
              "actor_key",
            )}${field({
              id: "ev-in",
              name: "input_text",
              label: "Input",
              type: "textarea",
              required: true,
            })}
            ${field({
              id: "ev-chk",
              name: "checks",
              label: "Checks (JSON)",
              type: "textarea",
              required: true,
              hint: 'Any of contains, not_contains, max_len, not_held, model. For example {"contains":["refund"],"max_len":600}.',
            })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Add the case</button>
            </div>
          </form>
        </details>
      </section>
      <section class="panel" aria-labelledby="h-mem">
        <h2 id="h-mem">Memory for an AI actor</h2>
        <p class="hint">
          One short fact an actor keeps in mind: for a role (every conversation with that actor) or
          for one company. A fact that tries to override the actor's instructions is refused.
        </p>
        <details class="panel">
          <summary><strong>Store a fact</strong></summary>
          <form id="f-mem" class="stack" novalidate>
            <div class="field">
              <label for="mem-scope">Scope<span class="req"> (required)</span></label
              ><select id="mem-scope" name="scope" required>
                <option value="ROLE">Role: for every conversation with the actor</option>
                <option value="COMPANY">Company: for one company</option>
              </select>
            </div>
            ${field({
              id: "mem-subj",
              name: "subject_id",
              label: "Role key or company id",
              required: true,
              hint: "For a role, the actor key. For a company, its id (shown in the address of its pages).",
            })}${actorSelect("mem-actor", "actor_key")}
            ${field({
              id: "mem-fact",
              name: "fact",
              label: "Fact",
              required: true,
              hint: "At most 300 characters.",
            })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Store it</button>
            </div>
          </form>
        </details>
      </section>`,
    mount(root) {
      wireActions(
        root,
        {
          "pr-approve": async (d) => {
            await api.post(`/ai/prompts/${enc(d.id)}/approve`, {});
            return "Approved.";
          },
          "pr-activate": async (d) => {
            if (
              !(await confirmAction(
                `Make ${d.key} version ${d.v} the live prompt? Conversations use it from the next request.`,
                { confirmText: "Make it live", danger: false },
              ))
            )
              return false;
            await api.post(`/ai/prompts/${enc(d.id)}/activate`, {});
            return "It is live.";
          },
          "ev-run": async () => {
            const r = await api.post("/ai/evals/run", {});
            show(
              root,
              "ev-out",
              html`${notice(
                r.failed || (r.regressions || []).length ? "error" : "success",
                `${r.passed} passed, ${r.failed} failed${(r.regressions || []).length ? `, ${r.regressions.length} newly failing` : ""}.`,
              )}${table({
                caption: "Evaluation results",
                rows: r.results || [],
                emptyText: "There are no cases yet. Add one below.",
                columns: [
                  { label: "Case", rowHeader: true, key: "name" },
                  {
                    label: "Result",
                    render: (c) => (c.passed ? badge("passed", "good") : badge("failed", "bad")),
                  },
                  { label: "Why", render: (c) => (c.why || []).join("; ") },
                ],
              })}`,
            );
            return false;
          },
        },
        { onDone: () => ctx.refresh() },
      );
      onSubmit(root, "#f-pr", async (d) => {
        await api.post("/ai/prompts", h.promptBody(d));
        toast("Draft saved. A second person has to approve it.");
        ctx.refresh();
      });
      onSubmit(root, "#f-ev", async (d, form) => {
        await api.post("/ai/evals/cases", h.evalCaseBody(d));
        form.reset();
        toast("Case added.");
      });
      onSubmit(root, "#f-mem", async (d, form) => {
        await api.post("/ai/memory", h.memoryBody(d));
        form.reset();
        toast("Stored.");
      });
    },
  };
}
