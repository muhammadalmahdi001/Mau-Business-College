// Batch 34: reading lists and my shelf (FE-LRN-02), teaching videos and my progress (FE-LRN-03).
import { html } from "./html.js";
import { pageHeader, table, notice, empty, badge, field } from "./components.js";
import { lookupField, wireLookups } from "./inputs.js";
import { onSubmit, toast } from "./dom.js";
import { shelfNoteLine, wireShelfNotes } from "./view-batch46.js";
import { dateTime, label } from "./format.js";
import { checkInOffered, isLive, attendanceText, attendanceTone } from "./helpers51.js";
import { myAttendancePanel } from "./view-batch51b.js";

const enc = encodeURIComponent;
const asList = (r) => (Array.isArray(r) ? r : r?.items || []);

// Only web links are made clickable; anything else (javascript:, data:) is shown as plain text.
export const safeUrl = (u) => (/^https?:\/\/[^\s]+$/i.test(String(u || "")) ? String(u) : "");

export const minutes = (s) =>
  s === null || s === undefined ? "" : `${Math.floor(Number(s) / 60)} min`;
export function watchedShare(seconds, duration) {
  if (!duration || duration <= 0 || seconds === null || seconds === undefined) return null;
  return Math.max(0, Math.min(100, Math.round((Number(seconds) / Number(duration)) * 100)));
}

function itemRow(i, saved, student) {
  const url = safeUrl(i.url);
  return html`<li>
    <strong
      >${url
        ? html`<a href="${url}" rel="noopener noreferrer" target="_blank">${i.title}</a>`
        : i.title}</strong
    >
    ${i.required ? badge("required", "warn") : ""}
    <span class="muted"
      >${[i.authors, label(i.kind), i.year].filter(Boolean).join(" \u00b7 ")}</span
    >
    ${student
      ? saved.has(i.id)
        ? html` <button class="btn btn-quiet" type="button" data-unsave="${i.id}">
            Remove from my shelf
          </button>`
        : html` <button class="btn btn-quiet" type="button" data-save="${i.id}">
            Save to my shelf
          </button>`
      : ""}
  </li>`;
}

