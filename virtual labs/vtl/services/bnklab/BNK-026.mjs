import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-026",
  lab: "BNKLAB",
  title: "Bank reconciliation & discrepancy investigation",
  summary:
    "Matches cashbook to bank statement by reference/amount, classifies outstanding cheques, deposits in transit, unrecorded charges/credits and suspected errors, and proves the adjusted balances agree.",
  fields: [
    f("bankBalance", "number", 249000),
    f("cashbookBalance", "number", 253600),
    f("bank", "json", [
      { ref: "CHQ101", amount: -12000 },
      { ref: "DEP501", amount: 50000 },
      { ref: "CHG", amount: -1500 },
      { ref: "DD-INS", amount: -8000 },
      { ref: "CHQ104", amount: -4500 },
    ]),
    f("cashbook", "json", [
      { ref: "CHQ101", amount: -12000 },
      { ref: "DEP501", amount: 50000 },
      { ref: "CHQ102", amount: -22000 },
      { ref: "DEP502", amount: 18000 },
      { ref: "CHQ104", amount: -5400 },
    ]),
  ],
  run(i) {
    const bank = i.bank.map((x) => ({ ...x, m: false })),
      book = i.cashbook.map((x) => ({ ...x, m: false })),
      matched = [],
      errors = [];
    for (const b of bank) {
      const c = book.find((x) => !x.m && x.ref === b.ref && x.amount === b.amount);
      if (c) {
        b.m = c.m = true;
        matched.push(b.ref);
      }
    }
    for (const b of bank)
      if (!b.m) {
        const c = book.find((x) => !x.m && x.ref === b.ref);
        if (c) {
          b.m = c.m = true;
          errors.push({
            ref: b.ref,
            bank: b.amount,
            cashbook: c.amount,
            difference: round(b.amount - c.amount, 2),
            likely:
              Math.abs(b.amount) % 9 === Math.abs(c.amount) % 9 &&
              String(Math.abs(b.amount)).length === String(Math.abs(c.amount)).length
                ? "transposition error"
                : "recording error",
          });
        }
      }
    const unBank = bank.filter((x) => !x.m),
      unBook = book.filter((x) => !x.m),
      outChq = unBook.filter((x) => x.amount < 0),
      dit = unBook.filter((x) => x.amount > 0),
      bankOnly = unBank,
      errAdj = sum(errors.map((e) => e.bank - e.cashbook));
    const adjBook = i.cashbookBalance + sum(bankOnly.map((x) => x.amount)) + errAdj,
      adjBank = i.bankBalance + sum(dit.map((x) => x.amount)) + sum(outChq.map((x) => x.amount));
    return {
      matched: matched.length,
      outstandingCheques: outChq.map(({ m, ...x }) => x),
      depositsInTransit: dit.map(({ m, ...x }) => x),
      bankItemsNotInCashbook: bankOnly.map(({ m, ...x }) => ({
        ...x,
        action: "Record in cashbook (charges, direct debits, interest)",
      })),
      amountDiscrepancies: errors.map((e) => ({ ...e, action: "Correct cashbook" })),
      adjustedCashbookBalance: round(adjBook),
      adjustedBankBalance: round(adjBank),
      reconciled: Math.abs(adjBook - adjBank) < 0.005,
      unexplainedDifference: round(adjBook - adjBank),
      banner: "SIMULATED statements and cashbook",
    };
  },
});
