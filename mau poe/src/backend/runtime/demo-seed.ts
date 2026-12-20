import { deflateSync } from "node:zlib";
import type { PoeApp } from "./app";
import { C, C2 } from "./collections";
import type { EvidenceDoc, PortfolioDoc } from "./domain";

const crc32 = (b: Uint8Array) => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
};
const chunk = (t: string, d: Uint8Array) => {
  const out = Buffer.alloc(12 + d.length);
  out.writeUInt32BE(d.length, 0);
  out.write(t, 4, "latin1");
  Buffer.from(d).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + d.length)), 8 + d.length);
  return out;
};
/** A real, valid PNG of the given size (flat colour) so the media probes and scanners have something genuine to read. */
export function makePng(w = 640, h = 480, shade = 120): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, shade);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0; // filter byte 0 per scanline
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

/**
 * Loads a small but real set of records so a fresh install can be explored and the console's panels have something to act on: one programme with two units and four criteria, two learners, an assessor, a trainer,
 * and portfolio P1 holding one genuinely uploaded and scanned photograph (evidence E1). Safe to run more than once. Never used in production start-up unless POE_SEED_DEMO=1.
 */
export async function seedDemo(app: PoeApp): Promise<{ portfolioId: string; evidenceId: string }> {
  const { store } = app.rt;
  const now = app.rt.clock().toISOString();
  store.put(C.person, "L1", {
    id: "L1",
    name: "Amina Learner",
    email: "amina@example.test",
    kind: "student",
    registrationNo: "R-1",
    programmeId: "PRG1",
  });
  store.put(C.person, "L2", {
    id: "L2",
    name: "Brian Learner",
    email: "brian@example.test",
    kind: "student",
    registrationNo: "R-2",
    programmeId: "PRG1",
  });
  store.put(C.staff, "A1", {
    id: "A1",
    name: "Asha Assessor",
    roles: ["internal_assessor"],
    active: true,
    capacity: 8,
    programmes: ["PRG1"],
    email: "asha@example.test",
  });
  store.put(C.staff, "T1", {
    id: "T1",
    name: "Tom Trainer",
    roles: ["trainer"],
    active: true,
    capacity: 30,
    programmes: ["PRG1"],
    email: "tom@example.test",
  });
  store.put(C.staff, "V1", {
    id: "V1",
    name: "Vera Verifier",
    roles: ["internal_verifier"],
    active: true,
    capacity: 20,
    programmes: ["PRG1"],
    email: "vera@example.test",
  });
  for (const u of [
    { id: "U1", code: "U-101", title: "Measure and mark out", programmeId: "PRG1" },
    { id: "U2", code: "U-102", title: "Cut and join timber", programmeId: "PRG1" },
  ])
    store.put(C2.units, u.id, u);
  for (const c of [
    { id: "C1", unitId: "U1", code: "1.1", text: "Takes accurate measurements", mandatory: true },
    { id: "C2", unitId: "U1", code: "1.2", text: "Marks out to the drawing", mandatory: true },
    { id: "C3", unitId: "U2", code: "2.1", text: "Cuts to the line", mandatory: true },
    { id: "C4", unitId: "U2", code: "2.2", text: "Observes workshop safety", mandatory: true },
  ])
    store.put(C2.criteria, c.id, c);
  if (!store.get(C.portfolio, "P1"))
    store.put(C.portfolio, "P1", {
      id: "P1",
      learnerId: "L1",
      registrationNo: "R-1",
      programmeId: "PRG1",
      qualificationId: "Q1",
      curriculumVersion: "1",
      state: "active",
      unitIds: ["U1", "U2"],
      createdAt: now,
      trainerId: "T1",
      stateHistory: [],
    } satisfies PortfolioDoc);
  if (store.get(C.evidence, "E1")) return { portfolioId: "P1", evidenceId: "E1" };
  const res: any = await app.rt.call(
    "POE-EVID-001",
    {
      portfolioId: "P1",
      title: "Measuring a plank at the bench",
      filename: "bench.png",
      mime: "image/png",
      bytes: makePng(),
      altText: "Learner measuring a plank on a workbench with a tape",
      collectedAt: now,
      criterionIds: ["C1"],
    },
    { id: "L1", roles: ["student"] },
  );
  if (!res.evidenceId) throw new Error(`demo upload failed: ${JSON.stringify(res.problems)}`);
  // Give the first evidence item the fixed id E1 so documentation and examples can refer to it.
  const doc = store.get<EvidenceDoc>(C.evidence, res.evidenceId)!;
  store.put(C.evidence, "E1", { ...doc, id: "E1" });
  store.delete(C.evidence, res.evidenceId);
  for (const m of store.list<{ evidenceId?: string }>(C.fileMeta))
    if (m.doc.evidenceId === res.evidenceId)
      store.put(C.fileMeta, m.id, { ...m.doc, evidenceId: "E1" });
  return { portfolioId: "P1", evidenceId: "E1" };
}

/** Demo sign-in accounts. The learner and assessor accounts act as the seeded records L1 and A1, so what they see and may do is real. */
export function seedDemoUsers(
  app: PoeApp,
  password: string,
  hash: (pw: string) => string,
): string[] {
  const defs: Array<[string, string[], string | undefined]> = [
    [
      "demo-admin",
      ["system_admin", "institution_admin", "registrar", "qa_officer", "programme_coordinator"],
      undefined,
    ],
    ["demo-learner", ["student"], "L1"],
    ["demo-assessor", ["internal_assessor"], "A1"],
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
