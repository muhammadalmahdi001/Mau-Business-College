import { defineService, ensure } from "../../core/service";
import { fold, properCase, squash, stripDiacritics } from "../../core/text";

export interface PersonName {
  surname: string;
  given: string[];
}
export interface CaptureNamesInput {
  names: PersonName;
  document?: PersonName;
}
export interface CaptureNamesOutput {
  official: { surname: string; given: string[]; display: string; sortKey: string };
  documentMatch: "exact" | "equivalent" | "mismatch" | "no_document";
  differences: string[];
  warnings: string[];
}

const canon = (n: PersonName) => ({ s: fold(n.surname), g: n.given.map(fold).filter(Boolean) });

/** Normalises a learner's official names and compares them with the identity document without altering either. */
export default defineService<CaptureNamesInput, CaptureNamesOutput>(
  {
    code: "POE-ID-001",
    name: "Capture the learner's official names",
    roles: ["registrar", "programme_coordinator", "student", "institution_admin"],
  },
  ({ names, document }) => {
    ensure(squash(names.surname).length > 0, "surname is required");
    ensure(
      names.given.some((g) => squash(g).length > 0),
      "at least one given name is required",
    );
    const bad = [names.surname, ...names.given].find((n) =>
      /[0-9@#$%^&*()_+=<>{}\[\]|\\/~`!?;:"]/.test(n),
    );
    ensure(!bad, `name contains characters not valid in an official name: '${bad}'`);

    const given = names.given.map(properCase).filter(Boolean);
    const surname = properCase(names.surname);
    const official = {
      surname,
      given,
      display: `${given.join(" ")} ${surname}`,
      sortKey: `${fold(surname)}, ${given.map(fold).join(" ")}`,
    };
    const warnings: string[] = [];
    if (given.length > 4)
      warnings.push("more than four given names; confirm against the certificate of record");
    if (stripDiacritics(names.surname) !== names.surname)
      warnings.push("surname contains diacritics; keep them on certificates");

    if (!document)
      return {
        official,
        documentMatch: "no_document",
        differences: [],
        warnings: [...warnings, "no identity document supplied; names are unverified"],
      };
    const a = canon(names),
      b = canon(document);
    const differences: string[] = [];
    if (a.s !== b.s)
      differences.push(`surname differs: '${names.surname}' vs '${document.surname}'`);
    const sameSet =
      a.g.length === b.g.length && [...a.g].sort().join("|") === [...b.g].sort().join("|");
    if (a.g.join("|") !== b.g.join("|")) {
      if (sameSet) differences.push("given names are in a different order");
      else
        differences.push(
          `given names differ: '${names.given.join(" ")}' vs '${document.given.join(" ")}'`,
        );
    }
    let documentMatch: CaptureNamesOutput["documentMatch"] = "exact";
    if (a.s !== b.s || !sameSet) documentMatch = "mismatch";
    else if (
      differences.length > 0 ||
      names.surname !== document.surname ||
      names.given.join(" ") !== document.given.join(" ")
    )
      documentMatch = "equivalent";
    return { official, documentMatch, differences, warnings };
  },
);
