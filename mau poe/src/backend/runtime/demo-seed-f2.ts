import { deflateSync } from "node:zlib";
import { crc32 } from "../core/zip";
import type { Actor } from "../core/types";
import { PROGRAMMES } from "../bff/coordinator";
import * as L from "../bff/learner";
import type { PoeApp } from "./app";
import { C, C2 } from "./collections";
import {
  DAY_MS,
  type EvidenceDoc,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "./domain";

/**
 * A richer trial cohort for the staff screens: one programme (Carpentry Level 3, cohort 2026A), twelve more learners, a coordinator, an
 * administrator and four assessors. Learners add real, scanned pictures through the real upload service and submit through the real lifecycle,
 * and automation assigns the assessors, so queues, workload and "needs attention" come from the same rules production uses.
 * Only people, curriculum and a few backdated dates are written directly. Trial installs only (POE_SEED_DEMO=1); safe to run twice.
 */

const crcPng = (w: number, h: number, rows: (y: number) => [number, number, number][]) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = rows(y);
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = row[x];
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const chunk = (t: string, d: Uint8Array) => {
    const o = Buffer.alloc(12 + d.length);
    o.writeUInt32BE(d.length, 0);
    o.write(t, 4, "latin1");
    Buffer.from(d).copy(o, 8);
    o.writeUInt32BE(crc32(o.subarray(4, 8 + d.length)), 8 + d.length);
    return o;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", new Uint8Array(0)),
    ]),
  );
};
/** A workshop-bench picture (wall, bench, a plank with grain) that differs per seed, so each upload has its own bytes and hash. */
function benchPng(seed: number): Uint8Array {
  let x = (seed * 2654435761 + 7) >>> 0;
  const rnd = () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
  const W = 640;
  const H = 480;
  const hue = 28 + Math.floor(rnd() * 14);
  const plankY = 250 + Math.floor(rnd() * 40);
  const plankH = 90 + Math.floor(rnd() * 30);
  const grain = Array.from({ length: 40 }, () => rnd());
  return crcPng(W, H, (y) =>
    Array.from({ length: W }, (_, px) => {
      if (y < 200) {
        const k = 70 + Math.floor((y / 200) * 40) + ((px >> 5) % 2 ? 6 : 0);
        return [k - 10, k + 8, k + 6] as [number, number, number];
      }
      if (y >= plankY && y < plankY + plankH && px > 60 && px < W - 70) {
        const g =
          Math.sin(px / 23 + grain[(y >> 3) % 40] * 9) * 12 +
          (y - plankY < 4 || y > plankY + plankH - 5 ? -34 : 0);
        return [
          Math.round(190 + g + hue / 4),
          Math.round(140 + g + hue / 3),
          Math.round(90 + g),
        ] as [number, number, number];
      }
      const k = 78 + Math.floor(((y - 200) / 280) * 24);
      return [k + 10, k - 6, k - 22] as [number, number, number];
    }),
  );
}

const NAMES: Array<[string, string, string]> = [
  // id, name, email
  ["L3", "Wanjiru Kamau", "wanjiru@example.test"],
  ["L4", "Brian Otieno", "brianotieno@example.test"],
  ["L5", "Faith Chebet", "faith@example.test"],
  ["L6", "Kevin Mutua", "kevin@example.test"],
  ["L7", "Amina Hassan", "aminah@example.test"],
  ["L8", "Peter Njoroge", "peter@example.test"],
  ["L9", "Grace Achieng", "grace@example.test"],
  ["L10", "Daniel Kiprop", "daniel@example.test"],
  ["L11", "Mercy Wambui", "mercyw@example.test"],
  ["L12", "Joseph Mwangi", "joseph@example.test"],
  ["L13", "Esther Naliaka", "esther@example.test"],
  ["L14", "Samuel Rotich", "samuelr@example.test"],
  ["L15", "Zawadi Mohamed", "zawadi@example.test"],
];
const TITLES = [
  "Measuring a plank at the bench",
  "Marking out a mortise",
  "Setting the marking gauge",
  "Cutting to the line with a tenon saw",
  "Checking a joint for square",
  "Safety check before using the saw",
  "Sanding and finishing a panel",
  "Fitting a hinge to a door",
  "Dry-fitting a half-lap joint",
  "Applying a coat of varnish",
];
const CRITERIA = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"];

