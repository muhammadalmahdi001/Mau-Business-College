// A46 INTG — pure rules for the standards integrations: LTI 1.3 (platform keys, login initiation, launch id_token, authorization request checks, tool message checks), QTI 2.1/3.0 item parsing and writing with zip packages, IMS Common Cartridge 1.3 building and reading, external-tool registry checks (LTI, xAPI, cmi5), signed external assessment results, and lab launch tokens. No Prisma here.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import jwt from "jsonwebtoken";
import AdmZip from "adm-zip";
import { XMLParser } from "fast-xml-parser";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const rand = (n = 16) => randomBytes(n).toString("hex");
export const httpsUrl = (u: string) => {
  try {
    const x = new URL(u);
    return (
      x.protocol === "https:" && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(x.hostname)
    );
  } catch {
    return false;
  }
};

/* ---------- LTI 1.3 ---------- */
export const LTI = {
  MSG: "https://purl.imsglobal.org/spec/lti/claim/message_type",
  VER: "https://purl.imsglobal.org/spec/lti/claim/version",
  DEP: "https://purl.imsglobal.org/spec/lti/claim/deployment_id",
  TARGET: "https://purl.imsglobal.org/spec/lti/claim/target_link_uri",
  RES: "https://purl.imsglobal.org/spec/lti/claim/resource_link",
  CTX: "https://purl.imsglobal.org/spec/lti/claim/context",
  ROLES: "https://purl.imsglobal.org/spec/lti/claim/roles",
  PLAT: "https://purl.imsglobal.org/spec/lti/claim/tool_platform",
} as const;
const ROLE_URN = (r: string) => `http://purl.imsglobal.org/vocab/lis/v2/membership#${r}`;
export const ltiRoles = (role: string): string[] =>
  role === "STUDENT"
    ? [ROLE_URN("Learner")]
    : role === "TRAINER"
      ? [ROLE_URN("Instructor")]
      : ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"].includes(role)
        ? ["http://purl.imsglobal.org/vocab/lis/v2/institution/person#Administrator"]
        : ["http://purl.imsglobal.org/vocab/lis/v2/institution/person#Staff"];
