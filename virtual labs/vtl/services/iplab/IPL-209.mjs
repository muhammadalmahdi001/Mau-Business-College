import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "IPL-209",
  lab: "IPLAB",
  title: "NTP clock offset & delay: four-timestamp maths, clock filter and drift estimate",
  summary:
    "For each NTP exchange computes offset = ((t1-t0)+(t2-t3))/2 and round-trip delay = (t3-t0)-(t2-t1), applies the minimum-delay clock filter per server, ranks servers by root distance, estimates local clock drift in ppm by regression of offset over time and flags asymmetric paths that bias the offset.",
  fields: [
    f("samples", "json", [
      {
        server: "ntp-a",
        stratum: 2,
        rootDelayMs: 10,
        at: 0,
        t0: 1000,
        t1: 1062,
        t2: 1063,
        t3: 1025,
      },
      {
        server: "ntp-a",
        stratum: 2,
        rootDelayMs: 10,
        at: 64000,
        t0: 65000,
        t1: 65090,
        t2: 65091,
        t3: 65031,
      },
      {
        server: "ntp-a",
        stratum: 2,
        rootDelayMs: 10,
        at: 128000,
        t0: 129000,
        t1: 129120,
        t2: 129121,
        t3: 129041,
      },
      {
        server: "ntp-b",
        stratum: 3,
        rootDelayMs: 40,
        at: 0,
        t0: 1000,
        t1: 1040,
        t2: 1041,
        t3: 1081,
      },
      {
        server: "ntp-b",
        stratum: 3,
        rootDelayMs: 40,
        at: 64000,
        t0: 65000,
        t1: 65240,
        t2: 65241,
        t3: 65481,
      },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.samples) && i.samples.length >= 2, "need >= 2 samples");
    const S = i.samples.map((s) => {
        need(
          [s.t0, s.t1, s.t2, s.t3].every(Number.isFinite) && s.t3 >= s.t0 && s.t2 >= s.t1,
          `sample ${s.server}: timestamps inconsistent (t3>=t0, t2>=t1)`,
        );
        const offset = (s.t1 - s.t0 + (s.t2 - s.t3)) / 2,
          delay = s.t3 - s.t0 - (s.t2 - s.t1);
        return {
          ...s,
          offsetMs: round(offset, 2),
          delayMs: delay,
          errorBoundMs: round(delay / 2, 2),
        };
      }),
      by = {};
    for (const s of S) (by[s.server] ||= []).push(s);
    const servers = Object.entries(by)
      .map(([name, L]) => {
        const best = [...L].sort((a, b) => a.delayMs - b.delayMs)[0],
          rootDist = round(best.rootDelayMs / 2 + best.delayMs / 2 + 0, 2);
        let ppm = null;
        if (L.length >= 2) {
          const xs = L.map((x) => x.at / 1000),
            ys = L.map((x) => x.offsetMs),
            mx = xs.reduce((a, b) => a + b) / xs.length,
            my = ys.reduce((a, b) => a + b) / ys.length,
            den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
          ppm = den
            ? round((xs.reduce((s, x, k) => s + (x - mx) * (ys[k] - my), 0) / den) * 1000, 2)
            : null;
        }
        return {
          server: name,
          stratum: best.stratum,
          filterPickedSampleAt: best.at,
          offsetMs: best.offsetMs,
          delayMs: best.delayMs,
          rootDistanceMs: rootDist,
          driftPpm: ppm,
          maxOffsetErrorMs: round(best.delayMs / 2, 2),
          asymmetryWarning:
            Math.abs(best.offsetMs) <= best.delayMs / 2
              ? "offset is within delay/2: indistinguishable from path asymmetry, do not correct it"
              : null,
        };
      })
      .sort((a, b) => a.rootDistanceMs - b.rootDistanceMs);
    return {
      samples: S.map((s) => ({
        server: s.server,
        at: s.at,
        offsetMs: s.offsetMs,
        delayMs: s.delayMs,
      })),
      servers,
      selected: servers[0].server,
      correctionToApplyMs: -servers[0].offsetMs,
      advice:
        Math.abs(servers[0].offsetMs) > 128
          ? "offset > 128 ms: step the clock (ntpd refuses to slew this much)"
          : "offset small: slew the clock gradually, never step it backwards under running services",
    };
  },
});
