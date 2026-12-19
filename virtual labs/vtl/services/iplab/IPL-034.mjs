import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
import { trace, defaultRouters } from "./IPL-008.mjs";
export default svc({
  id: "IPL-034",
  lab: "IPLAB",
  title: "Network acceptance test runner",
  summary:
    "Runs an acceptance test plan (reachability and isolation requirements) against the router configs and issues a signed pass/fail evidence record.",
  fields: [
    f("routers", "json", defaultRouters),
    f("tests", "json", [
      {
        id: "AT-01",
        from: "R1",
        to: "192.168.3.1",
        expect: "reach",
        desc: "Site A reaches Site C LAN",
      },
      {
        id: "AT-02",
        from: "R3",
        to: "192.168.1.1",
        expect: "reach",
        desc: "Site C reaches Site A LAN",
      },
      {
        id: "AT-03",
        from: "R3",
        to: "8.8.8.8",
        expect: "blocked",
        desc: "Site C has no internet route",
      },
      {
        id: "AT-04",
        from: "R2",
        to: "192.168.9.1",
        expect: "reach",
        desc: "Unknown subnet (should fail)",
      },
    ]),
    f("tester", "text", "student1"),
  ],
  run(i, ctx) {
    const res = i.tests.map((t) => {
      const r = trace(i.routers, t.from, t.to),
        got = r.reached ? "reach" : "blocked";
      return {
        id: t.id,
        desc: t.desc,
        expect: t.expect,
        actual: got,
        pass: got === t.expect,
        evidence: r.verdict,
        path: r.path,
      };
    });
    const pass = res.filter((r) => r.pass).length,
      body = { tester: i.tester, results: res, at: (ctx?.now?.() || new Date()).toISOString() };
    return {
      summary: {
        total: res.length,
        passed: pass,
        failed: res.length - pass,
        accepted: pass === res.length,
      },
      results: res,
      evidenceHash: sha(JSON.stringify(res)),
      note: "Evidence hash covers the result set; store with EVL-005 for tamper evidence.",
    };
  },
});
