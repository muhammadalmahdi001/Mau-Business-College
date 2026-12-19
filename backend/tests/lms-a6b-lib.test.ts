import test from "node:test";
import assert from "node:assert/strict";
import { accessFor, canOpen, isLibraryStaff, redactResource } from "../src/lib/library-access.ts";
import {
  cleanMetadata,
  isValidDoi,
  isValidIsbn,
  isValidYear,
  normaliseDoi,
  normaliseEdit,
  normaliseIsbn,
} from "../src/lib/library-metadata.ts";
import { cite, parseAuthors, plain, publicationYear } from "../src/lib/library-citation.ts";
import {
  applyFilter,
  buildFacets,
  escapeLike,
  parseCatalogueFilter,
} from "../src/lib/library-catalogue.ts";
import {
  aggregateUsage,
  parseWindowDays,
  usageTotals,
  windowStart,
} from "../src/lib/library-analytics.ts";
import {
  ConnectorTimeout,
  dedupeResults,
  runConnectors,
  withTimeout,
} from "../src/lib/repositories/run-connectors.ts";

// ---- access (LIB025)
const res = {
  id: "r1",
  licence: "restricted",
  fileUrl: "https://f",
  externalUrl: "https://e",
  content: "secret",
  title: "T",
};
test("restricted resources are redacted unless staff or granted; others untouched", () => {
  assert.equal(isLibraryStaff("LIBRARIAN"), true);
  assert.equal(isLibraryStaff("STUDENT"), false);
  const none = redactResource(res, accessFor("STUDENT", []));
  assert.deepEqual(
    [none.fileUrl, none.externalUrl, none.content, none.accessRestricted, none.title],
    [null, null, null, true, "T"],
  );
  assert.equal(redactResource(res, accessFor("STUDENT", ["r1"])).fileUrl, "https://f");
  assert.equal(redactResource(res, accessFor("LIBRARIAN", [])).content, "secret");
  assert.equal(redactResource(res, accessFor("STUDENT", ["other"])).accessRestricted, true);
  const open = { ...res, licence: "licensed" };
  assert.equal(canOpen(open, accessFor("STUDENT", [])), true);
  assert.equal(redactResource(open, new Set()).accessRestricted, false);
});

// ---- metadata (LIB010/011)
test("ISBN-10/13 checksums, hyphens and X", () => {
  assert.equal(isValidIsbn("978-0-306-40615-7"), true);
  assert.equal(isValidIsbn("0-306-40615-2"), true);
  assert.equal(isValidIsbn("0-8044-2957-X"), true);
  assert.equal(isValidIsbn("978-0-306-40615-8"), false);
  assert.equal(isValidIsbn("12345"), false);
  assert.equal(normaliseIsbn("0-8044-2957-x"), "080442957X");
});
test("DOI and year validation", () => {
  assert.equal(normaliseDoi("https://doi.org/10.1000/xyz123"), "10.1000/xyz123");
  assert.equal(isValidDoi("doi: 10.1000/xyz123"), true);
  assert.equal(isValidDoi("not a doi"), false);
  const now = new Date("2026-10-17");
  assert.equal(isValidYear("2027", now), true);
  assert.equal(isValidYear("2028", now), false);
  assert.equal(isValidYear("999", now), false);
});
test("cleanMetadata keeps allowed keys, normalises, reports every error, returns null when empty", () => {
  const ok = cleanMetadata("ebook", {
    isbn: "978-0-306-40615-7",
    edition: " 2nd ",
    junk: "x",
    year: "2020",
  });
  assert.deepEqual(ok, {
    metadata: { isbn: "9780306406157", edition: "2nd", year: "2020" },
    errors: [],
  });
  const bad = cleanMetadata("journal", { doi: "nope", year: "20x", volume: "3" });
  assert.equal(bad.errors.length, 2);
  assert.deepEqual(bad.metadata, { volume: "3" });
  assert.equal(cleanMetadata("video", { durationMinutes: "0" }).errors.length, 1);
  assert.equal(cleanMetadata("video", { transcriptUrl: "javascript:alert(1)" }).errors.length, 1);
  assert.deepEqual(cleanMetadata("ebook", {}), { metadata: null, errors: [] });
  assert.deepEqual(cleanMetadata("ebook", null), { metadata: null, errors: [] });
});
test("normaliseEdit turns blank strings into null so a field can be cleared", () => {
  assert.deepEqual(normaliseEdit({ author: "  ", subject: " IT ", title: " X " }), {
    author: null,
    subject: "IT",
    title: "X",
  });
});

