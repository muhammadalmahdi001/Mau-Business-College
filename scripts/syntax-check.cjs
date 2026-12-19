const ts=require(process.argv[2]);// usage: node scripts/syntax-check.cjs <path to typescript/lib/typescript.js> file1.ts file2.tsx ...  (parse-only check, for when node_modules is absent; find it with: find / -name typescript.js -path "*typescript/lib*")
const fs=require("fs");let bad=0;
for(const f of process.argv.slice(3)){const src=fs.readFileSync(f,"utf8");const k=f.endsWith("x")?ts.ScriptKind.TSX:ts.ScriptKind.TS;
const sf=ts.createSourceFile(f,src,ts.ScriptTarget.ES2022,true,k);const d=sf.parseDiagnostics||[];
if(d.length){bad++;console.log(f,d.slice(0,3).map(x=>ts.flattenDiagnosticMessageText(x.messageText,"\n")+"@"+sf.getLineAndCharacterOfPosition(x.start).line).join(" | "));}}
console.log("files checked",process.argv.length-3,"with syntax errors",bad);
