// Owner-private immutable staged files. R2 keys are generated server-side; never fetch external URLs.
const FILE_MAX=5*1024*1024, FILE_TOTAL=20*1024*1024, FILE_COUNT=5;
const FILE_TYPES={'image/png':/\.png$/i,'image/jpeg':/\.jpe?g$/i,'application/pdf':/\.pdf$/i,'text/plain':/\.txt$/i,'text/markdown':/\.(md|markdown)$/i,'text/csv':/\.csv$/i};
function attachmentManifest(files,direction){
 if(!Array.isArray(files)||files.length>FILE_COUNT)fail('Attach up to five files.');
 let total=0;
 return files.map(f=>{
  if(!obj(f)||!str(f.name,160)||/[\\/\x00-\x1f\x7f]/.test(f.name)||/[\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(f.name)||f.name==='.'||f.name==='..'||!Object.hasOwn(FILE_TYPES,f.mime)||!FILE_TYPES[f.mime].test(f.name)||!integer(f.bytes)||f.bytes<1||f.bytes>FILE_MAX)fail('Unsupported attachment name, type, or size.');
  if((total+=f.bytes)>FILE_TOTAL)fail('Total attachment size exceeds 20 MiB.',413);
  const v={name:f.name,mime:f.mime,bytes:f.bytes,sha256:shaHex(f.sha256)};if(direction==='review')v.source_ref=requireText(f.source_ref,300,'Verified attachment provenance');
  if(f.mime.startsWith('image/')){if(!integer(f.width)||!integer(f.height)||!f.width||!f.height||f.width*f.height>VIS_PIXEL_MAX)fail('Raster dimensions exceed limits.');Object.assign(v,{width:f.width,height:f.height})}
  return v;
 });
}
async function fileSet(db,id,owner){const s=await first(db,'SELECT * FROM attachment_sets WHERE id=? AND owner_id=?',id,visOwner(owner));if(!s||s.state==='cancelled')fail('Private attachment set not found.',404);return s}
async function setFiles(db,s){return rows(db,'SELECT * FROM attachment_files WHERE set_id=? ORDER BY ordinal',s.id)}
const fileView=f=>({id:f.id,name:f.name,mime:f.mime,bytes:f.bytes,sha256:f.sha256,...(f.width?{width:f.width,height:f.height}:{}),...(f.source_ref?{source_ref:f.source_ref}:{}),verified:!!f.stored_at});
async function setView(db,s){return {set_id:s.id,manifest_digest:s.manifest_digest,state:s.state,files:(await setFiles(db,s)).map(fileView)}}
const fileKey=f=>'attachments/v1/'+(f.storage_set_id||f.set_id)+'/'+(f.storage_file_id||f.id)+'/'+f.sha256;
const fileChunkKey=(f,i)=>'attachments/stage/v1/'+f.set_id+'/'+f.id+'/'+f.sha256+'/'+i;
async function getFile(db,set,id,owner){const s=await fileSet(db,set,owner),f=await first(db,'SELECT * FROM attachment_files WHERE set_id=? AND id=?',s.id,id);if(!f)fail('Private file not found.',404);return {s,f}}
async function stageAttachments(db,a,owner,direction){
 const p=await project(db,a.project_id);owner=visOwner(owner);
 const manifest=attachmentManifest(a.files??[],direction),manifest_digest=await digest(manifest);
 const idem=requireText(a.idempotency_key,120,'Idempotency key');
 let context,req=null;
 if(direction==='issue_request'){
  if(!['github','sites'].includes(p.kind))fail('Select an existing project.');
  const text=requireText(a.request_text,12000,'Issue request');
  if(!integer(a.expected_revision))fail('Exact project revision required.');
  context={source_id:p.source_id,source_url:p.source_url,expected_revision:a.expected_revision,request_text:text};
  req=await digest({project_id:p.id,context,manifest_digest});
 }else{const scope=scopeFor(p,{scope:a.scope});if(scope.attachment_manifest_digest||scope.kind==='issue_draft')fail('Exact non-issue-draft review candidate required.');if(!manifest.length)fail('Review attachment set cannot be empty.');context={scope};}
 const old=()=>first(db,'SELECT * FROM attachment_sets WHERE owner_id=? AND direction=? AND idempotency_key=?',owner,direction,idem);
 const replay=async s=>{if(s.project_id!==p.id||s.context!==canonical(context)||s.manifest_digest!==manifest_digest)fail('Idempotency key reused for different content.',409);return {...await setView(db,s),duplicate:true,...(req?{request_id:s.id,request_state:(await first(db,'SELECT state FROM issue_requests WHERE id=?',s.id)).state}: {})}};
 const prior=await old();if(prior)return replay(prior);
 if(req&&p.revision!==a.expected_revision)fail('Project changed; review the latest project before submitting.',409);
 let id=crypto.randomUUID(),t=now();
 const ops=[db.prepare("INSERT INTO attachment_sets(id,owner_id,project_id,direction,context,manifest,manifest_digest,idempotency_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,owner,p.id,direction,canonical(context),JSON.stringify(manifest),manifest_digest,idem,t)];
 manifest.forEach((f,i)=>ops.push(db.prepare('INSERT INTO attachment_files(id,set_id,ordinal,name,mime,bytes,sha256,width,height,source_ref) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,i,f.name,f.mime,f.bytes,f.sha256,f.width??null,f.height??null,f.source_ref??null)));
 if(req)ops.push(db.prepare('INSERT INTO issue_requests(id,owner_id,project_id,source_id,source_url,expected_revision,request_text,request_digest,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,owner,p.id,p.source_id,p.source_url,a.expected_revision,context.request_text,req,t));
 try{await db.batch(ops)}catch{const s=await old();if(s)return replay(s);fail('Concurrent attachment staging; retry exact request.',409)}
 return {...await setView(db,await fileSet(db,id,owner)),...(req?{request_id:id,request_state:'staged'}:{})};
}
const PNG_CRC=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function checkPngStructure(b){
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength);let p=8,seenHeader=false,seenData=false,done=false;
 while(p+12<=b.length){const n=view.getUint32(p),end=p+8+n;if(end+4>b.length)fail('Invalid PNG chunk length.');const kind=String.fromCharCode(...b.slice(p+4,p+8));
  if(!/^[A-Za-z]{4}$/.test(kind)||!seenHeader&&kind!=='IHDR'||seenHeader&&kind==='IHDR')fail('Invalid PNG chunk structure.');
  let crc=0xffffffff;for(let i=p+4;i<end;i++)crc=PNG_CRC[(crc^b[i])&255]^(crc>>>8);if(((crc^0xffffffff)>>>0)!==view.getUint32(end))fail('Invalid PNG chunk checksum.');
  if(kind==='IHDR'){if(n!==13||b[p+18]!==0||b[p+19]!==0||b[p+20]>1)fail('Invalid PNG header.');seenHeader=true;}
  if(kind==='IDAT'&&n)seenData=true;
  if(kind==='IEND'){if(n||!seenData||end+4!==b.length)fail('Invalid PNG end.');done=true;break;}p=end+4;
 }
 if(!done)fail('Incomplete PNG raster.');
}
function checkFile(bytes,f){
 if(f.mime.startsWith('image/')){checkRaster(bytes,f);if(f.mime==='image/png')checkPngStructure(bytes);}
 else if(f.mime==='application/pdf'){if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')fail('Invalid PDF signature.');}
 else{let t;try{t=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('Invalid UTF-8 attachment.')}if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(t)||/^\s*(?:<!doctype html|<html|<svg|<script)\b/i.test(t))fail('Unsafe text attachment.');}
}
async function exactFile(env,f){const o=await r2(env).get(fileKey(f));if(!o||!f.stored_at)fail('Verified attachment missing.',409);const b=new Uint8Array(await o.arrayBuffer());if(b.length!==f.bytes||await bytesHash(b)!==f.sha256)fail('Verified attachment integrity failed.',409);checkFile(b,f);return b}
async function storeFile(db,env,s,f,b){
 if(b.length!==f.bytes||await bytesHash(b)!==f.sha256)fail('Attachment SHA-256 or size mismatch.');
 checkFile(b,f);if(f.stored_at){await exactFile(env,f);return {file_id:f.id,verified:true,duplicate:true}}
 if(s.state!=='staged')fail('Attachment set is sealed.',409);
 const hashes=[];for(let i=0;i<b.length;i+=VIS_CHUNK)hashes.push(await bytesHash(b.slice(i,i+VIS_CHUNK)));
 await r2(env).put(fileKey(f),b,{httpMetadata:{contentType:f.mime}});
 const q=await run(db,"UPDATE attachment_files SET stored_at=?,chunk_hashes=? WHERE id=? AND stored_at IS NULL AND EXISTS(SELECT 1 FROM attachment_sets WHERE id=? AND state='staged')",now(),JSON.stringify(hashes),f.id,s.id);
 if(!changes(q)){const n=await first(db,'SELECT * FROM attachment_files WHERE id=?',f.id);await fileSet(db,s.id,s.owner_id);if(!n.stored_at)fail('Attachment draft changed.',409);}
 return {file_id:f.id,verified:true,duplicate:!changes(q)};
}
async function uploadIssueBrowser(r,env,owner){
 if(!sameOrigin(r))fail('Same-origin owner upload required.',403);
 const {s,f}=await getFile(env.DB,r.headers.get('X-Attachment-Set'),r.headers.get('X-Attachment-File'),owner);
 if(s.direction!=='issue_request'||r.headers.get('Content-Type')!=='application/octet-stream')fail('Issue attachment bytes required.',415);
 const reader=r.body?.getReader();if(!reader)fail('Attachment bytes required.');
 const b=new Uint8Array(f.bytes);let n=0;
 for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>b.length){await reader.cancel();fail('Attachment exceeds declared size.',413)}b.set(value,n);n+=value.length;}
 if(n!==b.length)fail('Attachment size mismatch.');
 return json(await storeFile(env.DB,env,s,f,b));
}
async function putFileChunk(db,a,owner,env){
 const {s,f}=await getFile(db,a.set_id,a.file_id,owner);if(s.direction!=='review'||s.state!=='staged')fail('Review attachment staging required.',409);
 if(!integer(a.index)||a.index>=Math.ceil(f.bytes/VIS_CHUNK))fail('Invalid chunk index.');
 const n=Math.min(VIS_CHUNK,f.bytes-a.index*VIS_CHUNK);if(typeof a.base64!=='string'||a.base64.length!==Math.ceil(n/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(a.base64))fail('Invalid bounded chunk.');
 let b;try{b=Uint8Array.from(atob(a.base64),x=>x.charCodeAt(0))}catch{fail('Invalid chunk.')}
 if(b.length!==n)fail('Invalid chunk length.');
 const bucket=r2(env),key=fileChunkKey(f,a.index),old=await bucket.get(key);
 if(old){if(await bytesHash(await old.arrayBuffer())!==await bytesHash(b))fail('Conflicting chunk.',409);return {index:a.index,duplicate:true};}
 await bucket.put(key,b);return {index:a.index,duplicate:false};
}
async function finishFile(db,a,owner,env){
 const {s,f}=await getFile(db,a.set_id,a.file_id,owner);if(s.direction!=='review')fail('Review attachment required.');
 if(f.stored_at){await exactFile(env,f);return {file_id:f.id,verified:true,duplicate:true}}
 const b=new Uint8Array(f.bytes);for(let i=0;i<Math.ceil(b.length/VIS_CHUNK);i++){const o=await r2(env).get(fileChunkKey(f,i));if(!o)fail('Missing attachment chunk.',409);const x=new Uint8Array(await o.arrayBuffer());if(x.length!==Math.min(VIS_CHUNK,b.length-i*VIS_CHUNK))fail('Incorrect chunk length.');b.set(x,i*VIS_CHUNK);}
 return storeFile(db,env,s,f,b);
}
async function sealVerified(db,env,s){const files=await setFiles(db,s);for(const f of files)await exactFile(env,f);return files.map(fileView)}
async function issueRow(db,id,owner){const r=await first(db,'SELECT * FROM issue_requests WHERE id=? AND owner_id=?',id,visOwner(owner));if(!r)fail('Private issue request not found.',404);return r}
async function issueView(db,r){const {claim_token,owner_id,...out}=r;const parent=await first(db,'SELECT parent_id FROM issue_intake_children WHERE child_id=?',r.id),split=await first(db,'SELECT split_digest FROM issue_intake_splits WHERE parent_id=?',r.id);return {...out,...(parent?{parent_request_id:parent.parent_id}:{}),...(split?{split_parent:true,split_digest:split.split_digest,split_children:await rows(db,'SELECT child_id,child_key,ordinal FROM issue_intake_children WHERE parent_id=? ORDER BY ordinal',r.id)}:{}),source_kind:r.project_id.startsWith('sites:')?'sites':'github',files:(await rows(db,'SELECT * FROM attachment_files WHERE set_id=? ORDER BY ordinal',r.id)).map(fileView)}}
async function submitIssue(db,a,owner,env){
 const r=await issueRow(db,a.request_id,owner);if(r.state!=='staged'){if(['pending','claimed','draft_ready','issue_created'].includes(r.state))return {request_id:r.id,state:r.state,duplicate:true};fail('Issue request cannot submit.',409)}
 const s=await fileSet(db,r.id,owner),p=await project(db,r.project_id);
 if(!['github','sites'].includes(p.kind)||p.source_id!==r.source_id||p.source_url!==r.source_url||p.revision!==r.expected_revision)fail('Project changed; review latest project.',409);
 await sealVerified(db,env,s);
 const q=await run(db,"UPDATE issue_requests SET state='pending',submitted_at=? WHERE id=? AND owner_id=? AND state='staged' AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=? AND source_url=?)",now(),r.id,owner,p.id,p.revision,p.source_url);
 if(!changes(q)){const n=await issueRow(db,r.id,owner);if(n.state!=='pending')fail('Issue request changed.',409)}
 return {request_id:r.id,state:'pending',duplicate:!changes(q)};
}
async function cancelIssue(db,a,owner){const r=await issueRow(db,a.request_id,owner);if(r.state==='cancelled')return {request_id:r.id,state:r.state,duplicate:true};
 const q=await run(db,"UPDATE issue_requests SET state='cancelled',outcome_at=? WHERE id=? AND owner_id=? AND state IN ('staged','pending')",now(),r.id,owner);if(!changes(q))fail('Only unclaimed issue requests can cancel.',409);return {request_id:r.id,state:'cancelled'};}
async function claimIssue(db,a,owner){const r=await issueRow(db,a.request_id,owner);if(await first(db,'SELECT parent_id FROM issue_intake_splits WHERE parent_id=?',r.id))fail('Split parent is historical; claim individual child requests.',409);const token=requireText(a.claim_token,128,'Stable claim token'), t=now(),lease=new Date(Date.now()+TASK_LEASE_MS).toISOString();
 const q=await run(db,"UPDATE issue_requests SET state='claimed',claim_token=?,claimed_at=COALESCE(claimed_at,?),lease_until=? WHERE id=? AND owner_id=? AND (state='pending' OR (state='claimed' AND (lease_until<=? OR claim_token=?)))",token,t,lease,r.id,owner,t,token);if(!changes(q))fail('Issue request unavailable or held by another claim.',409);return {request_id:r.id,state:'claimed',lease_until:lease};}
async function requireClaim(db,a,owner){const r=await issueRow(db,a.request_id,owner);if(r.state!=='claimed'||r.claim_token!==a.claim_token||r.lease_until<=now())fail('Exact live claim required.',409);return r}
async function readIssueChunk(db,a,owner,env){const r=await requireClaim(db,a,owner);return readVerifiedRequestChunk(db,a,owner,env,r.id)}
async function readVerifiedRequestChunk(db,a,owner,env,requestId){const {f}=await getFile(db,requestId,a.file_id,owner);
 if(!integer(a.index)||a.index>=Math.ceil(f.bytes/VIS_CHUNK))fail('Invalid file chunk.');
 const offset=a.index*VIS_CHUNK,length=Math.min(VIS_CHUNK,f.bytes-offset),hashes=parse(f.chunk_hashes);if(!f.stored_at||!Array.isArray(hashes)||!hashes[a.index])fail('Verified attachment unavailable.',409);const o=await r2(env).get(fileKey(f),{range:{offset,length}});if(!o)fail('Verified attachment missing.',409);const x=new Uint8Array(await o.arrayBuffer());if(x.length!==length||await bytesHash(x)!==hashes[a.index])fail('Attachment chunk integrity failed.',409);let binary='';for(const c of x)binary+=String.fromCharCode(c);
 return {file_id:f.id,sha256:f.sha256,index:a.index,base64:btoa(binary),bytes:x.length};}
async function issueQueue(db,owner,states="'pending','claimed'"){const order=states==="'pending','claimed'"?'ASC':'DESC';return Promise.all((await rows(db,"SELECT * FROM issue_requests WHERE owner_id=? AND state IN ("+states+") "+(states==="'pending','claimed'"?"AND NOT EXISTS(SELECT 1 FROM issue_intake_splits sp WHERE sp.parent_id=issue_requests.id) ":"")+"ORDER BY created_at "+order+" LIMIT 100",owner)).map(r=>issueView(db,r)))}
async function issueDraft(db,a,owner,env){
 const r=await issueRow(db,a.request_id,owner),p=await project(db,r.project_id);
 if(!['github','sites'].includes(p.kind)||p.source_id!==r.source_id||p.source_url!==r.source_url)fail('Project identity changed.',409);
 const isSite=p.kind==='sites',title=requireText(a.title,250,'Exact issue title'),body=requireText(a.body,11500,'Exact issue body')+'\n\n<!-- workbench-request:'+r.id+' -->';
 const disclosure=isSite?'Private attachments remain in Workbench. Approval authorizes recording this exact local Site work issue, not publishing the Site or creating a GitHub issue.':'Private attachments remain in Workbench. No file transfer to GitHub is authorized by this draft.';
 const s=await fileSet(db,r.id,owner);await sealVerified(db,env,s);
 const candidate=await digest({request_id:r.id,request_digest:r.request_digest,title,body,disclosure,manifest_digest:s.manifest_digest});
 const scope={kind:'issue_draft',candidate,gate:isSite?'Site Work Draft Approval':'Issue Draft Approval',title,issue_request_id:r.id,request_digest:r.request_digest,...(isSite?{source_kind:'sites'}:{})};
 const key=await digest(scope), id=(p.name.replace(/[^A-Za-z]/g,'').slice(0,3).toUpperCase()||'PRJ')+'-'+(await digest([p.id,key])).slice(0,10).toUpperCase();
 if(r.state==='draft_ready'||r.state==='issue_created'){if(await first(db,'SELECT id FROM issue_draft_feedback WHERE gate_id=? AND revised_gate_id IS NULL',r.gate_id))fail('Obsolete draft has owner feedback; use the exact revision workflow.',409);if(r.gate_id!==id)fail('Submitted issue draft is immutable.',409);return {request_id:r.id,decision_id:id,state:r.state,duplicate:true}}
 await requireClaim(db,a,owner);
 
 const t=now(),source=requireText(a.source_ref,300,'Verified draft source'),outcome={title,body,disclosure,manifest_digest:s.manifest_digest,source_ref:source};
 try{await db.batch([
 db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND owner_id=? AND state='claimed' AND claim_token=? AND lease_until>?)").bind(id,p.id,key,JSON.stringify(scope),title,body+'\n\n'+disclosure,source,t,r.id,owner,a.claim_token,t),
 db.prepare("UPDATE issue_requests SET state='draft_ready',gate_id=?,outcome=?,outcome_at=?,claim_token=NULL,lease_until=NULL WHERE id=? AND owner_id=? AND state='claimed' AND claim_token=? AND lease_until>? AND EXISTS(SELECT 1 FROM gates WHERE id=? AND scope_key=?)").bind(id,JSON.stringify(outcome),t,r.id,owner,a.claim_token,t,id,key)
 ])}catch{fail('Issue draft publication conflict.',409)}
 const n=await issueRow(db,r.id,owner);if(n.gate_id!==id)fail('Draft claim or project decision changed.',409);
 return {request_id:r.id,decision_id:id,state:n.state};
}
async function queueCreatedGithub(db,p,r,receipt,owner,g){const stamp=r.outcome_at||now();await run(db,"INSERT OR IGNORE INTO issue_library_observations(project_id,issue_number,title,description,issue_url,source_state,observed_at,source_ref,authority_ref) VALUES(?,?,?,?,?,'open',?,?,?)",p.id,receipt.issue_number,receipt.title,receipt.body,receipt.issue_url,stamp,receipt.issue_source_ref,g.id);await queueAppendApproved(db,p,queueKey(receipt.issue_number),r.id,receipt.issue_source_ref,owner);}
async function issueCreated(db,a,owner){
 const r=await issueRow(db,a.request_id,owner),p=await project(db,r.project_id),g=await first(db,"SELECT * FROM gates WHERE id=? AND state='accepted'",r.gate_id);
 if(p.kind!=='github'||!g||g.id!==a.decision_id||p.source_id!==r.source_id||p.source_url!==r.source_url||!integer(a.issue_number)||a.issue_number<1)fail('Exact accepted issue draft and verified source issue required.',409);
 const issue_url=linkGithub(p,a.issue_url,'issues',a.issue_number),source_ref=requireText(a.source_ref,300,'Verified issue creation receipt'),old=parse(r.outcome);
 const receipt={...old,issue_number:a.issue_number,issue_url,issue_source_ref:source_ref};
 if(r.state==='issue_created'){if(canonical(receipt)!==canonical(old))fail('Conflicting issue receipt.',409);await queueCreatedGithub(db,p,r,receipt,owner,g);return {request_id:r.id,state:r.state,issue_url,duplicate:true}}
 if(r.state!=='draft_ready')fail('Issue draft unavailable.',409);
 const t=now();await db.batch([db.prepare("UPDATE issue_requests SET state='issue_created',outcome=?,outcome_at=? WHERE id=? AND owner_id=? AND state='draft_ready'").bind(JSON.stringify(receipt),t,r.id,owner),db.prepare("UPDATE gates SET handled_at=?,handled_ref=? WHERE id=? AND state='accepted' AND handled_at IS NULL AND EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND state='issue_created' AND outcome=?)").bind(t,source_ref,g.id,r.id,JSON.stringify(receipt))]);
 const n=await issueRow(db,r.id,owner);if(canonical(parse(n.outcome))!==canonical(receipt))fail('Issue receipt conflict.',409);await queueCreatedGithub(db,p,n,receipt,owner,g);
 return {request_id:r.id,state:n.state,issue_url};
}
async function failIssue(db,a,owner){const r=await requireClaim(db,a,owner),out={detail:requireText(a.detail,2000,'Verified failure'),source_ref:requireText(a.source_ref,300,'Verified failure source')},t=now();
 const q=await run(db,"UPDATE issue_requests SET state='failed',outcome=?,outcome_at=?,claim_token=NULL,lease_until=NULL WHERE id=? AND owner_id=? AND state='claimed' AND claim_token=? AND lease_until>?",JSON.stringify(out),t,r.id,owner,a.claim_token,t);
 if(!changes(q))fail('Issue request claim changed.',409);return {request_id:r.id,state:'failed'};}
async function reviewAttachments(db,env,p,scope,setId,owner){
 if(!setId&&!scope.attachment_manifest_digest)return null;
 if(!setId||!scope.attachment_manifest_digest)fail('Exact review attachment set and digest required.');
 const s=await fileSet(db,setId,owner),base={...scope};delete base.attachment_manifest_digest;
 if(s.direction!=='review'||s.project_id!==p.id||s.context!==canonical({scope:base})||s.manifest_digest!==scope.attachment_manifest_digest)fail('Attachment manifest does not match exact owner, project and review scope.',409);
 const files=await sealVerified(db,env,s);
 await run(db,"UPDATE attachment_sets SET state='sealed' WHERE id=? AND state='staged'",s.id);
 return {set_id:s.id,manifest_digest:s.manifest_digest,files};
}
async function gateAttachments(db,env,g,owner){
 const s=await first(db,'SELECT * FROM gate_attachments WHERE gate_id=? AND owner_id=?',g.id,owner),a=parse(s?.payload);
 if(parse(g.scope).attachment_manifest_digest&&!a)fail('Exact review attachment manifest unavailable.',409);
 if(a){const p=await project(db,g.project_id),v=await reviewAttachments(db,env,p,parse(g.scope),a.set_id,owner);if(canonical(v)!==canonical(a))fail('Review attachment manifest changed.',409);}
}
async function downloadFile(r,env,owner,kind,scopeId,fileId){
 const db=env.DB;let setId;
 if(kind==='review'){const g=await first(db,'SELECT g.id,s.payload FROM gates g JOIN gate_attachments s ON s.gate_id=g.id WHERE g.id=? AND s.owner_id=?',scopeId,owner);if(!g)fail('Private review artifact not found.',404);const a=parse(g.payload);if(!a||!a.files.some(f=>f.id===fileId))fail('Private review artifact not found.',404);setId=a.set_id;}
 else{const q=await issueRow(db,scopeId,owner);if(['staged','cancelled'].includes(q.state))fail('Private submitted request not found.',404);setId=q.id;}
 const {f}=await getFile(db,setId,fileId,owner),b=await exactFile(env,f),inline=kind==='review'&&f.mime.startsWith('image/')&&new URL(r.url).searchParams.get('download')!=='1';
 const filename=encodeURIComponent(f.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
 return new Response(b,{headers:{'Content-Type':inline?f.mime:'application/octet-stream','Content-Length':String(b.length),'Content-Disposition':(inline?'inline':'attachment')+"; filename*=UTF-8''"+filename,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'}});
}
async function gateOwner(db,g,owner){const sc=parse(g.scope);if(sc?.attachment_manifest_digest&&!await first(db,'SELECT gate_id FROM gate_attachments WHERE gate_id=? AND owner_id=?',g.id,owner))fail('Private review owner required.',403);if(sc?.issue_request_id){const r=await issueRow(db,sc.issue_request_id,owner);if(r.gate_id!==g.id)fail('Private issue draft binding invalid.',409);}}

// Local Site work is a private ledger, never a GitHub surrogate. Existing intake states and receipts remain immutable.
const siteWorkView=x=>{const {owner_id,...v}=x;return v};
async function siteWorkQueue(db,owner){return Promise.all((await rows(db,"SELECT * FROM site_work_issues WHERE owner_id=? ORDER BY created_at,id",owner)).map(async w=>({...siteWorkView(w),request:await issueView(db,await issueRow(db,w.request_id,owner))})))}
async function siteWorkRow(db,id,owner){const w=await first(db,'SELECT * FROM site_work_issues WHERE id=? AND owner_id=?',id,visOwner(owner));if(!w)fail('Private Site work issue not found.',404);return w}
async function recordSiteWork(db,a,owner){
 const r=await issueRow(db,a.request_id,owner),p=await project(db,r.project_id),g=await first(db,"SELECT * FROM gates WHERE id=? AND state='accepted'",r.gate_id),scope=parse(g?.scope);
 if(p.kind!=='sites'||!g||g.id!==a.decision_id||scope?.source_kind!=='sites'||scope.issue_request_id!==r.id||scope.request_digest!==r.request_digest||scope.candidate!==a.candidate||p.source_id!==r.source_id||p.source_url!==r.source_url)fail('Exact accepted Site work draft required.',409);
 const id='SWI-'+r.id,source=requireText(a.source_ref,300,'Verified local Site work receipt'),old=parse(r.outcome);
 const prior=await first(db,'SELECT * FROM site_work_issues WHERE id=? AND owner_id=?',id,owner);
 if(prior){if(prior.decision_id!==g.id||prior.candidate!==a.candidate||prior.source_ref!==source)fail('Conflicting Site work receipt.',409);await queueAppendApproved(db,p,id,r.id,source,owner);return {...siteWorkView(prior),duplicate:true}}
 if(r.state!=='draft_ready')fail('Site work draft unavailable.',409);
 const t=now(),outcome=JSON.stringify({...old,site_work_issue_id:id,site_work_source_ref:source});
 try{await db.batch([
 db.prepare("INSERT INTO site_work_issues(id,owner_id,project_id,request_id,decision_id,candidate,title,source_ref,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND owner_id=? AND state='draft_ready')").bind(id,owner,p.id,r.id,g.id,scope.candidate,old.title,source,t,r.id,owner),
 db.prepare("UPDATE issue_requests SET state='issue_created',outcome=?,outcome_at=? WHERE id=? AND owner_id=? AND state='draft_ready' AND EXISTS(SELECT 1 FROM site_work_issues WHERE id=? AND request_id=?)").bind(outcome,t,r.id,owner,id,r.id),
 db.prepare("UPDATE gates SET handled_at=?,handled_ref=? WHERE id=? AND state='accepted' AND handled_at IS NULL AND EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND state='issue_created' AND outcome=?)").bind(t,source,g.id,r.id,outcome)
 ])}catch{const x=await first(db,'SELECT * FROM site_work_issues WHERE id=? AND owner_id=?',id,owner);if(x?.source_ref===source&&x?.candidate===a.candidate)return {...siteWorkView(x),duplicate:true};fail('Concurrent Site work receipt conflict.',409)}
 await queueAppendApproved(db,p,id,r.id,source,owner);return siteWorkView(await siteWorkRow(db,id,owner))
}
async function selectSiteWork(db,a,owner){
 const w=await siteWorkRow(db,a.site_work_issue_id,owner),ref=requireText(a.worker_ref,200,'Stable worker reference'),source=requireText(a.source_ref,300,'Verified selection source');
 if(w.candidate!==a.candidate)fail('Exact approved Site work candidate required.',409);
 if(w.state==='selected'&&w.worker_ref===ref&&w.selected_ref===source)return {...siteWorkView(w),duplicate:true};
 if(w.state!=='queued')fail('Site work is not queued.',409);const q=await queueSettings(db,await project(db,w.project_id));if(q.managed)fail('Use exact durable issue queue selection for managed project.',409);
 try{const q=await run(db,"UPDATE site_work_issues SET state='selected',worker_ref=?,selected_at=?,selected_ref=? WHERE id=? AND owner_id=? AND state='queued' AND EXISTS(SELECT 1 FROM projects WHERE id=? AND desired='available') AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND state='running') AND NOT EXISTS(SELECT 1 FROM site_work_issues WHERE project_id=? AND state='selected')",ref,now(),source,w.id,owner,w.project_id,w.project_id,w.project_id);if(!changes(q))fail('Project shelved, already active, or selection changed.',409)}catch(e){if(e instanceof Fail)throw e;fail('Concurrent Site work selection.',409)}
 return siteWorkView(await siteWorkRow(db,w.id,owner))
}
async function readSiteWorkFile(db,a,owner,env){const w=await siteWorkRow(db,a.site_work_issue_id,owner);if(w.state!=='selected'||w.worker_ref!==a.worker_ref||w.candidate!==a.candidate)fail('Exact selected Site work required.',409);return readVerifiedRequestChunk(db,a,owner,env,w.request_id)}
async function completeSiteWork(db,a,owner){
 const w=await siteWorkRow(db,a.site_work_issue_id,owner),source=requireText(a.source_ref,300,'Verified completion source'),detail=requireText(a.detail,2000,'Verified completion receipt');
 if(w.candidate!==a.candidate||w.worker_ref!==a.worker_ref)fail('Exact selected Site work required.',409);
 if(w.state==='completed'&&w.completed_ref===source&&w.completion_detail===detail)return {...siteWorkView(w),duplicate:true};
 if(w.state!=='selected')fail('Site work is not selected.',409);
 const q=await run(db,"UPDATE site_work_issues SET state='completed',completed_at=?,completed_ref=?,completion_detail=? WHERE id=? AND owner_id=? AND state='selected' AND worker_ref=? AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND state='running') AND EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND worker_ref=? AND state='completed' AND started_at>=?)",now(),source,detail,w.id,owner,w.worker_ref,w.project_id,w.project_id,w.worker_ref,w.selected_at);
 if(!changes(q))fail('Work remains active or selection changed.',409);return siteWorkView(await siteWorkRow(db,w.id,owner))
}
