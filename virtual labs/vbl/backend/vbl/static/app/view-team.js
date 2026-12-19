// Batch 33: the team company (VB100-VB102). Members and department cover, department messages and threads, interdepartmental requests.
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, statusBadge, field, stat } from "./components.js";
import { date, dateTime, label } from "./format.js";
import { onSubmit, saveBlob, toast, confirmAction } from "./dom.js";
import { wireActions } from "./forms.js";
import { companyHref } from "./layout.js";

const enc = encodeURIComponent;
// The server's request flow (services/team.py FLOW). The page only offers the next states the server would accept; the server still decides.
export const FLOW = {
  OPEN: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["IN_PROGRESS", "DONE", "REJECTED", "CANCELLED"],
  IN_PROGRESS: ["DONE", "REJECTED", "CANCELLED"],
};
export const REQUEST_KINDS = [
  "GENERAL",
  "PURCHASE_REQUEST",
  "PAYMENT_REQUEST",
  "BUDGET_REQUEST",
  "HIRING_REQUEST",
  "LEAVE_APPROVAL",
  "STOCK_REQUEST",
  "SALES_SUPPORT",
];
const sub = (c) => (path, q) => companyHref(c.id, "/team" + path, q);
const tpath = (c) => `/team/${enc(c.id)}`;

function subnav(c, active) {
  const h = sub(c);
  const items = [
    ["overview", "Members", ""],
    ["messages", "Messages", "/messages"],
    ["requests", "Requests", "/requests"],
  ];
  return html`<nav class="subnav" aria-label="Team sections">
    <ul class="plain inline">
      ${items.map(
        ([id, t, p]) =>
          html`<li>
            <a href="${h(p)}" ${id === active ? html` aria-current="page"` : ""}>${t}</a>
          </li>`,
      )}
    </ul>
  </nav>`;
}