export async function seedDemoF2(app: PoeApp): Promise<void> {
  const st = app.store;
  if (st.get(C.person, "L3")) return;
  const t0 = app.rt.clock().getTime();
  const iso = (ms: number) => new Date(ms).toISOString();
  st.put(PROGRAMMES, "PRG1", { id: "PRG1", name: "Carpentry Level 3", cohort: "Cohort 2026A" });
  for (const u of [
    { id: "U3", code: "U-103", title: "Joints and fixings", programmeId: "PRG1" },
    { id: "U4", code: "U-104", title: "Finishing", programmeId: "PRG1" },
  ])
    st.put(C2.units, u.id, u);
  for (const k of [
    {
      id: "C5",
      unitId: "U3",
      code: "3.1",
      text: "Selects the right joint for the job",
      mandatory: true,
    },
    { id: "C6", unitId: "U3", code: "3.2", text: "Fits joints without gaps", mandatory: true },
    {
      id: "C7",
      unitId: "U4",
      code: "4.1",
      text: "Prepares the surface for finishing",
      mandatory: true,
    },
    { id: "C8", unitId: "U4", code: "4.2", text: "Applies the finish evenly", mandatory: true },
  ])
    st.put(C2.criteria, k.id, k);
  const a1 = st.get<StaffDoc>(C.staff, "A1");
  if (a1) st.put(C.staff, "A1", { ...a1, capacity: 12 });
  st.put(C.staff, "C1", {
    id: "C1",
    name: "Joyce Mwende",
    roles: ["programme_coordinator"],
    active: true,
    capacity: 60,
    programmes: ["PRG1"],
    email: "joyce@example.test",
  } satisfies StaffDoc);
  st.put(C.staff, "AD1", {
    id: "AD1",
    name: "Mercy Njeri",
    roles: ["institution_admin"],
    active: true,
    capacity: 0,
    email: "mercy@example.test",
  } satisfies StaffDoc);

  const learner = (id: string): Actor => ({ id, roles: ["student"] });
  const A1: Actor = { id: "A1", roles: ["internal_assessor"] };
  const cover = (n: number, i: number): string[] =>
    n >= 8
      ? [CRITERIA[i % 8]]
      : CRITERIA.slice(
          Math.round((i * 8) / Math.min(n, 8)),
          Math.round(((i + 1) * 8) / Math.min(n, 8)),
        );
  const ev = (
    learnerId: string,
    portfolioId: string,
    n: number,
    seedBase: number,
    crit?: string[],
  ) =>
    (async () => {
      const out: string[] = [];
      for (let i = 0; i < n; i++) {
        const r: any = await app.rt.call(
          "POE-EVID-001",
          {
            portfolioId,
            title: TITLES[(seedBase + i) % TITLES.length],
            filename: `bench-${seedBase}-${i}.png`,
            mime: "image/png",
            bytes: benchPng(seedBase * 31 + i),
            altText: "Learner working at a carpentry bench",
            collectedAt: iso(t0 - ((n - i + 1) * DAY_MS) / 2),
            criterionIds: crit ? [crit[i % crit.length]] : cover(n, i),
          },
          learner(learnerId),
        );
        if (r.evidenceId) out.push(r.evidenceId);
        else throw new Error(`seed upload failed: ${JSON.stringify(r.problems)}`);
      }
      return out;
    })();
  const submit = async (id: string, pid: string) => {
    const c = { app, actor: learner(id) };
    try {
      await L.signDeclaration(c, { ownWork: true, statement: "This is my own work." });
    } catch {
      /* already signed */
    }
    await L.submitPortfolio(c);
    await app.settle();
  };
  const openReview = (pid: string) =>
    st.list<ReviewDoc>(C.review, (r) => r.portfolioId === pid && r.status === "open")[0];

  for (const [id, name, email] of NAMES) {
    st.put(C.person, id, {
      id,
      name,
      email,
      kind: "student",
      registrationNo: `R-${id.slice(1)}`,
      programmeId: "PRG1",
    });
    st.put(C.portfolio, `P${id.slice(1)}`, {
      id: `P${id.slice(1)}`,
      learnerId: id,
      registrationNo: `R-${id.slice(1)}`,
      programmeId: "PRG1",
      qualificationId: "Q1",
      curriculumVersion: "1",
      state: "active",
      unitIds: ["U1", "U2", "U3", "U4"],
      createdAt: iso(t0 - 40 * DAY_MS),
      trainerId: "T1",
      stateHistory: [],
    } satisfies PortfolioDoc);
  }
  // Amina (L1) keeps her single picture and an open portfolio, so the learner demo still has work to do.
  const wave1: Array<[string, string, number]> = [
    ["L3", "P3", 4],
    ["L4", "P4", 6],
    ["L5", "P5", 3],
    ["L6", "P6", 5],
    ["L7", "P7", 4],
    ["L8", "P8", 7],
    ["L9", "P9", 4],
    ["L12", "P12", 3],
  ];
  for (const [lid, pid, n] of wave1) {
    await ev(lid, pid, n, Number(lid.slice(1)));
    await submit(lid, pid);
  }

  // Amina Hassan: returned once by her assessor, then resubmitted.
  await app.rt.call(
    "POE-CORE-010",
    {
      portfolioId: "P7",
      to: "returned",
      reason: "Please add a clear photo of the finish before resubmitting.",
    },
    A1,
  );
  await app.settle();
  await app.rt.call("POE-CORE-010", { portfolioId: "P7", to: "active" }, learner("L7"));
  await submit("L7", "P7");

  // Joseph: the assessor has already accepted the first unit's evidence and decided two criteria.
  for (const e of st.list<EvidenceDoc>(C.evidence, (x) => x.portfolioId === "P12"))
    st.put(C.evidence, e.id, { ...e.doc, status: "accepted" } as EvidenceDoc);
  for (const k of ["C1", "C2"])
    await app.rt.call(
      "POE-AUD-008",
      {
        op: "record",
        portfolioId: "P12",
        criterionId: k,
        outcome: "competent",
        rationale: "Measurements and marking out were accurate and consistent in every photo.",
      },
      A1,
    );

  // Part-way through three reviews: the assessor has already accepted about half of the pictures.
  for (const pid of ["P4", "P6", "P8"]) {
    const list = st
      .list<EvidenceDoc>(C.evidence, (x) => x.portfolioId === pid)
      .sort((a, b) => a.doc.collectedAt.localeCompare(b.doc.collectedAt));
    for (const e of list.slice(0, Math.ceil(list.length / 2)))
      st.put(C.evidence, e.id, { ...e.doc, status: "accepted" } as EvidenceDoc);
  }

  // Daniel: signed in but quiet for three weeks. Mercy: some evidence accepted, target date close, well behind.
  await ev("L10", "P10", 1, 10, ["C1"]);
  const p10 = st.get<PortfolioDoc>(C.portfolio, "P10")!;
  st.put(C.portfolio, "P10", { ...p10, lastActivityAt: iso(t0 - 21 * DAY_MS) });
  const mercy = await ev("L11", "P11", 2, 11, ["C1", "C3"]);
  for (const id of mercy)
    st.put(C.evidence, id, {
      ...st.get<EvidenceDoc>(C.evidence, id)!,
      status: "accepted",
    } as EvidenceDoc);
  const p11 = st.get<PortfolioDoc>(C.portfolio, "P11")!;
  st.put(C.portfolio, "P11", {
    ...p11,
    dueAt: iso(t0 + 17 * DAY_MS),
    lastActivityAt: iso(t0 - 4 * DAY_MS),
  });

  // Review dates: Wanjiru and Brian due today, Faith two days late, Kevin tomorrow.
  const due = (pid: string, ms: number) => {
    const r = openReview(pid);
    if (r) st.put(C.review, r.id, { ...r.doc, dueAt: iso(ms) });
  };
  due("P3", t0 + 3 * 3600_000);
  due("P4", t0 + 4 * 3600_000);
  due("P5", t0 - 2 * DAY_MS - 3600_000);
  due("P6", t0 + DAY_MS);

  // More assessors join; the second wave of submissions is shared out by the automation rules.
  for (const s of [
    { id: "A2", name: "David Otieno", email: "otieno@example.test" },
    { id: "A3", name: "Lucy Atieno", email: "lucy@example.test" },
  ])
    st.put(C.staff, s.id, {
      id: s.id,
      name: s.name,
      roles: ["internal_assessor"],
      active: true,
      capacity: 25,
      programmes: ["PRG1"],
      email: s.email,
    } satisfies StaffDoc);
  st.put(C.staff, "V2", {
    id: "V2",
    name: "Samuel Kariuki",
    roles: ["internal_verifier"],
    active: true,
    capacity: 20,
    programmes: ["PRG1"],
    email: "kariuki@example.test",
  } satisfies StaffDoc);
  for (const [lid, n] of [
    ["L13", 3],
    ["L14", 2],
    ["L15", 4],
  ] as Array<[string, number]>) {
    const pid = `P${lid.slice(1)}`;
    await ev(lid, pid, n, Number(lid.slice(1)));
    await submit(lid, pid);
  }
}

/** Sign-in accounts for the coordinator and the administrator, acting as the seeded staff records. */
export function seedDemoUsersF2(
  app: PoeApp,
  password: string,
  hash: (pw: string) => string,
): string[] {
  const defs: Array<[string, string[], string]> = [
    ["demo-coordinator", ["programme_coordinator"], "C1"],
    ["demo-sysadmin", ["institution_admin", "system_admin"], "AD1"],
  ];
  for (const [username, roles, actorId] of defs)
    if (!app.store.get(C.users, username))
      app.store.put(C.users, username, {
        username,
        roles,
        actorId,
        passwordHash: hash(password),
        mfa: null,
        createdAt: app.rt.clock().toISOString(),
      });
  return defs.map((d) => d[0]);
}