// ---- citation (LIB014)
const book = {
  title: "Operations Management",
  author: "Jane A. Doe; John Smith",
  type: "ebook",
  externalUrl: "https://pub.example/om",
  metadata: { edition: "3rd", publisher: "Pearson", year: "2021" },
};
test("parseAuthors handles both name orders, several authors and organisations", () => {
  assert.deepEqual(
    parseAuthors("Jane A. Doe").map((p) => [p.family, p.initials]),
    [["Doe", "J. A."]],
  );
  assert.deepEqual(
    parseAuthors("Doe, Jane A. and Smith, John").map((p) => p.family),
    ["Doe", "Smith"],
  );
  assert.deepEqual(
    parseAuthors("World Bank").map((p) => p.family),
    ["Bank"],
  ); // a two-word organisation reads as a person; single-token orgs (UNESCO) stay whole
  assert.deepEqual(
    parseAuthors("UNESCO").map((p) => [p.family, p.initials]),
    [["UNESCO", ""]],
  );
  assert.deepEqual(parseAuthors("  "), []);
});
test("APA, MLA and Harvard citations are built from real fields only", () => {
  assert.equal(
    cite(book, "apa"),
    "Doe, J. A., & Smith, J. (2021). *Operations Management* (3rd ed.). Pearson. https://pub.example/om",
  );
  assert.equal(
    cite(book, "mla"),
    "Doe, Jane A., and John Smith. *Operations Management*. 3rd ed., Pearson, 2021. https://pub.example/om",
  );
  assert.equal(
    cite(book, "harvard"),
    "Doe, J. A. and Smith, J. (2021) *Operations Management*. 3rd edn. Pearson. Available at: https://pub.example/om.",
  );
  assert.equal(plain(cite(book, "apa")).includes("*"), false);
});
test("citations use n.d., omit missing parts, prefer the DOI, and never use the restricted file link", () => {
  const bare = { title: "Field Notes", type: "case_study", fileUrl: "https://secret/file.pdf" };
  assert.equal(cite(bare, "apa"), "(n.d.). *Field Notes*.");
  assert.equal(cite(bare, "apa").includes("secret"), false);
  const j = {
    title: "Lean study",
    author: "Ann Lee",
    type: "journal",
    metadata: { doi: "10.1000/abc", volume: "12", issue: "3", year: "2019" },
  };
  assert.equal(cite(j, "apa"), "Lee, A. (2019). Lean study. *12*(3). https://doi.org/10.1000/abc");
  assert.equal(
    publicationYear({
      title: "x",
      type: "government_doc",
      metadata: { publicationDate: "12 March 2018" },
    }),
    "2018",
  );
});

// ---- catalogue (LIB001/016/017/018)
const rows = [
  {
    id: "1",
    title: "A",
    author: "Jane Doe",
    type: "ebook",
    subject: "Operations Management",
    licence: "open",
    addedAt: "2026-01-01",
    metadata: { isbn: "9780306406157", year: "2020" },
  },
  {
    id: "2",
    title: "B",
    author: "Ann Lee",
    type: "journal",
    subject: "operations research",
    licence: "licensed",
    addedAt: "2026-01-02",
    metadata: { publicationDate: "2015-05-01" },
  },
  {
    id: "3",
    title: "C",
    author: null,
    type: "ebook",
    subject: null,
    licence: "restricted",
    addedAt: "2026-01-03",
    metadata: null,
  },
];
test("filters: type, licence, subject, author, isbn (hyphen-insensitive), year range with swapped bounds", () => {
  const ids = (q: Record<string, unknown>) =>
    applyFilter(rows, parseCatalogueFilter(q)).map((r) => r.id);
  assert.deepEqual(ids({ type: "EBOOK" }), ["1", "3"]);
  assert.deepEqual(ids({ licence: "licensed" }), ["2"]);
  assert.deepEqual(ids({ subject: "operations" }), ["1", "2"]);
  assert.deepEqual(ids({ author: "lee" }), ["2"]);
  assert.deepEqual(ids({ isbn: "978-0-306-40615-7" }), ["1"]);
  assert.deepEqual(ids({ yearFrom: "2010", yearTo: "2016" }), ["2"]);
  assert.deepEqual(ids({ yearFrom: "2021", yearTo: "2010" }), ["1", "2"]); // swapped bounds are corrected
  assert.deepEqual(ids({ year: "2020" }), ["1"]);
  assert.deepEqual(ids({ year: "abc", type: "journal" }), ["2"]); // junk year ignored
  assert.deepEqual(ids({}), ["1", "2", "3"]);
  assert.equal(applyFilter(rows, {}, 2).length, 2);
});
test("facets list real categories, subjects with counts (case-folded) and the year span", () => {
  const f = buildFacets(rows);
  assert.deepEqual(f.types, [
    { value: "ebook", count: 2 },
    { value: "journal", count: 1 },
  ]);
  assert.equal(f.subjects.length, 2);
  assert.deepEqual(f.years, { min: 2015, max: 2020 });
  assert.equal(buildFacets([]).years, null);
});
test("escapeLike makes wildcards literal", () => {
  assert.equal(escapeLike("100%_a\\b"), "100\\%\\_a\\\\b");
});

