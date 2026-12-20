import { defineService } from "../../core/service";
/** Integrity check for a simulated inventory/purchasing exercise: closing stock must equal opening + purchases - issues, and purchases need a matching order. */
export default defineService<
  {
    items: Array<{
      sku: string;
      opening: number;
      purchases: number;
      issues: number;
      closing: number;
      unitCost?: number;
    }>;
    orders: Array<{ id: string; sku: string; qtyOrdered: number; qtyReceived: number }>;
  },
  {
    problems: string[];
    closingValue: number;
    orderVariances: Array<{ id: string; ordered: number; received: number }>;
    consistent: boolean;
  }
>(
  {
    code: "POE-VBL-010",
    name: "Link inventory and purchasing exercises to relevant competencies",
    roles: "any",
  },
  ({ items, orders }) => {
    const problems: string[] = [];
    let value = 0;
    for (const i of items) {
      const exp = i.opening + i.purchases - i.issues;
      if (exp !== i.closing)
        problems.push(`${i.sku}: closing ${i.closing} but opening+purchases-issues = ${exp}`);
      if (i.closing < 0) problems.push(`${i.sku}: negative stock`);
      value += i.closing * (i.unitCost ?? 0);
      const rec = orders.filter((o) => o.sku === i.sku).reduce((a, o) => a + o.qtyReceived, 0);
      if (i.purchases !== rec)
        problems.push(`${i.sku}: purchases ${i.purchases} differ from goods received ${rec}`);
    }
    return {
      problems,
      closingValue: Math.round(value * 100) / 100,
      orderVariances: orders
        .filter((o) => o.qtyOrdered !== o.qtyReceived)
        .map((o) => ({ id: o.id, ordered: o.qtyOrdered, received: o.qtyReceived })),
      consistent: !problems.length,
    };
  },
);
