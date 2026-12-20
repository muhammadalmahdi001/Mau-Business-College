# Batch 3 — conventions (read before writing a service)

Goal: a self-running live-class subsystem. Every batch-3 feature is ONE service file that owns ONE feature code `B3-nnn`, has a real backend route, and is wired to the frontend through a `ui` descriptor (rendered by `frontend/js/smartkit.js`) and optionally a `live` browser module.

## Hard rules
1. **One file = one feature = one code.** The loader rejects batch-3 files with more than one code or a duplicate id/code.
2. **No CRUD-as-a-feature, no invented data, no placeholders.** A feature must compute, decide, enforce, transform, schedule or protect something that no existing service does. Reading/writing a row is only a means. If you cannot name the algorithm or rule, do not build it.
3. **Honest status.** `'B'` = code complete and wired, `'P'` = works but has a stated limit (always give the limit as the 3rd array item). Never claim VERIFIED. Anything that needs a real browser/device/network we cannot exercise is `'P'`. Do not claim ML/AI/ASR: lexicon, statistics, graph or rule based features must say so in `summary`.
4. **Autonomous features** register through `ctx.kit.every(id, ms, fn, {title})` (so they show in the automation monitor, can be run on demand and paused) and set `ui.automatic = true`. Each also exposes a read-only "status/preview" action in `ui.actions` that returns what it would do or did last (so a human can see it working). Idempotent: running twice must not double-notify (use `dedupeKey`, or stored markers).
5. **Security**: every route sets `need`/`roles` explicitly; never trust ids from the body for authority; use `r.session`/`r.access`/`r.member` for `:sid` routes (`need: 'access'|'member'|'staff'|'lead'|'teaching'`); validate input with `ctx.validate`; bound every list/loop; escape nothing into HTML (the UI uses textContent); CSV must go through `ctx.kit.toCsv` (formula-injection guard). Students may only ever see their own data unless a feature is explicitly staff-only. Privileged/personal data reads by staff should be audited with `ctx.kit.audit(...)`.
6. **Do not edit shared files**: `src/core/*`, `server.js`, `frontend/js/smartkit.js|app.js|ui.js|api.js`, `tools/register.js`, other forks' folders. If you truly need a change there, say so in your report. (Exceptions are named in your brief.)
7. Code style: match the existing dense ESM style; ≥ Node 20, zero npm dependencies; no top-level side effects (everything inside `init(ctx)`).
8. Tables you create are named `b3_<something>` via `ctx.db.t(...)`. Per-session ephemeral state: `ctx.sstate(sid, 'b3-name', init)`. Realtime: `ctx.rt.publish(sid, type, data, {staffOnly, to:[userIds]})`. Events: `ctx.bus`. Jobs: `ctx.jobs.enqueue/handle`. Notifications: `ctx.notify(userIds, {type,title,body,sessionId,dedupeKey})`. Alerts for humans: `ctx.kit.alert({kind,key,severity,sessionId,text,data})`. Ledger: `ctx.kit.audit(type, payload, {sessionId, actorId})`.

## File template
```js
// B3-0nn: one-line description of what it decides/computes.
export default { id: 'kebab-id', order: 120, group: 'autopilot',           // order >= 110 so every batch-1/2 ctx.* exists
  codes: { 'B3-0nn': ['B', 'Feature name — what it does', /* optional limit text when 'P' */] },
  closes: { 'LC-443': ['P', 'limit'] },                                       // optional: batch-1/2 register slots this also completes
  ui: { scope: 'session',            // 'global' (console) | 'session' (console with a session chosen + in-class Smart tab)
        who: ['staff'],               // global: user roles 'admin'|'trainer'|'student'|'auditor'|'support'|'any'; session: 'staff'|'teaching'|'member'|'lead'|'co'|'assessor'|'student'|'admin'|'any'
        title: 'Short title', summary: 'One or two honest sentences: what it does and how (rule/stat).', automatic: false,
        live: 'live/b3-0nn-x.js',      // optional browser module (session scope; see below)   liveGlobal: 'live/...' (loaded for every signed-in user)
        actions: [{ id: 'run', label: 'Run', method: 'GET', path: '/api/v1/sessions/:sid/x', who: ['staff'] /* optional per-action override */, confirm: 'Are you sure?' /* optional */, auto: false /* run when opened */,
          fields: [{ name: 'minutes', label: 'Minutes', type: 'number', default: 10, optional: true }],
          render: { type: 'table', rows: 'items', cols: [{ key: 'name', label: 'Name' }, { key: 'at', label: 'When', fmt: 'time' }] } }] },
  init(ctx) { ctx.route('GET', '/api/v1/sessions/:sid/x', { need: 'staff' }, r => ({ items: [] })); } };
```
* Field types: `text number checkbox select textarea lines json datetime date file password`; `ref: 'sessions'|'classes'|'cohorts'|'students'|'trainers'|'recordings'` makes a select from `/api/v1/b3/lookup/:ref`. A field whose name appears as `:name` in `path` is substituted into the path; `in:'query'|'body'|'path'` overrides (default GET→query, others→body). A `sid` field is auto-bound to the chosen session.
* Render types: `table {rows,cols[{key,label,fmt}]}`, `kv {path?,keys?,labels?,fmt?}`, `list {path,field?}`, `text {path}`, `bars {rows,label,value,fmt?}`, `timeline {rows,time,label}`, `download {file}` (the response is fetched as a blob: send `{__raw:{status,body,headers}}` for binary/CSV/PDF), `json`. `fmt`: `time date pct dur(ms) bool num json`. `note: 'fieldName'` appends a caveat string from the response.
* `ui` is **verified at boot**: every action path+method must match a registered route and every live module file must exist, otherwise the server refuses to start.
* Live module (`frontend/js/live/b3-0nn-name.js`): `export default async function (c, feature) { ...; return { el?: HTMLElement, start?(), stop?() }; }` where `c` = the classroom context (`c.api`, `c.sid`, `c.me`, `c.rel`, `c.isStaff`, `c.on(eventType, fn)` for realtime events, `c.emit`, `c.shared`). Import helpers with `import { h } from '../ui.js'`. Global module gets `({api, me, toast}, feature)`.

