// A6b (LIB014) — citation generation for catalogue resources: APA 7, MLA 9 and Harvard. Pure (no database imports).
//
// There was no citation code behind this feature at all. Citations are built only from fields the catalogue holds;
// missing parts are left out (never invented), and "n.d." / "Untitled" are used exactly as the styles prescribe.

export type CitableResource = {
  title: string;
  author?: string | null;
  type: string;
  externalUrl?: string | null;
  fileUrl?: string | null;
  addedAt?: Date | string;
  metadata?: Record<string, unknown> | null;
};
export type CitationStyle = "apa" | "mla" | "harvard";
export const CITATION_STYLES: CitationStyle[] = ["apa", "mla", "harvard"];

const meta = (r: CitableResource, k: string): string | undefined => {
  const v = r.metadata?.[k];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/** Publication year: explicit metadata year, else the year in publicationDate, else undefined (→ n.d.). */
export function publicationYear(r: CitableResource): string | undefined {
  const y = meta(r, "year");
  if (y && /^\d{4}$/.test(y)) return y;
  const d = meta(r, "publicationDate")?.match(/\b(\d{4})\b/);
  return d?.[1];
}

type Person = { family: string; initials: string; given: string };

/** "Jane A. Doe", "Doe, Jane A." or "Doe, J. A."; several authors split on ";" or " and " or "&". Single-token names are treated as organisations. */
export function parseAuthors(raw: string | null | undefined): Person[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/\s*(?:;|&|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => {
      let family: string;
      let given: string;
      if (name.includes(",")) {
        const [f, ...g] = name.split(",");
        family = f.trim();
        given = g.join(" ").trim();
      } else {
        const parts = name.split(/\s+/);
        if (parts.length === 1) return { family: parts[0], initials: "", given: "" };
        family = parts[parts.length - 1];
        given = parts.slice(0, -1).join(" ");
      }
      const initials = given
        .split(/[\s-]+/)
        .filter(Boolean)
        .map((g) => `${g[0].toUpperCase()}.`)
        .join(" ");
      return { family, initials, given };
    });
}

function orgOrPeople(
  people: Person[],
  fmt: (p: Person) => string,
  join: (xs: string[]) => string,
): string {
  return join(people.map((p) => (p.initials || p.given ? fmt(p) : p.family)));
}

const apaJoin = (xs: string[]) =>
  xs.length <= 1
    ? (xs[0] ?? "")
    : xs.length === 2
      ? `${xs[0]}, & ${xs[1]}`
      : `${xs.slice(0, -1).join(", ")}, & ${xs[xs.length - 1]}`;
const harvardJoin = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

const sentence = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`);

function link(r: CitableResource): string | undefined {
  const doi = meta(r, "doi");
  if (doi) return `https://doi.org/${doi}`;
  return r.externalUrl ?? undefined; // never cite the restricted fileUrl
}

export function cite(r: CitableResource, style: CitationStyle): string {
  const people = parseAuthors(r.author);
  const year = publicationYear(r);
  const title = r.title.trim() || "Untitled";
  const publisher = meta(r, "publisher") ?? meta(r, "agency") ?? meta(r, "organisation");
  const url = link(r);
  const edition = meta(r, "edition");
  const volume = meta(r, "volume");
  const issue = meta(r, "issue");

  if (style === "apa") {
    const who = people.length
      ? sentence(orgOrPeople(people, (p) => `${p.family}, ${p.initials}`.trim(), apaJoin))
      : "";
    const date = `(${year ?? "n.d."}).`;
    const isJournal = r.type === "journal";
    const t = isJournal ? sentence(title) : `*${title}*${edition ? ` (${edition} ed.)` : ""}.`;
    const vol = isJournal && volume ? ` *${volume}*${issue ? `(${issue})` : ""}.` : "";
    const parts = [
      who,
      date,
      t + vol,
      !isJournal && publisher ? sentence(publisher) : "",
      url ?? "",
    ].filter(Boolean);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }
  if (style === "mla") {
    let who = "";
    if (people.length) {
      const first = people[0];
      const firstTxt = first.given ? `${first.family}, ${first.given}` : first.family;
      who =
        people.length === 1
          ? sentence(firstTxt)
          : people.length === 2
            ? sentence(
                `${firstTxt}, and ${people[1].given ? `${people[1].given} ${people[1].family}` : people[1].family}`,
              )
            : sentence(`${firstTxt}, et al`);
    }
    const t = r.type === "journal" ? `"${sentence(title)}"` : `*${title}*.`;
    const bits = [edition ? `${edition} ed.` : "", publisher ?? "", year ?? ""]
      .filter(Boolean)
      .join(", ");
    const parts = [who, t, bits ? sentence(bits) : "", url ?? ""].filter(Boolean);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }
  // harvard
  const who = people.length
    ? orgOrPeople(people, (p) => `${p.family}, ${p.initials}`.trim(), harvardJoin)
    : "";
  const lead = `${who ? `${who} ` : ""}(${year ?? "n.d."})`;
  const t = r.type === "journal" ? `'${title}'` : `*${title}*`;
  const tail = [edition ? `${edition} edn` : "", publisher ?? ""].filter(Boolean).join(". ");
  const urlTxt = url ? `Available at: ${url}` : "";
  return [`${lead} ${t}.`, tail ? sentence(tail) : "", urlTxt ? `${urlTxt}.` : ""]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Plain-text variant (no *italic* markers) for copy/paste. */
export const plain = (c: string) => c.replace(/\*/g, "");

// A28 (INT009) — referencing support beyond one citation: in-text citations and a sorted reference list.
/** In-text citation: APA/Harvard "(Doe, 2021)" / "(Doe and Lee, 2021)" / "(Doe et al., 2021)"; MLA "(Doe)" / "(Doe and Lee)" / "(Doe et al.)". */
export function inTextCitation(r: CitableResource, style: CitationStyle): string {
  const people = parseAuthors(r.author);
  const names = people.length === 0 ? [r.title] : people.map((p) => p.family);
  const who =
    names.length === 1
      ? names[0]
      : names.length === 2
        ? `${names[0]} ${style === "apa" ? "&" : "and"} ${names[1]}`
        : `${names[0]} et al.`;
  const year = publicationYear(r) ?? "n.d.";
  return style === "mla" ? `(${who})` : `(${who}${style === "apa" ? ", " : ", "}${year})`;
}

/** Reference list: plain citations, alphabetical, duplicates removed. Returns the entries with their in-text form. */
export function bibliography(
  resources: CitableResource[],
  style: CitationStyle,
): { entries: { citation: string; inText: string }[]; text: string } {
  const seen = new Set<string>();
  const entries = resources
    .map((r) => ({ citation: plain(cite(r, style)), inText: inTextCitation(r, style) }))
    .filter((e) => (seen.has(e.citation) ? false : (seen.add(e.citation), true)))
    .sort((a, b) => a.citation.localeCompare(b.citation, "en", { sensitivity: "base" }));
  return { entries, text: entries.map((e) => e.citation).join("\n\n") };
}
