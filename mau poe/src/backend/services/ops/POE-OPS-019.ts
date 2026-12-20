import { defineService } from "../../core/service";
import {
  bySize,
  expect,
  expectEq,
  runProbe,
  type Profile,
  type ProbeReport,
} from "../../core/probe";
import { ACTORS, A, httpService, percentile, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";
import type { PortfolioDoc, ReviewDoc } from "../../runtime/domain";

/**
 * Concurrent portfolio access test. Builds a throw-away instance with many learners, starts its real HTTP server and hits it from many
 * simultaneous clients, checking the things that go wrong under contention rather than just "it answered":
 *  - every learner reads only their own portfolio, even while others are being read at the same time;
 *  - the same load aimed at somebody else's portfolio is refused every single time (no leak under load);
 *  - many clients racing to submit the SAME portfolio produce exactly one winner, one history entry and one event;
 *  - a burst of submissions for different portfolios yields one independent assessor each without any assessor going over capacity;
 *  - afterwards the audit chain still verifies and event numbers are unique and gap-free.
 * It reports the latencies it measured. Those numbers describe this run on this machine only: they are not a validated production limit (POE-OPS-025).
 */
export default defineService<{ profile?: Profile }, ProbeReport>(
  {
    code: "POE-OPS-019",
    name: "Test concurrent portfolio access",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (i, ctx) =>
    runProbe(
      ctx,
      {
        code: "POE-OPS-019",
        title: "Concurrent portfolio access",
        profile: i.profile,
        scratch: { demo: false, devActor: true },
      },
      async (p, s, profile) => {
        const sc = s as Scratch;
        const learners = bySize(profile, 12, 60, 300);
        const perLearner = bySize(profile, 5, 10, 20);
        const racers = bySize(profile, 20, 60, 200);
        const trainer = "T1";
        const ids = Array.from({ length: learners }, (_, k) => k + 1);
        const now = sc.clock.now.toISOString();
        sc.rt.store.put(C.staff, trainer, {
          id: trainer,
          name: "Tom Trainer",
          roles: ["trainer"],
          active: true,
          capacity: 500,
          programmes: ["PRG1"],
        });
        const assessorCount = Math.ceil(learners / 8) + 1; // capacity 8 each, so the burst is satisfiable only if assignment spreads work correctly
        for (let k = 1; k <= assessorCount; k++)
          sc.rt.store.put(C.staff, `A${k}`, {
            id: `A${k}`,
            name: `Assessor ${k}`,
            roles: ["internal_assessor"],
            active: true,
            capacity: 8,
            programmes: ["PRG1"],
          });
        for (const k of ids) {
          sc.rt.store.put(C.person, `L${k}`, {
            id: `L${k}`,
            name: `Learner ${k}`,
            kind: "student",
            registrationNo: `R-${k}`,
            programmeId: "PRG1",
          });
          sc.rt.store.put(C.portfolio, `P${k}`, {
            id: `P${k}`,
            learnerId: `L${k}`,
            registrationNo: `R-${k}`,
            programmeId: "PRG1",
            qualificationId: "Q1",
            curriculumVersion: "1",
            state: "active",
            unitIds: ["U1", "U2"],
            createdAt: now,
            trainerId: trainer,
            stateHistory: [],
          } satisfies PortfolioDoc);
        }
        const srv = await sc.listen();
        const lat: number[] = [];
        try {
          await p.check(
            `${learners * perLearner} simultaneous reads: every learner gets only their own portfolio`,
            async () => {
              const t0 = performance.now();
              const jobs: Array<Promise<void>> = [];
              for (const k of ids)
                for (let r = 0; r < perLearner; r++)
                  jobs.push(
                    httpService(srv.url, A(`L${k}`, "student"), "POE-AUTO-025", {
                      portfolioId: `P${k}`,
                    }).then((res) => {
                      lat.push(res.ms);
                      expect(res.status === 200, `learner L${k} got HTTP ${res.status}`);
                      expectEq(res.body?.data?.portfolioId, `P${k}`, `portfolio returned to L${k}`);
                    }),
                  );
              await Promise.all(jobs);
              const secs = (performance.now() - t0) / 1000;
              p.measure("readRequests", jobs.length);
              p.measure("readsPerSecond", jobs.length / secs);
              p.measure("readP50Ms", percentile(lat, 50));
              p.measure("readP95Ms", percentile(lat, 95));
              p.measure("readMaxMs", Math.max(...lat));
            },
          );
          await p.check(
            "the same load aimed at other learners' portfolios is refused every time",
            async () => {
              let leaked = 0,
                refused = 0;
              const jobs: Array<Promise<void>> = [];
              for (const k of ids)
                for (let r = 0; r < perLearner; r++) {
                  const other = (k % learners) + 1;
                  jobs.push(
                    httpService(srv.url, A(`L${k}`, "student"), "POE-AUTO-025", {
                      portfolioId: `P${other}`,
                    }).then((res) => {
                      if (res.status === 200) leaked++;
                      else if (res.status === 403) refused++;
                    }),
                  );
                }
              await Promise.all(jobs);
              expect(leaked === 0, `${leaked} cross-learner read(s) succeeded under load`);
              expect(
                refused === jobs.length,
                `only ${refused} of ${jobs.length} cross-learner reads were refused with 403`,
              );
              p.measure("crossReadsRefused", refused);
            },
          );
          await p.check(
            `${racers} clients racing to submit one portfolio: exactly one wins (with and without an expected version)`,
            async () => {
              const v0 = sc.rt.store.version(C.portfolio, "P1");
              const learner = A("L1", "student");
              const withVersion = await Promise.allSettled(
                Array.from({ length: racers }, () =>
                  sc.call(
                    "POE-CORE-010",
                    { portfolioId: "P1", to: "submitted", expectedVersion: v0 },
                    learner,
                  ),
                ),
              );
              const won = withVersion.filter((r) => r.status === "fulfilled").length;
              expectEq(won, 1, "winners when every racer names the version it saw");
              const rest = withVersion.filter(
                (r): r is PromiseRejectedResult => r.status === "rejected",
              );
              expect(
                rest.every(
                  (r) =>
                    typeof r.reason?.status === "number" &&
                    r.reason.status >= 400 &&
                    r.reason.status < 500,
                ),
                "every loser got a clean 4xx refusal, not a crash",
              );
              const blind = await Promise.allSettled(
                Array.from({ length: racers }, () =>
                  sc.call(
                    "POE-CORE-010",
                    { portfolioId: "P2", to: "submitted" },
                    A("L2", "student"),
                  ),
                ),
              );
              expectEq(
                blind.filter((r) => r.status === "fulfilled").length,
                1,
                "winners when racers do not name a version",
              );
              for (const id of ["P1", "P2"]) {
                const doc = sc.rt.store.get<PortfolioDoc>(C.portfolio, id)!;
                expectEq(
                  doc.stateHistory.filter((h) => h.to === "submitted").length,
                  1,
                  `${id} history entries for 'submitted'`,
                );
              }
              const evs = sc.rt.bus
                .since(0, 100000)
                .filter(
                  (e) =>
                    e.type === "portfolio.submitted" && ["P1", "P2"].includes(e.data?.portfolioId),
                );
              expectEq(evs.length, 2, "'portfolio.submitted' events for the two raced portfolios");
              p.measure("racers", racers);
              p.measure("raceLosersRefused", racers - 1);
            },
          );
          await p.check(
            `burst of ${learners - 2} further submissions: one independent assessor each, nobody over capacity`,
            async () => {
              await sc.settle();
              const rest = ids.filter((k) => k > 2);
              await Promise.all(
                rest.map((k) =>
                  sc.call(
                    "POE-CORE-010",
                    { portfolioId: `P${k}`, to: "submitted" },
                    A(`L${k}`, "student"),
                  ),
                ),
              );
              for (let r = 0; r < 12; r++) {
                const out = await sc.settle();
                if (!out.jobs) break;
              }
              const reviews = sc.rt.store.list<ReviewDoc>(C.review).map((x) => x.doc);
              const byPortfolio = new Map<string, number>();
              for (const r of reviews)
                byPortfolio.set(r.portfolioId, (byPortfolio.get(r.portfolioId) ?? 0) + 1);
              for (const k of ids)
                expectEq(byPortfolio.get(`P${k}`) ?? 0, 1, `reviews opened for P${k}`);
              const load = new Map<string, number>();
              for (const r of reviews)
                if (r.status === "open") load.set(r.assessorId, (load.get(r.assessorId) ?? 0) + 1);
              for (const [a, n] of load)
                expect(n <= 8, `assessor ${a} holds ${n} open reviews, capacity is 8`);
              expect(
                reviews.every((r) => r.assessorId !== trainer),
                "the learner's trainer was never chosen as assessor (independence)",
              );
              p.measure("reviewsOpened", reviews.length);
              p.measure("assessorsUsed", load.size);
              p.measure("busiestAssessorLoad", Math.max(...load.values()));
            },
          );
          await p.check(
            "after the load: audit chain verifies and event numbers are unique and gap-free",
            async () => {
              const v = await sc.call<{ ok?: boolean; valid?: boolean; problems?: unknown[] }>(
                "POE-AUD-018",
                { op: "verify" },
                ACTORS.admin,
              );
              expect(
                (v.ok ?? v.valid) !== false && !v.problems?.length,
                `audit chain verification reported problems: ${JSON.stringify(v).slice(0, 200)}`,
              );
              const seqs = sc.rt.bus.since(0, 1_000_000).map((e) => e.seq);
              for (let k = 1; k < seqs.length; k++)
                expect(
                  seqs[k] === seqs[k - 1] + 1,
                  `event numbers jump from ${seqs[k - 1]} to ${seqs[k]}`,
                );
              p.measure("eventsRecorded", seqs.length);
            },
          );
        } finally {
          await srv.stop();
        }
        p.measure("heapUsedMB", process.memoryUsage().heapUsed / 1048576);
        p.note(
          'Measured in one Node process on this machine against an in-memory store. These figures describe this run only; they are not a validated production concurrency limit (POE-OPS-025). Repeat with profile "heavy" on production-like hardware before quoting any limit.',
        );
      },
    ),
);
