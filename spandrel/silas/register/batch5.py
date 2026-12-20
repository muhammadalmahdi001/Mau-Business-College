"""Batch-5 implementation status: the WEB module (WEB001-WEB025, ``web`` microservice) and the AGT module (AGT001-AGT025, ``agt`` microservice).

Status vocabulary as in batch1.py.  WEB and AGT are rule-based and deterministic wherever a figure, a permission or a safety decision is involved; models enter AGT only in the loop that chooses
the next action (AGT005), optional plan proposals (AGT006), optional judging (AGT017) and optional re-wording of summaries and research answers (WEB007, WEB015), and in each place the output is
validated (schema, tool allow-list, every number and name traced to the sources) before use.  Those paths are tested with a scripted model double; real model quality is in the BLACK register.
Search providers (SearXNG, Brave, JSON API) are tested against a local HTTP double; calls to the real services need the college's own keys and network (BLK-WEB-PROVIDERS).
"""
W, WR = "silas/ext/", "silas/api/routes_web.py"
G, GR = "silas/agt/", "silas/api/routes_agt.py"
PROVIDERS = ["BLK-WEB-PROVIDERS"]
AGTLLM = ["BLK-HF-AGT"]


def row(service, status, files, limitation, missing=(), ui=True):
    return (service, status, list(files), limitation, list(missing), ui)


