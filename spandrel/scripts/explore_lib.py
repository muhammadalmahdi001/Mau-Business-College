import json, sys
from tests.sec_base import SecBase
def shape(v, d=0, maxd=4):
    if isinstance(v, dict):
        if d>=maxd: return "{...}"
        return {k: shape(x,d+1,maxd) for k,x in list(v.items())[:40]}
    if isinstance(v, list):
        return [shape(v[0],d+1,maxd), f"len={len(v)}"] if v else []
    if isinstance(v,(str,)): return "str:"+v[:30]
    return type(v).__name__+":"+str(v)[:20]
class X(SecBase):
    def runTest(self): pass
def boot():
    x=X(); x.setUp(); return x
def show(x, role, method, path, body=None, query=None):
    c=x.c[role]
    fn=getattr(c,method.lower())
    r=fn(path, body) if body is not None and method!="GET" else (fn(path, query=query) if query else fn(path))
    if method!="GET" and body is None: r=fn(path)
    j=r["json"]
    out = shape(j["data"]) if j and "data" in j else (j or r["raw"][:200])
    print(f"--- {method} {path} -> {r['status']}"); print(json.dumps(out,indent=None)[:1500])
    return r
