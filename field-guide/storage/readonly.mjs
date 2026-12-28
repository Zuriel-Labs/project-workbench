// Final Guide runtime: no write, upload, delete, bucket list or arbitrary object access.
export function makeReadOnlyGuideWorker({manifest:M,sha256:MANIFEST,getOwnerId}){
 const header={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
 const text=(x,status=200)=>new Response(x,{status,headers:{...header,'Content-Type':'text/plain; charset=utf-8'}});
 const enc=new TextEncoder(),hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?enc.encode(x):x)),b=>b.toString(16).padStart(2,'0')).join('');
 const marker=async(b,k)=>{const o=await b.get(k);if(!o?.body)return null;try{return JSON.parse(await o.text())}catch{return null}};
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
 return {async fetch(r,env){try{
 const id=(typeof getOwnerId==='function'?await getOwnerId(r,env):null),b=env.GUIDE_ARCHIVE,u=new URL(r.url),p=u.pathname;
 if(!id)return text('Authenticated Private Site Owner Required',401);
 if(!b)return text('Verified Private Storage Binding Unavailable',503);
 const anchor=await marker(b,'guide-v1/owner-id-hash');if(!anchor)return text('Guide Integrity Verification Incomplete',503);
 if(anchor.owner!==await hash(id))return text('Owner Only',403);
 if(p==='/__guide_migration'||p.startsWith('/__guide_migration/'))return text('Migration Closed',404);
 if(!['GET','HEAD'].includes(r.method))return text('Method Not Allowed',405);
 const seal=await marker(b,'guide-v1/manifest/'+MANIFEST+'/seal/full');
 if(!seal||JSON.stringify(seal)!==JSON.stringify({manifest:MANIFEST,type:'full',groups:M.groups.length}))return text('Guide Integrity Verification Incomplete',503);
 const path=p==='/'?'/index.html':p;const hasNew=Object.hasOwn(M.new_paths,path),hasOld=Object.hasOwn(M.old_paths,path);if(!hasNew&&!hasOld)return text('Not Found',404);
 const e=hasNew?M.new_paths[path]:M.old_paths[path];return await exactAsset(b,e,path,r.method);
 }catch{return text('Private Guide Storage Verification Failed',503)}}}
}
