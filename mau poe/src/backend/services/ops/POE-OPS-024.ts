import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    claim: string;
    loadTests: Array<{
      id: string;
      concurrentUsers: number;
      passed: boolean;
      environment: string;
      runOn: string;
    }>;
  },
  { allowed: true; maxValidatedUsers: number }
>(
  {
    code: "POE-OPS-024",
    name: "Avoid claiming a concurrency limit has been validated without load-test results",
    roles: "any",
  },
  ({ claim, loadTests }) => {
    const passed = loadTests.filter((t) => t.passed && t.environment && t.runOn);
    const max = passed.reduce((m, t) => Math.max(m, t.concurrentUsers), 0);
    const nums = [
      ...claim.matchAll(
        /(\d[\d,]*)\s*(concurrent|simultaneous)?\s*(users|learners|students|sessions)/gi,
      ),
    ].map((m) => Number(m[1].replace(/,/g, "")));
    const isCap = /\b(support|handle|scale|capacity|concurren|simultaneous)/i.test(claim);
    if (isCap && nums.some((n) => n > max))
      throw forbidden(
        max
          ? `claim exceeds the highest passing load test (${max} concurrent users)`
          : "no passing load test on record; describe this as an unvalidated assumption",
      );
    return { allowed: true as const, maxValidatedUsers: max };
  },
);
