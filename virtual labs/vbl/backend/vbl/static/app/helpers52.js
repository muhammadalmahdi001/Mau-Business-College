// Batch 52: pure rules for the screens over the batch 52 routes. No DOM and no network, so they run under node --test.
import { toMinor } from "./format.js";

// ---------------------------------------------------------------------------------------------------------- connections
// One entry per kind the server accepts (services/connectors.py KINDS). type: text | url | int | bool | list | json | select.
const prov = (extra = []) => [["", "Not chosen"], ...extra];
export const CONNECTORS = {
  MODEL: {
    title: "Language model",
    about:
      "Lets role-plays, the Socratic tutor, the evidence classifier and conversation scoring read meaning. A model only suggests: it never decides, and every feature still works without one.",
    config: [
      {
        name: "provider",
        label: "Provider",
        type: "select",
        options: prov([
          ["anthropic", "Anthropic"],
          ["openai", "OpenAI-compatible"],
        ]),
        required: true,
      },
      {
        name: "base_url",
        label: "Address of the service (leave empty for the provider's own)",
        type: "url",
      },
      { name: "model", label: "Model name", type: "text", required: true },
      { name: "max_tokens", label: "Longest answer (tokens)", type: "int" },
      { name: "timeout", label: "Seconds to wait", type: "int" },
    ],
    secrets: [{ name: "api_key", label: "API key" }],
  },
  OIDC: {
    title: "Institution sign-in (OpenID Connect)",
    about: "Lets people sign in with the college's own identity provider. SAML is not offered.",
    config: [
      { name: "issuer", label: "Issuer address", type: "url", required: true },
      { name: "client_id", label: "Client id", type: "text", required: true },
      {
        name: "redirect_uri",
        label: "Return address",
        type: "url",
        required: true,
        hint: "Where the provider sends people back. It must be the Lab's own address ending in /app/.",
      },
      {
        name: "scopes",
        label: "Scopes",
        type: "text",
        hint: "Leave empty for: openid email profile",
      },
      { name: "email_claim", label: "Claim that holds the e-mail", type: "text" },
      { name: "role_claim", label: "Claim that holds the role", type: "text" },
      {
        name: "role_map",
        label: "Role map (JSON)",
        type: "json",
        hint: 'For example {"staff": "trainer"}. Only student, trainer and assessor can be made automatically.',
      },
      {
        name: "default_role",
        label: "Role when the claim is missing",
        type: "select",
        options: [
          ["", "Student"],
          ["student", "Student"],
          ["trainer", "Trainer"],
          ["assessor", "Assessor"],
        ],
      },
      {
        name: "allowed_domains",
        label: "Allowed e-mail domains",
        type: "list",
        hint: "Separate with commas. Empty means any domain.",
      },
      { name: "mfa_amr", label: "Values that count as a second factor", type: "list" },
      { name: "auto_create", label: "Create an account on first sign-in", type: "bool" },
      {
        name: "authorization_endpoint",
        label: "Authorization address (if discovery is not available)",
        type: "url",
      },
      {
        name: "token_endpoint",
        label: "Token address (if discovery is not available)",
        type: "url",
      },
      {
        name: "jwks_uri",
        label: "Signing keys address (if discovery is not available)",
        type: "url",
      },
    ],
    secrets: [{ name: "client_secret", label: "Client secret" }],
  },
  LTI: {
    title: "LMS launch and grade return (LTI 1.3)",
    about:
      "Lets the LMS open the Lab and receive scores back. Generate the Lab's signing key once, then give the LMS the key address shown below.",
    config: [
      { name: "issuer", label: "LMS issuer", type: "url", required: true },
      { name: "client_id", label: "Client id", type: "text", required: true },
      { name: "deployment_id", label: "Deployment id", type: "text" },
      { name: "auth_url", label: "LMS login address", type: "url", required: true },
      { name: "token_url", label: "LMS token address", type: "url", required: true },
      { name: "jwks_uri", label: "LMS signing keys address", type: "url", required: true },
      { name: "kid", label: "Lab key id", type: "text", required: true },
    ],
    secrets: [],
  },
  ONEROSTER: {
    title: "Roster pull (OneRoster 1.1)",
    about:
      "Reads students from the college's OneRoster service and applies them with the same all-or-nothing roster rules.",
    config: [
      { name: "base_url", label: "Service address", type: "url", required: true },
      { name: "token_url", label: "Token address", type: "url", required: true },
      { name: "client_id", label: "Client id", type: "text", required: true },
      { name: "org_sourced_id", label: "School id (empty reads all users)", type: "text" },
      { name: "page_size", label: "Page size (10 to 500)", type: "int" },
    ],
    secrets: [{ name: "client_secret", label: "Client secret" }],
  },
  ZOOM: {
    title: "Zoom attendance",
    about: "Reads who attended a recorded session from Zoom's report service.",
    config: [
      { name: "api_base", label: "Service address", type: "url", required: true },
      { name: "token_url", label: "Token address", type: "url", required: true },
      { name: "account_id", label: "Account id", type: "text", required: true },
      { name: "client_id", label: "Client id", type: "text", required: true },
    ],
    secrets: [{ name: "client_secret", label: "Client secret" }],
  },
  ISBN: {
    title: "ISBN lookup",
    about: "Fills blank catalogue fields from a book catalogue service.",
    config: [
      {
        name: "url_template",
        label: "Lookup address",
        type: "url",
        required: true,
        hint: "Put {isbn} where the number goes.",
      },
      {
        name: "format",
        label: "Answer format",
        type: "select",
        options: [
          ["", "Open Library"],
          ["openlibrary", "Open Library"],
          ["googlebooks", "Google Books"],
        ],
      },
    ],
    secrets: [],
  },
  PAYMENT: {
    title: "Customer payments (M-Pesa)",
    about:
      "Lets a company ask a customer to pay an invoice from their phone. With no connection, or with the sandbox provider, a simulated customer answers instead and no money moves.",
    config: [
      {
        name: "provider",
        label: "Provider",
        type: "select",
        options: [
          ["SANDBOX", "Sandbox: simulated customer"],
          ["DARAJA", "M-Pesa (Daraja)"],
        ],
      },
      {
        name: "environment",
        label: "Environment",
        type: "select",
        options: [
          ["", "Not chosen"],
          ["sandbox", "Sandbox"],
          ["production", "Production"],
        ],
      },
      { name: "base_url", label: "Service address", type: "url" },
      { name: "shortcode", label: "Paybill or till number", type: "text" },
      { name: "consumer_key", label: "Consumer key", type: "text" },
      {
        name: "callback_url",
        label: "Result address",
        type: "url",
        hint: "The Lab's address that the provider calls with the result.",
      },
    ],
    secrets: [
      { name: "consumer_secret", label: "Consumer secret" },
      { name: "passkey", label: "Pass key" },
      { name: "callback_token", label: "Result address secret" },
    ],
  },
};
export const CONNECTOR_KINDS = Object.keys(CONNECTORS);

