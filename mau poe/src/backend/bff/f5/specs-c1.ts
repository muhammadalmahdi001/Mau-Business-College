import { invalid } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import { visiblePortfolios } from "./lookups";
import * as F from "./fields";
import { at } from "./helpers";
import { sum, yesNo, type Feature, type X } from "./kit";

/* Programme, curriculum and mapping registries; portfolio administration; learner identity. */

const CO = ["coordinator", "admin"] as const;
const CO_T = ["coordinator", "admin", "trainer"] as const;
const ALL = ["learner", "trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const STAFF = ["trainer", "assessor", "verifier", "coordinator", "admin"] as const;
const COMPETENT = ["competent", "c"];

export const SPECS_C1: Feature[] = [
  /* ---------------------------------------------------------------- registries */
  {
    code: "POE-MAP-001",
    screen: "curriculum",
    group: "registry",
    title: "Qualification registry",
    personas: [...CO],
    purpose:
      "Qualifications with level, credits, awarding body and status. A valid list is saved and offered where you pick a qualification.",
    fields: [
      F.rows("entries", "Qualifications", [
        F.text("id", "Code"),
        F.text("title", "Title"),
        F.num("level", "Level", { min: 1, max: 10 }),
        F.num("credits", "Credits", { required: false, min: 0, max: 1000 }),
        F.text("bodyId", "Awarding body", { initial: "TVETA" }),
        F.pick("status", "Status", ["draft", "approved", "retired"]),
      ]),
      F.num("minLevel", "Lowest level", { min: 1, max: 10, initial: 1 }),
      F.num("maxLevel", "Highest level", { min: 1, max: 10, initial: 8 }),
    ],
    build: (v) => ({ entries: v.entries, levelRange: [v.minLevel, v.maxLevel] }),
    save: (o, v, x) => {
      if (o.valid)
        for (const e of v.entries)
          x.putRec("reg.qualification", e.id, {
            code: e.id,
            title: e.title,
            level: e.level,
            status: e.status,
          });
    },
    sample: () => ({
      entries: [
        {
          id: "Q1",
          title: "Carpentry and Joinery",
          level: 4,
          credits: 120,
          bodyId: "TVETA",
          status: "approved",
        },
      ],
      minLevel: 1,
      maxLevel: 8,
    }),
  },
  {
    code: "POE-MAP-002",
    screen: "curriculum",
    group: "registry",
    title: "Programme and curriculum versions",
    personas: [...CO],
    purpose: "Versions of a curriculum must not overlap, leave gaps or repeat a version number.",
    fields: [
      F.rows("versions", "Versions", [
        F.text("qualificationId", "Qualification", { initial: "Q1" }),
        F.text("version", "Version"),
        F.date("effectiveFrom", "From"),
        F.date("effectiveTo", "To", { required: false }),
        F.pick("status", "Status", ["draft", "approved", "retired"]),
      ]),
    ],
    build: (v) => ({ versions: v.versions }),
    save: (o, v, x) => {
      if (o.valid)
        for (const e of v.versions)
          x.putRec("reg.programme", `${e.qualificationId}:${e.version}`, {
            code: `${e.qualificationId} v${e.version}`,
            title: e.status,
          });
    },
    sample: (s) => ({
      versions: [
        {
          qualificationId: "Q1",
          version: "1",
          effectiveFrom: s.inDays(-400),
          effectiveTo: s.inDays(-1),
          status: "retired",
        },
        { qualificationId: "Q1", version: "2", effectiveFrom: s.today, status: "approved" },
      ],
    }),
  },
  {
    code: "POE-MAP-003",
    screen: "curriculum",
    group: "registry",
    title: "Units and modules of competency",
    personas: [...CO],
    purpose: "Codes follow the pattern, hours are given and prerequisites contain no loop.",
    fields: [
      F.text("codePattern", "Code pattern (regular expression)", {
        required: false,
        initial: "^[A-Z]+-\\d+$",
      }),
      F.rows("units", "Units", [
        F.text("id", "Id"),
        F.text("code", "Code"),
        F.text("title", "Title"),
        F.num("nominalHours", "Hours", { min: 1, max: 1000 }),
        F.lines("prerequisites", "Needs these units first", { required: false }),
      ]),
    ],
    build: (v) => ({
      units: v.units.map((u: any) => ({ ...u, prerequisites: u.prerequisites ?? [] })),
      codePattern: v.codePattern,
    }),
    sample: () => ({
      codePattern: "^[A-Z]+-\\d+$",
      units: [
        { id: "U1", code: "U-101", title: "Measure and mark out", nominalHours: 40 },
        {
          id: "U2",
          code: "U-102",
          title: "Cut and join timber",
          nominalHours: 60,
          prerequisites: ["U1"],
        },
      ],
    }),
  },
  {
    code: "POE-MAP-004",
    screen: "curriculum",
    group: "registry",
    title: "Learning outcomes",
    personas: [...CO],
    purpose: "Outcomes should begin with an action word and every unit should have some.",
    fields: [F.rows("outcomes", "Outcomes", [F.unit(), F.text("text", "Outcome")])],
    build: (v, x) => ({
      outcomes: v.outcomes.map((o: any, i: number) => ({
        id: `LO${i + 1}`,
        unitId: o.unitId,
        text: o.text,
      })),
      unitIds: x.units().map((u) => u.id),
    }),
    sample: (s) => ({
      outcomes: [
        { unitId: s.unit, text: "Measure and mark out timber accurately" },
        { unitId: s.unit2, text: "Cut and join frames to the drawing" },
      ],
    }),
  },
  {
    code: "POE-MAP-005",
    screen: "curriculum",
    group: "registry",
    title: "Occupational standards and versions",
    personas: [...CO],
    purpose:
      "Each standard has a code, a version, an effective date and where it came from. Shows which version is current.",
    fields: [
      F.date("asOf", "As at"),
      F.rows("standards", "Standards", [
        F.text("id", "Id"),
        F.text("standardCode", "Standard code"),
        F.text("version", "Version"),
        F.date("effectiveFrom", "Effective from"),
        F.text("supersedes", "Replaces", { required: false }),
        F.text("sourceReference", "Source"),
      ]),
    ],
    build: (v) => ({ standards: v.standards, asOf: v.asOf }),
    sample: (s) => ({
      asOf: s.today,
      standards: [
        {
          id: "S1",
          standardCode: "CJ-4",
          version: "1",
          effectiveFrom: s.inDays(-300),
          sourceReference: "CDACC 2024",
        },
      ],
    }),
  },
  {
    code: "POE-MAP-006",
    screen: "curriculum",
    group: "standards",
    title: "Elements of competency",
    personas: [...CO],
    purpose: "Elements belong to units, are ordered and each has criteria.",
    fields: [
      F.rows("elements", "Elements", [
        F.text("code", "Code"),
        F.unit(),
        F.text("title", "Title"),
        F.num("order", "Order", { min: 1, max: 50 }),
        F.num("criteria", "Criteria under it", { min: 0, max: 50 }),
      ]),
    ],
    build: (v, x) => ({
      elements: v.elements.map((e: any) => ({
        code: e.code,
        unitId: e.unitId,
        title: e.title,
        order: e.order,
      })),
      unitIds: x.units().map((u) => u.id),
      criteriaCountByElement: Object.fromEntries(v.elements.map((e: any) => [e.code, e.criteria])),
    }),
    sample: (s) => ({
      elements: [{ code: "1", unitId: s.unit, title: "Measure timber", order: 1, criteria: 2 }],
    }),
  },
  {
    code: "POE-MAP-007",
    screen: "curriculum",
    group: "standards",
    title: "Performance criteria",
    personas: [...CO],
    purpose: "Criteria belong to an element and say what is to be shown.",
    fields: [
      F.lines("elements", "Element codes"),
      F.rows("criteria", "Criteria", [
        F.text("code", "Code"),
        F.text("elementCode", "Element"),
        F.text("text", "Text"),
      ]),
    ],
    build: (v) => ({
      elements: v.elements.map((code: string) => ({ code })),
      criteria: v.criteria,
    }),
    sample: () => ({
      elements: ["1"],
      criteria: [{ code: "1.1", elementCode: "1", text: "Takes accurate measurements" }],
    }),
  },
  {
    code: "POE-MAP-008",
    screen: "curriculum",
    group: "standards",
    title: "Knowledge and understanding",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Each piece of required knowledge has a method that assesses it and evidence behind it.",
    fields: [
      F.rows("items", "Required knowledge", [
        F.unit(),
        F.text("text", "Knowledge"),
        F.many("assessedBy", "Assessed by", ["questioning", "written", "observation", "project"], {
          required: false,
        }),
      ]),
    ],
    build: (v) => ({
      items: v.items.map((i: any, n: number) => ({
        id: `K${n + 1}`,
        unitId: i.unitId,
        text: i.text,
        assessedBy: i.assessedBy ?? [],
        evidenceIds: [],
      })),
    }),
    sample: (s) => ({
      items: [{ unitId: s.unit, text: "Types of timber and their uses", assessedBy: ["written"] }],
    }),
  },
  {
    code: "POE-MAP-009",
    screen: "curriculum",
    group: "standards",
    title: "Practical skills",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose: "Only observed, supervised performances count, and old performances expire.",
    fields: [
      F.unit(),
      F.text("skill", "Skill"),
      F.num("minPerformances", "Performances needed", { min: 1, max: 10, initial: 2 }),
      F.yes("critical", "Critical"),
      F.num("maxAgeDays", "Valid for (days)", { required: false, min: 1, max: 3650 }),
      F.rows(
        "performances",
        "Performances",
        [
          F.date("date", "Date"),
          F.yes("observed", "Observed"),
          F.yes("supervised", "Supervised"),
          F.pick("outcome", "Outcome", ["competent", "not_yet"]),
        ],
        { required: false },
      ),
    ],
    build: (v, x) => ({
      asOf: x.today,
      skills: [
        {
          id: "SK1",
          unitId: v.unitId,
          text: v.skill,
          minPerformances: v.minPerformances,
          critical: !!v.critical,
          maxAgeDays: v.maxAgeDays,
          performances: (v.performances ?? []).map((p: any, i: number) => ({
            evidenceId: `E${i + 1}`,
            date: p.date,
            observed: !!p.observed,
            supervised: !!p.supervised,
            outcome: p.outcome,
          })),
        },
      ],
    }),
    sample: (s) => ({
      unitId: s.unit,
      skill: "Square a marked line",
      minPerformances: 2,
      performances: [
        { date: s.inDays(-10), observed: true, supervised: true, outcome: "competent" },
      ],
    }),
  },
  {
    code: "POE-MAP-010",
    screen: "curriculum",
    group: "standards",
    title: "Critical aspects of competence",
    personas: ["coordinator", "admin"],
    purpose:
      "Each critical aspect must be assessed by at least one task. Safety aspects are listed apart.",
    fields: [
      F.unit(),
      F.rows("aspects", "Critical aspects", [
        F.text("text", "Aspect"),
        F.criteria(),
        F.yes("safetyRelated", "Safety related"),
      ]),
    ],
    build: (v, x) => ({
      criticalAspects: v.aspects.map((a: any, i: number) => ({
        id: `CA${i + 1}`,
        unitId: v.unitId,
        text: a.text,
        criterionIds: a.criterionIds,
        safetyRelated: !!a.safetyRelated,
      })),
      criteria: x.criteria().map((k) => ({ id: k.id, unitId: k.unitId })),
      assessmentTasks: x.tasks().map((t) => ({ id: t.id, criterionIds: t.criterionIds ?? [] })),
    }),
    sample: (s) => ({
      unitId: s.unit,
      aspects: [
        {
          text: "Works safely with sharp tools",
          criterionIds: s.criteria.slice(0, 1),
          safetyRelated: true,
        },
      ],
    }),
  },
  {
    code: "POE-MAP-011",
    screen: "curriculum",
    group: "standards",
    title: "Required assessment conditions",
    personas: ["trainer", "assessor", "coordinator", "admin"],
    purpose:
      "Compares the conditions a standard requires with the planned context and lists what is unmet.",
    fields: [
      F.unit(),
      F.rows("conditions", "Conditions", [
        F.text("text", "Condition"),
        F.pick("type", "Type", ["environment", "resources", "supervision", "time", "safety"]),
        F.yes("mandatory", "Mandatory"),
      ]),
      F.text("setting", "Planned setting", { initial: "workshop" }),
      F.lines("resources", "Planned resources", { required: false }),
      F.text("supervision", "Supervision", { initial: "direct" }),
      F.num("timeAllowedMin", "Minutes", { min: 5, max: 960, initial: 90 }),
    ],
    build: (v) => ({
      conditions: v.conditions.map((c: any, i: number) => ({
        id: `CD${i + 1}`,
        unitId: v.unitId,
        text: c.text,
        type: c.type,
        mandatory: !!c.mandatory,
      })),
      plannedContext: {
        unitId: v.unitId,
        setting: v.setting,
        resources: v.resources ?? [],
        supervision: v.supervision,
        timeAllowedMin: v.timeAllowedMin,
      },
    }),
    sample: (s) => ({
      unitId: s.unit,
      conditions: [{ text: "Workshop with extraction", type: "environment", mandatory: true }],
      setting: "workshop",
      supervision: "direct",
      timeAllowedMin: 90,
    }),
  },
  {
    code: "POE-MAP-012",
    screen: "curriculum",
    group: "standards",
    title: "Evidence guides and requirements",
    personas: [...ALL],
    purpose:
      "For each criterion: acceptable kinds, how many items, and whether one must be observed. Tested against the portfolio’s evidence.",
    fields: [
      F.portfolio(),
      F.rows("requirements", "Requirements", [
        F.criterion(),
        F.many("acceptableKinds", "Accepted kinds", ["image", "video", "document", "audio"]),
        F.num("minItems", "At least", { min: 1, max: 10, initial: 1 }),
        F.yes("requiresObserved", "One must be observed"),
      ]),
    ],
    build: (v, x) => ({
      requirements: v.requirements.map((r: any) => ({
        criterionId: r.criterionId,
        acceptableKinds: r.acceptableKinds,
        minItems: r.minItems,
        requiresObserved: !!r.requiresObserved,
      })),
      evidence: x.evidenceOf(v.portfolioId),
      observedKinds: ["video"],
    }),
    sample: (s) => ({
      portfolioId: s.portfolio,
      requirements: [
        { criterionId: s.criteria[0], acceptableKinds: ["image", "video"], minItems: 1 },
      ],
    }),
  },
  {
    code: "POE-MAP-017",
    screen: "curriculum",
    group: "mapping",
    title: "Clustered units",
    personas: [...CO_T],
    purpose:
      "A cluster is complete only when every required member is chosen. Partial clusters are listed.",
    fields: [
      F.rows("units", "Units", [
        F.text("id", "Id"),
        F.text("code", "Code"),
        F.yes("required", "Required"),
        F.text("clusterId", "Cluster", { required: false }),
      ]),
      F.lines("selected", "Units chosen (ids)"),
    ],
    build: (v) => ({
      units: v.units.map((u: any) => ({
        id: u.id,
        code: u.code,
        required: !!u.required,
        clusterId: u.clusterId,
      })),
      selectedUnitIds: v.selected,
    }),
    sample: () => ({
      units: [
        { id: "U1", code: "U-101", required: true, clusterId: "K1" },
        { id: "U2", code: "U-102", required: true, clusterId: "K1" },
      ],
      selected: ["U1"],
    }),
  },
  {
    code: "POE-MAP-019",
    screen: "curriculum",
    group: "mapping",
    title: "Curriculum version for each portfolio",
    personas: [...CO],
    purpose:
      "Which portfolios sit on the current version and which on a superseded one that needs migrating.",
    fields: [
      F.rows("versions", "Curriculum versions", [
        F.text("version", "Version"),
        F.pick("status", "Status", ["approved", "retired", "draft"]),
        F.date("effectiveTo", "Ends", { required: false }),
        F.text("supersededBy", "Replaced by", { required: false }),
      ]),
    ],
    build: (v, x) => ({
      portfolios: visiblePortfolios(x.c).map((p) => ({
        id: p.id,
        curriculumVersion: p.curriculumVersion,
        state: p.state,
      })),
      versions: v.versions,
      asOf: at(x),
    }),
    sample: () => ({ versions: [{ version: "1", status: "approved" }] }),
  },
  {
    code: "POE-MAP-020",
    screen: "curriculum",
    group: "mapping",
    title: "Change a mapping (history kept)",
    personas: ["assessor", "verifier", "coordinator", "admin"],
    purpose: "The old row is closed, not deleted, and the change names who approved it and why.",
    fields: [
      F.portfolio(),
      F.evidence(),
      F.criterion({ id: "fromCriterionId", label: "From criterion" }),
      F.criterion({ id: "toCriterionId", label: "To criterion" }),
      F.staff({ id: "approvedBy", label: "Approved by" }),
      F.area("reason", "Reason", { min: 10 }),
    ],
    build: (v, x) => ({
      mappings: x.c.app.store
        .list<any>(C2.mapping, (m) => m.evidenceId === v.evidenceId)
        .map((r) => ({
          evidenceId: r.doc.evidenceId,
          criterionId: r.doc.criterionId,
          validFrom: String(r.doc.mappedAt).slice(0, 10),
          approvedBy: r.doc.confirmedBy,
        })),
      evidenceId: v.evidenceId,
      fromCriterionId: v.fromCriterionId,
      toCriterionId: v.toCriterionId,
      approvedBy: v.approvedBy,
      reason: v.reason,
    }),
    save: (o, v, x) => {
      x.putRec("map-history", `${v.evidenceId}:${x.now.getTime()}`, {
        evidenceId: v.evidenceId,
        rows: o,
        reason: v.reason,
      });
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      evidenceId: s.evidence,
      fromCriterionId: s.criteria[0],
      toCriterionId: s.criteria[1] ?? s.criteria[0],
      approvedBy: "C1",
      reason: "Evidence fits the second criterion better",
    }),
    expect: "refuse",
  },
  {
    code: "POE-MAP-021",
    screen: "curriculum",
    group: "mapping",
    title: "Coverage thresholds",
    personas: [...ALL],
    purpose: "Percentage of a unit’s criteria covered, against a threshold you can set per unit.",
    fields: [
      F.portfolio(),
      F.num("defaultThreshold", "Default threshold (%)", { min: 1, max: 100, initial: 80 }),
      F.num("minEvidencePerCriterion", "Evidence per criterion", { min: 1, max: 5, initial: 1 }),
    ],
    build: (v, x) => ({
      criteria: x.criteria().map((k) => ({
        id: k.id,
        unitId: k.unitId,
        code: k.code ?? k.id,
        required: k.mandatory !== false,
      })),
      evidence: x.evidenceOf(v.portfolioId),
      thresholds: {
        default: v.defaultThreshold,
        minEvidencePerCriterion: v.minEvidencePerCriterion,
      },
    }),
    sample: (s) => ({ portfolioId: s.portfolio, defaultThreshold: 80, minEvidencePerCriterion: 1 }),
  },
  {
    code: "POE-MAP-026",
    screen: "curriculum",
    group: "imports",
    title: "Read a mapping spreadsheet",
    personas: [...CO],
    purpose:
      "Reads a CSV of units and criteria and reports each bad line before anything is imported.",
    fields: [
      F.area("csv", "CSV text", {
        max: 20000,
        help: "Columns: unit_code, criterion_code, description, required",
      }),
    ],
    build: (v) => ({ csv: v.csv }),
    summarise: (o) =>
      yesNo(
        !o.errors.length,
        `${o.rows.length} row(s) read.`,
        `${o.errors.length} line(s) have problems.`,
        undefined,
        o.errors.length
          ? [{ title: "Problems", items: o.errors.map((e: any) => `Line ${e.line}: ${e.message}`) }]
          : [],
      ),
    sample: () => ({
      csv: "unit_code,criterion_code,description,required\nU-101,1.3,Cleans the bench,true\n",
    }),
  },
  {
    code: "POE-MAP-027",
    screen: "curriculum",
    group: "imports",
    title: "Import criteria after checking",
    personas: [...CO],
    purpose:
      "Checks every unit code exists and the codes follow the pattern. Tick “apply” to add the valid rows as criteria.",
    fields: [
      F.area("csv", "CSV text", { max: 20000 }),
      F.yes("apply", "Add the valid rows as criteria now"),
    ],
    build: async (v, x) => {
      const parsed = (await x.c.app.rt.call("POE-MAP-026", { csv: v.csv }, x.c.actor)) as any;
      return { rows: parsed.rows, knownUnitCodes: x.units().map((u) => u.code) };
    },
    save: (o, v, x) => {
      if (!v.apply) return;
      for (const r of o.valid) {
        const u = x.units().find((y) => y.code === r.unitCode);
        if (!u) continue;
        const id = `${u.id}-${r.criterionCode}`;
        x.c.app.store.put(C2.criteria, id, {
          id,
          unitId: u.id,
          code: r.criterionCode,
          text: r.description,
          mandatory: r.required,
        });
      }
    },
    summarise: (o, v) =>
      yesNo(
        !o.errors.length,
        `${o.valid.length} row(s) are valid${v.apply ? " and were added" : ""}.`,
        `${o.errors.length} line(s) have problems.`,
        undefined,
        o.errors.length
          ? [{ title: "Problems", items: o.errors.map((e: any) => `Line ${e.line}: ${e.message}`) }]
          : [],
      ),
    sample: () => ({
      csv: "unit_code,criterion_code,description,required\nU-101,1.3,Cleans the bench,true\n",
      apply: false,
    }),
  },
  {
    code: "POE-MAP-028",
    screen: "curriculum",
    group: "mapping",
    title: "Approve a mapping change",
    personas: ["verifier", "coordinator", "admin"],
    purpose: "Propose → review → approve, by three different people, every step logged.",
    fields: [
      F.text("requestId", "Change id"),
      F.pick("to", "Move to", ["reviewed", "approved", "rejected"]),
      F.text("note", "Note"),
    ],
    build: (v, x) => {
      const cur = x.rec("map-change", v.requestId)?.doc as any;
      const request = cur ?? {
        id: v.requestId,
        status: "proposed",
        proposedBy: x.actorId === "nobody" ? "x" : "proposer",
        history: [{ at: at(x), by: "proposer", to: "proposed", note: "proposed" }],
      };
      return { request, to: v.to, note: v.note };
    },
    save: (o, v, x) => {
      x.putRec("map-change", v.requestId, o);
    },
    sample: () => ({ requestId: "MC-1", to: "reviewed", note: "Looks right" }),
  },

  /* ---------------------------------------------------------------- portfolios */
  {
    code: "POE-CORE-001",
    screen: "portfolios",
    group: "create",
    title: "Create a portfolio",
    personas: [...CO],
    purpose:
      "One portfolio per learner and programme, unless the programme allows more. The learner must be enrolled and the programme active.",
    fields: [
      F.learner(),
      F.text("registrationNo", "Registration number"),
      F.pick("enrolment", "Enrolment", ["enrolled", "deferred", "withdrawn", "graduated"]),
      F.text("programmeId", "Programme", { initial: "PRG1" }),
      F.text("qualificationId", "Qualification", { initial: "Q1" }),
      F.text("level", "Level", { required: false }),
      F.text("curriculumVersion", "Curriculum version", { initial: "1" }),
      F.unit({ id: "unitIds", label: "Units", multi: true }),
      F.yes("allowMultiple", "The programme allows more than one portfolio"),
    ],
    build: (v, x) => ({
      learner: { id: v.learnerId, registrationNo: v.registrationNo, enrolmentStatus: v.enrolment },
      programme: {
        id: v.programmeId,
        qualificationId: v.qualificationId,
        level: v.level,
        curriculumVersion: v.curriculumVersion,
        unitIds: v.unitIds,
        active: true,
        allowMultiplePortfolios: !!v.allowMultiple,
      },
      existing: x.c.app.store
        .list<PortfolioDoc>(C.portfolio, (p) => p.learnerId === v.learnerId)
        .map((r) => ({
          id: r.doc.id,
          learnerId: r.doc.learnerId,
          programmeId: r.doc.programmeId,
          state: r.doc.state,
        })),
    }),
    save: (o, _v, x) => {
      x.c.app.store.put(C.portfolio, o.portfolio.id, {
        ...o.portfolio,
        stateHistory: [],
      } satisfies PortfolioDoc);
      x.c.app.rt.audit({
        actor: x.actorId,
        action: "portfolio.created",
        entity: "portfolio",
        entityId: o.portfolio.id,
        data: { learnerId: o.portfolio.learnerId },
      });
    },
    summarise: (o) =>
      sum(
        `Portfolio ${o.portfolio.id} created.`,
        o.warnings.length ? "warning" : "success",
        [["Number for this programme", String(o.sequenceForProgramme)]],
        o.warnings.length ? [{ title: "Warnings", items: o.warnings }] : [],
      ),
    sample: (s) => ({
      learnerId: s.learner2,
      registrationNo: "R-9",
      enrolment: "enrolled",
      programmeId: "PRG1",
      qualificationId: "Q1",
      curriculumVersion: "1",
      unitIds: [s.unit],
      allowMultiple: false,
    }),
  },
  {
    code: "POE-CORE-002",
    screen: "portfolios",
    group: "create",
    title: "More than one portfolio for a learner",
    personas: [...CO],
    purpose:
      "Allowed only where the programme or assessment rules say so, with a cap on open portfolios.",
    fields: [
      F.learner(),
      F.text("programmeId", "Programme", { initial: "PRG1" }),
      F.text("qualificationId", "Qualification", { initial: "Q1" }),
      F.text("purpose", "Purpose", { required: false }),
      F.yes("allowMultiple", "Rules allow more than one"),
      F.num("maxOpen", "Open at once", { min: 1, max: 10, initial: 2 }),
      F.yes("distinctPurposes", "Each must have a different purpose"),
    ],
    build: (v, x) => ({
      existing: x.c.app.store
        .list<PortfolioDoc>(C.portfolio, (p) => p.learnerId === v.learnerId)
        .map((r) => ({
          programmeId: r.doc.programmeId,
          qualificationId: r.doc.qualificationId,
          state: r.doc.state,
        })),
      request: {
        programmeId: v.programmeId,
        qualificationId: v.qualificationId,
        purpose: v.purpose,
      },
      rules: {
        allowMultiple: !!v.allowMultiple,
        maxOpen: v.maxOpen,
        distinctPurposes: !!v.distinctPurposes,
      },
    }),
    sample: (s) => ({
      learnerId: s.learner,
      programmeId: "PRG1",
      qualificationId: "Q1",
      allowMultiple: true,
      maxOpen: 2,
    }),
  },
  {
    code: "POE-CORE-003",
    screen: "portfolios",
    group: "create",
    title: "Portfolio identifiers",
    personas: [...ALL],
    purpose:
      "Generate a new globally unique identifier, or check one you were given for typing mistakes.",
    fields: [
      F.pick("op", "What to do", [
        ["generate", "Generate one"],
        ["verify", "Check one"],
      ]),
      F.text("id", "Identifier to check", { required: false }),
    ],
    build: (v) => (v.op === "verify" ? { op: "verify", id: v.id } : { op: "generate" }),
    sample: () => ({ op: "generate" }),
  },
  {
    code: "POE-CORE-005",
    screen: "portfolios",
    group: "create",
    title: "Link to programme and qualification",
    personas: [...CO],
    purpose:
      "Move a portfolio to another programme or version only if the registry allows it, and say why.",
    fields: [
      F.portfolio(),
      F.text("programmeId", "New programme"),
      F.text("qualificationId", "New qualification"),
      F.text("curriculumVersion", "New curriculum version"),
      F.text("reason", "Reason", { required: false }),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        portfolio: {
          id: p.id,
          state: p.state,
          programmeId: p.programmeId,
          qualificationId: p.qualificationId,
          curriculumVersion: p.curriculumVersion,
        },
        target: {
          programmeId: v.programmeId,
          qualificationId: v.qualificationId,
          curriculumVersion: v.curriculumVersion,
        },
        registry: [
          {
            programmeId: v.programmeId,
            qualificationId: v.qualificationId,
            curriculumVersions: [v.curriculumVersion],
            validFrom: "2020-01-01",
          },
        ],
        asOf: x.today,
        reason: v.reason,
      };
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      programmeId: "PRG1",
      qualificationId: "Q1",
      curriculumVersion: "1",
    }),
  },
  {
    code: "POE-CORE-006",
    screen: "portfolios",
    group: "create",
    title: "Check qualification level and version",
    personas: [...CO_T],
    purpose:
      "The level claimed must match the qualification and the curriculum version must be in force when the portfolio opened.",
    fields: [
      F.text("qualificationId", "Qualification", { initial: "Q1" }),
      F.text("level", "Qualification level"),
      F.text("claimedLevel", "Level claimed"),
      F.text("version", "Curriculum version", { initial: "1" }),
      F.date("effectiveFrom", "Version in force from"),
      F.date("openedOn", "Portfolio opened"),
    ],
    build: (v) => ({
      qualification: { id: v.qualificationId, level: v.level },
      claimedLevel: v.claimedLevel,
      curriculum: {
        qualificationId: v.qualificationId,
        version: v.version,
        status: "approved",
        effectiveFrom: v.effectiveFrom,
      },
      openedOn: v.openedOn,
    }),
    sample: (s) => ({
      qualificationId: "Q1",
      level: "4",
      claimedLevel: "4",
      version: "1",
      effectiveFrom: s.inDays(-100),
      openedOn: s.today,
    }),
  },
  {
    code: "POE-CORE-007",
    screen: "portfolios",
    group: "create",
    title: "Link units to a portfolio",
    personas: [...CO_T],
    purpose: "All required units chosen, electives within the allowed range, no unknown units.",
    fields: [
      F.rows("units", "Curriculum units", [
        F.text("id", "Id"),
        F.yes("required", "Required"),
        F.yes("elective", "Elective"),
      ]),
      F.lines("chosen", "Units chosen"),
      F.num("electiveMin", "Electives at least", { required: false, min: 0, max: 20 }),
      F.num("electiveMax", "Electives at most", { required: false, min: 0, max: 20 }),
    ],
    build: (v) => ({
      curriculumUnits: v.units.map((u: any) => ({
        id: u.id,
        required: !!u.required,
        elective: !!u.elective,
      })),
      chosenUnitIds: v.chosen,
      electiveMin: v.electiveMin,
      electiveMax: v.electiveMax,
    }),
    sample: () => ({
      units: [
        { id: "U1", required: true },
        { id: "U2", elective: true },
      ],
      chosen: ["U1"],
      electiveMin: 0,
      electiveMax: 1,
    }),
  },
  {
    code: "POE-CORE-009",
    screen: "portfolios",
    group: "create",
    title: "Portfolio template versions",
    personas: [...CO],
    purpose:
      "A published template never changes. Any edit becomes a new draft with a version number worked out from what changed.",
    fields: [
      F.text("version", "Current version", { initial: "1.0.0" }),
      F.pick("status", "Status", ["draft", "published"]),
      F.rows("current", "Current sections", [
        F.text("key", "Key"),
        F.yes("mandatory", "Mandatory"),
      ]),
      F.rows("proposed", "Proposed sections", [
        F.text("key", "Key"),
        F.yes("mandatory", "Mandatory"),
      ]),
    ],
    build: (v) => ({
      current: {
        version: v.version,
        status: v.status,
        sections: v.current.map((s: any) => ({ key: s.key, mandatory: !!s.mandatory })),
      },
      proposed: v.proposed.map((s: any) => ({ key: s.key, mandatory: !!s.mandatory })),
    }),
    sample: () => ({
      version: "1.0.0",
      status: "published",
      current: [{ key: "cover", mandatory: true }],
      proposed: [
        { key: "cover", mandatory: true },
        { key: "reflection", mandatory: false },
      ],
    }),
  },
  {
    code: "POE-CORE-011",
    screen: "portfolios",
    group: "control",
    title: "What can happen next to a portfolio?",
    personas: [...ALL],
    purpose:
      "The next states open to you from the portfolio’s current state, straight from the server rules.",
    fields: [
      F.pick("state", "Current state", [
        "draft",
        "active",
        "submitted",
        "under_review",
        "returned",
        "verified",
        "archived",
        "withdrawn",
      ]),
    ],
    build: (v) => ({ state: v.state }),
    summarise: (o) =>
      sum(
        o.length
          ? `${o.length} next step(s) available to you.`
          : "No next step is open to you from here.",
        "neutral",
        undefined,
        o.length
          ? [
              {
                title: "You can move it to",
                items: o.map(
                  (t: any) =>
                    `${String(t.to).replace("_", " ")}${t.requiresReason ? " (needs a reason)" : ""}`,
                ),
              },
            ]
          : [],
      ),
    sample: () => ({ state: "active" }),
  },
  {
    code: "POE-CORE-013",
    screen: "portfolios",
    group: "control",
    title: "What changed on a portfolio?",
    personas: [...ALL],
    purpose:
      "Compares two versions of a record and lists the fields that changed, ready to be written into the history.",
    fields: [
      F.portfolio(),
      F.text("field", "Field that changed", { initial: "level" }),
      F.text("to", "New value"),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId) as any;
      return { before: { [v.field]: p[v.field] ?? null }, after: { [v.field]: v.to } };
    },
    sample: (s) => ({ portfolioId: s.portfolio, field: "level", to: "5" }),
  },
  {
    code: "POE-CORE-014",
    screen: "portfolios",
    group: "control",
    title: "Who has access to a portfolio?",
    personas: [...CO],
    purpose:
      "The owner plus time-boxed, un-revoked grants; expired, revoked and not-yet-active grants are listed apart.",
    fields: [
      F.learner(),
      F.rows(
        "grants",
        "Grants",
        [
          F.text("actorId", "Who"),
          F.text("role", "Role"),
          F.text("scope", "Scope", { initial: "read" }),
          F.date("from", "From", { required: false }),
          F.date("to", "To", { required: false }),
          F.date("revokedAt", "Revoked on", { required: false }),
        ],
        { required: false },
      ),
    ],
    build: (v, x) => ({ learnerId: v.learnerId, grants: v.grants ?? [], asOf: x.today }),
    sample: (s) => ({
      learnerId: s.learner,
      grants: [{ actorId: "V1", role: "internal_verifier", scope: "read", to: s.inDays(30) }],
    }),
  },
  {
    code: "POE-CORE-015",
    screen: "portfolios",
    group: "change",
    title: "Clone from a template",
    personas: ["coordinator", "trainer", "admin"],
    purpose:
      "Copies only the structure. Evidence, reflections and notes of the source learner are never copied.",
    fields: [F.portfolio({ label: "Portfolio to copy the structure from" })],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        source: {
          sections: [
            { key: "cover", title: "Cover", mandatory: true },
            ...(p.unitIds ?? []).map((u) => ({
              key: `unit-${u}`,
              title: `Unit ${u}`,
              mandatory: true,
              evidenceIds: x.evidenceOf(p.id).map((e) => e.id),
            })),
          ],
          unitIds: p.unitIds ?? [],
        },
      };
    },
    summarise: (o) =>
      sum(`Structure copied: ${o.structure.length} section(s).`, "success", [
        ["Evidence left out", String(o.dropped.evidence)],
        ["Reflections left out", String(o.dropped.reflections)],
        ["Notes left out", String(o.dropped.annotations)],
      ]),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },
  {
    code: "POE-CORE-016",
    screen: "portfolios",
    group: "change",
    title: "Transfer to another programme",
    personas: [...CO],
    purpose:
      "Which units carry over, which become history only, and which must be added. The change is applied once you confirm.",
    fields: [
      F.portfolio(),
      F.text("programmeId", "New programme"),
      F.unit({ id: "targetUnitIds", label: "Units of the new programme", multi: true }),
      F.area("reason", "Reason", { min: 10 }),
      F.yes("apply", "Apply the transfer now"),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      const ev = x.evidenceOf(p.id);
      return {
        portfolio: { id: p.id, unitIds: p.unitIds ?? [], state: p.state },
        evidence: ev.map((e) => ({
          id: e.id,
          unitIds: x
            .criteria()
            .filter((k) => (e.criterionIds ?? []).includes(k.id))
            .map((k) => k.unitId),
        })),
        target: { programmeId: v.programmeId, unitIds: v.targetUnitIds },
        authorisedBy: x.actorId,
        reason: v.reason,
      };
    },
    save: (o, v, x) => {
      if (!v.apply) return;
      const p = x.portfolio(v.portfolioId);
      x.c.app.store.put(C.portfolio, p.id, {
        ...p,
        programmeId: v.programmeId,
        unitIds: o.newUnitIds,
        lastActivityAt: at(x),
      } as PortfolioDoc);
      x.c.app.rt.audit({
        actor: x.actorId,
        action: "portfolio.transferred",
        entity: "portfolio",
        entityId: p.id,
        data: { to: v.programmeId },
      });
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      programmeId: "PRG2",
      targetUnitIds: [s.unit],
      reason: "Learner moved to the new programme",
      apply: false,
    }),
  },
  {
    code: "POE-CORE-018",
    screen: "portfolios",
    group: "change",
    title: "Close or reopen a portfolio",
    personas: [...CO],
    purpose:
      "Closing needs no open reviews; reopening needs a reason and is limited. Confirm to apply it.",
    fields: [
      F.portfolio(),
      F.pick("action", "Action", ["close", "reopen"]),
      F.area("reason", "Reason", { min: 10 }),
      F.yes("apply", "Apply now"),
    ],
    build: (v, x) => {
      const p = x.portfolio(v.portfolioId);
      return {
        action: v.action,
        state: p.state,
        reason: v.reason,
        openReviews: x.c.app.store.list<any>(
          C.review,
          (r) => r.portfolioId === p.id && r.status === "open",
        ).length,
        unresolvedRemediation: x.recs("remediation", (d) => d.portfolioId === p.id && d.open)
          .length,
        reopenCount: p.stateHistory.filter((h) => h.from === "archived").length,
        maxReopens: 2,
      };
    },
    save: async (o, v, x) => {
      if (v.apply)
        await x.c.app.rt.call(
          "POE-CORE-010",
          { portfolioId: v.portfolioId, to: o.to, reason: v.reason },
          x.c.actor,
        );
    },
    sample: (s) => ({
      portfolioId: s.portfolio,
      action: "close",
      reason: "Learner has finished the programme",
      apply: false,
    }),
    expect: "refuse",
  },
  {
    code: "POE-CORE-019",
    screen: "portfolios",
    group: "control",
    title: "How complete is a portfolio?",
    personas: [...ALL],
    purpose:
      "An administrative indicator across criteria, sections and declarations. It says nothing about competence.",
    fields: [
      F.portfolio(),
      F.num("declarationsRequired", "Declarations needed", { min: 0, max: 10, initial: 1 }),
    ],
    build: (v, x) => ({
      criteria: x.criteria().map((k) => ({
        id: k.id,
        unitId: k.unitId,
        code: k.code ?? k.id,
        required: k.mandatory !== false,
      })),
      evidence: x.evidenceOf(v.portfolioId),
      sections: [
        { key: "evidence", mandatory: true, filled: x.evidenceOf(v.portfolioId).length > 0 },
      ],
      declarationsRequired: v.declarationsRequired,
      declarationsSigned: 0,
    }),
    sample: (s) => ({ portfolioId: s.portfolio, declarationsRequired: 1 }),
  },
  {
    code: "POE-CORE-020",
    screen: "portfolios",
    group: "control",
    title: "Audit summary of a portfolio",
    personas: ["assessor", "verifier", "coordinator", "admin"],
    purpose: "How many actions, by whom, and whether any are out of order.",
    fields: [F.portfolio()],
    build: (v, x) => ({
      events: x
        .portfolio(v.portfolioId)
        .stateHistory.map((h) => ({ at: h.at, actor: h.by, action: `state.${h.to}` }))
        .concat(
          x.evidenceOf(v.portfolioId).map((e) => ({
            at: e.submittedAt ?? e.collectedAt,
            actor: e.learnerId,
            action: "evidence.added",
          })),
        ),
    }),
    sample: (s) => ({ portfolioId: s.portfolio }),
  },

  /* ---------------------------------------------------------------- learner identity */
  {
    code: "POE-ID-002",
    screen: "portfolios",
    group: "identity",
    title: "Link a learner to the student record",
    personas: [...CO],
    purpose:
      "Matches by registration number or name and date of birth. Doubtful matches go to a person rather than being guessed.",
    fields: [
      F.text("registrationNo", "Registration number", { required: false }),
      F.text("surname", "Surname"),
      F.lines("given", "Given names"),
      F.date("dateOfBirth", "Date of birth", { required: false }),
    ],
    build: (v, x) => ({
      candidate: {
        registrationNo: v.registrationNo,
        surname: v.surname,
        given: v.given,
        dateOfBirth: v.dateOfBirth,
      },
      records: x.c.app.store
        .list<any>(C.person, (p) => p.kind === "student")
        .map((r) => {
          const parts = String(r.doc.name).split(" ");
          return {
            studentId: r.doc.id,
            registrationNo: r.doc.registrationNo ?? "",
            surname: parts[parts.length - 1],
            given: parts.slice(0, -1),
            status: "active",
          };
        }),
    }),
    sample: () => ({ registrationNo: "R-1", surname: "Learner", given: ["Amina"] }),
  },
  {
    code: "POE-ID-004",
    screen: "portfolios",
    group: "identity",
    title: "Check qualification and course codes",
    personas: [...CO],
    purpose: "Codes must be on the approved register on the date.",
    fields: [
      F.text("qualificationCode", "Qualification code"),
      F.lines("courseCodes", "Course codes"),
      F.rows("approved", "Approved register", [
        F.text("qualificationCode", "Code"),
        F.text("title", "Title"),
        F.lines("courseCodes", "Courses"),
        F.date("validFrom", "Valid from"),
        F.pick("status", "Status", ["approved", "withdrawn", "draft"]),
      ]),
    ],
    build: (v, x) => ({
      qualificationCode: v.qualificationCode,
      courseCodes: v.courseCodes,
      approved: v.approved.map((a: any) => ({ ...a, courseCodes: a.courseCodes ?? [] })),
      asOf: x.today,
    }),
    sample: (s) => ({
      qualificationCode: "Q1",
      courseCodes: ["C1"],
      approved: [
        {
          qualificationCode: "Q1",
          title: "Carpentry",
          courseCodes: ["C1"],
          validFrom: s.inDays(-300),
          status: "approved",
        },
      ],
    }),
  },
  {
    code: "POE-ID-005",
    screen: "portfolios",
    group: "identity",
    title: "Check competency units against the qualification",
    personas: ["coordinator", "admin", "trainer"],
    purpose: "All core units chosen, electives and credits within the limits.",
    fields: [
      F.text("code", "Qualification code", { initial: "Q1" }),
      F.num("minElectives", "Electives at least", { required: false, min: 0, max: 20 }),
      F.num("maxElectives", "Electives at most", { required: false, min: 0, max: 20 }),
      F.num("creditsRequired", "Credits needed", { required: false, min: 0, max: 1000 }),
      F.rows("units", "Units of the qualification", [
        F.text("unitId", "Id"),
        F.text("code", "Code"),
        F.pick("type", "Type", ["core", "elective", "common"]),
        F.num("credits", "Credits", { required: false, min: 0, max: 100 }),
      ]),
      F.lines("selected", "Units chosen"),
    ],
    build: (v) => ({
      qualification: {
        code: v.code,
        units: v.units,
        minElectives: v.minElectives,
        maxElectives: v.maxElectives,
        creditsRequired: v.creditsRequired,
      },
      selectedUnitIds: v.selected,
    }),
    sample: () => ({
      code: "Q1",
      units: [{ unitId: "U1", code: "U-101", type: "core", credits: 10 }],
      selected: ["U1"],
    }),
  },
  {
    code: "POE-ID-007",
    screen: "portfolios",
    group: "identity",
    title: "Assessment centre identification",
    personas: [...CO],
    purpose: "The centre must be active and approved by the awarding body on the date.",
    fields: [
      F.text("centreCode", "Centre code"),
      F.text("bodyId", "Awarding body", { initial: "TVETA" }),
      F.date("onDate", "On date"),
      F.rows("registry", "Centre register", [
        F.text("code", "Code"),
        F.pick("status", "Status", ["active", "suspended", "closed"]),
        F.date("validFrom", "Valid from"),
        F.lines("bodyIds", "Bodies"),
      ]),
    ],
    build: (v) => ({
      centreCode: v.centreCode,
      bodyId: v.bodyId,
      onDate: v.onDate,
      registry: v.registry.map((r: any) => ({ ...r, bodyIds: r.bodyIds ?? [] })),
    }),
    sample: (s) => ({
      centreCode: "MBC",
      bodyId: "TVETA",
      onDate: s.today,
      registry: [{ code: "MBC", status: "active", validFrom: s.inDays(-400), bodyIds: ["TVETA"] }],
    }),
  },
  {
    code: "POE-ID-008",
    screen: "portfolios",
    group: "identity",
    title: "Opening and submission dates",
    personas: [...ALL],
    purpose:
      "The portfolio must open and be submitted within the programme dates, and late submissions are marked.",
    fields: [
      F.date("openedOn", "Opened on"),
      F.date("submittedOn", "Submitted on", { required: false }),
      F.date("programmeStart", "Programme starts"),
      F.date("programmeEnd", "Programme ends", { required: false }),
      F.date("deadline", "Deadline", { required: false }),
    ],
    build: (v) => ({ ...v }),
    sample: (s) => ({
      openedOn: s.inDays(-30),
      submittedOn: s.today,
      programmeStart: s.inDays(-60),
      programmeEnd: s.inDays(60),
      deadline: s.inDays(7),
    }),
  },
  {
    code: "POE-ID-010",
    screen: "portfolios",
    group: "identity",
    title: "Check identity fields before submission",
    personas: [...ALL],
    purpose:
      "Names, registration number, candidate number and any photo or centre the awarding body requires.",
    fields: [
      F.text("officialNames", "Official names", { required: false }),
      F.text("registrationNo", "Registration number", { required: false }),
      F.text("candidateNo", "Candidate number", { required: false }),
      F.text("photoRef", "Photo reference", { required: false }),
      F.text("centreId", "Centre", { required: false }),
      F.yes("requireCandidateNo", "Candidate number required"),
      F.yes("requirePhoto", "Photo required"),
      F.yes("requireCentre", "Centre required"),
    ],
    build: (v) => ({
      identity: {
        officialNames: v.officialNames,
        registrationNo: v.registrationNo,
        candidateNo: v.candidateNo,
        photoRef: v.photoRef,
        centreId: v.centreId,
      },
      require: {
        candidateNo: !!v.requireCandidateNo,
        photo: !!v.requirePhoto,
        centre: !!v.requireCentre,
      },
    }),
    sample: () => ({
      officialNames: "Amina Learner",
      registrationNo: "R-1",
      requireCandidateNo: false,
    }),
  },
  {
    code: "POE-ID-014",
    screen: "portfolios",
    group: "identity",
    title: "Change a candidate number",
    personas: ["admin"],
    purpose:
      "You are the approving officer and must not be the requester. It needs a reason, citing the awarding body’s reference. Full history kept.",
    fields: [
      F.learner(),
      F.text("current", "Current number"),
      F.text("next", "New number"),
      F.area("reason", "Reason", { min: 10 }),
      F.text("bodyReference", "Body reference"),
      F.staff({ id: "requestedBy", label: "Requested by" }),
    ],
    build: (v, x) => ({
      current: v.current,
      next: v.next,
      reason: v.reason,
      requestedBy: v.requestedBy,
      approvedBy: x.actorId,
      bodyReference: v.bodyReference,
      history: (x.rec("candidate-no", v.learnerId)?.doc.history ?? []) as any[],
    }),
    save: (o, v, x) => {
      x.putRec("candidate-no", v.learnerId, { candidateNo: o.candidateNo, history: o.history });
    },
    sample: (s) => ({
      learnerId: s.learner,
      current: "C-001",
      next: "C-002",
      reason: "Awarding body re-issued the number",
      bodyReference: "TVETA-77",
      requestedBy: "T1",
    }),
    expect: "refuse",
  },
  {
    code: "POE-ID-015",
    screen: "portfolios",
    group: "identity",
    title: "Trim personal details from an export",
    personas: [...ALL],
    purpose: "Keeps only the identity fields each audience is allowed to see.",
    fields: [
      F.pick("purpose", "Who the copy is for", [
        ["learner_copy", "The learner"],
        ["verifier", "A verifier"],
        ["external", "An outside body"],
      ]),
      F.text("officialNames", "Official names", { required: false }),
      F.text("registrationNo", "Registration number", { required: false }),
      F.text("candidateNo", "Candidate number", { required: false }),
      F.text("qualificationId", "Qualification", { required: false }),
      F.text("centreId", "Centre", { required: false }),
    ],
    build: (v) => {
      const { purpose, ...record } = v;
      return { record, purpose };
    },
    summarise: (o) =>
      sum(
        `${Object.keys(o.record).length} field(s) kept, ${o.removed.length} removed.`,
        "success",
        Object.entries(o.record).map(([k, val]) => [k, String(val)] as [string, string]),
        o.removed.length ? [{ title: "Removed", items: o.removed }] : [],
      ),
    sample: () => ({
      purpose: "external",
      officialNames: "Amina Learner",
      registrationNo: "R-1",
      candidateNo: "C-001",
      qualificationId: "Q1",
    }),
  },
];
void invalid;
void COMPETENT;
void STAFF;
void ((x: X) => x);
