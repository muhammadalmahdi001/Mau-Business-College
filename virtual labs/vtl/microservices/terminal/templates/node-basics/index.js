const fs = require("node:fs/promises");
const { mean, median, histogram } = require("./stats");

async function main() {
  const text = await fs.readFile(__dirname + "/numbers.txt", "utf8");
  const xs = text.split(/\s+/).filter(Boolean).map(Number);
  console.log("count", xs.length, "mean", mean(xs).toFixed(2), "median", median(xs));
  for (const [bucket, n] of Object.entries(histogram(xs, 10)))
    console.log(String(bucket).padStart(3), "#".repeat(n));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
