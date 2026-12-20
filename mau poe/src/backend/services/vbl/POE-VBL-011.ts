import { defineService } from "../../core/service";
export default defineService<
  {
    bank: Array<{ id: string; date: string; amount: number }>;
    book: Array<{ id: string; date: string; amount: number }>;
    openingBank: number;
    openingBook: number;
    toleranceDays?: number;
  },
  {
    matched: Array<{ bankId: string; bookId: string }>;
    unmatchedBank: string[];
    unmatchedBook: string[];
    adjustedBankBalance: number;
    bookBalance: number;
    reconciled: boolean;
  }
>(
  {
    code: "POE-VBL-011",
    name: "Link bookkeeping and reconciliation outputs to relevant competencies",
    roles: "any",
  },
  ({ bank, book, openingBank, openingBook, toleranceDays = 5 }) => {
    const used = new Set<string>();
    const matched: Array<{ bankId: string; bookId: string }> = [];
    for (const b of bank) {
      const m = book.find(
        (x) =>
          !used.has(x.id) &&
          Math.round(x.amount * 100) === Math.round(b.amount * 100) &&
          Math.abs(Date.parse(x.date) - Date.parse(b.date)) / 86400000 <= toleranceDays,
      );
      if (m) {
        used.add(m.id);
        matched.push({ bankId: b.id, bookId: m.id });
      }
    }
    const mb = new Set(matched.map((m) => m.bankId));
    const ub = bank.filter((b) => !mb.has(b.id));
    const uk = book.filter((x) => !used.has(x.id));
    const r = (n: number) => Math.round(n * 100) / 100;
    const bankBal = openingBank + bank.reduce((a, b) => a + b.amount, 0);
    const bookBal = openingBook + book.reduce((a, b) => a + b.amount, 0);
    const adj =
      bankBal + uk.reduce((a, x) => a + x.amount, 0) - ub.reduce((a, x) => a + x.amount, 0);
    return {
      matched,
      unmatchedBank: ub.map((b) => b.id),
      unmatchedBook: uk.map((x) => x.id),
      adjustedBankBalance: r(adj),
      bookBalance: r(bookBal),
      reconciled: r(adj) === r(bookBal),
    };
  },
);
