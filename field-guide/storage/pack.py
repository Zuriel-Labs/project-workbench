#!/usr/bin/env python3
"""Build content-addressed 4MiB packs; append never rewrites old capture assets."""
import argparse,hashlib,json,re
from pathlib import Path
MAX=4*1024*1024; MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}
sha=lambda b:hashlib.sha256(b).hexdigest()
canonical=lambda x:json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
def build(src,out,parent=None):
    src=Path(src).resolve();out=Path(out).resolve()
    if src==out or src in out.parents:raise ValueError('Output must not be inside published assets')
    old={};packs={};groups=[];parent_scope=None
    if parent:
        p=json.loads(Path(parent).read_bytes());m=p['manifest']
        assert p['sha256']==sha(canonical(m));old={**m['old_paths'],**m['new_paths']};packs=dict(m['packs']);groups=list(m['groups']);parent_scope={'sha256':p['sha256'],'groups':len(groups)}
        assert set(h for g in groups for h in g)==set(packs)
    baseline=len(groups);content={e['sha256']:e for e in old.values()};out.mkdir(parents=True,exist_ok=True);(out/'packs').mkdir(exist_ok=True)
    added=[];mapping={};buf=bytearray();pending=[]
    def store(b):
        h=sha(b)
        if h in packs:assert packs[h]['bytes']==len(b);return h
        file=out/'packs'/('pack-'+h+'.bin');file.write_bytes(b);packs[h]={'bytes':len(b)};added.append(h);return h
    def flush():
        nonlocal buf,pending
        if pending:
            h=store(bytes(buf))
            for digest,offset,n,mime in pending:content[digest]={'pack':h,'offset':offset,'bytes':n,'sha256':digest,'mime':mime}
        buf=bytearray();pending=[]
    for f in sorted(src.rglob('*')):
        if f.is_symlink():raise ValueError('Symlink rejected')
        if not f.is_file():continue
        path='/'+f.relative_to(src).as_posix()
        if not re.fullmatch(r'/[A-Za-z0-9._/-]+',path) or any(s in ('','.','..') for s in path[1:].split('/')):raise ValueError('Invalid path')
        mime=MIME.get(f.suffix.lower());n=f.stat().st_size
        if not mime or not 0<n<=2*MAX or (n>MAX and not re.fullmatch(r'/(guide-index|reference-catalog)-[a-f0-9]{12}\.gzip-base64\.txt',path)):raise ValueError('Unsupported asset '+path)
        b=f.read_bytes();d=sha(b);mapping[path]=(d,mime)
        if d in content or any(d==e[0] for e in pending):continue
        if n>MAX:
            flush();parts=[]
            for at in range(0,n,MAX):
                part=b[at:at+MAX];parts.append({'pack':store(part),'offset':0,'bytes':len(part),'sha256':sha(part)})
            content[d]={'parts':parts,'bytes':n,'sha256':d,'mime':mime}
        else:
            if len(buf)+n>MAX:flush()
            pending.append((d,len(buf),n,mime));buf.extend(b)
    flush();new={path:{**content[d],'mime':mime} for path,(d,mime) in mapping.items()}
    assert '/index.html' in new
    for path,entry in old.items():
        if path.startswith('/captures/') and new.get(path)!=entry:raise ValueError('Historical capture removed or overwritten: '+path)
    groups+= [added[i:i+12] for i in range(0,len(added),12)]
    m={'schema':1,'parent':parent_scope,'old_paths':old,'new_paths':new,'packs':packs,'groups':groups,'baseline_groups':baseline}
    record={'manifest':m,'sha256':sha(canonical(m))};(out/'manifest.json').write_bytes(canonical(record))
    print('Verified plan:',len(new),'paths;',len(added),'new packs;',len(packs),'total packs')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('src');p.add_argument('out');p.add_argument('--parent');a=p.parse_args();build(a.src,a.out,a.parent)