export async function reading(ctx) {
  const { api, me, query } = ctx;
  const student = me.role === "student";
  const progs = await api.listAll("/programmes");
  const units = (
    await Promise.all(
      progs.map((p) => api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    )
  ).flat();
  const shelf = student ? await api.listAll("/me/shelf").catch(() => []) : [];
  const saved = new Set(shelf.map((s) => s.id));
  const unit = units.find((u) => u.id === query.unit);
  const list = unit ? asList(await api.get(`/units/${enc(unit.id)}/reading`).catch(() => [])) : [];
  const q = (query.q || "").trim();
  const found = q ? asList(await api.get("/library/items", { q, limit: 25 }).catch(() => [])) : [];
  return {
    title: "Reading and library",
    nav: "reading",
    body: html`${pageHeader("Reading and library", {
        sub: "Reading lists for your units, a library search, and your saved items",
        actions: student
          ? html`<a class="btn btn-quiet" href="#/library/mine">My library: loans and holds</a>`
          : me.role !== "employer_supervisor"
            ? html`<a class="btn btn-quiet" href="#/library/lending">Library lending</a>`
            : "",
      })}
      <section class="panel" aria-labelledby="h-rl">
        <h2 id="h-rl">Reading list for a unit</h2>
        <form class="inline-form" data-nav="/reading" aria-label="Choose a unit">
          ${lookupField({
            id: "unit-pick",
            name: "unit",
            label: "Unit",
            value: unit?.id || "",
            options: units.map((u) => ({ value: u.id, label: `${u.code} ${u.name}` })),
          })}
          <button class="btn" type="submit">Show reading list</button>
        </form>
        ${unit
          ? list.length
            ? html`<ul class="plain">
                ${list.map((i) => itemRow(i, saved, student))}
              </ul>`
            : html`<p class="table-empty">Nothing is on the reading list for ${unit.name} yet.</p>`
          : html`<p class="hint">
              ${units.length
                ? "Choose a unit to see what to read."
                : "Units appear here once your institution has set up a programme."}
            </p>`}
      </section>
      <section class="panel" aria-labelledby="h-lib">
        <h2 id="h-lib">Search the library</h2>
        <form class="inline-form" data-nav="/reading" aria-label="Library search">
          ${unit ? html`<input type="hidden" name="unit" value="${unit.id}" />` : ""}
          ${field({ id: "lib-q", name: "q", label: "Title, author or topic", value: q })}<button
            class="btn"
            type="submit"
          >
            Search
          </button>
        </form>
        ${q
          ? found.length
            ? html`<ul class="plain">
                ${found.map((i) => itemRow(i, saved, student))}
              </ul>`
            : html`<p class="table-empty">No library items match “${q}”. Try a shorter word.</p>`
          : ""}
      </section>
      ${student
        ? html`<section class="panel" aria-labelledby="h-sh">
            <h2 id="h-sh">My shelf</h2>
            ${shelf.length
              ? html`<ul class="plain">
                  ${shelf.map(
                    (i) =>
                      html`${itemRow(i, saved, true)}
                        <li class="shelf-note-row">${shelfNoteLine(i)}</li>`,
                  )}
                </ul>`
              : empty(
                  "Your shelf is empty",
                  "Save an item from a reading list or a search and it will be kept here.",
                )}
          </section>`
        : ""}`,
    mount(root) {
      wireLookups(root);
      if (student) wireShelfNotes(root, api, ctx); // FE-LRN-02: a note on a saved item
      root.addEventListener("click", async (ev) => {
        const add = ev.target.closest("[data-save]"),
          rm = ev.target.closest("[data-unsave]");
        if (!add && !rm) return;
        try {
          if (add) {
            await api.put(`/me/shelf/${enc(add.dataset.save)}`, {});
            toast("Saved to your shelf.");
          } else {
            await api.del(`/me/shelf/${enc(rm.dataset.unsave)}`);
            toast("Removed from your shelf.");
          }
          ctx.refresh();
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

export async function videos(ctx) {
  const { api, me } = ctx;
  const student = me.role === "student";
  const [page, mine, myAtt] = await Promise.all([
    api.get("/videos", { limit: 100 }),
    student ? api.listAll("/me/video-progress").catch(() => []) : Promise.resolve([]),
    student
      ? api
          .get("/me/attendance")
          .then((r) => r.items || [])
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  const attended = new Map(myAtt.map((a) => [a.video_id, a]));
  const staff = ["institution_admin", "trainer", "assessor"].includes(me.role);
  const rows = page.items || [];
  const prog = new Map(mine.map((p) => [p.video_id, p]));
  const recordable = rows.filter((v) => v.duration_s && !v.starts_at);
  return {
    title: "Teaching videos",
    nav: "videos",
    body: html`${pageHeader("Teaching videos", {
      sub: `${page.total} video${page.total === 1 ? "" : "s"} and live sessions`,
    })}
    ${table({
      caption: "Videos and live sessions",
      rows,
      emptyText: "No videos have been published yet.",
      columns: [
        {
          label: "Title",
          rowHeader: true,
          render: (v) =>
            safeUrl(v.url)
              ? html`<a href="${safeUrl(v.url)}" rel="noopener noreferrer" target="_blank"
                  >${v.title}</a
                >`
              : v.title,
        },
        { label: "Kind", render: (v) => (v.starts_at ? "Live session" : "Recording") },
        { label: "Provider", render: (v) => label(v.provider) },
        {
          label: "When or length",
          render: (v) => (v.starts_at ? dateTime(v.starts_at) : minutes(v.duration_s)),
        },
        ...(student
          ? [
              {
                label: "My progress",
                render: (v) => {
                  const p = prog.get(v.id);
                  const s = p ? watchedShare(p.seconds, v.duration_s) : null;
                  return p?.completed ? badge("watched", "good") : s === null ? "" : `${s}%`;
                },
              },
            ]
          : []),
        ...(me.role !== "student"
          ? [
              {
                label: "Status",
                render: (v) => badge(v.status, v.status === "PUBLISHED" ? "good" : "muted"),
              },
            ]
          : []),
        ...(student || staff
          ? [
              {
                label: "Attendance",
                render: (v) => {
                  if (!isLive(v)) return "";
                  if (staff) return html`<a href="#/videos/${v.id}/attendance">Attendance list</a>`;
                  const a = attended.get(v.id);
                  return html`${a
                    ? badge(attendanceText(a), attendanceTone(a))
                    : ""}${checkInOffered(v)
                    ? html` <button class="btn btn-quiet" type="button" data-checkin="${v.id}">
                        ${a ? "Still here" : "Check in"}<span class="sr-only"> to ${v.title}</span>
                      </button>`
                    : ""}`;
                },
              },
            ]
          : []),
      ],
    })}
    ${student && myAtt.length ? myAttendancePanel(myAtt) : ""}
    ${student && recordable.length
      ? html`<section class="panel" aria-labelledby="h-rec">
          <h2 id="h-rec">Record how far you have watched</h2>
          <p class="hint">
            Progress only moves forward. Reaching 90% of a recording marks it watched.
          </p>
          <form id="rec" class="inline-form" novalidate>
            ${lookupField({
              id: "vid-pick",
              name: "video_id",
              label: "Video",
              required: true,
              options: recordable.map((v) => ({ value: v.id, label: v.title })),
            })}
            ${field({
              id: "mins",
              name: "minutes",
              label: "Minutes watched",
              type: "number",
              required: true,
              attrs: ' min="0" step="1" inputmode="numeric"',
            })}
            <button class="btn btn-primary" type="submit">Save progress</button>
          </form>
        </section>`
      : ""}`,
    mount(root) {
      wireLookups(root);
      root.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-checkin]");
        if (!b) return;
        b.disabled = true;
        try {
          const r = await api.post(`/videos/${enc(b.dataset.checkin)}/attendance/check-in`, {});
          toast(r.late ? "Checked in. You are marked late." : "Checked in.");
          ctx.refresh();
        } catch (e) {
          b.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
      onSubmit(root, "#rec", async (d) => {
        if (!d.video_id) throw new Error("Choose one of the suggested videos.");
        if (!/^\d+$/.test((d.minutes || "").trim()))
          throw new Error("Minutes must be a whole number, 0 or more.");
        await api.post(`/videos/${enc(d.video_id)}/progress`, { seconds: Number(d.minutes) * 60 });
        toast("Progress saved.");
        ctx.refresh();
      });
    },
  };
}
