const test = require("node:test");
const assert = require("node:assert");
const { mean, median, histogram } = require("./stats");
test("mean", () => assert.strictEqual(mean([2, 4, 6]), 4));
test("median odd and even", () => {
  assert.strictEqual(median([3, 1, 2]), 2);
  assert.strictEqual(median([1, 2, 3, 4]), 2.5);
});
test("histogram", () =>
  assert.deepStrictEqual(histogram([1, 5, 12, 19, 25], 10), { 0: 2, 10: 2, 20: 1 }));