export function newKeyPair(): { kid: string; publicPem: string; privatePem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  return {
    kid: sha256(publicPem).slice(0, 16),
    publicPem,
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}
export const toJwk = (publicPem: string, kid: string) => ({
  ...(createPublicKey(publicPem).export({ format: "jwk" }) as Record<string, unknown>),
  kid,
  alg: "RS256",
  use: "sig",
});
export const sealPem = (pem: string, secret: string): string => {
  const key = createHash("sha256").update(secret).digest();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(pem, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
};
export const openPem = (sealed: string, secret: string): string => {
  const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", createHash("sha256").update(secret).digest(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
};
export type ToolDef = {
  name: string;
  clientId: string;
  loginUrl: string;
  redirectUris: string[];
  jwksUrl?: string | null;
  publicKeyPem?: string | null;
  deploymentId?: string;
};
export function toolProblem(t: Partial<ToolDef>): string | null {
  if (!t.name || t.name.trim().length < 2) return "Name the tool.";
  if (!t.loginUrl || !httpsUrl(t.loginUrl))
    return "The tool's login address must be a public https address.";
  if (!t.redirectUris?.length || t.redirectUris.some((u) => !httpsUrl(u)))
    return "Give at least one https redirect address.";
  if (!t.jwksUrl && !t.publicKeyPem) return "Give the tool's key set address or its public key.";
  if (t.jwksUrl && !httpsUrl(t.jwksUrl)) return "The key set address must be https.";
  if (t.publicKeyPem) {
    try {
      createPublicKey(t.publicKeyPem);
    } catch {
      return "The public key is not a valid PEM key.";
    }
  }
  return null;
}
export const loginInitiation = (i: {
  issuer: string;
  clientId: string;
  deploymentId: string;
  loginHint: string;
  targetLinkUri: string;
  messageHint?: string;
}) => ({
  iss: i.issuer,
  login_hint: i.loginHint,
  target_link_uri: i.targetLinkUri,
  client_id: i.clientId,
  lti_deployment_id: i.deploymentId,
  ...(i.messageHint ? { lti_message_hint: i.messageHint } : {}),
});
export type AuthQuery = Record<string, string | undefined>;
export function authRequestProblem(
  q: AuthQuery,
  tool: { clientId: string; redirectUris: string[] },
): string | null {
  if (q.scope !== "openid") return "scope must be openid.";
  if (q.response_type !== "id_token") return "response_type must be id_token.";
  if (q.response_mode && q.response_mode !== "form_post") return "response_mode must be form_post.";
  if (q.prompt && q.prompt !== "none") return "prompt must be none.";
  if (q.client_id !== tool.clientId) return "Unknown client_id.";
  if (!q.redirect_uri || !tool.redirectUris.includes(q.redirect_uri))
    return "redirect_uri is not registered for this tool.";
  if (!q.login_hint) return "login_hint is missing.";
  if (!q.nonce || q.nonce.length < 8) return "nonce is missing or too short.";
  if (!q.state || q.state.length < 8) return "state is missing or too short.";
  return null;
}
export type IdTokenIn = {
  issuer: string;
  clientId: string;
  sub: string;
  nonce: string;
  deploymentId: string;
  targetLinkUri: string;
  resourceLinkId: string;
  resourceTitle?: string;
  contextId?: string;
  contextTitle?: string;
  roles: string[];
  name?: string | null;
  platformName?: string;
  messageType?: string;
};
export function buildIdTokenClaims(i: IdTokenIn, nowSec: number): Record<string, unknown> {
  return {
    iss: i.issuer,
    aud: i.clientId,
    sub: i.sub,
    iat: nowSec,
    exp: nowSec + 300,
    nonce: i.nonce,
    ...(i.name ? { name: i.name } : {}),
    [LTI.MSG]: i.messageType ?? "LtiResourceLinkRequest",
    [LTI.VER]: "1.3.0",
    [LTI.DEP]: i.deploymentId,
    [LTI.TARGET]: i.targetLinkUri,
    [LTI.RES]: { id: i.resourceLinkId, ...(i.resourceTitle ? { title: i.resourceTitle } : {}) },
    ...(i.contextId
      ? {
          [LTI.CTX]: {
            id: i.contextId,
            title: i.contextTitle ?? "",
            type: ["http://purl.imsglobal.org/vocab/lis/v2/course#CourseOffering"],
          },
        }
      : {}),
    [LTI.ROLES]: i.roles,
    [LTI.PLAT]: { name: i.platformName ?? "LMS", guid: sha256(i.issuer).slice(0, 16) },
  };
}
export const signIdToken = (claims: Record<string, unknown>, privatePem: string, kid: string) =>
  jwt.sign(claims, privatePem, { algorithm: "RS256", keyid: kid, noTimestamp: true });
/** The pseudonymous subject a tool sees: stable per tool, and not the user's id. */
export const ltiSubject = (userId: string, toolId: string, salt: string) =>
  createHmac("sha256", salt).update(`${toolId}:${userId}`).digest("hex").slice(0, 32);
export function verifyToolJwt(
  token: string,
  publicPem: string,
  want: { issuer: string; audience: string; nonce?: string },
): { ok: true; claims: Record<string, any> } | { ok: false; reason: string } {
  try {
    const c = jwt.verify(token, publicPem, {
      algorithms: ["RS256"],
      issuer: want.issuer,
      audience: want.audience,
    }) as Record<string, any>;
    if (want.nonce && c.nonce !== want.nonce) return { ok: false, reason: "nonce mismatch" };
    return { ok: true, claims: c };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}
export const launchTransition = (status: string, expiresAt: Date, now: Date): string | null =>
  status !== "started"
    ? "This launch was already used."
    : expiresAt < now
      ? "This launch expired. Start it again."
      : null;

/* ---------- QTI ---------- */
export type QtiQuestion = {
  id: string;
  title: string;
  type: "mcq" | "short_answer" | "essay";
  prompt: string;
  options: string[];
  correct: string | null;
  marks: number;
};
const kebabToCamel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const normaliseQti3 = (xml: string) =>
  xml
    .replace(/<(\/?)qti-([a-z0-9-]+)/g, (_, sl: string, n: string) => `<${sl}${kebabToCamel(n)}`)
    .replace(/\s([a-z]+(?:-[a-z]+)+)=/g, (_, a: string) => ` ${kebabToCamel(a)}=`);
const xp = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  trimValues: true,
  processEntities: true,
  parseTagValue: false,
  isArray: (n) => ["simpleChoice", "value", "responseDeclaration"].includes(n),
});
const txt = (n: unknown): string => {
  if (n == null) return "";
  if (typeof n === "string") return n;
  if (Array.isArray(n)) return n.map(txt).join(" ");
  if (typeof n === "object")
    return Object.entries(n as Record<string, unknown>)
      .filter(([k]) => !k.startsWith("@_"))
      .map(([, v]) => txt(v))
      .join(" ");
  return String(n);
};
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
export function parseQtiItem(
  xml: string,
): { ok: true; q: QtiQuestion; version: "2.1" | "3.0" } | { ok: false; problem: string } {
  const v3 = /<qti-assessment-item\b/.test(xml) || /imsqti_asiv3p0/.test(xml);
  let doc: any;
  try {
    doc = xp.parse(v3 ? normaliseQti3(xml) : xml);
  } catch (e) {
    return { ok: false, problem: `Not well-formed XML: ${(e as Error).message}`.slice(0, 160) };
  }
  const item = doc?.assessmentItem;
  if (!item) return { ok: false, problem: "No assessment item found." };
  const body = item.itemBody ?? {};
  const decl = (item.responseDeclaration ?? [])[0];
  const correctVals: string[] = (decl?.correctResponse?.value ?? []).map((x: unknown) =>
    clean(txt(x)),
  );
  const marks = Number(clean(txt(item.outcomeDeclaration?.defaultValue?.value ?? "1"))) || 1;
  const id = String(item["@_identifier"] ?? "");
  const title = String(item["@_title"] ?? id);
  const ci = body.choiceInteraction;
  if (ci) {
    const opts = (ci.simpleChoice ?? []).map((c: any) => ({
      id: String(c["@_identifier"] ?? ""),
      text: clean(txt(c)),
    }));
    if (opts.length < 2)
      return { ok: false, problem: "A choice question needs at least two choices." };
    const hit = opts.find((o: { id: string }) => o.id === correctVals[0]);
    return {
      ok: true,
      version: v3 ? "3.0" : "2.1",
      q: {
        id,
        title,
        type: "mcq",
        prompt: clean(txt(ci.prompt) || txt({ ...body, choiceInteraction: undefined })),
        options: opts.map((o: { text: string }) => o.text),
        correct: hit?.text ?? null,
        marks,
      },
    };
  }
  if (body.textEntryInteraction)
    return {
      ok: true,
      version: v3 ? "3.0" : "2.1",
      q: {
        id,
        title,
        type: "short_answer",
        prompt: clean(txt({ ...body, textEntryInteraction: undefined })),
        options: [],
        correct: correctVals[0] ?? null,
        marks,
      },
    };
  if (body.extendedTextInteraction)
    return {
      ok: true,
      version: v3 ? "3.0" : "2.1",
      q: {
        id,
        title,
        type: "essay",
        prompt: clean(txt({ ...body, extendedTextInteraction: undefined })),
        options: [],
        correct: null,
        marks,
      },
    };
  return {
    ok: false,
    problem: "This item type is not supported (only choice, text-entry and extended-text items).",
  };
}
export function qtiItemXml(q: QtiQuestion, version: "2.1" | "3.0"): string {
  const v3 = version === "3.0";
  const t = (n: string) => (v3 ? `qti-${n.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}` : n);
  const a = (n: string) => (v3 ? n.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`) : n);
  const ns = v3
    ? "http://www.imsglobal.org/xsd/imsqti_asiv3p0_v1p0"
    : "http://www.imsglobal.org/xsd/imsqti_v2p1";
  const letters = q.options.map((_, i) => String.fromCharCode(65 + i));
  const correctId = q.type === "mcq" ? letters[q.options.findIndex((o) => o === q.correct)] : null;
  const decl =
    q.type === "essay"
      ? `<${t("responseDeclaration")} identifier="RESPONSE" cardinality="single" ${a("baseType")}="string"/>`
      : `<${t("responseDeclaration")} identifier="RESPONSE" cardinality="single" ${a("baseType")}="${q.type === "mcq" ? "identifier" : "string"}">${q.correct != null && (q.type !== "mcq" || correctId) ? `<${t("correctResponse")}><${t("value")}>${esc(q.type === "mcq" ? correctId! : q.correct)}</${t("value")}></${t("correctResponse")}>` : ""}</${t("responseDeclaration")}>`;
  const inter =
    q.type === "mcq"
      ? `<${t("choiceInteraction")} ${a("responseIdentifier")}="RESPONSE" shuffle="false" ${a("maxChoices")}="1"><${t("prompt")}>${esc(q.prompt)}</${t("prompt")}>${q.options.map((o, i) => `<${t("simpleChoice")} identifier="${letters[i]}">${esc(o)}</${t("simpleChoice")}>`).join("")}</${t("choiceInteraction")}>`
      : q.type === "short_answer"
        ? `<p>${esc(q.prompt)}</p><${t("textEntryInteraction")} ${a("responseIdentifier")}="RESPONSE"/>`
        : `<p>${esc(q.prompt)}</p><${t("extendedTextInteraction")} ${a("responseIdentifier")}="RESPONSE"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${t("assessmentItem")} xmlns="${ns}" identifier="${esc(q.id)}" title="${esc(q.title)}" adaptive="false" ${a("timeDependent")}="false">${decl}<${t("outcomeDeclaration")} identifier="SCORE" cardinality="single" ${a("baseType")}="float"><${t("defaultValue")}><${t("value")}>${q.marks}</${t("value")}></${t("defaultValue")}></${t("outcomeDeclaration")}><${t("itemBody")}>${inter}</${t("itemBody")}></${t("assessmentItem")}>`;
}
const LIMITS = { entries: 1000, bytes: 50 * 1024 * 1024 };
export function zipProblem(zip: AdmZip): string | null {
  const es = zip.getEntries();
  if (es.length > LIMITS.entries) return `The package has more than ${LIMITS.entries} files.`;
  let total = 0;
  for (const e of es) {
    if (
      /(^|[\\/])\.\.([\\/]|$)/.test(e.entryName) ||
      e.entryName.startsWith("/") ||
      /^[A-Za-z]:/.test(e.entryName)
    )
      return `Unsafe file path in the package: ${e.entryName.slice(0, 60)}`;
    total += e.header.size;
    if (total > LIMITS.bytes) return "The package expands to more than 50 MB.";
  }
  return null;
}
export const openZip = (buf: Buffer): { zip: AdmZip } | { problem: string } => {
  try {
    const zip = new AdmZip(buf);
    const p = zipProblem(zip);
    return p ? { problem: p } : { zip };
  } catch {
    return { problem: "This is not a valid zip file." };
  }
};
export function buildQtiPackage(
  questions: QtiQuestion[],
  version: "2.1" | "3.0",
  title = "Question export",
): Buffer {
  const zip = new AdmZip();
  const rt = version === "3.0" ? "imsqti_item_xmlv3p0" : "imsqti_item_xmlv2p1";
  const res = questions.map((q, i) => {
    const href = `items/item${i + 1}.xml`;
    zip.addFile(href, Buffer.from(qtiItemXml(q, version)));
    return `<resource identifier="RES${i + 1}" type="${rt}" href="${href}"><file href="${href}"/></resource>`;
  });
  zip.addFile(
    "imsmanifest.xml",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>\n<manifest xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" identifier="MANIFEST1"><metadata><schema>QTI Package</schema><schemaversion>${version === "3.0" ? "3.0.0" : "2.1"}</schemaversion></metadata><organizations/><resources>${res.join("")}</resources></manifest>`,
    ),
  );
  void title;
  return zip.toBuffer();
}
export function readQtiPackage(buf: Buffer): {
  questions: QtiQuestion[];
  problems: string[];
  version: string | null;
} {
  const o = openZip(buf);
  if ("problem" in o) return { questions: [], problems: [o.problem], version: null };
  const questions: QtiQuestion[] = [],
    problems: string[] = [];
  let version: string | null = null;
  for (const e of o.zip.getEntries()) {
    if (e.isDirectory || !/\.xml$/i.test(e.entryName) || /imsmanifest\.xml$/i.test(e.entryName))
      continue;
    const r = parseQtiItem(e.getData().toString("utf8"));
    if (r.ok) {
      questions.push(r.q);
      version = r.version;
    } else if (!/No assessment item/.test(r.problem)) problems.push(`${e.entryName}: ${r.problem}`);
  }
  if (!questions.length && !problems.length)
    problems.push("No question items were found in the package.");
  return { questions, problems, version };
}

