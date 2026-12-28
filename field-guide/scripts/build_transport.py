#!/usr/bin/env python3
"""Lossless hash-checked JSON transport used by the guide runtime."""
import base64,gzip,hashlib,json,re
from pathlib import Path
root=Path(__file__).resolve().parents[1]; out=root/'dist'
digests={}
for name in ('guide-index','reference-catalog'):
    source=(root/'data'/f'{name}.json').read_bytes()
    json.loads(source)
    encoded=base64.b64encode(gzip.compress(source,mtime=0))
    sha=lambda b: hashlib.sha256(b).hexdigest()
    filename=f'{name}-{sha(source)[:12]}.gzip-base64.txt'
    (out/filename).write_bytes(encoded)
    manifest={'format':'gzip-base64-utf8-v1','file':filename,'encodedBytes':len(encoded),'encodedSha256':sha(encoded),'bytes':len(source),'sha256':sha(source)}
    (out/f'{name}.gzip.json').write_text(json.dumps(manifest,indent=2)+'\n')
    digests[f'{name}.gzip.json']=sha((out/f'{name}.gzip.json').read_bytes())[:12]
    assert gzip.decompress(base64.b64decode((out/filename).read_bytes()))==source

# Retain the original renderer's content-addressed cache-busting contract.
source=out/'guide.js'; js=source.read_text()
digests['catalog-resolver.js']=sha((out/'catalog-resolver.js').read_bytes())[:12]
for name,digest in digests.items(): js=re.sub(re.escape(name)+r'(?:\?v=[0-9a-f]+)?',name+'?v='+digest,js)
source.write_text(js)
source=out/'index.html';html=source.read_text()
for name in ('guide.js','guide.css'): html=re.sub(re.escape(name)+r'(?:\?v=[0-9a-f]+)?',name+'?v='+sha((out/name).read_bytes())[:12],html)
source.write_text(html)
