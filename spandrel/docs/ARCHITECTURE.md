# Architecture

```
MAU BUSINESS COLLEGE portal  ──SSO + REST/SSE──►  GATEWAY (silas.services.runner gateway)
                                                    │ path-prefix routing, SSE passthrough, 502 on dead upstream
              ┌───────────────┬──────────────────┬──┴───────────────┬────────────────────┐
           platform         models              chat             knowledge             worker
           SIL001-025       MOD001-035          INT001-030        KNO001-035           job processor
              └───────────────┴──── shared state: PostgreSQL (SQLite in dev) · Redis queue · document store ────┘
```
**Independence rules.** Services share the database and talk through published APIs/registry; they never import each other's internals at runtime except through the `SilasApp` composition root. Any service can be restarted without the others (`tests/test_api.py::TopologyTests`).

**Request path.** WSGI → authentication (bearer / portal assertion) → `RequestGateway.admit` (tenant active, maintenance, permission, feature flag, rate limit, schema validation, idempotency) → handler → `ResponseGateway` (secret redaction, uniform envelope).

**Chat turn.** safety screen → analysis (language, intent, entities, ambiguity) → memory capture → retrieval (`KnowledgeSearch.contextual`, permission filters in SQL) → system prompt (persona, preferences, memory, summary, guidance) → `ContextManager` (relevance-selected history within budget) → `ModelService.chat` (route → optimise prompt per model family → fit context → call → normalise → validate → fallback) → citation verification → persistence (+citations table) → events/metering → optional follow-ups / summary job.

**Model layer.** One `ProviderAdapter` contract; providers are rows (kind, base_url, options, data_policy, encrypted key). Router filters by task, capability, context size, **data policy** (confidential data never goes to `external` providers unless explicitly authorised), availability (circuit breaker) and ranks by quality (benchmarks), latency (p50), cost, reliability and priority; cold-start models receive traffic; equal models are load-balanced; failures fall back, providers fail over.

**Knowledge.** Extract → classify → metadata → chunk → term index + embeddings (registered model, else labelled lexical hashing fallback) → approval gate → hybrid retrieval (BM25 + vectors, RRF, relevance floor, rerank) → neighbour expansion → cited, verified answers. Retrieval is filtered by tenant, approval state, expiry, source role list and classification clearance **inside the SQL query**.

**Data minimisation / privacy.** See `docs/PRIVACY.md`.