// ---- analytics (LIB036)
test("usage aggregation counts each action once per resource, ranks by total, and totals reconcile", () => {
  const titles = new Map([
    ["a", "Alpha"],
    ["b", "Beta"],
  ]);
  const rows = aggregateUsage(
    [
      { resourceId: "a", action: "view", _count: { _all: 3 } },
      { resourceId: "a", action: "bookmark", _count: { _all: 1 } },
      { resourceId: "b", action: "view", _count: { _all: 5 } },
      { resourceId: "c", action: "view", _count: { _all: 1 } },
      { resourceId: "b", action: "weird", _count: { _all: 9 } },
    ],
    titles,
  );
  assert.deepEqual(
    rows.map((r) => [r.resourceId, r.total]),
    [
      ["b", 5],
      ["a", 4],
      ["c", 1],
    ],
  );
  assert.equal(rows[2].title, "Deleted resource");
  assert.deepEqual(usageTotals(rows, 10, 4), {
    views: 9,
    bookmarks: 1,
    checkouts: 0,
    uniqueReaders: 4,
    resourcesUsed: 3,
    resourcesUnused: 7,
  });
  assert.equal(parseWindowDays("30"), 30);
  assert.equal(parseWindowDays("0"), null);
  assert.equal(parseWindowDays("abc"), null);
  assert.equal(parseWindowDays(undefined), null);
  assert.equal(
    windowStart(7, new Date("2026-10-17T00:00:00Z"))!.toISOString(),
    "2026-10-10T00:00:00.000Z",
  );
  assert.equal(windowStart(null), null);
});

// ---- connectors (LIB004/006/007/009/041/043)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("connectors run in parallel, a slow one times out, a failing one is isolated, unconfigured ones are never called", async () => {
  let offCalled = false;
  const t0 = Date.now();
  const out = await runConnectors(
    [
      {
        source: "doaj" as const,
        configured: true,
        needsQuery: true,
        run: async () => {
          await sleep(60);
          return [{ title: "A" }];
        },
      },
      {
        source: "crossref" as const,
        configured: true,
        needsQuery: true,
        run: async () => {
          await sleep(60);
          return [{ title: "B" }];
        },
      },
      {
        source: "arxiv" as const,
        configured: true,
        needsQuery: true,
        run: async () => {
          await sleep(5000);
          return [{ title: "slow" }];
        },
      },
      {
        source: "core" as const,
        configured: true,
        needsQuery: true,
        run: async () => {
          throw new Error("429 Too Many Requests");
        },
      },
      {
        source: "dspace" as const,
        configured: false,
        run: async () => {
          offCalled = true;
          return [];
        },
      },
    ],
    "lean",
    300,
  );
  assert.ok(Date.now() - t0 < 1500, "must not run serially or wait for the slow connector");
  assert.deepEqual(
    out.results.map((r) => [r.source, r.title]),
    [
      ["doaj", "A"],
      ["crossref", "B"],
    ],
  );
  const by = Object.fromEntries(out.statuses.map((s) => [s.source, s]));
  assert.equal(by.doaj.ok, true);
  assert.equal(by.doaj.count, 1);
  assert.equal(by.arxiv.ok, false);
  assert.match(by.arxiv.error!, /did not answer/);
  assert.equal(by.core.ok, false);
  assert.match(by.core.error!, /429/);
  assert.deepEqual([by.dspace.configured, by.dspace.ok], [false, null]);
  assert.equal(offCalled, false);
});
test("public connectors are not called on an empty (status) query but institutional ones are", async () => {
  const called: string[] = [];
  const out = await runConnectors(
    [
      {
        source: "doaj" as const,
        configured: true,
        needsQuery: true,
        run: async () => {
          called.push("doaj");
          return [];
        },
      },
      {
        source: "dspace" as const,
        configured: true,
        run: async () => {
          called.push("dspace");
          return [];
        },
      },
    ],
    "",
  );
  assert.deepEqual(called, ["dspace"]);
  assert.deepEqual(
    out.statuses.map((s) => s.ok),
    [null, true],
  );
});
test("withTimeout rejects with ConnectorTimeout and clears its timer on success", async () => {
  await assert.rejects(withTimeout(sleep(500), 20, "x"), ConnectorTimeout);
  assert.equal(await withTimeout(Promise.resolve(7), 1000, "x"), 7);
});
test("dedupeResults drops the same DOI or same title+first author across sources, keeps internal rows", () => {
  const out = dedupeResults([
    { id: "i1", title: "Lean Operations", author: "Ann Lee" },
    { title: "Lean operations!", author: "Lee, Ann", url: "https://doi.org/10.1/abc" },
    { title: "Different title", author: "Z", url: "https://doi.org/10.1/ABC" },
    { title: "Other", author: "Q", url: "https://x/y" },
    { title: "Other", author: "Q" },
  ]);
  assert.deepEqual(
    out.map((r) => r.title),
    ["Lean Operations", "Lean operations!", "Other"],
  );
});
