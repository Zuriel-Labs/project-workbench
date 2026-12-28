// Server-only private packed-storage migration. No external URLs, arbitrary keys, delete or generic upload.
export function makeGuideWorker({manifest:M,sha256:MANIFEST,getOwnerId},mode='seed'){
 const packPrefix='guide-v1/packs/',metaPrefix='guide-v1/manifest/'+MANIFEST+'/',anchorKey='guide-v1/owner-id-hash';
 const enc=new TextEncoder(),hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x)),b=>b.toString(16).padStart(2,'0')).join('');
 const header={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
 const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{...header,'Content-Type':'application/json; charset=utf-8'}});
 const text=(x,status=200)=>new Response(x,{status,headers:{...header,'Content-Type':'text/plain; charset=utf-8'}});
 const html=(x,status=200)=>new Response(x,{status,headers:{...header,'Content-Type':'text/html; charset=utf-8'}});
 const kpack=h=>packPrefix+h,krece=h=>metaPrefix+'verified-pack/'+h,kgroup=i=>metaPrefix+'verified-group/'+i,kseal=type=>metaPrefix+'seal/'+type;
 const allowed=(m,k)=>Object.hasOwn(m,k);
 const same=r=>r.headers.get('origin')===new URL(r.url).origin;
 const marker=async(b,k)=>{const o=await b.get(k);if(!o||!o.body)return null;try{return JSON.parse(await o.text())}catch{return null}};
 const immutable=async(b,k,val)=>{const data=JSON.stringify(val);const old=await marker(b,k);if(old)return JSON.stringify(old)===data;const result=await b.put(k,data,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'application/json'}});if(result)return true;const now=await marker(b,k);return now&&JSON.stringify(now)===data};
 async function auth(b,id,bind=false){const h=await hash(id),prev=await marker(b,anchorKey);if(prev)return prev.owner===h;if(!bind)return false;return immutable(b,anchorKey,{owner:h})}
 const inherited=new Set(M.parent?M.groups.slice(0,M.baseline_groups).flat():[]);
 const parentSeal=async b=>{if(!M.parent)return true;const val=await marker(b,'guide-v1/manifest/'+M.parent.sha256+'/seal/full');return JSON.stringify(val)===JSON.stringify({manifest:M.parent.sha256,type:'full',groups:M.parent.groups})};
 const expectedPack=h=>allowed(M.packs,h)&&!inherited.has(h)?M.packs[h]:null;
 const packReceipt=(h)=>({manifest:MANIFEST,pack:h,bytes:M.packs[h].bytes});
 async function receiptOK(b,h){if(inherited.has(h)){const p=await b.head(kpack(h));return await parentSeal(b)&&!!p&&p.size===M.packs[h].bytes&&p.customMetadata?.sha256===h}const receipt=await marker(b,krece(h));if(!receipt||JSON.stringify(receipt)!==JSON.stringify(packReceipt(h)))return false;const p=await b.head(kpack(h));return !!p&&p.size===M.packs[h].bytes&&p.customMetadata?.sha256===h}
 const groupReceipt=i=>({manifest:MANIFEST,index:i,packs:M.groups[i]});
 const sealReceipt=type=>({manifest:MANIFEST,type,groups:type==='baseline'?M.baseline_groups:M.groups.length});
 async function hasSeal(b,type){if(M.parent&&type==='baseline')return parentSeal(b);const s=await marker(b,kseal(type));return s&&JSON.stringify(s)===JSON.stringify(sealReceipt(type))}
 async function boundedBody(r,n){if(r.headers.get('content-type')!=='application/octet-stream')return null;const length=r.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==n))return null;const reader=r.body?.getReader();if(!reader)return null;const out=new Uint8Array(n);let cursor=0;try{while(true){const {done,value}=await reader.read();if(done)break;if(cursor+value.byteLength>n){await reader.cancel();return null}out.set(value,cursor);cursor+=value.byteLength}return cursor===n?out:null}finally{reader.releaseLock()}}
 async function upload(r,b,id,h){const expected=expectedPack(h);if(!expected||expected.bytes>4194304||!same(r)||r.headers.get('x-guide-manifest')!==MANIFEST)return json({error:'Exact same-origin manifest pack required.'},403);
  const existing=await marker(b,anchorKey);if(M.parent&&(!existing||!await parentSeal(b)))return json({error:'Prior sealed archive required.'},409);if(existing&&!await auth(b,id))return json({error:'Owner only.'},403);
  const bytes=await boundedBody(r,expected.bytes);if(!bytes||await hash(bytes)!==h)return json({error:'Pack bytes or digest do not match the exact manifest.'},422);
  if(!await auth(b,id,true))return json({error:'Owner only.'},403);
  if(await receiptOK(b,h))return json({verified:true,duplicate:true,sha256:h,bytes:expected.bytes});
  const old=await b.head(kpack(h));if(old&&(old.size!==expected.bytes||old.customMetadata?.sha256!==h))return json({error:'Existing immutable object conflicts.'},409);
  if(!old)await b.put(kpack(h),bytes,{onlyIf:new Headers({'If-None-Match':'*'}),customMetadata:{sha256:h},sha256:h});
  const reread=await b.get(kpack(h));if(!reread?.body||reread.size!==expected.bytes||reread.customMetadata?.sha256!==h||await hash(await reread.arrayBuffer())!==h)return json({error:'Stored pack verification failed.'},409);
  if(!await immutable(b,krece(h),packReceipt(h)))return json({error:'Immutable verification receipt conflict.'},409);
  return json({verified:true,duplicate:false,sha256:h,bytes:expected.bytes});
 }
 async function groupStatus(b,i){if(!Number.isInteger(i)||!M.groups[i])return null;const parts=[];for(const h of M.groups[i])parts.push({sha256:h,bytes:M.packs[h].bytes,verified:await receiptOK(b,h)});return {index:i,parts,complete:parts.every(x=>x.verified)}}
 async function sealGroup(b,i){const s=await groupStatus(b,i);if(!s||!s.complete)return json({error:'Group incomplete.',status:s},409);if(M.parent&&i<M.baseline_groups)return json({verified:true,index:i,inherited:true});if(!await immutable(b,kgroup(i),groupReceipt(i)))return json({error:'Immutable group receipt conflict.'},409);return json({verified:true,index:i})}
 async function seal(b,type){if(!['baseline','full'].includes(type))return json({error:'Unknown seal.'},404);if(M.parent&&!await parentSeal(b))return json({error:'Prior sealed archive required.'},409);const n=type==='baseline'?M.baseline_groups:M.groups.length;for(let i=M.parent?M.baseline_groups:0;i<n;i++){const g=await marker(b,kgroup(i));if(!g||JSON.stringify(g)!==JSON.stringify(groupReceipt(i)))return json({error:'Group receipt missing.',index:i},409)}if(M.parent&&type==='baseline')return json({verified:true,manifest:MANIFEST,type,groups:n,inherited:true});if(!await immutable(b,kseal(type),sealReceipt(type)))return json({error:'Immutable seal conflict.'},409);return json({verified:true,manifest:MANIFEST,type,groups:n})}
 async function exactAsset(b,e,path,method){
 if(!e)return text('Not Found',404);
 const multipart=Array.isArray(e.parts),parts=multipart?e.parts:[e];
 if(!Number.isSafeInteger(e.bytes)||e.bytes<1||e.bytes>8388608||parts.length<1||parts.length>2||(multipart&&(parts.length!==2||e.mime!=='text/plain; charset=utf-8'||!/^\/(guide-index|reference-catalog)-[a-f0-9]{12}\.gzip-base64\.txt$/.test(path)||e.bytes<=4194304))||(!multipart&&e.bytes>4194304))return text('Invalid Verified Asset Scope',503);
 const result=new Uint8Array(e.bytes);let pos=0;
 for(const part of parts){const pack=Object.hasOwn(M.packs,part.pack)?M.packs[part.pack]:null;
  if(!pack||!Number.isSafeInteger(part.offset)||part.offset<0||!Number.isSafeInteger(part.bytes)||part.bytes<1||part.bytes>4194304||part.offset+part.bytes>pack.bytes||pos+part.bytes>e.bytes)return text('Invalid Verified Asset Range',503);
  const o=await b.get('guide-v1/packs/'+part.pack,{range:{offset:part.offset,length:part.bytes}});if(!o?.body||o.customMetadata?.sha256!==part.pack)return text('Verified Asset Unavailable',503);
  const bytes=await o.arrayBuffer();if(bytes.byteLength!==part.bytes||await hash(bytes)!==part.sha256)return text('Asset Integrity Check Failed',503);
  result.set(new Uint8Array(bytes),pos);pos+=part.bytes;
 }
 if(pos!==e.bytes||await hash(result)!==e.sha256)return text('Asset Integrity Check Failed',503);
 return new Response(method==='HEAD'?null:result,{headers:{...header,'Content-Type':e.mime,'Content-Length':String(e.bytes),'ETag':'"sha256-'+e.sha256+'"'}});
}
 const page=(title,body)=>'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+title+'</title><style>body{font:16px system-ui;background:#15162c;color:#eee;padding:24px;max-width:760px;margin:auto}button,a{display:inline-block;background:#6052a8;color:white;padding:12px 16px;border-radius:8px;border:0;font:inherit;margin:8px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}input{max-width:100%;padding:12px 0}</style><h1>'+title+'</h1>'+body+'</html>';
 const migrationHTML=page('Private Guide Storage Migration','<p>Only exact, pre-verified pack files for this immutable manifest are accepted. No external storage or public links.</p><p>Manifest: <code>'+MANIFEST+'</code></p><p>Baseline groups: '+M.baseline_groups+' · Total groups: '+M.groups.length+' · Packs: '+Object.keys(M.packs).length+'</p><label for="packs">Select Verified Pack Files</label><br><input id="packs" type="file" multiple accept=".bin"><br><button id="upload">Upload Selected Packs</button><button id="verify">Verify And Seal Available Groups</button><p><a href="/">Open Guide</a></p><pre id="status" aria-live="polite">Ready.</pre><script src="/__guide_migration/script.js"></script>');
 const migrationScript='const manifest='+JSON.stringify(MANIFEST)+',groups='+JSON.stringify(M.groups.length)+',baseline='+JSON.stringify(M.baseline_groups)+';'+`
 const status=document.getElementById('status'),upload=document.getElementById('upload'),verify=document.getElementById('verify');let busy=false;
 const say=x=>status.textContent+=String(x)+'\\n';async function call(path,options){const r=await fetch('/__guide_migration/'+path,options),j=await r.json();if(!r.ok)throw Error(j.error||r.status);return j}
 async function sealAvailable(){let count=0;for(let i=0;i<groups;i++){const s=await call('group/'+i);if(!s.complete){say('Group '+i+': '+s.parts.filter(x=>x.verified).length+'/'+s.parts.length+' verified');continue;}await call('group/'+i,{method:'POST',headers:{'X-Guide-Manifest':manifest}});count++;}if(count>=baseline){let base=true;for(let i=0;i<baseline;i++)if(!(await call('group/'+i)).complete)base=false;if(base){await call('seal/baseline',{method:'POST',headers:{'X-Guide-Manifest':manifest}});say('Baseline Guide Ready At Original Paths.')}}if(count===groups){await call('seal/full',{method:'POST',headers:{'X-Guide-Manifest':manifest}});say('Full Manifest Verified. Safe For Read-Only Cutover.');}else say(count+'/'+groups+' groups sealed.')}
 upload.onclick=async()=>{if(busy)return;busy=true;upload.disabled=verify.disabled=true;status.textContent='';try{const files=[...document.getElementById('packs').files];if(!files.length)throw Error('Choose pack files first.');for(const file of files){const m=/^pack-([a-f0-9]{64})\\.bin$/.exec(file.name);if(!m)throw Error('Unexpected pack filename.');const v=await call('pack/'+m[1],{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Guide-Manifest':manifest},body:file});say(v.sha256+' '+(v.duplicate?'Already Verified':'Verified'));}await sealAvailable()}catch(e){say(e.message)}finally{busy=false;upload.disabled=verify.disabled=false}};
 verify.onclick=async()=>{if(busy)return;busy=true;upload.disabled=verify.disabled=true;status.textContent='';try{await sealAvailable()}catch(e){say(e.message)}finally{busy=false;upload.disabled=verify.disabled=false}};
 `;
 return {async fetch(r,env){try{const b=env.GUIDE_ARCHIVE,id=(typeof getOwnerId==='function'?await getOwnerId(r,env):null),u=new URL(r.url),path=u.pathname;if(!id)return text('Authenticated Private Site Owner Required',401);if(!b)return text('Verified Private Storage Binding Unavailable',503);
 const anchored=await marker(b,anchorKey);if(anchored&&!await auth(b,id))return text('Owner Only',403);
 const migration=path==='/__guide_migration'||path.startsWith('/__guide_migration/');
 if(migration){if(mode!=='seed')return text('Migration Closed',404);if(M.parent&&(!anchored||!await parentSeal(b)))return text('Prior Sealed Archive Required',409);if(path==='/__guide_migration'&&r.method==='GET')return html(migrationHTML);if(path==='/__guide_migration/script.js'&&r.method==='GET')return new Response(migrationScript,{headers:{...header,'Content-Type':'text/javascript; charset=utf-8'}});const pp=/^\/__guide_migration\/pack\/([a-f0-9]{64})$/.exec(path);if(pp&&r.method==='POST')return upload(r,b,id,pp[1]);if(!await auth(b,id))return json({error:'Owner migration not yet initialized.'},409);
 const g=/^\/__guide_migration\/group\/(\d{1,3})$/.exec(path);if(g){const i=Number(g[1]);if(r.method==='GET'){const s=await groupStatus(b,i);return s?json(s):json({error:'Unknown group.'},404)}if(r.method==='POST'&&same(r)&&r.headers.get('x-guide-manifest')===MANIFEST)return sealGroup(b,i)}
 const s=/^\/__guide_migration\/seal\/(baseline|full)$/.exec(path);if(s&&r.method==='POST'&&same(r)&&r.headers.get('x-guide-manifest')===MANIFEST)return seal(b,s[1]);return text('Not Found',404)}
 if(!['GET','HEAD'].includes(r.method))return text('Method Not Allowed',405);
 const phase=mode==='seed'?'baseline':'full';if(!anchored||!await hasSeal(b,phase))return html(page('Guide Storage Being Verified','<p>The exact Guide is temporarily unavailable while private archive integrity is checked.</p>'+(mode==='seed'?'<a href="/__guide_migration">Open Migration Status</a>':'')),503);
 const paths=mode==='seed'?M.old_paths:M.new_paths,key=path==='/'?'/index.html':path;return await exactAsset(b,allowed(paths,key)?paths[key]:null,key,r.method);
 }catch{return text('Private Guide Storage Verification Failed',503)}}}
}