export async function overview(ctx) {
  const { api, company: c, me } = ctx;
  const [t, rep] = await Promise.all([
    api.get(tpath(c)),
    api.get(`${tpath(c)}/requests/report`).catch(() => null),
  ]);
  return {
    title: "Team",
    company: c,
    tab: "team",
    body: html`${pageHeader("Team", { sub: `${t.size} of ${t.capacity} places filled` })}${subnav(
        c,
        "overview",
      )}
      ${(t.uncovered_departments || []).length
        ? notice("warn", `Departments with nobody in them: ${t.uncovered_departments.join(", ")}.`)
        : notice("success", "Every department has someone in it.")}
      ${(t.unassigned_members || []).length
        ? notice("warn", `Not yet placed in a department: ${t.unassigned_members.join(", ")}.`)
        : ""}
      <section class="panel" aria-labelledby="h-m">
        <h2 id="h-m">Members</h2>
        ${table({
          caption: "Team members",
          rows: t.members,
          columns: [
            { label: "Name", rowHeader: true, key: "name" },
            { label: "Role in the company", key: "title" },
            {
              label: "Department",
              render: (m) => m.department || (m.lead ? "Leads all departments" : "Not placed"),
            },
            {
              label: "Change",
              render: (m) =>
                !m.lead || m.user_id === me.user_id
                  ? html`${!m.lead
                        ? html`<form class="inline-form" data-place="${m.user_id}">
                            <div class="field">
                              <label for="pl-${m.user_id}"
                                >Department<span class="sr-only"> for ${m.name}</span></label
                              ><select id="pl-${m.user_id}" name="department_id" required>
                                <option value="">Choose</option>
                                ${t.departments.map(
                                  (d) =>
                                    html`<option
                                      value="${d.department_id}"
                                      ${d.department_id === m.department_id ? raw(" selected") : ""}
                                    >
                                      ${d.department}
                                    </option>`,
                                )}
                              </select>
                            </div>
                            <button class="btn btn-quiet" type="submit">Place</button>
                          </form>`
                        : ""}<button
                        class="btn btn-quiet"
                        type="button"
                        data-act="tm-remove"
                        data-id="${m.user_id}"
                        data-name="${esc(m.name)}"
                      >
                        ${m.user_id === me.user_id ? "Leave the team" : "Remove"}<span
                          class="sr-only"
                        >
                          ${m.name}</span
                        >
                      </button>`
                  : "",
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-d">
        <h2 id="h-d">Department cover</h2>
        ${table({
          caption: "Who covers each department",
          rows: t.departments,
          columns: [
            { label: "Department", rowHeader: true, key: "department" },
            { label: "People", render: (d) => (d.members || []).join(", ") || "Nobody yet" },
          ],
        })}
      </section>
      ${rep
        ? html`<section class="panel" aria-labelledby="h-r">
            <h2 id="h-r">Requests at a glance</h2>
            <dl class="stats">
              ${stat("Total", rep.total)}${stat("Open", rep.by_status?.OPEN ?? 0)}${stat(
                "In progress",
                (rep.by_status?.ACCEPTED ?? 0) + (rep.by_status?.IN_PROGRESS ?? 0),
              )}${stat("Overdue", (rep.overdue || []).length)}
            </dl>
          </section>`
        : ""}`,
    mount(root) {
      root.querySelectorAll("form[data-place]").forEach((f) =>
        f.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const sel = f.querySelector("select");
          if (!sel.value) {
            toast("Choose a department.", "error");
            return;
          }
          try {
            await api.put(`${tpath(c)}/members/${enc(f.dataset.place)}`, {
              department_id: sel.value,
            });
            toast("Placed.");
            ctx.refresh();
          } catch (e) {
            toast(e.detail || e.message, "error");
          }
        }),
      );
      wireActions(
        root,
        {
          "tm-remove": async (d) => {
            if (
              !(await confirmAction(
                d.id === me.user_id
                  ? "Leave this team company?"
                  : `Remove ${d.name} from the team?`,
                { confirmText: d.id === me.user_id ? "Leave" : "Remove" },
              ))
            )
              return false;
            await api.del(`${tpath(c)}/members/${enc(d.id)}`);
            return d.id === me.user_id ? "You have left the team." : "Removed.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

export async function messages(ctx) {
  const { api, company: c, query } = ctx;
  const unread = query.unread === "true";
  const [inbox, t] = await Promise.all([
    api.get(`${tpath(c)}/messages`, { unread: unread ? "true" : undefined, limit: 200 }),
    api.get(tpath(c)),
  ]);
  const depts = t.departments || [];
  const opts = [
    { value: "", label: "Everyone" },
    ...depts.map((d) => ({ value: d.department_id, label: d.department })),
  ];
  return {
    title: "Messages",
    company: c,
    tab: "team",
    body: html`${pageHeader("Messages", {
        sub: `${inbox.total} message${inbox.total === 1 ? "" : "s"}${unread ? " (unread only)" : ""}`,
        actions: html`<a
          class="btn btn-quiet"
          href="${sub(c)("/messages", unread ? {} : { unread: "true" })}"
          >${unread ? "Show all" : "Unread only"}</a
        >`,
      })}${subnav(c, "messages")}
      <section class="panel" aria-labelledby="h-new">
        <h2 id="h-new">New message</h2>
        <form id="send" class="stack" novalidate>
          ${field({ id: "to_dept", label: "To", options: opts })}${field({
            id: "from_dept",
            label: "Send as department",
            options: [
              { value: "", label: "My own department" },
              ...depts.map((d) => ({ value: d.department_id, label: d.department })),
            ],
            hint: "Only the team lead can send as another department.",
          })}
          ${field({ id: "subject", label: "Subject", required: true })}${field({
            id: "body",
            label: "Message",
            type: "textarea",
            required: true,
          })}
          <div class="actions"><button class="btn btn-primary" type="submit">Send</button></div>
        </form>
      </section>
      <section aria-labelledby="h-in">
        <h2 id="h-in">Inbox</h2>
        ${inbox.items.length
          ? inbox.items.map(
              (m) =>
                html`<article class="msg${m.read ? "" : " unread"}">
                  <h3><a href="${sub(c)("/messages/" + enc(m.thread_id))}">${m.subject}</a></h3>
                  <p class="meta">
                    ${m.sender}${m.from_department ? ` (${m.from_department})` : ""} to
                    ${m.to_department || "everyone"} ·
                    ${dateTime(m.created_at)}${m.read ? "" : " · unread"}
                  </p>
                </article>`,
            )
          : html`<p class="table-empty">No messages${unread ? " unread" : " yet"}.</p>`}
      </section>`,
    mount(root) {
      onSubmit(root, "#send", async (d) => {
        if (!d.subject.trim() || !d.body.trim())
          throw new Error("A message needs a subject and some text.");
        await api.post(`${tpath(c)}/messages`, {
          subject: d.subject.trim(),
          body: d.body.trim(),
          ...(d.to_dept ? { to_dept: d.to_dept } : {}),
          ...(d.from_dept ? { from_dept: d.from_dept } : {}),
        });
        toast("Message sent.");
        ctx.refresh();
      });
    },
  };
}

export async function thread(ctx) {
  const { api, company: c, params } = ctx;
  const th = await api.get(`${tpath(c)}/messages/threads/${enc(params.tid)}`);
  const items = th.items || [];
  if (!items.length) throw Object.assign(new Error("gone"), { status: 404 });
  await Promise.all(
    items
      .filter((m) => !m.read)
      .map((m) => api.post(`${tpath(c)}/messages/${enc(m.id)}/read`).catch(() => null)),
  );
  return {
    title: items[0].subject,
    company: c,
    tab: "team",
    body: html`${pageHeader(items[0].subject, {
        actions: html`<a class="btn btn-quiet" href="${sub(c)("/messages")}">Back to messages</a>`,
      })}${subnav(c, "messages")}
      ${items.map(
        (m) =>
          html`<article class="msg">
            <p class="meta">
              ${m.sender}${m.from_department ? ` (${m.from_department})` : ""} ·
              ${dateTime(m.created_at)}
            </p>
            <p>${m.body}</p>
          </article>`,
      )}
      <form id="reply" class="stack" novalidate>
        ${field({ id: "body", label: "Reply", type: "textarea", required: true })}
        <div class="actions"><button class="btn btn-primary" type="submit">Send reply</button></div>
      </form>`,
    mount(root) {
      onSubmit(root, "#reply", async (d) => {
        if (!d.body.trim()) throw new Error("Write a reply first.");
        await api.post(`${tpath(c)}/messages`, {
          subject: `Re: ${items[0].subject}`.slice(0, 200),
          body: d.body.trim(),
          thread_id: params.tid,
        });
        toast("Reply sent.");
        ctx.refresh();
      });
    },
  };
}

export async function requests(ctx) {
  const { api, company: c, query } = ctx;
  const status = query.status || "";
  const [list, t, rep] = await Promise.all([
    api.get(`${tpath(c)}/requests`, { status: status || undefined, limit: 200 }),
    api.get(tpath(c)),
    api.get(`${tpath(c)}/requests/report`).catch(() => null),
  ]);
  const depts = t.departments || [];
  const dopts = depts.map((d) => ({ value: d.department_id, label: d.department }));
  return {
    title: "Requests",
    company: c,
    tab: "team",
    body: html`${pageHeader("Requests", {
        sub: `${list.total} request${list.total === 1 ? "" : "s"}`,
        actions: html`<button class="btn btn-quiet" type="button" id="ics">
          Download due dates (.ics)
        </button>`,
      })}${subnav(c, "requests")}
      ${rep && (rep.overdue || []).length
        ? notice(
            "warn",
            `${rep.overdue.length} request${rep.overdue.length === 1 ? " is" : "s are"} past the due date.`,
          )
        : ""}
      <form class="inline-form" data-nav="${sub(c)("/requests")}" aria-label="Filter requests">
        ${field({
          id: "f-st",
          name: "status",
          label: "Status",
          value: status,
          options: [
            { value: "", label: "All" },
            ...["OPEN", "ACCEPTED", "IN_PROGRESS", "DONE", "REJECTED", "CANCELLED"].map((s) => ({
              value: s,
              label: label(s),
            })),
          ],
        })}<button class="btn" type="submit">Show</button>
      </form>
      ${table({
        caption: "Interdepartmental requests",
        rows: list.items,
        emptyText: "No requests.",
        columns: [
          {
            label: "Request",
            rowHeader: true,
            render: (r) => html`<a href="${sub(c)("/requests/" + enc(r.id))}">${r.title}</a>`,
          },
          { label: "Kind", render: (r) => label(r.kind) },
          { label: "From", key: "from_department" },
          { label: "To", key: "to_department" },
          { label: "Due", render: (r) => date(r.due_date) },
          { label: "Status", render: (r) => statusBadge(r.status) },
        ],
      })}
      <section class="panel" aria-labelledby="h-nr">
        <h2 id="h-nr">Raise a request</h2>
        <form id="raise" class="stack" novalidate>
          ${field({
            id: "kind",
            label: "Kind",
            required: true,
            options: REQUEST_KINDS.map((k) => ({ value: k, label: label(k) })),
          })}
          ${field({
            id: "from_dept",
            label: "From department",
            options: [{ value: "", label: "My own department" }, ...dopts],
            hint: "The team lead chooses which department is asking.",
          })}
          ${field({
            id: "to_dept",
            label: "To department",
            options: [{ value: "", label: "The usual department for this kind" }, ...dopts],
            hint: "Required for a General request.",
          })}
          ${field({ id: "title", label: "Title", required: true })}${field({
            id: "detail",
            label: "Details",
            type: "textarea",
          })}${field({ id: "due_date", label: "Needed by", type: "date" })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Raise request</button>
          </div>
        </form>
      </section>`,
    mount(root) {
      root.querySelector("#ics")?.addEventListener("click", async () => {
        try {
          saveBlob(await api.blob(`${tpath(c)}/calendar.ics`), "team-requests.ics");
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
      onSubmit(root, "#raise", async (d) => {
        if (!d.title.trim()) throw new Error("Give the request a title.");
        const body = { kind: d.kind, title: d.title.trim() };
        for (const k of ["detail", "to_dept", "from_dept", "due_date"])
          if ((d[k] || "").trim()) body[k] = d[k].trim();
        const r = await api.post(`${tpath(c)}/requests`, body);
        toast("Request raised.");
        ctx.nav(sub(c)("/requests/" + enc(r.id)));
      });
    },
  };
}

export async function request(ctx) {
  const { api, company: c, params } = ctx;
  const r = await api.get(`${tpath(c)}/requests/${enc(params.rid)}`);
  const next = FLOW[r.status] || [];
  return {
    title: r.title,
    company: c,
    tab: "team",
    body: html`${pageHeader(r.title, {
        sub: `${label(r.kind)} · ${label(r.status)}${r.due_date ? ` · needed by ${date(r.due_date)}` : ""}`,
        actions: html`<a class="btn btn-quiet" href="${sub(c)("/requests")}">All requests</a>`,
      })}${subnav(c, "requests")}
      <section class="panel"><p>${r.detail || "No further details."}</p></section>
      <section class="panel" aria-labelledby="h-h">
        <h2 id="h-h">History</h2>
        ${table({
          caption: "Status history",
          rows: r.history || [],
          columns: [
            { label: "When", rowHeader: true, render: (h) => dateTime(h.created_at) },
            { label: "From", render: (h) => (h.from_status ? label(h.from_status) : "") },
            { label: "To", render: (h) => statusBadge(h.to_status) },
            { label: "Note", key: "note" },
          ],
        })}
      </section>
      ${next.length
        ? html`<form id="move" class="stack" novalidate>
            ${field({
              id: "to_status",
              label: "Move to",
              required: true,
              options: next.map((s) => ({ value: s, label: label(s) })),
            })}${field({ id: "note", label: "Note" })}
            <p class="hint">
              Accepting, finishing or rejecting belongs to the receiving department or the team
              lead; cancelling belongs to the person who raised the request or the team lead.
            </p>
            <div class="actions">
              <button class="btn btn-primary" type="submit">Update status</button>
            </div>
          </form>`
        : notice("info", "This request is closed.")}`,
    mount(root) {
      onSubmit(root, "#move", async (d) => {
        if (
          ["REJECTED", "CANCELLED"].includes(d.to_status) &&
          !(await confirmAction(
            `Mark this request ${label(d.to_status).toLowerCase()}? A closed request cannot be reopened.`,
            { confirmText: label(d.to_status) },
          ))
        )
          return;
        await api.post(`${tpath(c)}/requests/${enc(params.rid)}/transition`, {
          to_status: d.to_status,
          ...(d.note.trim() ? { note: d.note.trim() } : {}),
        });
        toast("Status updated.");
        ctx.refresh();
      });
    },
  };
}
