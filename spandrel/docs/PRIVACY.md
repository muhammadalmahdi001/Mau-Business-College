# Privacy, governance and security (Kenya Data Protection Act 2019 orientation)

Design intent for batch 1 (full compliance reporting and consent management belong to the SEC module):
* **Data minimisation** – memory refuses passwords/financial/medical details; PII redaction option for stored history (`chat.redact_pii_in_history`).
* **Purpose & location control** – each provider has `data_policy` (`local_only` | `institutional` | `external`); the router refuses to send `confidential`/`restricted` documents to `external` providers unless `ai.external.allow_confidential` is explicitly enabled by an administrator. Hugging Face local models keep all data on the college's servers.
* **Access control** – role/permission matrix on every route; tenant and user isolation enforced in queries; knowledge classification clearance and source role lists enforced in SQL; unapproved/expired documents are never retrieved.
* **Rights of data subjects** – export (`GET /chat/memory/export`, conversation export), erasure of memory (`DELETE /chat/memory`), conversation deletion; knowledge deletion removes chunks, vectors and citations.
* **Accountability** – tamper-evident hash-chained audit log (`/admin/audit/verify`), key vault with encryption at rest (Fernet), secrets redacted from logs/responses/errors.
* **Human oversight** – four-eyes approval before knowledge becomes retrievable; feedback and moderation hooks.
* **Not yet done (later batches):** retention schedules, formal consent records, ODPC reporting, DPIA templates, penetration testing.

## Personal data hub (batch 6)
`GET /api/v1/me/data` shows what SILAS holds about the signed-in person per area (agents, web research, college services) with retention. `GET /me/data/export` returns one ZIP: a JSON file per data
set, `manifest.json` (counts, SHA-256 of every file) and a `README.txt` explaining what is not included (audit entries, other people's data, secrets). `POST /me/data/erase/plan` shows what an erasure
would delete, anonymise or keep and why, without changing anything. `POST /me/data/erase` with `{"confirm": "ERASE MY DATA"}` carries it out; it refuses while records that must finish first exist
(running agent runs, open service requests, open workflow cases). Approvals and closed cases are institutional evidence: their text is anonymised or kept, and the plan says which. Every export and
erasure is audited with counts only.
