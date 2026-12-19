# Main Portal Integration Readiness

Status legend: **Ready** = built and exercised by an executed test; **Contract-ready** = interface and validation exist and are tested with signed stand-in senders, but nothing real is connected because the portal does not exist yet; **Pending portal** = needs a portal decision.

| Area | Status | What exists | What the portal must do |
|---|---|---|---|
| Authentication / SSO | Contract-ready | Both labs already verify portal assertions with their **own** connectors: VBL `POST /integration/v1/sso` (issuer `kvbdtc-portal`, VBI008/009) and VTL `POST /portal/sso/exchange` (PTL-101). The gateway uses the VTL one today with a gateway-issued assertion, tested for issuer, audience, expiry, signature, alg, role. | Issue HS256 (or later OIDC-backed) assertions with the claims in `sso-claims.schema.json`; configure each lab's issuer/audience/secret. Then the gateway's "VBL login first" step can be switched off; nothing in the labs changes. |
| Role mapping | Ready | `GET /api/v1/integration/roles`; `PORTAL_TO_VBL` table; default deny | Confirm the portal's role names (student, lecturer, assessor, academic admin, ICT admin, root admin are pre-mapped; adjust if different). |
| Student provisioning | Contract-ready | `student.provisioned` event; identity map with portal id, registration number, institution, cohort, programme, status; VBL roster import and VTL `/portal/roster` already exist | Send `student.provisioned` (source `portal`, signed) or call the labs' native roster routes. |
| Trainer / assessor provisioning | Contract-ready | `trainer.provisioned`; trainer/assessor mapped to VTL `trainer` | Same as above. |
| Programme, unit, cohort mapping | Contract-ready | `programme/unit/cohort.reference`; unit references declare `labs: [vbl, vtl]`; `GET /practice/environments` already uses them to decide a learner's labs (tested) | Publish the official unit list with lab assignment. VTL's own unit mapping is flagged `UNMAPPED_PENDING_CDACC_PDF` in its catalogue and awaits this. |
| Competency exchange | Contract-ready | `competency.reference` with source system preserved | Publish competency codes; labs keep their own logic. |
| Assessment exchange | Ready (lab -> gateway), Contract-ready (portal side) | VTL assessor decisions relay automatically (tested with real VTL work); contract rules keep practice, formative, summative, competency decision and official separate | Subscribe (`POST /subscriptions`) or poll `GET /events`; decide which competency decisions become official. |
| Evidence interoperability | Contract-ready | `evidence.reference` (pointer, version, full SHA-256, owner, source), immutable versions | Emitters are not wired yet in either lab (see Limitations): a small publisher per lab, or enrich the webhook/outbox events. |
| **Official grade submission** | Contract-ready (inbound) | The portal publishes `assessment.result` with `official=true`; labs cannot. each lab's native portal connectors (VBL VBI* family, VTL PTL*/AUT-104) remain available. | Own grade ownership and registrar approval; publish official results back; define the grade scale. |
| Timetable | Contract-ready | `timetable.event` accepted from the portal only; labs read it (students see their cohort) | Publish timetable events. Note VTL has its own timetable *solver* (AUT-201/302) whose output should be offered to the portal, not the reverse. |
| Attendance | Contract-ready | `attendance.record` | Decide whether the portal wants lab attendance and in what granularity. |
| Notifications | Contract-ready | `notification.created` with dedupe; shell shows a badge | Publish or consume notifications. |
| Service health | Ready | `/health/*`, `service.health` | Scrape `/health/services`. |

## Mono-repo hand-over
* Drop the whole tree in as a package or keep `vbl/`, `vtl/`, `integration/`, `shared/`, `launcher/` together; move `integration/gateway/public/` assets to the portal's shell if it supplies its own navigation (then set `MAU_SHELL_INJECT=0`).
* The portal becomes another **source** (`portal`) with its own HMAC secret and may replace `integration/sso` login with its assertion issuer.
* Decisions the portal team must make: single origin vs per-lab subdomains (see Architecture 2), whether VBL accounts are retired in favour of portal accounts, and which events it wants to subscribe to.
* Do not delete VBL's VBI* or VTL's PTL* connectors: they are the intended portal-facing surface of each lab and are preserved.