/* ---------- IMS Common Cartridge 1.3 ---------- */
export type CcItem = { title: string; html?: string; url?: string };
export type CcModule = { title: string; items: CcItem[] };
export function buildCommonCartridge(title: string, modules: CcModule[]): Buffer {
  const zip = new AdmZip();
  const resources: string[] = [];
  let n = 0;
  const orgs = modules
    .map(
      (m, mi) =>
        `<item identifier="M${mi + 1}"><title>${esc(m.title)}</title>${m.items
          .map((it) => {
            n++;
            const id = `R${n}`;
            if (it.url) {
              const href = `weblinks/${id}.xml`;
              zip.addFile(
                href,
                Buffer.from(
                  `<?xml version="1.0" encoding="UTF-8"?>\n<webLink xmlns="http://www.imsglobal.org/xsd/imsccv1p3/imswl_v1p3"><title>${esc(it.title)}</title><url href="${esc(it.url)}"/></webLink>`,
                ),
              );
              resources.push(
                `<resource identifier="${id}" type="imswl_xmlv1p3"><file href="${href}"/></resource>`,
              );
            } else {
              const href = `resources/${id}.html`;
              zip.addFile(
                href,
                Buffer.from(
                  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(it.title)}</title></head><body>${it.html ?? ""}</body></html>`,
                ),
              );
              resources.push(
                `<resource identifier="${id}" type="webcontent" href="${href}"><file href="${href}"/></resource>`,
              );
            }
            return `<item identifier="I${n}" identifierref="${id}"><title>${esc(it.title)}</title></item>`;
          })
          .join("")}</item>`,
    )
    .join("");
  zip.addFile(
    "imsmanifest.xml",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>\n<manifest xmlns="http://www.imsglobal.org/xsd/imsccv1p3/imscp_v1p1" identifier="CC1"><metadata><schema>IMS Common Cartridge</schema><schemaversion>1.3.0</schemaversion><lom xmlns="http://ltsc.ieee.org/xsd/imsccv1p3/LOM/manifest"><general><title><string language="en">${esc(title)}</string></title></general></lom></metadata><organizations><organization identifier="ORG1" structure="rooted-hierarchy"><item identifier="ROOT">${orgs}</item></organization></organizations><resources>${resources.join("")}</resources></manifest>`,
    ),
  );
  return zip.toBuffer();
}
const asArr = <T>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
export function readCommonCartridge(buf: Buffer): {
  title: string;
  modules: CcModule[];
  skipped: string[];
  problems: string[];
} {
  const o = openZip(buf);
  if ("problem" in o) return { title: "", modules: [], skipped: [], problems: [o.problem] };
  const mf = o.zip.getEntry("imsmanifest.xml");
  if (!mf)
    return {
      title: "",
      modules: [],
      skipped: [],
      problems: ["The package has no imsmanifest.xml, so it is not a cartridge."],
    };
  let doc: any;
  try {
    doc = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@_",
      removeNSPrefix: true,
      trimValues: true,
    }).parse(mf.getData().toString("utf8"));
  } catch {
    return {
      title: "",
      modules: [],
      skipped: [],
      problems: ["The manifest is not well-formed XML."],
    };
  }
  const m = doc.manifest;
  if (!m)
    return {
      title: "",
      modules: [],
      skipped: [],
      problems: ["The manifest has no manifest element."],
    };
  const res = new Map<string, { type: string; href: string }>();
  for (const r of asArr<any>(m.resources?.resource))
    res.set(String(r["@_identifier"]), {
      type: String(r["@_type"] ?? ""),
      href: String(r["@_href"] ?? r.file?.["@_href"] ?? asArr<any>(r.file)[0]?.["@_href"] ?? ""),
    });
  const skipped: string[] = [];
  const readItem = (it: any): CcItem | null => {
    const ref = it["@_identifierref"];
    const title = clean(txt(it.title)) || "Untitled";
    if (!ref) return null;
    const r = res.get(String(ref));
    if (!r) {
      skipped.push(`${title}: resource not found`);
      return null;
    }
    if (r.type === "webcontent") {
      const e = o.zip.getEntry(r.href);
      if (!e) {
        skipped.push(`${title}: file missing`);
        return null;
      }
      const body =
        e
          .getData()
          .toString("utf8")
          .match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? e.getData().toString("utf8");
      return {
        title,
        html: body.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, ""),
      };
    }
    if (/^imswl/.test(r.type)) {
      const e = o.zip.getEntry(r.href);
      const u = e ? (/href="([^"]+)"/.exec(e.getData().toString("utf8"))?.[1] ?? "") : "";
      if (!httpsUrl(u)) {
        skipped.push(`${title}: link is not a public https address`);
        return null;
      }
      return { title, url: u };
    }
    skipped.push(`${title}: ${r.type || "unknown type"} is not imported`);
    return null;
  };
  const root = asArr<any>(m.organizations?.organization)[0]?.item;
  const top = asArr<any>(root?.item ?? root);
  const modules: CcModule[] = [];
  for (const t of top) {
    const subs = asArr<any>(t.item);
    if (subs.length)
      modules.push({
        title: clean(txt(t.title)) || "Module",
        items: subs.map(readItem).filter((x): x is CcItem => !!x),
      });
    else {
      const one = readItem(t);
      if (one) {
        const last = modules[modules.length - 1];
        if (last && last.title === "Unsorted") last.items.push(one);
        else modules.push({ title: "Unsorted", items: [one] });
      }
    }
  }
  return {
    title: clean(txt(m.metadata?.lom?.general?.title)) || "Cartridge",
    modules: modules.filter((x) => x.items.length),
    skipped,
    problems: modules.length ? [] : ["No importable content was found."],
  };
}

