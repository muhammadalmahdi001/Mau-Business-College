import { spawn } from "node:child_process";
// Process-level sandbox for student JavaScript: separate node process, Node permission model (no fs / child_process / worker / addons),
// stripped env, heap cap, wall-clock kill, vm timeout for sync loops, output cap. NOT a substitute for container isolation in production
// (see docs/API_AND_DATA_MODEL.md > Sandbox hardening).
const WRAPPER = `
const vm=require('node:vm');let buf='';process.stdin.on('data',d=>buf+=d).on('end',()=>{
const job=JSON.parse(buf),out=[],t0=Date.now();let total=0;
const log=(...a)=>{const s=a.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' ');total+=s.length;if(total<20000)out.push(s)};
const ctx=vm.createContext({console:{log,error:log,warn:log,info:log},Math,JSON,Date,Array,Object,String,Number,Boolean,Map,Set,RegExp,Error,parseInt,parseFloat,isNaN,Symbol,Promise},{codeGeneration:{strings:false,wasm:false}});
const res={stdout:[],results:[],error:null};
try{vm.runInContext(job.code,ctx,{timeout:job.timeoutMs,filename:'student.js'})}catch(e){res.error=String(e&&e.message||e);res.errorName=e&&e.name}
if(!res.error)for(const c of job.calls||[]){const r={fn:c.fn};try{const fn=vm.runInContext('typeof '+c.fn+'==="function"?'+c.fn+':undefined',ctx);if(!fn)throw new Error('function '+c.fn+' is not defined');
 const v=vm.runInContext('(function(){return JSON.stringify(__f.apply(null,__a))})',vm.createContext({__f:fn,__a:c.args}),{timeout:job.timeoutMs});r.value=undefined;
 ctx.__f=fn;ctx.__a=JSON.parse(JSON.stringify(c.args));const s=vm.runInContext('JSON.stringify(__f.apply(null,__a))',ctx,{timeout:job.timeoutMs});r.value=s===undefined?undefined:JSON.parse(s);r.ok=true}catch(e){r.ok=false;r.error=String(e&&e.message||e)}res.results.push(r)}
res.stdout=out;res.ms=Date.now()-t0;process.stdout.write(JSON.stringify(res))});`;
export function runJs({ code, calls = [], timeoutMs = 1500, memMb = 64 }) {
  return new Promise((resolve) => {
    const t0 = Date.now(),
      args = ["--permission", `--max-old-space-size=${memMb}`, "-e", WRAPPER];
    const p = spawn(process.execPath, args, { env: {}, cwd: "/", stdio: ["pipe", "pipe", "pipe"] });
    let out = "",
      err = "",
      done = false;
    const fin = (o) => {
      if (!done) {
        done = true;
        clearTimeout(kill);
        resolve({ ...o, wallMs: Date.now() - t0 });
      }
    };
    const kill = setTimeout(() => {
      p.kill("SIGKILL");
      fin({
        status: "timeout",
        stdout: [],
        results: [],
        error: `Killed after ${timeoutMs + 800} ms wall-clock limit`,
      });
    }, timeoutMs + 800);
    p.stdout.on("data", (d) => {
      out += d;
      if (out.length > 2e6) p.kill("SIGKILL");
    });
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (c) => {
      try {
        const r = JSON.parse(out);
        fin({ status: r.error ? (/timed out/i.test(r.error) ? "timeout" : "error") : "ok", ...r });
      } catch {
        fin({
          status: /heap|memory/i.test(err) ? "out-of-memory" : "crashed",
          stdout: [],
          results: [],
          error: (
            err.split("\n").find((l) => /Error|memory|heap/i.test(l)) || `exit code ${c}`
          ).slice(0, 300),
        });
      }
    });
    p.stdin.on("error", () => {});
    p.stdin.end(JSON.stringify({ code, calls, timeoutMs }));
  });
}
export const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
