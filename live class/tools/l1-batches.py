# Lists the sentences passed to lt() in the older screens that still have no Kiswahili, grouped by file, in priority order.
import re,json,sys,glob,os
root='frontend/js'
sw=open(f'{root}/locales/learn-sw.js').read()
have=set(json.loads(m.group(1)) for m in re.finditer(r'^  (".*"): ".*",$',sw,re.M))
ORDER=['views/schedule.js','views/results.js','views/attendance.js','views/class-summary.js','views/feedback.js','views/home.js','views/join.js','views/ready.js','views/replays.js','views/notifications.js','views/account.js','views/help.js','views/login.js','views/register.js','layout/','shared/','views/class-create.js','views/class-detail.js','views/tools.js','views/reports.js','views/audit.js','room/','views/classroom.js','views/admin/']
files=[f for f in glob.glob(f'{root}/views/*.js')+glob.glob(f'{root}/views/admin/*.js')+glob.glob(f'{root}/room/*.js')+glob.glob(f'{root}/layout/*.js')+glob.glob(f'{root}/shared/*.js')]
def prio(f):
    r=os.path.relpath(f,root)
    for i,o in enumerate(ORDER):
        if r==o or (o.endswith('/') and r.startswith(o)): return (i,r)
    return (99,r)
pat=re.compile(r"\blt\(\s*'((?:[^'\\]|\\.)*)'")
seen=set(); out=[]
for f in sorted(files,key=prio):
    r=os.path.relpath(f,root)
    if r.startswith('views/learn'): continue
    for m in pat.finditer(open(f).read()):
        k=m.group(1).replace("\\'","'").replace('\\\\','\\').replace('\\n','\n')
        if k in have or k in seen: continue
        seen.add(k); out.append((r,k))
start=int(sys.argv[1]); n=int(sys.argv[2])
print(len(out),'missing in total')
for r,k in out[start:start+n]: print(json.dumps(k,ensure_ascii=False))