/* ---------- INTG028 tool registry ---------- */
export const STANDARDS = ["lti", "xapi", "cmi5"] as const;
export function toolRegistryProblem(t: {
  name?: string;
  standard?: string;
  version?: string | null;
  launchUrl?: string;
  endpointUrl?: string | null;
  authMode?: string;
}): string | null {
  if (!t.name || t.name.trim().length < 2) return "Name the tool.";
  if (!(STANDARDS as readonly string[]).includes(t.standard ?? ""))
    return `Standard must be one of ${STANDARDS.join(", ")}.`;
  if (!t.launchUrl || !httpsUrl(t.launchUrl))
    return "The launch address must be a public https address.";
  if (t.standard === "lti" && t.version && t.version !== "1.3")
    return "Only LTI 1.3 is supported; LTI 1.1 signs with a shared secret that cannot be kept safe.";
  if (
    (t.standard === "xapi" || t.standard === "cmi5") &&
    (!t.endpointUrl || !httpsUrl(t.endpointUrl))
  )
    return "xAPI and cmi5 tools need an https learning-record-store address.";
  if (t.standard === "xapi" && t.version && !["1.0.3", "2.0"].includes(t.version))
    return "xAPI version must be 1.0.3 or 2.0.";
  if (!["none", "basic", "token", "lti"].includes(t.authMode ?? "none"))
    return "Unknown sign-in mode.";
  return null;
}
export function cmi5LaunchUrl(i: {
  launchUrl: string;
  endpoint: string;
  fetchUrl: string;
  actorName: string;
  actorAccount: string;
  registration: string;
  activityId: string;
}): string {
  const u = new URL(i.launchUrl);
  u.searchParams.set("endpoint", i.endpoint);
  u.searchParams.set("fetch", i.fetchUrl);
  u.searchParams.set(
    "actor",
    JSON.stringify({
      objectType: "Agent",
      name: i.actorName,
      account: { homePage: new URL(i.endpoint).origin, name: i.actorAccount },
    }),
  );
  u.searchParams.set("registration", i.registration);
  u.searchParams.set("activityId", i.activityId);
  return u.toString();
}
export function xapiStatementProblem(s: any): string | null {
  if (!s || typeof s !== "object") return "Statement must be an object.";
  if (!s.actor || !(s.actor.mbox || s.actor.account || s.actor.openid || s.actor.mbox_sha1sum))
    return "The actor needs an identifier.";
  if (!s.verb?.id || !/^[a-z][a-z0-9+.-]*:/i.test(s.verb.id)) return "The verb needs an IRI id.";
  if (!s.object?.id && !s.object?.objectType) return "The object needs an id.";
  return null;
}
export const standardsReport = (t: {
  standard: string;
  version?: string | null;
  launchUrl: string;
  endpointUrl?: string | null;
}) => ({
  standard: t.standard,
  version: t.version ?? (t.standard === "lti" ? "1.3" : t.standard === "xapi" ? "1.0.3" : "1.0"),
  https: httpsUrl(t.launchUrl) && (!t.endpointUrl || httpsUrl(t.endpointUrl)),
  problem: toolRegistryProblem({
    name: "x",
    standard: t.standard,
    version: t.version,
    launchUrl: t.launchUrl,
    endpointUrl: t.endpointUrl,
  }),
});