## ctx.kit (src/core/kit.js) — read it
`stats` (mean/median/stdev/quantile/pearson/gini/ses/linreg/pct/round), `text` (tokens/sentences/jaccard/freq/top), `tz` (parts/dayKey/weekKey/hhmm in Africa/Nairobi), `toCsv`, `now()`, `user/userName/cls/session/klass`, `leadIdOf`, `staffIdsOf`, `adminIds`, `rosterOf(session)` (enrolled students + joined students, as user ids), `membersOf`, `sessionsWhere`, `endedSessions({cohortId,leadId,since,until})`, `attendanceOf`, `statusOf(att)`, `visibleSessions(user)`, `relationOf(user,sid)`, `every`, `alert`, `audit`, `need`. `ctx.b3` is a namespace where a service may publish an engine for others (e.g. `ctx.b3.pdf`); consumers must use a higher `order` and optional chaining.

## Data you can rely on (see existing services for exact fields)
Tables: users{externalId,name,role,active}, classes{title,cohortId,leadId,coIds,assessorIds,outcomes,policy,tz,roomId}, sessions{classId,plannedStart,plannedEnd,actualStart,actualEnd,status,substituteLeadId}, memberships{sessionId,userId,role,state(active|disconnected|suspended|waiting|left|removed),displayName,joinedAt,leftAt}, mevents{sessionId,userId,type,ts,meta} (admitted, left, disconnected, reconnected, removed, multi_device_detected, ...), attendance{sessionId,userId,computed{attendedMs,firstAdmittedAt,lastDepartedAt,technicalGapMs,disconnects,multiDevice},technicalStatus,officialStatus,state}, chat{sessionId,userId,text,kind,ts,deleted}, polls/poll_responses/quizzes/quiz_attempts/questions, recordings, media_events{sessionId,userId,state,ts}, quality{sessionId,userId,tier,...,ts}, feedback, incidents, notifications, jobs, kv, sstate rows (hands, agenda, outcomes, notes...). Demo portal: users TR001, TR002, ADM001, AUD001, SUP001, ST001–ST030 (password demo123), cohorts C2026-ICT (ST01–25), C2026-BUS (ST16–30), TR001 is assigned to both, TR002 to C2026-BUS.
Roles/relations: user.role = admin|auditor|support|trainer|student; session relation = admin|lead|co|assessor|student|observer|guest.

## Testing (phase 2, after all code is written)
`tools/tests/<group>.js` exports `export default async function (t) {}` with `t = { ctx, base, call(tok,method,path,body), login(ext), ok(cond,msg), seed }`; `tools/smoke3.js` boots one server on a temp dir, seeds history via `tools/lib/seed.js`, and runs every group file. Dev aid while writing: `LC_B3_ONLY=10-autopilot,11-scheduling node -e "import('./server.js').then(async m=>{const c=await m.boot({port:0,dataDir:'/tmp/x'});console.log(Object.keys(c.registry).length,c.wiringProblems);await c.stop();process.exit(0)})"` loads only your folders (plus 00-core).

## Delivered in Batch 3
* 139 services, one per `B3-nnn` code, in `src/services/b3/<group>/`. Groups: core, autopilot, scheduling, attendance, engagement, assessment, integrity, reports, comms, media, platform, integration.
* `npm run register` regenerates `REGISTER.html` and `registry/features.json`. Green = built, yellow = partial (limit shown on hover and in `note`), blank = not built (Batch 3 deferred list is printed at the bottom of the register). Nothing is marked VERIFIED.
* `npm run smoke3` boots a server, seeds history, runs every automation, calls every read-only catalogue action for six role contexts (no 5xx allowed), then runs `tools/tests/*.js`. Those tests recompute results independently (KR-20, item analysis, attendance rates, streaks, scores, mesh load, data cost, cron) and include protocol-level tests (raw WebSocket client, fake SMTP server, mock portal, mock IdP).
* `npm run mock-portal` serves a portal that satisfies the HTTP adapter contract, for local integration.

## Honest limits
* Browser client still uses SSE; the WebSocket gateway (B3-134) is server-side only.
* SMTP, the HTTP portal adapter and SSO callback are tested only against local mocks.
* Backups (B3-147) stay on the same host. The ledger watchdog cannot detect a full-chain rewrite with recomputed hashes.
* Live browser modules and the console UI have not been run in a real browser.
* Lexicon/statistics features are not ML; no ASR exists (captions are relayed text).
