# usage: python3 tools/add-sw.py file.json  (a JSON object of English -> Kiswahili); merges into learn-sw.js, sorted.
import json,sys,re
p='frontend/js/locales/learn-sw.js'
s=open(p).read()
head,body=s.split('export default {\n',1)
body=body.rsplit('};',1)[0]
cur={}
for m in re.finditer(r'^  (".*"): (".*"),\n',body,re.M):
    cur[json.loads(m.group(1))]=json.loads(m.group(2))
cur.update(json.load(open(sys.argv[1])))
out=head+'export default {\n'+''.join('  %s: %s,\n'%(json.dumps(k,ensure_ascii=False),json.dumps(v,ensure_ascii=False)) for k,v in sorted(cur.items()))+'};\n'
open(p,'w').write(out); print(len(cur),'entries')
