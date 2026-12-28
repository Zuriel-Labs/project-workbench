"""Verify manifest and reject local identity-bearing deployment artifacts."""
from hashlib import sha256
from pathlib import Path
import re, sys
root=Path(__file__).resolve().parents[1]
manifest=root/'MANIFEST.sha256'
if not manifest.is_file(): raise SystemExit('Missing MANIFEST.sha256')
expected={}
for line in manifest.read_text().splitlines():
    digest, path=line.split('  ',1)
    p=Path(path)
    if p.is_absolute() or '..' in p.parts or path in expected or not re.fullmatch('[a-f0-9]{64}',digest):
        raise SystemExit('Invalid manifest entry')
    expected[path]=digest
actual={p.relative_to(root).as_posix():p for p in root.rglob('*') if p.is_file() and p!=manifest}
if set(expected)!=set(actual): raise SystemExit('Package inventory differs from manifest')
for rel,p in actual.items():
    if p.is_symlink() or sha256(p.read_bytes()).hexdigest()!=expected[rel]: raise SystemExit(f'Hash or path failure: {rel}')
    if any(x in ('.git','node_modules','__pycache__') or x.startswith('.env') for x in p.relative_to(root).parts) or p.suffix in ('.db','.sqlite','.sqlite3','.log','.pem','.key') or rel in ('app/.openai/hosting.json','field-guide/.openai/hosting.json'):
        raise SystemExit(f'Unexpected nonportable file: {rel}')
    data=p.read_bytes()
    # Synthetic protocol fixtures use conspicuously repeated digits, never opaque private IDs.
    for match in re.findall(rb'(?:appgprj_|libfile_|Sentinel_)[a-f0-9]{32}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',data):
        if not match.startswith(b'Sentinel_11111111111111111111111111111111'):
            raise SystemExit(f'Unexpected identity/credential-shaped content: {rel}')
print(f'PASS: {len(expected)} exact files, portable paths and manifest')
