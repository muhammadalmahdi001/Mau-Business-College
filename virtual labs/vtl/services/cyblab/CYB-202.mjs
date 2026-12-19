import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { pbkdf2Sync, scryptSync, randomBytes } from "node:crypto";
const time = (fn) => {
  const t = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - t) / 1e6;
};
export default svc({
  id: "CYB-202",
  lab: "CYBLAB",
  title:
    "Password-hashing cost calibrator: PBKDF2 / scrypt timing on this machine & attacker economics",
  summary:
    "Measures how long PBKDF2-HMAC-SHA256 and scrypt actually take on this server, scales the iteration count to a target login time, compares it with the OWASP minimum parameters, and estimates how long an attacker with a stated hardware speed-up needs to exhaust a password space of given entropy.",
  fields: [
    f("targetMs", "number", 250),
    f("calibrationIterations", "number", 50000),
    f("scryptLog2N", "number", 14),
    f("passwordEntropyBits", "number", 40),
    f("attackerSpeedup", "number", 10000, "attacker rig vs this server"),
    f("owaspPbkdf2Iterations", "number", 600000),
    f("owaspScryptLog2N", "number", 17),
  ],
  run(i) {
    need(
      i.targetMs >= 10 &&
        i.targetMs <= 5000 &&
        i.calibrationIterations >= 1000 &&
        i.calibrationIterations <= 300000 &&
        i.scryptLog2N >= 10 &&
        i.scryptLog2N <= 17 &&
        i.passwordEntropyBits >= 8 &&
        i.passwordEntropyBits <= 128 &&
        i.attackerSpeedup >= 1,
      "check ranges",
    );
    const salt = randomBytes(16);
    pbkdf2Sync("warmup", salt, 1000, 32, "sha256");
    const ms = Math.min(
        ...[0, 1, 2].map(() =>
          time(() => pbkdf2Sync("correct horse", salt, i.calibrationIterations, 32, "sha256")),
        ),
      ),
      perIter = ms / i.calibrationIterations,
      rec = Math.max(1000, Math.round(i.targetMs / perIter / 1000) * 1000),
      sMs = time(() =>
        scryptSync("correct horse", salt, 32, {
          N: 2 ** i.scryptLog2N,
          r: 8,
          p: 1,
          maxmem: 256 * 1024 * 1024,
        }),
      ),
      owaspMs = perIter * i.owaspPbkdf2Iterations,
      guesses = 2 ** (i.passwordEntropyBits - 1),
      perGuessSec = (rec * perIter) / 1000 / i.attackerSpeedup,
      years = (guesses * perGuessSec) / 31557600;
    return {
      pbkdf2: {
        measuredMsForCalibration: round(ms, 2),
        msPerIteration: +perIter.toPrecision(4),
        recommendedIterationsForTarget: rec,
        expectedLoginMs: round(rec * perIter, 0),
        owaspMinimumIterations: i.owaspPbkdf2Iterations,
        owaspMinimumTakesMs: round(owaspMs, 0),
        meetsOwaspMinimum: rec >= i.owaspPbkdf2Iterations,
      },
      scrypt: {
        log2N: i.scryptLog2N,
        memoryMiB: round((128 * 2 ** i.scryptLog2N * 8) / 1048576, 1),
        measuredMs: round(sMs, 1),
        owaspLog2N: i.owaspScryptLog2N,
        meetsOwasp: i.scryptLog2N >= i.owaspScryptLog2N,
      },
      attacker: {
        passwordEntropyBits: i.passwordEntropyBits,
        averageGuessesNeeded: guesses,
        secondsPerGuessWithSpeedup: +perGuessSec.toExponential(3),
        yearsToCrackOneAccountOnAverage: +years.toPrecision(3),
        verdict:
          years > 100
            ? "resistant at this parameter set"
            : years > 1
              ? "resists a casual attacker only"
              : "crackable quickly: raise entropy (length) or cost",
      },
      advice:
        "Prefer scrypt/Argon2id (memory-hard) where available; raise cost as hardware improves; always use a unique random salt per password. Timings vary by machine: re-run on the production server.",
    };
  },
});