const words = (s) =>
  String(s ?? "")
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
export const parseList = words;

// The form → the body of PUT /connectors/{kind}. Blank secrets are left out (the server keeps what it has); a ticked "remove" sends "" to clear one.
// Blank settings are left out unless the setting already had a value (then the blank clears it).
export function connectorBody(kind, data, existing = {}) {
  const spec = CONNECTORS[kind];
  if (!spec) throw new Error("Choose one of the connections.");
  const config = {},
    secrets = {},
    had = existing.config || {};
  for (const f of spec.config) {
    const raw = data[f.name];
    if (f.type === "bool") {
      const on = raw === "yes" || raw === "true" || raw === "on";
      if (on || had[f.name] !== undefined) config[f.name] = on;
      continue;
    }
    const text = String(raw ?? "").trim();
    if (!text) {
      if (
        had[f.name] !== undefined &&
        had[f.name] !== "" &&
        !(Array.isArray(had[f.name]) && !had[f.name].length)
      )
        config[f.name] = f.type === "list" ? [] : f.type === "json" ? {} : "";
      continue;
    }
    if (f.type === "int") {
      if (!/^\d+$/.test(text)) throw new Error(`${f.label}: use a whole number.`);
      config[f.name] = Number(text);
    } else if (f.type === "list") config[f.name] = words(text);
    else if (f.type === "json") {
      let v;
      try {
        v = JSON.parse(text);
      } catch {
        throw new Error(`${f.label}: this is not valid JSON.`);
      }
      if (!v || typeof v !== "object" || Array.isArray(v))
        throw new Error(`${f.label}: use an object such as {"a": "b"}.`);
      config[f.name] = v;
    } else if (f.type === "url") {
      if (!/^https?:\/\/[^\s/]+/i.test(text) && !/^[a-z]+:\/\//i.test(text))
        throw new Error(`${f.label}: start with https://`);
      config[f.name] = text;
    } else config[f.name] = text;
  }
  for (const s of spec.secrets) {
    if (data["clear_" + s.name] === "yes") secrets[s.name] = "";
    else if (String(data[s.name] ?? "").trim()) secrets[s.name] = String(data[s.name]).trim();
  }
  return { config, secrets, enabled: data.enabled !== "no" };
}

// What a configuration is still missing before it can work: required settings and, where the kind has them, secrets.
export function connectorGaps(kind, view) {
  const spec = CONNECTORS[kind];
  if (!spec || !view) return [];
  const cfg = view.config || {},
    have = new Set(view.secrets_set || []);
  const out = spec.config
    .filter((f) => f.required && (cfg[f.name] === undefined || cfg[f.name] === ""))
    .map((f) => f.label);
  // The payment connection needs its secrets only for the real provider; the sandbox needs nothing.
  const needSecrets =
    kind !== "PAYMENT" || String(cfg.provider || "SANDBOX").toUpperCase() === "DARAJA";
  if (needSecrets) for (const s of spec.secrets) if (!have.has(s.name)) out.push(s.label);
  return out;
}
export function connectorState(row) {
  if (!row || !row.configured) return { text: "Not set up", tone: "muted" };
  return row.enabled ? { text: "On", tone: "good" } : { text: "Off", tone: "warn" };
}
export const showValue = (v) =>
  Array.isArray(v)
    ? v.join(", ")
    : v && typeof v === "object"
      ? JSON.stringify(v)
      : v === undefined || v === null
        ? ""
        : String(v);
export const publicKeyAddress = (origin, institution) =>
  `${String(origin).replace(/\/$/, "")}/api/v1/lti/${encodeURIComponent(institution)}/jwks`;

// ------------------------------------------------------------------------------------------------------ sign-in with the provider
// The provider sends the person back to the Lab's address with ?code=…&state=… (or ?error=…) before any #fragment.
export function oidcReturn(search) {
  const q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  if (q.get("error")) return { error: q.get("error_description") || q.get("error") };
  if (q.get("code") && q.get("state")) return { code: q.get("code"), state: q.get("state") };
  return null;
}
export const oidcErrorText = (e) =>
  e?.status === 429
    ? "Too many attempts. Wait a minute, then try again."
    : e?.detail ||
      e?.message ||
      "The provider sign-in did not finish. Try again, or sign in with your password.";

// ------------------------------------------------------------------------------------------------------------- payments
export const PAY_TONE = {
  PENDING: "warn",
  PAID: "good",
  SUCCESS: "good",
  FAILED: "bad",
  CANCELLED: "muted",
  TIMEOUT: "bad",
  EXPIRED: "bad",
};
export const payTone = (s) => PAY_TONE[String(s || "").toUpperCase()] || "neutral";
export function payMoves(req, sandbox) {
  const s = String(req?.status || "").toUpperCase(),
    out = [];
  if (s === "PENDING") {
    out.push("refresh");
    if (sandbox || String(req.provider).toUpperCase() === "SANDBOX") out.push("answer");
  }
  if (["PAID", "SUCCESS"].includes(s) && !req.receipt_id) out.push("retry");
  return out;
}
export const newKey = () =>
  (globalThis.crypto?.randomUUID?.() || `k-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    .replace(/[^A-Za-z0-9-]/g, "")
    .slice(0, 60)
    .padEnd(8, "0");
export function paymentBody(d, invoice, currency = "KES") {
  if (!d.invoice_id) throw new Error("Choose the invoice to be paid.");
  const phone = String(d.phone || "").replace(/[\s\-()]/g, "");
  if (!/^(\+?254|0)[17]\d{8}$/.test(phone))
    throw new Error("Enter a Kenyan mobile number such as 0712345678.");
  const body = { invoice_id: d.invoice_id, phone, idempotency_key: d.idempotency_key || newKey() };
  const amt = String(d.amount ?? "").trim();
  if (amt) {
    const minor = toMinor(amt, currency);
    if (!minor || minor <= 0)
      throw new Error(
        "Enter the amount as a number such as 1500.00, or leave it empty to ask for the whole balance.",
      );
    if (
      invoice &&
      Number.isFinite(Number(invoice.outstanding_minor)) &&
      minor > Number(invoice.outstanding_minor)
    )
      throw new Error("That is more than the invoice still owes.");
    body.amount_minor = minor;
  }
  return body;
}

// ------------------------------------------------------------------------------------------------------------------ fines
export function finePolicyBody(d, currency = "KES") {
  const per = toMinor(d.per_day, currency),
    cap = toMinor(d.cap, currency);
  if (per === null || per < 0)
    throw new Error(
      "Enter the fine for each late day as an amount, for example 10.00. Use 0 for no fines.",
    );
  if (cap === null || cap < 0)
    throw new Error("Enter the most one loan can be fined as an amount, for example 500.00.");
  if (per > 0 && cap < per)
    throw new Error("The most one loan can be fined cannot be less than one day's fine.");
  const grace = String(d.grace_days ?? "").trim() === "" ? 0 : Number(d.grace_days);
  if (!Number.isInteger(grace) || grace < 0 || grace > 365)
    throw new Error("Grace days is a whole number from 0 to 365.");
  const body = { per_day_minor: per, cap_minor: cap, grace_days: grace, currency };
  if (String(d.block_at ?? "").trim() !== "") {
    const b = toMinor(d.block_at, currency);
    if (b === null || b <= 0)
      throw new Error(
        "Enter the unpaid total at which borrowing stops as an amount, or leave it empty for never.",
      );
    body.block_at_minor = b;
  }
  return body;
}
export const fineMoves = (f) => (f?.status === "OPEN" ? ["PAID", "WAIVED"] : []);
export const fineTotals = (rows, status = "OPEN") =>
  (rows || [])
    .filter((r) => r.status === status)
    .reduce((a, r) => a + Number(r.amount_minor || 0), 0);
export function isbnCheck(text) {
  const d = String(text || "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  if (/^\d{9}[\dX]$/.test(d)) {
    let s = 0;
    for (let i = 0; i < 10; i++) s += (10 - i) * (d[i] === "X" ? 10 : Number(d[i]));
    return s % 11 === 0 ? d : null;
  }
  if (/^\d{13}$/.test(d)) {
    let s = 0;
    for (let i = 0; i < 12; i++) s += Number(d[i]) * (i % 2 ? 3 : 1);
    return (10 - (s % 10)) % 10 === Number(d[12]) ? d : null;
  }
  return null;
}

// -------------------------------------------------------------------------------------------------- curriculum references
export const REF_TONE = { PROPOSED: "warn", VERIFIED: "good", REJECTED: "bad", RETIRED: "muted" };
export const coverageTone = (state) =>
  state === "VERIFIED" ? "good" : state === "TYPED_NOT_VERIFIED" ? "warn" : "muted";
export const coverageText = (state) =>
  state === "VERIFIED"
    ? "Verified"
    : state === "TYPED_NOT_VERIFIED"
      ? "Typed, not verified"
      : "No reference";
export function refMoves(ref, me) {
  const s = String(ref?.status || "").toUpperCase();
  if (s === "PROPOSED")
    return ref.proposed_by && me && ref.proposed_by === (me.user_id || me.id)
      ? ["reject"]
      : ["verify", "reject"];
  if (s === "VERIFIED") return ["retire"];
  return [];
}
export function referenceBody(d) {
  const b = {
    reference_code: String(d.reference_code || "").trim(),
    document_title: String(d.document_title || "").trim(),
    source_url: String(d.source_url || "").trim(),
    edition: String(d.edition || "").trim(),
  };
  if (!d.mapping_id) throw new Error("Choose the task mapping this reference supports.");
  if (!b.reference_code || !b.document_title || !b.edition)
    throw new Error("Give the reference code, the title of the official document and its edition.");
  if (!/^https:\/\/[^\s/]+/i.test(b.source_url))
    throw new Error("The source address must start with https://");
  return b;
}

// ------------------------------------------------------------------------------------------------------------ rubric map
// rows: the rubric's criteria [{id, name}] and the saved map items; data: the form (pid-<criterionId>, pts-<criterionId>).
export const critLabel = (c) => c.name || c.description || c.id;
export function rubricMapItems(criteria, data) {
  const items = [],
    seen = new Set();
  for (const c of criteria) {
    const pid = String(data["pid-" + c.id] ?? "").trim(),
      pts = String(data["pts-" + c.id] ?? "").trim();
    if (!pid && !pts) continue;
    if (!pid || !pts)
      throw new Error(
        `${critLabel(c)}: give both the portal criterion and its points, or leave both empty.`,
      );
    if (!/^\d+$/.test(pts) || Number(pts) < 1 || Number(pts) > 1000)
      throw new Error(`${critLabel(c)}: points are a whole number from 1 to 1000.`);
    if (pid.length > 80) throw new Error(`${critLabel(c)}: the portal criterion is too long.`);
    if (seen.has(pid))
      throw new Error(`The portal criterion "${pid}" is used twice. Each can be mapped once.`);
    seen.add(pid);
    items.push({ criterion_id: c.id, portal_criterion_id: pid, max_points: Number(pts) });
  }
  if (!items.length) throw new Error("Map at least one criterion.");
  return items;
}

// ------------------------------------------------------------------------------------------------------------ attendance
// A report file read in the browser: the server wants base64 of the bytes. Strips the data-URL prefix a FileReader adds.
export const stripDataUrl = (s) => String(s || "").replace(/^data:[^;,]*;base64,/, "");
export const REPORT_LIMIT = 700 * 1024;
export function reportProblem(file) {
  if (!file) return "Choose the attendance report file.";
  if (file.size > REPORT_LIMIT) return "That file is larger than 700 KB. Export a shorter report.";
  return "";
}
export function minPresent(v) {
  const t = String(v ?? "").trim();
  if (!t) return undefined;
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > 240)
    throw new Error("Minutes present is a whole number from 1 to 240, or leave it empty.");
  return n;
}