/* ---------- INTG027 external assessment results ---------- */
export type ExtResult = {
  externalId: string;
  studentRef: string;
  unitCode?: string;
  score: number;
  maxScore: number;
  takenAt?: string;
};
export function extResultProblem(r: Partial<ExtResult>): string | null {
  if (!r.externalId || !/^[\w.:-]{1,100}$/.test(r.externalId))
    return "externalId must be 1 to 100 letters, digits or . : _ -";
  if (!r.studentRef || r.studentRef.length > 60) return "studentRef is missing.";
  if (typeof r.score !== "number" || !Number.isFinite(r.score) || r.score < 0)
    return "score must be a number, zero or more.";
  if (typeof r.maxScore !== "number" || !(r.maxScore > 0)) return "maxScore must be above zero.";
  if (r.score > r.maxScore) return "score is above maxScore.";
  if (r.takenAt && Number.isNaN(Date.parse(r.takenAt))) return "takenAt is not a date.";
  return null;
}
export const sourceKey = (master: string, name: string) =>
  createHmac("sha256", master).update(`ext-assess:${name}`).digest("hex");
export const signExt = (key: string, body: string, ts: number) =>
  `sha256=${createHmac("sha256", key).update(`${ts}.${body}`).digest("hex")}`;
export const verifyExt = (
  key: string,
  body: string,
  ts: string,
  sig: string,
  nowSec: number,
  skew = 300,
) => {
  const t = Number(ts);
  return Number.isFinite(t) && Math.abs(nowSec - t) <= skew && safeEq(sig, signExt(key, body, t));
};
export const percent = (r: { score: number; maxScore: number }) =>
  Math.round((r.score / r.maxScore) * 1000) / 10;

/* ---------- INTG012 lab launch ---------- */
export type LabClaims = { jti: string; uid: string; lab: string; cid: string | null; exp: number };
export const signLab = (secret: string, c: LabClaims) => {
  const b = Buffer.from(JSON.stringify(c)).toString("base64url");
  return `${b}.${createHmac("sha256", secret).update(b).digest("base64url")}`;
};
export const verifyLab = (secret: string, token: string, nowSec: number): LabClaims | null => {
  const [b, s] = token.split(".");
  if (!b || !s || !safeEq(s, createHmac("sha256", secret).update(b).digest("base64url")))
    return null;
  try {
    const c = JSON.parse(Buffer.from(b, "base64url").toString()) as LabClaims;
    return c.exp >= nowSec ? c : null;
  } catch {
    return null;
  }
};
export function labResultProblem(r: any): string | null {
  if (!r || typeof r.jti !== "string") return "Result needs the session id (jti).";
  if (!["completed", "failed", "abandoned"].includes(r.status))
    return "status must be completed, failed or abandoned.";
  if (r.score != null && !(typeof r.score === "number" && r.score >= 0 && r.score <= 100))
    return "score must be 0 to 100.";
  return null;
}
