// B9: run one function from a lib once against the live DB (used by browser proofs for jobs that are normally scheduled).
const [mod, fn] = process.argv.slice(2);
const m: any = await import(`../src/lib/${mod}.js`);
console.log(JSON.stringify(await m[fn]()));
process.exit(0);
