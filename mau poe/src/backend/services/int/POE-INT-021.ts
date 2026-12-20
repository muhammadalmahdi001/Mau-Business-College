import { defineService, ensure } from "../../core/service";
/**
 * Guard against invented regulatory endpoints. An integration target may be registered only with documentation evidence: a document title and reference, the issuing organisation, a date, and an https URL on a host
 * that appears in `documentedHosts`. Placeholders (example.com, localhost, "TBD", "api.regulator.gov") are refused; so are targets without evidence. The result says exactly what is missing.
 */
const PLACEHOLDER =
  /(^|\.)(example\.(com|org|net)|test|invalid|localhost|local)$|\b(tbd|todo|xxx+|placeholder|changeme|your[-_]?domain)\b/i;
export default defineService<
  {
    name: string;
    url: string;
    documentedBy?: {
      title: string;
      reference: string;
      issuer: string;
      date: string;
      sourceUrl?: string;
    };
    documentedHosts?: string[];
  },
  { accepted: boolean; problems: string[] }
>(
  {
    code: "POE-INT-021",
    name: "Avoid invented regulatory endpoints",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  ({ name, url, documentedBy, documentedHosts = [] }) => {
    const p: string[] = [];
    let u: URL | null = null;
    try {
      u = new URL(url);
    } catch {
      p.push("url is not a valid URL");
    }
    if (u) {
      if (u.protocol !== "https:") p.push("only https endpoints are accepted");
      if (PLACEHOLDER.test(u.hostname) || PLACEHOLDER.test(url))
        p.push("url looks like a placeholder");
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname))
        p.push("raw IP addresses are not accepted for regulator endpoints");
      if (u.username || u.password) p.push("credentials must not be embedded in the url");
    }
    if (!documentedBy)
      p.push("documentedBy is required: cite the document that publishes this endpoint");
    else {
      for (const k of ["title", "reference", "issuer", "date"] as const)
        if (!documentedBy[k]?.trim()) p.push(`documentedBy.${k} is required`);
      if (documentedBy.date && Number.isNaN(Date.parse(documentedBy.date)))
        p.push("documentedBy.date is not a date");
      if ([documentedBy.title, documentedBy.reference].some((x) => x && PLACEHOLDER.test(x)))
        p.push("documentedBy looks like a placeholder");
    }
    if (u && !documentedHosts.map((h) => h.toLowerCase()).includes(u.hostname.toLowerCase()))
      p.push(`host ${u.hostname} is not among the hosts named in the documentation`);
    ensure(name.trim().length >= 3, "name is required");
    return { accepted: !p.length, problems: p };
  },
);