B5 = {
    "WEB001": row("web", "GREEN", [W + "providers.py", WR], "SearXNG, Brave, a configurable JSON API adapter and a local provider share one interface; adapters are tested against a local HTTP double"),
    "WEB002": row("web", "YELLOW", [W + "service.py", W + "providers.py", WR], "the pipeline is tested end to end over real HTTP against a local search double; results from real search engines need a configured provider and internet access", PROVIDERS),
    "WEB003": row("web", "GREEN", [W + "process.py", WR], "tracking parameters, AMP/mobile copies, HTML in snippets and dates are normalised; malformed hits are dropped and counted"),
    "WEB004": row("web", "GREEN", [W + "process.py", WR], "explainable score (relevance, rank fusion, authority prior, freshness, quality, penalties) with a per-domain diversity cap; weights are defaults, not learned"),
    "WEB005": row("web", "GREEN", [W + "process.py", WR], "exact, mirror and near-duplicate (same-site title/path, syndicated snippet fingerprint) merging; two different pages with identical titles on one site are kept apart"),
    "WEB006": row("web", "GREEN", [W + "extract.py", W + "fetch.py", WR], "HTML main-content scoring, PDF (text layer only), RSS/Atom, JSON, text; script-rendered pages yield little text and say so; no JavaScript execution"),
    "WEB007": row("web", "GREEN", [W + "summarize.py", WR], "extractive by default; an optional model re-wording is used only if every figure and name is found in the page"),
    "WEB008": row("web", "GREEN", [W + "summarize.py", W + "service.py", WR], "static URL checks (shorteners, IP hosts, look-alikes, punycode) plus fetch, security scan, reliability, freshness and a summary; high-risk addresses are not opened"),
    "WEB009": row("web", "GREEN", [W + "cite.py", WR], "APA 7, Harvard, MLA 9, IEEE and Chicago via the platform reference formatter; missing authors/dates are flagged, never invented"),
    "WEB010": row("web", "GREEN", [W + "dates.py", WR], "JSON-LD, meta tags, time tags, URL path, text labels, HTTP headers; numeric dates are day-first and flagged ambiguous; future and pre-1990 dates are rejected"),
    "WEB011": row("web", "GREEN", [W + "assess.py", WR], "half-life model by topic volatility (deadline/news to theory); keyword-based volatility detection can misjudge unusual topics"),
    "WEB012": row("web", "YELLOW", [W + "assess.py", WR], "an indicator built from observable signals (domain kind, author, date, sourcing, tone, HTTPS); it does not verify claims and cannot detect a well-written falsehood on a respectable domain; administrators can override trust per domain"),
    "WEB013": row("web", "GREEN", [W + "assess.py", WR], "extracts figures and dates and compares them across sources; matching is by shared context words, so unusual phrasing can be missed"),
    "WEB014": row("web", "GREEN", [W + "query.py", WR], "removes e-mail, phone, KRA PIN, registration numbers and credentials before any external call; rewrites filler, adds operators and variants"),
    "WEB015": row("web", "GREEN", [W + "research.py", WR], "plans, searches, reads, scores, compares and cites; the default answer is assembled from the sources' own sentences; budgets are enforced"),
    "WEB016": row("web", "GREEN", [W + "history.py", WR], "personal history with filter, re-run, export, delete and retention purge; administrators see aggregates only"),
    "WEB017": row("web", "GREEN", [W + "providers.py", WR], "API keys encrypted at rest and never returned; per-provider priority, cost, quotas and data policy"),
    "WEB018": row("web", "GREEN", [W + "providers.py", WR], "priority failover, circuit breaker with exponential cool-down and half-open probe, parallel merge mode"),
    "WEB019": row("web", "GREEN", [W + "cache.py", W + "fetch.py", WR], "tenant-scoped, size-capped, compressed; ETag revalidation; stale copies served when a site fails"),
    "WEB020": row("web", "YELLOW", [W + "verify.py", WR], "lexical claim checking with independence weighting; paraphrases that share few words with the claim are missed, and sources repeating one error agree with each other; 'supported' means sources say so, not that it is true"),
    "WEB021": row("web", "GREEN", [W + "domains.py", WR], "allowlist or denylist mode, most-specific rule wins, deny wins ties; enforced on search results, page reads, redirects and research"),
    "WEB022": row("web", "GREEN", [W + "security.py", WR], "prompt-injection phrases (English/Swahili), hidden text, Unicode tag smuggling, active content and exfiltration links; known patterns only - a low score is not a guarantee"),
    "WEB023": row("web", "GREEN", [W + "usage.py", WR], "per-user, per-tenant and per-provider quotas enforced before the call; alerts at 80% and 100%"),
    "WEB024": row("web", "GREEN", [W + "usage.py", WR], "cost by provider/user/day, month-to-date, linear projection, budget alerts and optional hard stop for paid providers"),
    "WEB025": row("web", "GREEN", [W + "offline.py", W + "service.py", WR], "saved pages, cached pages, earlier results and the knowledge base answer when the internet is unavailable, each marked with its age"),
}
AGT_ROWS = {
    "AGT001": ("GREEN", [G + "agents.py", G + "install.py", GR], "versioned agent definitions; no code execution - an agent is configuration plus a gated tool loop"),
    "AGT002": ("GREEN", [G + "agents.py", GR], "register, activate, disable, archive; drafts are visible only to owner and administrators"),
    "AGT003": ("GREEN", [G + "agents.py", GR], "strict validation, immutable versions, diff and rollback"),
    "AGT004": ("GREEN", [G + "agents.py", G + "tools.py", GR], "builders can grant only permissions they hold; the calling user's permissions apply at run time; run roles per agent"),
    "AGT005": ("YELLOW", [G + "engine.py", GR], "the loop, gating, limits and recovery are tested with a scripted model double; how well a real downloaded model chooses actions is not verified", AGTLLM),
    "AGT006": ("YELLOW", [G + "planner.py", GR], "rule-based plans are deterministic; a model-proposed plan is used only if it validates; plan quality with a real model is not verified", AGTLLM),
    "AGT007": ("GREEN", [G + "planner.py", GR], "decomposes numbered lists, sequences and fan-outs with dependency inference; free-form goals without structure stay a single task"),
    "AGT008": ("GREEN", [G + "workflow.py", GR], "deterministic DAG with parallel waves, guards, retries, fallbacks, foreach (max 50), approvals and checkpointed resume"),
    "AGT009": ("GREEN", [G + "teams.py", GR], "pipeline, parallel review, supervisor and debate strategies over child runs with a shared budget; approvals inside nested runs are refused, not silently granted"),
    "AGT010": ("GREEN", [G + "bus.py", GR], "addressed, size-capped, injection-scanned messages; agents can send only from their own runs"),
    "AGT011": ("GREEN", [G + "memory.py", GR], "user/agent/run scopes, lexical+importance+recency recall, secret and injection refusal, caps, TTL, consolidation, erasure; no embeddings"),
    "AGT012": ("GREEN", [G + "tools.py", GR], "built-in, table and workflow tools plus namespaced extensions; tenant enable/approval/limit settings"),
    "AGT013": ("GREEN", [G + "tools.py", GR], "schema validation, timeouts, error containment, secret redaction and output size caps"),
    "AGT014": ("GREEN", [G + "tools.py", GR], "allow-list, user permission, budgets and approval policy are checked on every call, in a fixed order"),
    "AGT015": ("GREEN", [G + "runs.py", GR], "every model and tool step logged with tokens and latency; secrets redacted; system prompts never stored"),
    "AGT016": ("GREEN", [G + "engine.py", G + "workflow.py", GR], "model retries with backoff, tool retries, checkpoints, resume (finished steps are not repeated), retry as a new linked run, cancel"),
    "AGT017": ("GREEN", [G + "evaluation.py", GR], "deterministic checks; an optional model judge is skipped and reported as skipped when no model is available"),
    "AGT018": ("GREEN", [G + "evaluation.py", GR], "success rate, latency percentiles, tool error rates, failure reasons, approvals, daily series and a failure-spike flag"),
    "AGT019": ("GREEN", [G + "approvals.py", G + "install.py", GR], "separation of duties, role thresholds, expiry; the run continues as the requester, never with the approver's permissions"),
    "AGT020": ("GREEN", [G + "common.py", G + "runs.py", G + "engine.py", GR], "steps, tool calls, tokens, cost, wall-clock, depth, children, messages, per-tool and concurrency/hourly quotas; ceilings set by administrators"),
    "AGT021": ("GREEN", [G + "scheduler.py", GR], "interval, daily and one-off specs; overlap skipping, coalesced misses, auto-disable after repeated failures; runs as the owner's current role"),
    "AGT022": ("GREEN", [G + "workflow.py", GR], "four built-in templates plus college templates with parameters"),
    "AGT023": ("GREEN", [G + "workflow.py", GR], "immutable published versions, draft editing, diff, rollback, runs pinned to a version"),
    "AGT024": ("GREEN", [G + "runs.py", GR], "filtered history, step timelines, run trees, comparison and export"),
    "AGT025": ("GREEN", [G + "engine.py", G + "tools.py", G + "memory.py", G + "bus.py", GR], "defence in depth, not a sandbox: untrusted-output framing and screening, forbidden-call stop, inherited restrictions on delegation, scoped memory and messages"),
}
for code, spec in AGT_ROWS.items():
    status, files, lim = spec[0], spec[1], spec[2]
    B5[code] = row("agt", status, files, lim, spec[3] if len(spec) > 3 else ())

BLACK_B5 = [
    {"id": "BLK-WEB-PROVIDERS", "features": ["WEB001", "WEB002"], "missing": "a SearXNG instance or a Brave Search API key and outbound internet access",
     "implemented": "provider adapters and the whole search pipeline, tested against a local HTTP double", "activate": ["POST /api/v1/web/providers with the college's endpoint and key"],
     "verify": ["POST /api/v1/web/providers/<id>/test returns ok", "POST /api/v1/web/search returns ranked results from that provider"]},
    {"id": "BLK-HF-AGT", "features": ["AGT005", "AGT006", "AGT017"], "missing": "an enabled chat model in the model registry that follows the JSON action protocol reliably",
     "implemented": "the agent loop, schema repair, limits and approvals, tested with a scripted model double", "activate": ["register a chat model in the models service (docs/HUGGINGFACE.md)"],
     "verify": ["run the evaluation suites of each agent (POST /api/v1/agt/evals/<id>/run) and require the college's chosen pass rate before activation (agt.require_eval_for_activation)"]},
]
