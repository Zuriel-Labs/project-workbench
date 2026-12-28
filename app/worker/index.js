// Private Sites Worker: durable owner intent ledger, no external mutations.
const RELEASE='1.7.0',MAX_BODY=262144,TASK_LEASE_MS=600000;
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
class Fail extends Error{constructor(status,message){super(message);this.status=status}}
const fail=(m,s=400)=>{throw new Fail(s,m)}, now=()=>new Date().toISOString(), parse=x=>x?JSON.parse(x):null;
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x), str=(x,max=300)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const requireText=(x,max,label)=>{if(!str(x,max))fail(label+' is required.');return x.trim()};
const integer=(x)=>Number.isSafeInteger(x)&&x>=0;
const date=x=>{if(!str(x,40)||!Number.isFinite(Date.parse(x))||Date.parse(x)>Date.now()+300000)fail('Verified observation timestamp is invalid.');return new Date(x).toISOString()};
const auth=r=>!!r.headers.get('oai-authenticated-user-id');
const sameOrigin=r=>r.headers.get('Origin')===new URL(r.url).origin;
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const rows=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results;
const run=(db,s,...a)=>db.prepare(s).bind(...a).run();
const changes=r=>r.meta?.changes||0;
function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v)}
async function digest(x){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(x))))].map(x=>x.toString(16).padStart(2,'0')).join('')}
function safeUrl(x,kind=null){let u;try{u=new URL(x)}catch{fail('Invalid verified source URL.')}if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)fail('Invalid verified source URL.');if(kind==='github'&&u.hostname!=='github.com')fail('GitHub source URL required.');if(kind==='sites'&&!u.hostname.endsWith('.chatgpt.site'))fail('Verified Sites origin required.');return u.href.replace(/\/$/,'')}
function linkGithub(p,v,route,num){const u=safeUrl(v,'github');if(u!==p.source_url+'/'+route+'/'+num)fail('Source does not match this project and exact record.');return u}
function comments(x){if(x===undefined)return [];if(!Array.isArray(x)||x.length>80)fail('Comments must be a bounded original source list.');return x.map(c=>({author:requireText(c.author,100,'Comment author'),body:requireText(c.body,6000,'Comment body'),observed_at:date(c.observed_at)})).sort((a,b)=>a.observed_at.localeCompare(b.observed_at))}
function normalizeEvidence(p,e){if(e===null||e===undefined)return {};if(!obj(e))fail('Evidence must be structured.');
 if(p.kind==='sites'){if(e.issue||e.pr||e.checks)fail('Site project cannot use GitHub-only evidence.');if(!e.site)return {};let s=e.site;return {site:{version:requireText(String(s.version??''),80,'Site version'),url:(()=>{const v=safeUrl(s.url,'sites');if(new URL(v).origin!==new URL(p.source_url).origin)fail('Site evidence must match its registered origin.');return v})(),observed_at:date(s.observed_at),description:requireText(s.description,3000,'Site evidence'),status:requireText(s.status,80,'Site status')}}}
 let issue=e.issue,pr=e.pr,checks=e.checks,out={};
 if(issue){if(!integer(issue.number)||issue.number===0)fail('Root issue number required.');out.issue={number:issue.number,url:linkGithub(p,issue.url,'issues',issue.number),title:requireText(issue.title,250,'Issue title'),description:requireText(issue.description,12000,'Original issue description'),observed_at:date(issue.observed_at),comments:comments(issue.comments)}}
 if(pr){if(!out.issue||pr.designated!==true||pr.showcase_verified!==true||pr.issue_number!==out.issue.number||!integer(pr.number)||pr.number===0||!str(pr.head,128))fail('Designated PR must be linked to the verified issue and initial showcase.');if(!integer(pr.additions)||!integer(pr.deletions)||!Array.isArray(pr.files)||pr.files.length>100)fail('Verified PR change details required.');out.pr={number:pr.number,issue_number:pr.issue_number,url:linkGithub(p,pr.url,'pull',pr.number),title:requireText(pr.title,250,'PR title'),description:requireText(pr.description,12000,'PR description'),head:pr.head,showcase_verified:true,designated:true,observed_at:date(pr.observed_at),additions:pr.additions,deletions:pr.deletions,files:pr.files.map(f=>{if(!integer(f.additions)||!integer(f.deletions))fail('Invalid file counts.');return {path:requireText(f.path,300,'Changed file'),additions:f.additions,deletions:f.deletions}}),comments:comments(pr.comments)}}
 if(checks){if(!out.pr||checks.pr_number!==out.pr.number||checks.head!==out.pr.head||!['PR Head','Merge'].includes(checks.stage)||!Array.isArray(checks.checks)||!checks.checks.length||checks.checks.length>60)fail('Checks require verified exact designated PR and head.');out.checks={pr_number:checks.pr_number,head:checks.head,stage:checks.stage,observed_at:date(checks.observed_at),checks:checks.checks.map(c=>({name:requireText(c.name,200,'Check name'),status:requireText(c.status,100,'Check status'),detail:requireText(c.detail,1500,'Check detail')}))}}
 return out}
async function project(db,id){const p=await first(db,'SELECT * FROM projects WHERE id=?',id);if(!p)fail('Project not found.',404);return p}
async function getWorkspace(db,a,owner){
 const projects=await rows(db,'SELECT * FROM projects ORDER BY name COLLATE NOCASE');
 const queueRows=await rows(db,'SELECT * FROM issue_queue_settings');
 const gates=await rows(db,"SELECT g.* FROM gates g LEFT JOIN issue_requests ir ON ir.gate_id=g.id LEFT JOIN gate_attachments gs ON gs.gate_id=g.id WHERE g.state IN ('pending','accepted') AND (ir.id IS NULL OR ir.owner_id=?) AND (json_extract(g.scope,'$.attachment_manifest_digest') IS NULL OR gs.owner_id=?) ORDER BY g.observed_at DESC",owner,owner);
 const site_work_issues=await siteWorkQueue(db,owner);
 const issue_requests=await issueQueue(db,owner,"'staged','pending','claimed','draft_ready','failed','cancelled','issue_created'");
 const rawAttention=await rows(db,"SELECT * FROM owner_attention a WHERE state IN ('pending','responded') OR id=(SELECT id FROM owner_attention WHERE project_id=a.project_id AND state IN ('resolved','superseded') ORDER BY resolved_at DESC,id DESC LIMIT 1) ORDER BY observed_at DESC");
 const attention=await visualAttentionRows(db,rawAttention,owner);const visual_drafts=owner?await getVisualDrafts(db,owner):[];
 const taskRows=await rows(db,"SELECT * FROM tasks WHERE state='running' ORDER BY observed_at DESC,id");
 const lastTasks=await rows(db,"SELECT * FROM tasks t WHERE state<>'running' AND id=(SELECT id FROM tasks WHERE project_id=t.project_id AND state<>'running' ORDER BY finished_at DESC,id DESC LIMIT 1)");
 const requests=await rows(db,"SELECT * FROM requests r WHERE state IN ('pending','claimed') OR id=(SELECT id FROM requests WHERE project_id=r.project_id AND kind=r.kind ORDER BY created_at DESC,id DESC LIMIT 1) ORDER BY created_at DESC,id DESC");
 const registration=await rows(db,"SELECT * FROM registration_requests WHERE state IN ('pending','claimed') UNION ALL SELECT * FROM (SELECT * FROM registration_requests WHERE state NOT IN ('pending','claimed') ORDER BY created_at DESC LIMIT 20) ORDER BY created_at DESC");
 const pipelines=await rows(db,'SELECT * FROM pipeline_observations');
 const showcases=await rows(db,'SELECT * FROM gate_showcases WHERE owner_id=?',owner);
 const gateFiles=await rows(db,'SELECT * FROM gate_attachments WHERE owner_id=?',owner);
 const stages=await rows(db,'SELECT * FROM pipeline_stage_receipts s WHERE id=(SELECT MAX(id) FROM pipeline_stage_receipts WHERE project_id=s.project_id)');
 const pm_feedback=await rows(db,'SELECT f.* FROM pm_feedback f JOIN gate_showcases s ON s.gate_id=f.gate_id WHERE s.owner_id=? AND (f.handled_at IS NULL OR f.id=(SELECT id FROM pm_feedback WHERE project_id=f.project_id ORDER BY created_at DESC LIMIT 1)) ORDER BY f.created_at DESC',owner);
 const sync_health=await first(db,'SELECT * FROM sync_health WHERE id=1');
 const issue_draft_feedback=await draftFeedbackRows(db,owner,true);
 return {release:RELEASE,mode:'private',updated_at:now(),sync_health,registration,visual_drafts,issue_requests,site_work_issues,issue_draft_feedback,projects:projects.map(x=>{
  const pendingGates=gates.filter(g=>g.project_id===x.id&&g.state==='pending'),pending=pendingGates.find(g=>parse(g.scope).kind!=='issue_draft')||pendingGates[0],latest=gates.find(g=>g.project_id===x.id);
  const ownAttention=attention.filter(g=>g.project_id===x.id),needs=ownAttention.some(g=>g.state==='pending'),projectRequests=requests.filter(r=>r.project_id===x.id);
  const transition=projectRequests.find(r=>['shelve','resume'].includes(r.kind)&&['pending','claimed'].includes(r.state)),guide=projectRequests.find(r=>r.kind==='guide'&&['pending','claimed'].includes(r.state));
  const stale=!!(x.observation&&Date.now()-Date.parse(x.observed_at)>86400000&&['working','waiting'].includes(x.workflow));
  const tasks=taskRows.filter(t=>t.project_id===x.id).map(t=>({...t,verification:Date.now()-Date.parse(t.observed_at)>=TASK_LEASE_MS?'pending':'verified'}));
  const active=tasks.some(t=>t.verification==='verified'),taskStale=tasks.some(t=>t.verification==='pending');
  const projectQueue=queueState(queueRows.find(q=>q.project_id===x.id)||{revision:0,auto_implementation:1,auto_order:0,managed:0,queue_json:'[]',active_key:null,active_worker:null,start_key:null,recommendation_json:null,reservation_json:null});
  const dispatch=projectQueue.reservation,dispatchPending=!!(dispatch&&!tasks.some(t=>t.id===dispatch.task_id)&&!lastTasks.some(t=>t.id===dispatch.task_id)&&Date.now()-Date.parse(dispatch.reconciled_at||dispatch.selected_at)>=TASK_LEASE_MS);
  let workflow=stale||x.workflow==='working'?'verification_pending':x.workflow;
  if(x.desired==='shelved'&&workflow==='working')workflow=x.checkpoint?'paused':'verification_pending';
  const status=pending||needs?'needs_me':active?'working':taskStale||dispatchPending?'verification_pending':x.desired==='shelved'?'shelved':workflow;
  const evidence=parse(x.evidence)||{},pipeline=pipelines.find(p=>p.project_id===x.id);
  const verifiedPipeline=pipeline&&(pipeline.recorded_issue_number===null?pipeline.issue_role==='no_current_issue'&&!evidence.issue:pipeline.recorded_issue_number===evidence.issue?.number)?{...pipeline,backlog:parse(pipeline.backlog),stale:Date.now()-Date.parse(pipeline.observed_at)>86400000}:null;
  return {id:x.id,kind:x.kind,source_id:x.source_id,name:x.name,source:x.source_url,revision:x.revision,desired:x.desired,status,workflow_status:workflow,recorded_workflow:x.workflow,observation:parse(x.observation),observed_at:x.observed_at,evidence,guide_url:x.guide_url,guide_source_ref:x.guide_source_ref,guide_observed_at:x.guide_observed_at,checkpoint:x.checkpoint,transition,guide_request:guide,last_request:projectRequests[0],requests:projectRequests,gate:gateView(pending,showcases,evidence,verifiedPipeline,gateFiles),gates:pendingGates.map(g=>gateView(g,showcases,evidence,verifiedPipeline,gateFiles)),gate_records:gates.filter(g=>g.project_id===x.id).map(g=>gateView(g,showcases,evidence,verifiedPipeline,gateFiles)),issue_queue:projectQueue,attention:ownAttention,tasks,last_task:lastTasks.find(t=>t.project_id===x.id)||null,latest_gate:gateView(latest,showcases,evidence,verifiedPipeline,gateFiles),pipeline:verifiedPipeline,pipeline_stage:stageView(stages.find(s=>s.project_id===x.id),x,evidence,verifiedPipeline),pm_feedback:pm_feedback.filter(f=>f.project_id===x.id),stale}
 })}
}
async function register(db,a){let kind=a.kind;if(!['github','sites'].includes(kind))fail('Source kind must be github or sites.');let sid=requireText(a.source_id,160,'Durable source ID');if(kind==='github'&&!/^\d+$/.test(sid))fail('GitHub numeric repository ID required.');if(kind==='sites'&&!/^appgprj_[a-z0-9]+$/.test(sid))fail('Exact Sites project ID required.');let u=safeUrl(a.source_url,kind),path=new URL(u).pathname.split('/').filter(Boolean);if(kind==='github'&&path.length!==2||kind==='sites'&&path.length!==0)fail('Canonical repository or Site origin required.');let name=requireText(a.name,120,'Project name'),observed=date(a.observed_at),id=kind+':'+sid;let initialShelf=a.historical_shelf_ref!==undefined?requireText(a.historical_shelf_ref,300,'Verified historical owner shelf reference'):null;let p=await first(db,'SELECT * FROM projects WHERE id=?',id);if(p){if(p.source_url!==u)fail('Source URL changed; verify project identity manually.',409);return {id,revision:p.revision,duplicate:true}}await run(db,'INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,desired,observation) VALUES(?,?,?,?,?,?,?,?,?)',id,kind,sid,name,u,now(),observed,initialShelf?'shelved':'available',initialShelf?JSON.stringify({source_ref:initialShelf,source_kind:'owner_instruction',summary:'Previously Shelved By Owner',observed_at:observed}):null);return {id,revision:0,duplicate:false}}
async function observe(db,a){let p=await project(db,a.project_id);if(p.revision!==a.expected_revision)fail('Project revision changed; reread workspace.',409);let observed=date(a.observed_at);if(observed<p.observed_at)fail('Stale observation.',409);if(!['working','waiting','completed','verification_pending','unverified'].includes(a.workflow))fail('Unsupported evidence workflow.');let o={source_ref:requireText(a.source_ref,300,'Verified source reference'),summary:requireText(a.summary,600,'Observed workflow summary'),source_kind:requireText(a.source_kind,80,'Observation source kind'),observed_at:observed};if(a.workflow==='working'&&a.source_kind!=='agent_task')fail('Active work requires actual Agent task evidence.');if(a.workflow==='unverified'){if(!Array.isArray(a.verification_attempts)||!a.verification_attempts.length||a.verification_attempts.length>8)fail('Exceptional status requires investigation attempts.');o.verification_attempts=a.verification_attempts.map(v=>requireText(v,300,'Verification attempt'))}let e=a.evidence===undefined?(parse(p.evidence)||{}):normalizeEvidence(p,a.evidence);if(p.kind==='github'){const q=await queueSettings(db,p);if(q.managed&&q.active_key&&q.active_key!==queueKey(e.issue?.number))fail('Queue selected root must not be replaced before verified completion.',409);}if(observed===p.observed_at&&p.workflow===a.workflow&&canonical(parse(p.observation))===canonical(o)&&canonical(parse(p.evidence)||{})===canonical(e))return {id:p.id,revision:p.revision,workflow:p.workflow,duplicate:true};let r=await run(db,'UPDATE projects SET workflow=?, observation=?, evidence=?, observed_at=?, revision=revision+1 WHERE id=? AND revision=?',a.workflow,JSON.stringify(o),JSON.stringify(e),observed,p.id,p.revision);if(!changes(r))fail('Concurrent observation conflict.',409);return {id:p.id,revision:p.revision+1,workflow:a.workflow}}
function scopeFor(p,a){if(!obj(a.scope))fail('Exact review scope required.');let s=a.scope,kind=s.kind;if(!['issue_draft','issue_review','pr_showcase','local_showcase','merge','release','site_review'].includes(kind))fail('Unknown review type.');let c={kind,candidate:requireText(s.candidate,250,'Exact candidate'),gate:requireText(s.gate,120,'Approval gate'),title:requireText(s.title,250,'Review record title')};if(s.issue_number!==undefined){if(!integer(s.issue_number)||s.issue_number===0||p.kind!=='github')fail('Exact GitHub issue required.');c.issue_number=s.issue_number;c.issue_url=linkGithub(p,s.issue_url,'issues',s.issue_number)}if(kind==='pr_showcase'||kind==='merge'||kind==='release'&&p.kind==='github'&&s.pr_number!==undefined){if(!c.issue_number||!integer(s.pr_number)||s.pr_number===0)fail('Showcase requires issue and PR.');c.pr_number=s.pr_number;c.pr_url=linkGithub(p,s.pr_url,'pull',s.pr_number);c.pr_head=requireText(s.pr_head,128,'Exact designated PR head')}if(s.merge_after_pm!==undefined){if(kind!=='pr_showcase'||typeof s.merge_after_pm!=='boolean')fail('Automatic merge policy is an explicit PR Showcase-only boolean.');c.merge_after_pm=s.merge_after_pm}if(kind==='local_showcase'&&(!c.issue_number||! /^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(c.candidate)||s.pr_number!==undefined||s.pr_url!==undefined||s.pr_head!==undefined))fail('Local Showcase requires exact root issue and immutable local candidate SHA, without invented PR.');if(kind==='issue_review'&&!c.issue_number)fail('Issue review requires a verified root issue.');if(kind==='site_review'&&p.kind!=='sites')fail('Site review requires Site project.');if(s.attachment_manifest_digest!==undefined){if(c.kind==='issue_draft')fail('Private issue draft attachments use the exact request workflow.');c.attachment_manifest_digest=shaHex(s.attachment_manifest_digest)}return c}
const pmGate=s=>['pr_showcase','local_showcase'].includes(s.kind)||/^pm[\s_-]*(testing|showcase)(?:[\s_-]+approval)?$/i.test(s.gate);
function safeShowcaseUrl(v){const u=safeUrl(v),q=new URL(u),host=q.hostname;
 if(q.port||!host.includes('.')||/^[\d.]+$/.test(host)||/\.(local|localhost|internal|test|invalid|example)$/.test(host)||host.endsWith('.onion'))fail('Verified public DNS HTTPS link required; no private network addresses or access tokens.');
 return u
}
async function showcaseFor(p,scope,value,attached=null){
 if(!obj(value)||value.candidate!==scope.candidate)fail('Verified showcase must identify the exact candidate.');
 const list=(v,label,max=12,empty=false)=>{if(!Array.isArray(v)||v.length>max||(!empty&&!v.length))fail(label+' must be an explicit bounded list.');return v.map(x=>requireText(x,750,label))};
 if(!Array.isArray(value.links)||value.links.length>10||!value.links.length)fail('At least one verified test/artifact link required.');
 const links=value.links.map(l=>{if(!obj(l)||!['app','guide','artifact','pr','issue'].includes(l.kind))fail('Unknown showcase link kind.');let url;
 if(l.kind==='pr'){if(!scope.pr_url||safeUrl(l.url,'github')!==scope.pr_url)fail('Showcase PR must match exact reviewed PR.');url=scope.pr_url}
 else if(l.kind==='issue'){if(!scope.issue_url||safeUrl(l.url,'github')!==scope.issue_url)fail('Showcase issue must match exact root issue.');url=scope.issue_url}
 else if(l.kind==='guide'){url=verifiedGuideUrl(p,l.url);if(url!==p.guide_url)fail('Guide must match verified registered Guide URL.')}
 else{let privateChat=false;try{const c=new URL(l.url),keys=[...c.searchParams.keys()];privateChat=l.kind==='artifact'&&c.origin==='https://chatgpt.com'&&c.pathname==='/dots'&&!c.hash&&!c.username&&!c.password&&keys.length===2&&keys.includes('id')&&keys.includes('message_id')&&/^[a-f0-9-]{36}~[a-f0-9]{32}$/.test(c.searchParams.get('id'))&&/^Sentinel_[a-f0-9]{32}$/.test(c.searchParams.get('message_id'));if(privateChat)url=c.href}catch{}if(!privateChat)url=safeShowcaseUrl(l.url);if(l.kind==='artifact'){const host=new URL(url).hostname;if(!(host==='github.com'&&(url===p.source_url||url.startsWith(p.source_url+'/'))||host.endsWith('.chatgpt.site')||privateChat))fail('Use verified same-project GitHub, GPT Site or exact private chat artifact receipt links.')} }
 return {kind:l.kind,label:requireText(l.label,90,'Link title'),url,source_ref:requireText(l.source_ref,300,'Verified link provenance')}});
 if(!links.some(l=>['app','guide','artifact'].includes(l.kind)))fail('Showcase requires an accessible test target, guide or supporting artifact, not a PR reference alone.');
 if(new Set(links.map(l=>l.url)).size!==links.length)fail('Duplicate showcase link.');
 const artifacts=value.text_artifacts??[];if(!Array.isArray(artifacts)||artifacts.length>3)fail('Text artifact limit is three.');let bytes=0;const text_artifacts=[];for(const a of artifacts){if(!obj(a)||typeof a.text!=='string'||!a.text.length||a.text.includes('\0')||! /^[a-f0-9]{64}$/.test(a.sha256))fail('Exact verified UTF-8 artifact and SHA256 required.');const raw=new TextEncoder().encode(a.text);bytes+=raw.length;if(bytes>32768)fail('Text artifact byte limit is 32 KiB.');const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(x=>x.toString(16).padStart(2,'0')).join('');if(hash!==a.sha256)fail('Text artifact digest does not match exact UTF-8 bytes.');text_artifacts.push({name:requireText(a.name,160,'Artifact name'),sha256:hash,text:a.text,source_ref:requireText(a.source_ref,300,'Artifact source')})}
 if(scope.kind==='local_showcase'&&!links.some(l=>l.kind==='artifact')&&!text_artifacts.length&&!attached)fail('Local Showcase requires a verified supporting artifact.');
 if(scope.issue_url&&!links.some(l=>l.kind==='issue'))links.unshift({kind:'issue',label:'GitHub Issue #'+scope.issue_number,url:scope.issue_url,source_ref:'Exact selected root scope'});
 if(scope.pr_url&&!links.some(l=>l.kind==='pr'))links.unshift({kind:'pr',label:'GitHub PR #'+scope.pr_number,url:scope.pr_url,source_ref:'Exact designated PR scope'});
 return {candidate:scope.candidate,delivery_version:requireText(value.delivery_version,120,'Delivery version'),changes:list(value.changes,'Changes'),what_to_test:list(value.what_to_test,'What To Test'),checks:list(value.checks,'Verified checks'),exclusions:list(value.exclusions,'Exclusions',12,true),approval_scope:requireText(value.approval_scope,750,'Exact approval scope'),boundaries:requireText(value.boundaries,750,'Merge/release boundaries'),links,text_artifacts,...(attached?{attachments:attached}:{})}
}
const automaticPM=s=>s?.kind==='pr_showcase'&&s.merge_after_pm===true;
function gateView(g,showcases,evidence=null,pipeline=null,gateFiles=[]){if(!g)return null;const scope=parse(g.scope),s=showcases.find(x=>x.gate_id===g.id);const candidate_changed=!!(evidence&&(scope.issue_number&&scope.issue_number!==evidence.issue?.number||scope.pr_number&&(scope.pr_number!==evidence.pr?.number||scope.pr_head!==evidence.pr?.head)));return {...g,scope,candidate_changed,automatic_merge_authority:!!(automaticPM(scope)&&g.state==='accepted'&&!g.handled_at&&s&&evidence&&!candidate_changed&&pipeline?.issue_role==='selected'&&pipeline.recorded_issue_number===scope.issue_number&&Date.now()-Date.parse(pipeline.observed_at)<=86400000&&Date.now()-Date.parse(evidence.pr?.observed_at)<=86400000),showcase_required:pmGate(scope),...(scope.attachment_manifest_digest?{attachments:parse(gateFiles.find(x=>x.gate_id===g.id)?.payload)||null}:{}),showcase:s?{...parse(s.payload),digest:s.digest,source_ref:s.source_ref,observed_at:s.observed_at}:null}}
async function publishGate(db,a,owner,env){
 const p=await project(db,a.project_id),scope=scopeFor(p,a),key=await digest(scope),required=pmGate(scope);
 const old=await first(db,'SELECT * FROM gates WHERE project_id=? AND scope_key=?',p.id,key),existing=old?await first(db,'SELECT * FROM gate_showcases WHERE gate_id=?',old.id):null;
 const e=parse(p.evidence)||{};
 if(a.scope.issue_request_id!==undefined)fail('Use exact issue request draft handoff.');
 const attached=await reviewAttachments(db,env,p,scope,a.showcase?.attachment_set_id??a.attachment_set_id,owner);
 const oldFiles=old?await first(db,'SELECT * FROM gate_attachments WHERE gate_id=?',old.id):null;
 if(oldFiles&&(oldFiles.owner_id!==owner||canonical(parse(oldFiles.payload))!==canonical(attached)))fail('Review attachment receipt is immutable.',409);
 if(old&&existing){if(existing.owner_id!==owner)fail('Private Showcase owner required.',403);if(a.showcase){const candidate=await showcaseFor(p,scope,a.showcase,attached);if(await digest(candidate)!==existing.digest)fail('Showcase is immutable; supersede and publish a new exact candidate.',409)}return {decision_id:old.id,state:old.state,showcase_digest:existing.digest,duplicate:true}}
 if(!old&&scope.kind==='pr_showcase'&&scope.merge_after_pm===undefined)fail('New PR Showcase must explicitly set scope.merge_after_pm (true for normal PM-authorized verified merge; false only for an explicit exception).');
 if(old&&!required&&!a.showcase){if(attached&&!oldFiles)fail('Historical gate cannot attach files; publish new exact scope.',409);return {decision_id:old.id,state:old.state,duplicate:true}}
 if(required&&!a.showcase)fail('PM Testing requires the actual verified Showcase before approval.',409);
 if(a.showcase&&!required)fail('Showcase payload belongs only to PM Testing.');
 if(p.revision!==a.expected_revision)fail('Project revision changed.',409);
 if(scope.issue_number&&e.issue?.number!==scope.issue_number||scope.pr_number&&(e.pr?.number!==scope.pr_number||e.pr?.head!==scope.pr_head))fail('Gate must match the observed root issue and designated exact PR.',409);
 if(scope.kind==='merge'&&!old){const accepted=await rows(db,"SELECT g.scope FROM gates g JOIN gate_showcases s ON s.gate_id=g.id WHERE g.project_id=? AND g.state='accepted' AND s.owner_id=?",p.id,owner);if(!accepted.some(x=>{const sc=parse(x.scope);return pmGate(sc)&&sc.pr_number===scope.pr_number&&sc.pr_head===scope.pr_head}))fail('Separate merge review requires actual PM approval for this exact Showcase.',409)}
 const observed=date(a.observed_at),source=requireText(a.source_ref,300,'Evidence source'),payload=required?await showcaseFor(p,scope,a.showcase,attached):null,h=payload?await digest(payload):null;
 if(old){if(old.state!=='pending')fail('Historical decision cannot be altered.',409);if(observed<old.observed_at)fail('Showcase evidence predates this gate.',409);
 try{await run(db,'INSERT INTO gate_showcases(gate_id,owner_id,digest,payload,source_ref,observed_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM gates WHERE id=? AND state=\'pending\')',old.id,owner,h,JSON.stringify(payload),source,observed,old.id)}catch{fail('Concurrent showcase attachment; reread exact gate.',409)}
 const receipt=await first(db,'SELECT * FROM gate_showcases WHERE gate_id=?',old.id);if(receipt?.digest!==h)fail('Exact pending gate changed.',409);return {decision_id:old.id,state:'pending',showcase_digest:h,attached:true}}
 if(scope.kind!=='issue_draft'&&await first(db,"SELECT id FROM gates WHERE project_id=? AND state='pending' AND json_extract(scope,'$.kind')<>'issue_draft'",p.id))fail('An unresolved work review already exists; resolve or explicitly supersede it.',409);
 const short=(p.name.replace(/[^A-Za-z]/g,'').slice(0,3).toUpperCase()||'PRJ')+'-'+(await digest([p.id,key])).slice(0,10).toUpperCase();
 const steps=[db.prepare('INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at) VALUES(?,?,?,?,?,?,?,?)').bind(short,p.id,key,JSON.stringify(scope),requireText(a.title,250,'Decision title'),requireText(a.detail,12000,'Decision evidence'),source,observed)];
 if(attached)steps.push(db.prepare('INSERT INTO gate_attachments(gate_id,owner_id,set_id,manifest_digest,payload) VALUES(?,?,?,?,?)').bind(short,owner,attached.set_id,attached.manifest_digest,JSON.stringify(attached)));
 if(payload)steps.push(db.prepare('INSERT INTO gate_showcases(gate_id,owner_id,digest,payload,source_ref,observed_at) VALUES(?,?,?,?,?,?)').bind(short,owner,h,JSON.stringify(payload),source,observed));
 try{await db.batch(steps)}catch{fail('Concurrent review publication; reread exact candidate.',409)}
 return {decision_id:short,state:'pending',showcase_digest:h,duplicate:false}
}
const PIPELINE_STAGES=['issue_draft','selected','planning','implementation','qa','showcase','pm_testing','independent_review','merge_ready','merged','release_ready','deployed','completed'];
const PIPELINE_NEXT={issue_draft:['selected'],selected:['planning'],planning:['implementation'],implementation:['qa','planning'],qa:['showcase','implementation'],showcase:['pm_testing','planning','implementation'],pm_testing:['independent_review','merge_ready','planning','implementation','completed'],independent_review:['merge_ready','planning','implementation'],merge_ready:['merged','planning'],merged:['release_ready','completed'],release_ready:['deployed','planning'],deployed:['completed'],completed:['issue_draft','selected']};
function stageView(s,p,e,pipe){if(!s)return null;let invalid=s.issue_number!=null&&(pipe?.issue_role!=='selected'||pipe.stale||s.issue_number!==e.issue?.number)||s.pr_number!=null&&(s.pr_number!==e.pr?.number||s.pr_head!==e.pr?.head);return {...s,verification:invalid?'source_changed':Date.now()-Date.parse(s.observed_at)>86400000?'pending':'verified'}}
async function recordStage(db,a,owner){
 const p=await project(db,a.project_id),e=parse(p.evidence)||{},stage=a.stage,pipe=await first(db,'SELECT * FROM pipeline_observations WHERE project_id=?',p.id);
 if(!PIPELINE_STAGES.includes(stage))fail('Unknown verified pipeline stage.');
 const t=date(a.observed_at),source=requireText(a.source_ref,300,'Stage evidence source'),next=requireText(a.next_action,500,'Verified next action'),issue=a.issue_number??null,pr=a.pr_number??null,head=a.pr_head??null,decision=a.decision_id??null,delivery=a.delivery_url?safeShowcaseUrl(a.delivery_url):null;
 if(p.kind==='github'&&stage!=='issue_draft'){if(pipe?.issue_role!=='selected'||pipe.recorded_issue_number!==issue||e.issue?.number!==issue)fail('Stage must bind to the exact selected root issue.',409)}
 if(p.kind==='github'&&['independent_review','merge_ready','merged'].includes(stage)&&pr===null)fail('Stage requires exact designated PR and head.');
 if(pr!==null&&(pr!==e.pr?.number||head!==e.pr?.head)||pr===null&&head!==null)fail('Stage must bind to the exact designated PR/head.',409);
 const g=decision?await first(db,'SELECT * FROM gates WHERE id=? AND project_id=?',decision,p.id):null,gs=g?parse(g.scope):null;
 if(decision&&(!g||gs.issue_number&&gs.issue_number!==issue||gs.pr_number&&(gs.pr_number!==pr||gs.pr_head!==head)))fail('Stage decision must match current project and exact candidate.');
 if(stage==='issue_draft'&&(!g||gs.kind!=='issue_draft'||!['pending','accepted'].includes(g.state)))fail('Issue Draft requires actual Gate 1.');
 if(stage==='pm_testing'&&(!g||g.state!=='pending'||!pmGate(gs)||!await first(db,'SELECT gate_id FROM gate_showcases WHERE gate_id=?',g.id)||p.kind==='github'&&gs.kind!=='local_showcase'&&pr===null))fail('PM Testing requires pending actual Showcase.');
 if(stage==='independent_review'&&(!g||g.state!=='accepted'||!pmGate(gs)))fail('Verified PM Testing approval required before independent review.');
 if(['merge_ready','merged'].includes(stage)){
  const accepted=await rows(db,"SELECT g.scope,g.id FROM gates g JOIN gate_showcases s ON s.gate_id=g.id WHERE g.project_id=? AND g.state='accepted' AND s.owner_id=?",p.id,owner);
  const pm=accepted.find(x=>{const sc=parse(x.scope);return pmGate(sc)&&sc.pr_number===pr&&sc.pr_head===head});
  if(!pm)fail('Verified PM Testing approval for exact head required before merge path.');
  if(Date.now()-Date.parse(pipe?.observed_at)>86400000||Date.now()-Date.parse(e.pr?.observed_at)>86400000)fail('Current issue/PR evidence is stale; verify exact source and required checks again.',409);
  const direct=!!(g&&automaticPM(gs)&&g.state==='accepted'&&accepted.some(x=>x.id===g.id));
  const separate=!!(g&&gs.kind==='merge'&&(stage==='merged'?g.state==='accepted':['pending','accepted'].includes(g.state)));
  if(!direct&&!separate)fail('Exact PM-authorized automatic merge or separately approved legacy merge gate required.');
  if(g.state==='accepted'&&t<(g.approval_observed_at||g.accepted_at))fail('Merge receipt predates its actual approval.',409);
  if(stage==='merged'&&delivery&&delivery!==gs.pr_url&&!(delivery.startsWith(p.source_url+'/commit/')&&/^[a-fA-F0-9]{40}$/.test(delivery.slice((p.source_url+'/commit/').length))))fail('Merged delivery must link the exact PR or its verified same-project merge commit.');
 }
 if(['release_ready','deployed'].includes(stage)&&(!g||gs.kind!=='release'||g.state!==(stage==='release_ready'?'pending':'accepted')&&!(stage==='release_ready'&&g.state==='accepted')))fail('Separate release gate required.');
 if(stage==='completed'&&await first(db,"SELECT id FROM gates WHERE project_id=? AND state='pending'",p.id))fail('Pending approval must be resolved before completed delivery.',409);
 if(['merged','deployed','completed'].includes(stage)&&!delivery)fail('Verified delivered artifact or exact merge/deployment URL required.');
 const old=await first(db,'SELECT * FROM pipeline_stage_receipts WHERE project_id=? ORDER BY id DESC LIMIT 1',p.id);
 let rollover=false,receiptSource=source;
 if(a.previous_root_closed!==undefined){
  const c=a.previous_root_closed;
  if(stage!=='selected'||p.kind!=='github'||!old||!obj(c)||!integer(c.issue_number)||c.issue_number===0||c.issue_number===issue)fail('Closure proof applies only to a verified new selected root.',409);
  const proof={issue_number:c.issue_number,issue_url:linkGithub(p,c.issue_url,'issues',c.issue_number),closed_at:date(c.closed_at),source_ref:requireText(c.source_ref,300,'Verified prior closed issue source'),completion_ref:requireText(c.completion_ref,300,'Verified prior completion source')};
  receiptSource=canonical({source_ref:source,previous_root_closed:proof});
  if(old.issue_number===issue&&old.stage==='selected'&&old.source_ref===receiptSource){/* exact retry below */}
  else{
   if(old.issue_number!==proof.issue_number||proof.closed_at<old.observed_at||proof.closed_at>t)fail('Closure evidence must match the prior root and verified chronology.',409);
   if(Date.now()-Date.parse(pipe?.observed_at)>86400000)fail('Verify the newly selected root again; current pipeline observation is stale.',409);
   const outstanding=await rows(db,"SELECT id,scope FROM gates WHERE project_id=? AND (state='pending' OR (state='accepted' AND handled_at IS NULL))",p.id);
   if(outstanding.some(x=>x.id===old.decision_id||parse(x.scope).issue_number===old.issue_number))fail('Prior root has unresolved approval or execution receipt; do not skip active work.',409);
   rollover=true;
  }
 }
 if(old?.stage==='issue_draft'&&stage==='selected'){const gate=await first(db,"SELECT state FROM gates WHERE id=?",old.decision_id);if(gate?.state!=='accepted')fail('Gate 1 must be accepted before selecting the created issue.',409)}
 if(old&&t<old.observed_at)fail('Stale pipeline stage receipt.',409);
 if(old&&old.stage===stage&&old.issue_number===issue&&old.pr_number===pr&&old.pr_head===head&&old.source_ref===receiptSource&&old.next_action===next&&old.decision_id===decision&&old.delivery_url===delivery)return {stage_id:old.id,stage,duplicate:true};
 if(old&&!rollover&&old.stage!==stage&&!PIPELINE_NEXT[old.stage]?.includes(stage))fail('Unverified pipeline transition; record the actual preceding stage first.',409);
 if(old&&!rollover&&old.issue_number!==null&&old.issue_number!==issue&&old.stage!=='completed')fail('Finish selected root before selecting another.',409);
 if(old&&!rollover&&old.pr_number!==null&&old.pr_number!==pr&&old.stage!=='completed')fail('Feedback and revisions must retain the designated PR.',409);
 if(old?.stage==='pm_testing'&&['implementation','completed'].includes(stage)){const priorGate=await first(db,'SELECT * FROM gates WHERE id=?',old.decision_id);if(!priorGate||priorGate.state!=='accepted'||parse(priorGate.scope).kind!=='local_showcase')fail('Verified local Showcase approval required; use owner feedback for revision or actual merge path.',409)}
 if(old?.stage==='pm_testing'&&stage==='planning'){const previous=await first(db,'SELECT * FROM gates WHERE id=? AND project_id=?',old.decision_id,p.id);const prev=previous?parse(previous.scope):null;const changed=!!(prev?.pr_number===pr&&prev.issue_number===issue&&prev.pr_head!==head&&['superseded','accepted'].includes(previous.state)&&previous.handled_at);if(!changed)fail('Record the exact owner PM feedback receipt or verified retired changed candidate instead.');}
 const result=await run(db,"INSERT INTO pipeline_stage_receipts(project_id,stage,issue_number,pr_number,pr_head,next_action,source_ref,observed_at,decision_id,delivery_url) SELECT ?,?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(id) FROM pipeline_stage_receipts WHERE project_id=?),0)=? AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM pipeline_observations WHERE project_id=? AND issue_role='selected' AND recorded_issue_number=?)) AND (? IS NULL OR NOT EXISTS(SELECT 1 FROM gates WHERE project_id=? AND (state='pending' OR (state='accepted' AND handled_at IS NULL)) AND (json_extract(scope,'$.issue_number')=? OR id=?)))",p.id,stage,issue,pr,head,next,receiptSource,t,decision,delivery,p.id,old?.id||0,p.id,p.revision,issue,p.id,issue,rollover?old.issue_number:null,p.id,old?.issue_number??null,old?.decision_id??null);
 if(!changes(result))fail('Concurrent stage observation; reread current pipeline.',409);
 return {stage_id:(await first(db,'SELECT id FROM pipeline_stage_receipts WHERE project_id=? ORDER BY id DESC LIMIT 1',p.id)).id,stage,duplicate:false}
}
async function recordPMFeedback(db,a,channel='dashboard',owner){
 const g=await first(db,'SELECT * FROM gates WHERE id=? AND project_id=?',a.decision_id,a.project_id),s=g?await first(db,'SELECT * FROM gate_showcases WHERE gate_id=?',g.id):null;
 if(s&&s.owner_id!==owner)fail('Private Showcase owner required.',403);
 if(!g||!s||!pmGate(parse(g.scope))||a.showcase_digest!==s.digest||canonical(a.scope)!==canonical(parse(g.scope)))fail('Exact PM Testing candidate and Showcase required.',409);
 const feedback=requireText(a.feedback,4000,'Owner feedback'),t=channel==='dashboard'?now():date(a.observed_at),ref=channel==='dashboard'?'Dashboard owner feedback':requireText(a.source_ref,300,'Owner message reference');
 if(channel!=='dashboard'&&(a.owner_authored!==true||a.explicit_feedback!==true))fail('Explicit owner-authored feedback required.',403);
 if(t<s.observed_at)fail('Feedback predates exact Showcase.',409);
 const prior=await first(db,'SELECT * FROM pm_feedback WHERE gate_id=?',g.id);
 if(prior){if(prior.feedback===feedback)return {feedback_id:prior.id,duplicate:true};fail('Feedback receipt is immutable.',409)}
 const p=await project(db,g.project_id),e=parse(p.evidence)||{},scope=parse(g.scope);
 if(g.state!=='pending'||scope.issue_number&&scope.issue_number!==e.issue?.number||scope.pr_number&&(scope.pr_number!==e.pr?.number||scope.pr_head!==e.pr?.head))fail('Candidate changed; review the current Showcase.',409);
 const id='PMF-'+(await digest([g.id,s.digest])).slice(0,12).toUpperCase();
 try{await run(db,'INSERT INTO pm_feedback(id,gate_id,project_id,feedback,showcase_digest,owner_ref,created_at) VALUES(?,?,?,?,?,?,?)',id,g.id,g.project_id,feedback,s.digest,ref,t)}catch{fail('Review changed during feedback; reread.',409)}
 return {feedback_id:id,stage:'planning',duplicate:false}
}
async function handlePMFeedback(db,a,owner){
 const f=await first(db,'SELECT f.* FROM pm_feedback f JOIN gate_showcases s ON s.gate_id=f.gate_id WHERE f.id=? AND f.project_id=? AND s.owner_id=?',a.feedback_id,a.project_id,owner);if(!f)fail('Feedback receipt not found.',404);
 const ref=requireText(a.source_ref,300,'Verified handling receipt');if(f.handled_at)return {feedback_id:f.id,duplicate:true};
 await run(db,'UPDATE pm_feedback SET handled_at=?,handled_ref=? WHERE id=? AND handled_at IS NULL',date(a.observed_at),ref,f.id);return {feedback_id:f.id,handled:true}
}
async function supersedeGate(db,a,owner){const old=await first(db,"SELECT * FROM gates WHERE id=? AND state='pending'",a.decision_id);if(!old)fail('Pending decision not found.',409);await gateOwner(db,old,owner);if(parse(old.scope).issue_request_id)fail('Private issue draft is immutable; do not supersede through generic review.');if(parse(old.scope).attachment_manifest_digest&&!await first(db,'SELECT gate_id FROM gate_attachments WHERE gate_id=? AND owner_id=?',old.id,owner))fail('Private review owner required.',403);const reason=requireText(a.reason,500,'Verified superseding reason');let r=await run(db,"UPDATE gates SET state='superseded',handled_ref=?,handled_at=? WHERE id=? AND state='pending'",reason,now(),old.id);if(!changes(r))fail('Decision already resolved.',409);return {decision_id:old.id,state:'superseded'}}
async function approve(db,a,channel='dashboard',owner,env){
 let g=await first(db,'SELECT * FROM gates WHERE id=?',a.decision_id);
 if(!g||g.project_id!==a.project_id||a.confirmed!==true||!obj(a.scope)||canonical(a.scope)!==canonical(parse(g.scope)))fail('Exact decision and candidate confirmation required.',409);
 await gateOwner(db,g,owner);
 let receipt=null,ownerAt=null;
 if(channel==='owner_chat'){
  if(a.owner_authored!==true||a.explicit_approval!==true)fail('Verified explicit owner approval is required.',403);
  receipt=requireText(a.source_ref,300,'Owner message receipt');
  ownerAt=date(a.observed_at);
  if(ownerAt<g.observed_at)fail('Owner approval predates the reviewed candidate.',409);
  const used=await first(db,'SELECT id FROM gates WHERE approval_receipt_ref=?',receipt);
  if(used&&used.id!==g.id)fail('Owner receipt is already bound to another decision.',409);
 }
 const sealed=await first(db,'SELECT * FROM gate_showcases WHERE gate_id=?',g.id);
 if(sealed&&sealed.owner_id!==owner)fail('Private Showcase owner required.',403);
 if(g.state==='accepted')return {decision_id:g.id,state:'accepted',duplicate:true,approval_channel:g.approval_channel||'dashboard',approval_receipt_ref:g.approval_receipt_ref,approval_observed_at:g.approval_observed_at||g.accepted_at};
 if(g.state!=='pending')fail('Decision is no longer pending.',409);
 const exactShowcase=sealed;
 if(parse(g.scope).attachment_manifest_digest)await gateAttachments(db,env,g,owner);
 if(pmGate(parse(g.scope))&&(!exactShowcase||a.showcase_digest!==exactShowcase.digest))fail('Review exact attached Showcase before approving.',409);
 if(channel==='owner_chat'&&exactShowcase&&ownerAt<exactShowcase.observed_at)fail('Owner approval predates Showcase.',409);
 const p=await project(db,g.project_id),scope=parse(g.scope),e=parse(p.evidence)||{};
 if(scope.issue_number&&e.issue?.number!==scope.issue_number||scope.pr_number&&(e.pr?.number!==scope.pr_number||e.pr?.head!==scope.pr_head))fail('Exact source record changed; review new candidate.',409);
 if(scope.kind==='issue_draft'&&scope.issue_request_id){const ir=await issueRow(db,scope.issue_request_id,owner);if(ir.state!=='draft_ready'||(scope.source_kind==='sites')!==(p.kind==='sites')||ir.gate_id!==g.id||ir.source_id!==p.source_id||ir.source_url!==p.source_url||ir.request_digest!==scope.request_digest)fail('Exact issue request identity changed.',409);await sealVerified(db,env,await fileSet(db,ir.id,owner));}
 const t=now();let r;
 try{r=await run(db,"UPDATE gates SET state='accepted',accepted_at=?,approval_channel=?,approval_receipt_ref=?,approval_observed_at=? WHERE id=? AND state='pending' AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)",t,channel,receipt,ownerAt||t,g.id,p.id,p.revision)}catch{fail('Owner receipt conflict; inspect exact current decision.',409)}
 if(!changes(r)){const current=await first(db,'SELECT * FROM gates WHERE id=?',g.id);if(current?.state==='accepted')return {decision_id:g.id,state:'accepted',duplicate:true,approval_channel:current.approval_channel||'dashboard',approval_receipt_ref:current.approval_receipt_ref,approval_observed_at:current.approval_observed_at||current.accepted_at};fail('Decision changed; review current evidence.',409)}
 return {decision_id:g.id,state:'accepted',accepted_at:t,approval_channel:channel,approval_receipt_ref:receipt,approval_observed_at:ownerAt||t}
}
async function chatApproval(db,a,owner,env){return approve(db,a,'owner_chat',owner,env)}
function verifiedGuideUrl(p,value){
 let candidate;try{candidate=new URL(value)}catch{fail('Invalid verified Guide URL.')}
 if(candidate.protocol!=='https:'||candidate.username||candidate.password||candidate.hash||candidate.port)fail('Invalid verified Guide URL.');
 if(p.kind==='github'&&candidate.hostname.endsWith('.github.io')){
  const [owner,repo]=new URL(p.source_url).pathname.split('/').filter(Boolean);
  const path=candidate.pathname.split('/').filter(Boolean);
  const exactPath=path.length===1&&path[0].toLowerCase()===repo.toLowerCase()&&/^\/[^/]+\/?$/.test(candidate.pathname);
  if(candidate.hostname!==(owner.toLowerCase()+'.github.io')||!exactPath)fail('GitHub Pages Guide must belong to the exact registered repository root.');
  const args=[...candidate.searchParams.entries()];
  if(args.length&&(args.length!==1||args[0][0]!=='v'||! /^[a-fA-F0-9]{7,64}$/.test(args[0][1])))fail('Only a verified hexadecimal version cachebuster is allowed.');
  return candidate.href;
 }
 const u=safeUrl(value),host=new URL(u).hostname;
 if(!host.endsWith('.chatgpt.site')&&!(p.kind==='github'&&host==='github.com'&&(u===p.source_url||u.startsWith(p.source_url+'/'))))fail('Verified Site guide or same-project GitHub guide URL required.');
 return u
}
async function observeGuide(db,a){
 const p=await project(db,a.project_id),url=verifiedGuideUrl(p,a.guide_url),source=requireText(a.source_ref,300,'Verified guide source reference'),observed=date(a.observed_at);
 const id=await digest([p.id,source,observed]);const existing=await first(db,'SELECT * FROM guide_observations WHERE id=?',id);
 if(existing){if(existing.guide_url!==url)fail('Guide receipt conflicts with prior verified URL.',409);return {project_id:p.id,guide_url:p.guide_url,revision:p.revision,duplicate:true}}
 if(p.revision!==a.expected_revision)fail('Project revision changed; reread workspace.',409);
 if(p.guide_observed_at&&observed<p.guide_observed_at)fail('Stale guide observation.',409);
 if(p.guide_observed_at===observed&&p.guide_url!==url)fail('Conflicting guide observation timestamp.',409);
 const insert=db.prepare('INSERT INTO guide_observations(id,project_id,guide_url,source_ref,observed_at,recorded_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)').bind(id,p.id,url,source,observed,now(),p.id,p.revision);
 const update=db.prepare('UPDATE projects SET guide_url=?,guide_source_ref=?,guide_observed_at=?,revision=revision+1 WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM guide_observations WHERE id=?)').bind(url,source,observed,p.id,p.revision,id);
 let result;try{result=await db.batch([insert,update])}catch{const retry=await first(db,'SELECT * FROM guide_observations WHERE id=?',id);if(retry?.guide_url===url){const current=await project(db,p.id);return {project_id:p.id,guide_url:current.guide_url,revision:current.revision,duplicate:true}}fail('Concurrent guide observation conflict.',409)}
 if(!changes(result[0])||!changes(result[1]))fail('Concurrent guide observation conflict.',409);
 return {project_id:p.id,guide_url:url,revision:p.revision+1,duplicate:false}
}
async function requestIntent(db,a){let p=await project(db,a.project_id);if(!['shelve','resume','guide'].includes(a.kind)||!str(a.idempotency_key,100))fail('Valid request kind and idempotency key required.');let old=await first(db,'SELECT * FROM requests WHERE idempotency_key=?',a.idempotency_key);if(old){if(old.project_id!==p.id||old.kind!==a.kind)fail('Idempotency key reused incorrectly.',409);return {request_id:old.id,state:old.state,duplicate:true}}if(p.revision!==a.expected_revision)fail('Project state changed; inspect latest evidence.',409);if(a.kind==='shelve'&&(p.desired==='shelved'||a.confirmed!==true))fail('Explicit shelving confirmation required.',409);if(a.kind==='resume'&&p.desired!=='shelved')fail('Project is not shelved.',409);if(a.kind==='guide'&&p.guide_url)fail('Verified guide already exists.',409);let active=await first(db,a.kind==='guide'?"SELECT * FROM requests WHERE project_id=? AND kind='guide' AND state IN ('pending','claimed')":"SELECT * FROM requests WHERE project_id=? AND kind IN ('shelve','resume') AND state IN ('pending','claimed')",p.id);if(active)return {request_id:active.id,state:active.state,duplicate:true};let id=crypto.randomUUID();try{await run(db,"INSERT INTO requests(id,project_id,kind,state,expected_revision,created_at,idempotency_key) VALUES(?,?,?,'pending',?,?,?)",id,p.id,a.kind,p.revision,now(),a.idempotency_key)}catch{fail('Concurrent request; refresh current state.',409)}return {request_id:id,state:'pending'}}
async function cancelRequest(db,a){let r=await first(db,'SELECT * FROM requests WHERE id=?',a.request_id);if(!r)fail('Request not found.',404);if(r.state==='cancelled')return {request_id:r.id,state:r.state};if(r.state==='claimed')fail('Request is being handled; wait for a verified safe outcome.',409);if(r.state==='acknowledged'&&['shelve','resume'].includes(r.kind)){let p=await project(db,r.project_id);return requestIntent(db,{project_id:p.id,expected_revision:p.revision,kind:r.kind==='shelve'?'resume':'shelve',confirmed:true,idempotency_key:'undo:'+r.id})}if(r.state!=='pending')fail('Request is no longer reversible.',409);let q=await run(db,"UPDATE requests SET state='cancelled',outcome_at=? WHERE id=? AND state='pending'",now(),r.id);if(!changes(q))fail('Request changed; inspect latest state.',409);return {request_id:r.id,state:'cancelled'}}
async function claim(db,a){let r=await first(db,'SELECT * FROM requests WHERE id=?',a.request_id);if(!r)fail('Request not found.',404);if(r.state==='claimed')return {request_id:r.id,state:'claimed',duplicate:true};let q=await run(db,"UPDATE requests SET state='claimed',claimed_at=? WHERE id=? AND state='pending'",now(),r.id);if(!changes(q))fail('Request is no longer pending.',409);return {request_id:r.id,state:'claimed'}}
async function normalizeOutcome(p,r,a){let k=r.kind;if(!['acknowledged','failed'].includes(a.state))fail('Outcome must be acknowledged or failed.');let o={source_ref:requireText(a.source_ref,300,'Verified source reference'),detail:requireText(a.detail,2000,'Verified outcome detail'),observed_at:date(a.observed_at)};if(a.state==='acknowledged'){if(k==='shelve'||k==='resume'){if(!['paused_at_checkpoint','resumed_from_checkpoint','no_active_work'].includes(a.proof))fail('Verified worker checkpoint or no-active-work proof required.');if(k==='shelve'&&a.proof==='resumed_from_checkpoint'||k==='resume'&&a.proof==='paused_at_checkpoint')fail('Checkpoint proof does not match request.');o.proof=a.proof;o.checkpoint=a.proof==='no_active_work'?(p.checkpoint||null):requireText(a.checkpoint,300,'Saved checkpoint reference');if(k==='resume'&&p.checkpoint&&o.checkpoint!==p.checkpoint)fail('Resume checkpoint does not match preserved state.',409)}else if(k==='guide'){o.guide_url=verifiedGuideUrl(p,a.guide_url);if(p.guide_observed_at&&(o.observed_at<p.guide_observed_at||o.observed_at===p.guide_observed_at&&p.guide_url!==o.guide_url))fail('Stale guide completion; inspect current verified guide.',409)}}return o}
function sameOutcomeReceipt(p,r,a){const o=parse(r.outcome);return r.state===a.state&&o&&o.source_ref===a.source_ref&&o.detail===a.detail&&o.observed_at===date(a.observed_at)&&(!o.guide_url||o.guide_url===verifiedGuideUrl(p,a.guide_url))&&(!o.proof||o.proof===a.proof)&&(!o.checkpoint||o.proof==='no_active_work'||o.checkpoint===a.checkpoint)}
async function outcome(db,a){
 const r=await first(db,'SELECT * FROM requests WHERE id=?',a.request_id);if(!r)fail('Request not found.',404);
 const p=await project(db,r.project_id);if(sameOutcomeReceipt(p,r,a))return {request_id:r.id,state:r.state,duplicate:true};
 if(r.state!=='claimed')fail('Only claimed requests can be resolved.',409);
 const o=await normalizeOutcome(p,r,a);
 if(o.observed_at<r.claimed_at)fail('Outcome predates claimed request.',409);
 let result;try{result=await run(db,"UPDATE requests SET state=?,outcome_at=?,outcome=? WHERE id=? AND state='claimed' AND NOT EXISTS(SELECT 1 FROM tasks WHERE request_id=? AND state='running')",a.state,now(),JSON.stringify(o),r.id,r.id)}catch{fail('Request outcome conflicts with current project state; reconcile first.',409)}
 if(!changes(result)){const latest=await first(db,'SELECT * FROM requests WHERE id=?',r.id);if(sameOutcomeReceipt(p,latest,a))return {request_id:r.id,state:latest.state,duplicate:true};fail('Request changed or linked worker is unresolved.',409)}
 return {request_id:r.id,state:a.state}
}
function taskIdentity(a){return {id:requireText(a.task_id,200,'Stable task ID'),project_id:requireText(a.project_id,200,'Exact project ID'),worker_ref:requireText(a.worker_ref,300,'Actual worker identity'),source_ref:requireText(a.source_ref,300,'Actual observation receipt'),summary:requireText(a.summary,600,'Actual task summary'),observed_at:taskDate(a.observed_at)}}
function taskDate(value){const stamp=date(value);if(Date.parse(stamp)>Date.now()+30000)fail('Task observation is in the future.');return stamp}
async function taskRecord(db,t){const x=await first(db,'SELECT * FROM tasks WHERE id=?',t.id);if(!x)fail('Task not found.',404);if(x.project_id!==t.project_id||x.worker_ref!==t.worker_ref)fail('Task identity mismatch.',409);return x}
const taskResult=(x,duplicate=false)=>({task_id:x.id,project_id:x.project_id,request_id:x.request_id,state:x.state,observed_at:x.observed_at,verification:x.state==='running'?(Date.now()-Date.parse(x.observed_at)>=TASK_LEASE_MS?'pending':'verified'):null,duplicate});
async function startTask(db,a){
 const t=taskIdentity(a),p=await project(db,t.project_id),rid=a.request_id===undefined?null:requireText(a.request_id,200,'Exact claimed request ID');
 const started=a.started_at===undefined?t.observed_at:date(a.started_at);if(started>t.observed_at)fail('Actual start cannot follow its observation.');
 const same=x=>x.project_id===t.project_id&&x.worker_ref===t.worker_ref&&x.request_id===rid&&x.start_source_ref===t.source_ref&&x.start_summary===t.summary&&x.started_at===started&&x.start_observed_at===t.observed_at;
 const prior=await first(db,'SELECT * FROM tasks WHERE id=?',t.id);if(prior){if(!same(prior))fail('Stable task ID already bound to other start evidence.',409);return taskResult(prior,true)}
 const queue=queueState(await queueSettings(db,p));if(queue.reservation&&!await first(db,'SELECT id FROM tasks WHERE id=?',queue.reservation.task_id)&&(t.id!==queue.reservation.task_id||t.worker_ref!==queue.reservation.worker_ref))fail('Use the exact dispatch reservation task ID and worker before starting work.',409);
 if(rid){const r=await first(db,'SELECT * FROM requests WHERE id=? AND project_id=?',rid,p.id);if(!r||r.state!=='claimed'||r.claimed_at>started)fail('Actual start must match previously claimed request.',409)}
 if(Date.now()-Date.parse(t.observed_at)>=TASK_LEASE_MS)fail('Start observation is stale; verify the current worker before recording.',409);
 try{const result=await run(db,`INSERT INTO tasks(id,project_id,request_id,worker_ref,start_source_ref,start_summary,started_at,start_observed_at,source_ref,summary,observed_at,state)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,'running' WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND (desired='available' OR EXISTS(SELECT 1 FROM requests WHERE id=? AND project_id=? AND state='claimed' AND kind IN ('guide','resume'))))
 AND (? IS NULL OR EXISTS(SELECT 1 FROM requests WHERE id=? AND project_id=? AND state='claimed' AND claimed_at<=?))
 AND (NOT EXISTS(SELECT 1 FROM site_work_issues WHERE project_id=? AND state='selected') OR (EXISTS(SELECT 1 FROM site_work_issues WHERE project_id=? AND state='selected' AND worker_ref=?) AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND state='running')))
 AND NOT EXISTS(SELECT 1 FROM issue_queue_settings q WHERE q.project_id=? AND q.reservation_json IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tasks WHERE id=json_extract(q.reservation_json,'$.task_id')) AND (json_extract(q.reservation_json,'$.task_id')<>? OR json_extract(q.reservation_json,'$.worker_ref')<>?))`,t.id,p.id,rid,t.worker_ref,t.source_ref,t.summary,started,t.observed_at,t.source_ref,t.summary,t.observed_at,p.id,rid,p.id,rid,rid,p.id,started,p.id,p.id,t.worker_ref,p.id,p.id,t.id,t.worker_ref);
 if(!changes(result))fail('Project is shelved or request no longer claimed.',409);
 }catch(e){const x=await first(db,'SELECT * FROM tasks WHERE id=?',t.id);if(x&&same(x))return taskResult(x,true);if(e instanceof Fail)throw e;fail('Conflicting task or already active request worker.',409)}
 return taskResult(await taskRecord(db,t))
}
async function updateTask(db,a){
 const t=taskIdentity(a),x=await taskRecord(db,t);
 if(x.state!=='running')fail('Terminal task cannot be restarted; use a new task ID.',409);
 if(t.observed_at===x.observed_at&&t.source_ref===x.source_ref&&t.summary===x.summary)return taskResult(x,true);
 if(t.observed_at<=x.observed_at||Date.now()-Date.parse(t.observed_at)>=TASK_LEASE_MS)fail('Stale or conflicting task observation.',409);
 const r=await run(db,"UPDATE tasks SET source_ref=?,summary=?,observed_at=? WHERE id=? AND state='running' AND observed_at=?",t.source_ref,t.summary,t.observed_at,x.id,x.observed_at);
 if(!changes(r)){const latest=await taskRecord(db,t);if(latest.state==='running'&&latest.observed_at===t.observed_at&&latest.source_ref===t.source_ref&&latest.summary===t.summary)return taskResult(latest,true);fail('Concurrent task update; verify actual worker and retry.',409)}
 return taskResult(await taskRecord(db,t))
}
async function finishTask(db,a){
 const t=taskIdentity(a),x=await taskRecord(db,t);if(!['completed','failed','paused'].includes(a.state))fail('Verified terminal state required.');
 const checkpoint=a.state==='paused'?requireText(a.checkpoint,300,'Verified safe checkpoint'):null;
 const p=await project(db,x.project_id);let o=null;
 if(x.state!=='running'){
 const same=x.state===a.state&&x.observed_at===t.observed_at&&x.source_ref===t.source_ref&&x.summary===t.summary&&x.checkpoint===checkpoint;
 if(same&&(!x.request_outcome||sameOutcomeReceipt(p,{state:a.state==='completed'?'acknowledged':'failed',outcome:x.request_outcome},{...a,state:a.state==='completed'?'acknowledged':'failed',detail:t.summary,source_ref:t.source_ref,observed_at:t.observed_at})))return taskResult(x,true);
 fail('Task already terminal; conflicting receipt refused.',409);
 }
 if(x.request_id&&a.state!=='paused'){
  const r=await first(db,'SELECT * FROM requests WHERE id=? AND project_id=?',x.request_id,x.project_id);
  if(!r)fail('Linked request not found.',409);
  o=await normalizeOutcome(p,r,{...a,state:a.state==='completed'?'acknowledged':'failed',detail:t.summary,source_ref:t.source_ref,observed_at:t.observed_at});
 }
 const encoded=o?JSON.stringify(o):null;
 const same=y=>y.state===a.state&&y.observed_at===t.observed_at&&y.source_ref===t.source_ref&&y.summary===t.summary&&y.checkpoint===checkpoint&&canonical(parse(y.request_outcome))===canonical(o);
 if(x.state!=='running'){if(same(x))return taskResult(x,true);fail('Task already terminal; conflicting receipt refused.',409)}
 if(t.observed_at<x.observed_at)fail('Terminal observation predates last observed worker activity.',409);
 // The request trigger commits linked outcome and project intent/guide together. Shelf must not hide any unverified/running worker.
 let r;
 try{r=await run(db,`UPDATE tasks SET state=?,source_ref=?,summary=?,observed_at=?,finished_at=?,checkpoint=?,request_outcome=? WHERE id=? AND state='running' AND observed_at=?
 AND (? IS NULL OR EXISTS(SELECT 1 FROM requests WHERE id=? AND state='claimed'))`,
 a.state,t.source_ref,t.summary,t.observed_at,t.observed_at,checkpoint,encoded,x.id,x.observed_at,x.request_id,x.request_id);
 }catch{fail('Linked task or request changed; verify actual outcome before retry.',409)}
 if(!changes(r)){const latest=await taskRecord(db,t);if(same(latest))return taskResult(latest,true);fail('Task, guide, shelf or request changed; reconcile before retry.',409)}
 return taskResult(await taskRecord(db,t))
}
function attentionUrl(p,value){
 const u=safeUrl(value),v=new URL(u);
 if(v.port)fail('Verified source link required.');
 if(v.hostname==='github.com'&&p.kind==='github'&&(u===p.source_url||u.startsWith(p.source_url+'/')))return u;
 if(v.hostname.endsWith('.chatgpt.site'))return u;
 if(v.hostname==='chatgpt.com'&&/^\/c\/[A-Za-z0-9-]+$/.test(v.pathname))return u;
 fail('Verified project, Site or ChatGPT conversation URL required.');
}
async function publishAttention(db,a){
 const p=await project(db,a.project_id);
 if(!['feedback','decision','review'].includes(a.kind))fail('Non-approval attention kind required.');
 const scope_key=requireText(a.scope_key,200,'Stable exact attention scope'),title=requireText(a.title,250,'Decision title'),detail=requireText(a.detail,12000,'Decision context'),source_ref=requireText(a.source_ref,300,'Verified source reference'),source_url=a.source_url?attentionUrl(p,a.source_url):null,observed_at=date(a.observed_at);
 if(await first(db,'SELECT id FROM visual_sets WHERE project_id=? AND scope_key=?',p.id,scope_key))fail('Visual decision scope is already staged; use its exact visual publication.',409);
 const id='ATT-'+(await digest([p.id,scope_key])).slice(0,12).toUpperCase();
 const same=x=>x&&x.kind===a.kind&&x.title===title&&x.detail===detail&&x.source_ref===source_ref&&x.source_url===source_url&&x.observed_at===observed_at;
 let previous=await first(db,'SELECT * FROM owner_attention WHERE id=?',id);
 if(previous){if(!same(previous))fail('Exact attention scope already recorded; supersede it before publishing a new scope.',409);return {attention_id:id,state:previous.state,duplicate:true}}
 try{await run(db,'INSERT INTO owner_attention(id,project_id,scope_key,kind,title,detail,source_ref,source_url,observed_at) VALUES(?,?,?,?,?,?,?,?,?)',id,p.id,scope_key,a.kind,title,detail,source_ref,source_url,observed_at)}catch{previous=await first(db,'SELECT * FROM owner_attention WHERE id=?',id);if(!same(previous))fail('Concurrent attention scope conflict.',409);return {attention_id:id,state:previous.state,duplicate:true}}
 return {attention_id:id,state:'pending'}
}
// Structured presentation is append-only and bound to the exact original attention evidence.
async function attentionBaseDigest(x){return digest({id:x.id,project_id:x.project_id,scope_key:x.scope_key,kind:x.kind,title:x.title,detail:x.detail,source_ref:x.source_ref,source_url:x.source_url,observed_at:x.observed_at})}
function normalizeAttentionPrompt(p){
 if(!obj(p)||!['choice','text'].includes(p.mode))fail('Explicit choice or text mode required.');
 const allowed=new Set(['mode','question','options','recommended_option_id','allow_notes','context']);
 if(Object.keys(p).some(k=>!allowed.has(k)))fail('Unknown attention prompt field.');
 const question=requireText(p.question,250,'Clear question'),context=p.context===undefined?'':requireText(p.context,2500,'Concise context');
 if(p.mode==='text'){if(p.options!==undefined||p.recommended_option_id!==undefined||p.allow_notes!==undefined)fail('Text prompt cannot contain choice options.');return {mode:'text',question,context}}
 if(!Array.isArray(p.options)||p.options.length<2||p.options.length>8||p.allow_notes!==undefined&&typeof p.allow_notes!=='boolean')fail('Choice mode needs two to eight exact options.');
 const options=p.options.map(o=>{if(!obj(o)||Object.keys(o).some(k=>!['id','label','description'].includes(k))||!str(o.id,64)||! /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(o.id))fail('Stable option ID required.');return {id:o.id,label:requireText(o.label,100,'Option label'),description:o.description===undefined?'':requireText(o.description,1000,'Option explanation')}});
 if(new Set(options.map(o=>o.id)).size!==options.length||new Set(options.map(o=>o.label.toLowerCase())).size!==options.length)fail('Duplicate option ID or label.');
 const recommended_option_id=p.recommended_option_id??null;
 if(recommended_option_id!==null&&!options.some(o=>o.id===recommended_option_id))fail('Recommendation must identify an exact option.');
 return {mode:'choice',question,context,options,recommended_option_id,allow_notes:p.allow_notes===true}
}
async function attachAttentionPrompt(db,a,owner){
 owner=visOwner(owner);const x=await first(db,'SELECT * FROM owner_attention WHERE id=? AND project_id=?',a.attention_id,a.project_id);
 if(!x)fail('Exact attention item not found.',404);
 if(await first(db,'SELECT id FROM visual_sets WHERE attention_id=?',x.id))fail('Visual choices already have an exact native presentation.',409);
 const base_digest=await attentionBaseDigest(x);if(base_digest!==a.expected_base_digest)fail('Original attention scope changed; reread exact evidence.',409);
 const prompt=normalizeAttentionPrompt(a.prompt),prompt_digest=await digest({base_digest,prompt}),source_ref=requireText(a.source_ref,300,'Verified question and choices source');
 const same=y=>y?.owner_id===owner&&y.base_digest===base_digest&&y.prompt_digest===prompt_digest&&y.source_ref===source_ref;
 const old=await first(db,'SELECT * FROM attention_prompts WHERE attention_id=?',x.id);
 if(old){if(!same(old))fail('Structured question is immutable; use a newly verified attention scope.',409);return {attention_id:x.id,prompt_digest,duplicate:true}}
 if(x.state!=='pending')fail('Only a pending exact item may attach a question.',409);
 try{const q=await run(db,"INSERT INTO attention_prompts(attention_id,owner_id,base_digest,prompt_digest,payload,source_ref,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM owner_attention WHERE id=? AND state='pending') AND NOT EXISTS(SELECT 1 FROM visual_sets WHERE attention_id=?)",x.id,owner,base_digest,prompt_digest,JSON.stringify(prompt),source_ref,now(),x.id,x.id);
 if(!changes(q))fail('Attention item changed; inspect exact state.',409)}catch(e){const y=await first(db,'SELECT * FROM attention_prompts WHERE attention_id=?',x.id);if(same(y))return {attention_id:x.id,prompt_digest,duplicate:true};if(e instanceof Fail)throw e;fail('Concurrent attention prompt conflict.',409)}
 return {attention_id:x.id,prompt_digest,state:'pending'}
}
async function respondStructuredAttention(db,a,x,p,owner){
 if(p.owner_id!==owner)fail('Private attention question not found.',404);
 if(a.prompt_digest!==p.prompt_digest)fail('Exact question changed; reopen the decision.',409);
 const prompt=parse(p.payload);let option_id=null,notes='',response;
 if(prompt.mode==='choice'){
  const opt=prompt.options.find(o=>o.id===a.option_id);if(!opt)fail('Choose one exact option before submitting.',409);
  if(a.response!==undefined||a.notes!==undefined&&typeof a.notes!=='string')fail('Use the exact choice and optional notes only.');
  notes=(a.notes??'').trim();if(notes.length>3500||notes&&!prompt.allow_notes)fail('Notes are unavailable or too long.');
  option_id=opt.id;response=opt.label+(notes?'\n\n'+notes:'');
 }else{if(a.option_id!==undefined||a.notes!==undefined)fail('Text question expects an answer.');response=requireText(a.response,4000,'Your answer')}
 const same=y=>y?.owner_id===owner&&y.prompt_digest===p.prompt_digest&&y.option_id===option_id&&y.notes===notes&&y.response===response;
 const old=await first(db,'SELECT * FROM attention_prompt_responses WHERE attention_id=?',x.id);
 if(old){if(!same(old))fail('Choice already recorded; conflicting response refused.',409);return {attention_id:x.id,state:x.state,option_id,duplicate:true}}
 if(x.state!=='pending')fail('This item is no longer waiting for your response.',409);
 try{const q=await run(db,"INSERT INTO attention_prompt_responses(attention_id,owner_id,prompt_digest,option_id,notes,response,responded_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM owner_attention WHERE id=? AND state='pending') AND EXISTS(SELECT 1 FROM attention_prompts WHERE attention_id=? AND owner_id=? AND prompt_digest=?)",x.id,owner,p.prompt_digest,option_id,notes,response,now(),x.id,x.id,owner,p.prompt_digest);
 if(!changes(q))fail('Attention item changed; inspect current state.',409)}catch(e){const y=await first(db,'SELECT * FROM attention_prompt_responses WHERE attention_id=?',x.id);if(same(y))return {attention_id:x.id,state:'responded',option_id,duplicate:true};if(e instanceof Fail)throw e;fail('Conflicting choice receipt.',409)}
 return {attention_id:x.id,state:'responded',option_id}
}
async function respondAttention(db,a,owner){
 if(await first(db,"SELECT id FROM visual_sets WHERE attention_id=?",a.attention_id))fail("Visual attention requires exact option IDs.",409);
 const x=await first(db,'SELECT * FROM owner_attention WHERE id=? AND project_id=?',a.attention_id,a.project_id);if(!x)fail('Exact attention item not found.',404);
 const p=await first(db,'SELECT * FROM attention_prompts WHERE attention_id=?',x.id);if(p)return respondStructuredAttention(db,a,x,p,owner);
 if(a.prompt_digest!==undefined||a.option_id!==undefined||a.notes!==undefined)fail('No exact structured question is attached.',409);
 const response=requireText(a.response,4000,'Your response');if(x.state==='responded'&&x.response===response)return {attention_id:x.id,state:x.state,duplicate:true};if(x.state!=='pending')fail('This item is no longer waiting for your response.',409);
 const result=await run(db,"UPDATE owner_attention SET state='responded',response=?,responded_at=? WHERE id=? AND state='pending' AND NOT EXISTS(SELECT 1 FROM attention_prompts WHERE attention_id=?)",response,now(),x.id,x.id);
 if(!changes(result)){const latest=await first(db,'SELECT * FROM owner_attention WHERE id=?',x.id);if(latest?.state==='responded'&&latest.response===response&&!await first(db,'SELECT attention_id FROM attention_prompts WHERE attention_id=?',x.id))return {attention_id:x.id,state:latest.state,duplicate:true};fail('Attention item changed; reopen the question.',409)}
 return {attention_id:x.id,state:'responded'}
}
async function resolveAttention(db,a,owner){
 const visual=await first(db,"SELECT owner_id FROM visual_sets WHERE attention_id=?",a.attention_id);if(visual&&visual.owner_id!==owner)fail("Private visual attention not found.",404);
 const x=await first(db,'SELECT * FROM owner_attention WHERE id=? AND project_id=?',a.attention_id,a.project_id);if(!x)fail('Exact attention item not found.',404);
 const prompt=await first(db,'SELECT owner_id FROM attention_prompts WHERE attention_id=?',x.id);if(prompt&&prompt.owner_id!==owner)fail('Private attention question not found.',404);
 if(!['resolved','superseded'].includes(a.state))fail('Verified resolution or supersession required.');
 const source=requireText(a.source_ref,300,'Verified owner response or superseding source'),detail=requireText(a.detail,2000,'Verified resolution detail'),observed=date(a.observed_at);
 const same=y=>y.state===a.state&&y.resolution_ref===source&&y.resolution_detail===detail&&y.resolved_at===observed;
 if(same(x))return {attention_id:x.id,state:x.state,duplicate:true};
 if(!['pending','responded'].includes(x.state)||observed<x.observed_at||x.responded_at&&observed<x.responded_at)fail('Stale or conflicting attention resolution.',409);
 const result=await run(db,"UPDATE owner_attention SET state=?,resolution_ref=?,resolution_detail=?,resolved_at=? WHERE id=? AND state=?",a.state,source,detail,observed,x.id,x.state);
 if(!changes(result)){const latest=await first(db,'SELECT * FROM owner_attention WHERE id=?',x.id);if(same(latest))return {attention_id:x.id,state:latest.state,duplicate:true};fail('Attention item changed; inspect actual response.',409)}
 return {attention_id:x.id,state:a.state}
}
function registrationSource(value){
 const url=safeUrl(value),u=new URL(url),path=u.pathname.split('/').filter(Boolean);
 if(u.port||!(u.hostname==='github.com'&&path.length===2&&path.every(s=>/^[A-Za-z0-9_.-]+$/.test(s))&& !path[1].endsWith('.git')||u.hostname.endsWith('.chatgpt.site')&&path.length===0))fail('Enter an exact GitHub repository or GPT Site origin.');
 return {url,key:u.hostname==='github.com'?url.toLowerCase():new URL(url).origin};
}
async function queueRegistration(db,a){
 const {url,key}=registrationSource(a.source_url),idem=requireText(a.idempotency_key,100,'Request ID');
 const registered=(await rows(db,'SELECT id,source_url FROM projects')).find(p=>registrationSource(p.source_url).key===key);if(registered)return {project_id:registered.id,state:'verified',duplicate:true};
 let existing=await first(db,'SELECT * FROM registration_requests WHERE idempotency_key=?',idem);if(existing){if(existing.source_key!==key)fail('Request ID was reused for another source.',409);return {request_id:existing.id,state:existing.state,duplicate:true}}
 existing=await first(db,"SELECT * FROM registration_requests WHERE source_key=? AND state IN ('pending','claimed')",key);if(existing)return {request_id:existing.id,state:existing.state,duplicate:true};
 const id=crypto.randomUUID();try{await run(db,"INSERT INTO registration_requests(id,source_url,source_key,state,created_at,idempotency_key) VALUES(?,?,?,'pending',?,?)",id,url,key,now(),idem)}catch{existing=await first(db,"SELECT * FROM registration_requests WHERE source_key=? AND state IN ('pending','claimed')",key);if(existing)return {request_id:existing.id,state:existing.state,duplicate:true};fail('Concurrent registration request; retry after refresh.',409)}
 return {request_id:id,state:'pending'}
}
async function claimRegistration(db,a){
 const x=await first(db,'SELECT * FROM registration_requests WHERE id=?',a.request_id);if(!x)fail('Registration request not found.',404);if(x.state==='claimed')return {request_id:x.id,state:x.state,duplicate:true};
 const q=await run(db,"UPDATE registration_requests SET state='claimed',claimed_at=? WHERE id=? AND state='pending'",now(),x.id);if(!changes(q))fail('Registration is no longer pending.',409);return {request_id:x.id,state:'claimed'}
}
async function cancelRegistration(db,a){
 const x=await first(db,'SELECT * FROM registration_requests WHERE id=?',a.request_id);if(!x)fail('Registration request not found.',404);if(x.state==='cancelled')return {request_id:x.id,state:x.state,duplicate:true};
 const q=await run(db,"UPDATE registration_requests SET state='cancelled',outcome_at=? WHERE id=? AND state='pending'",now(),x.id);if(!changes(q))fail('Registration is already being handled.',409);return {request_id:x.id,state:'cancelled'}
}
async function finishRegistration(db,a){
 const x=await first(db,'SELECT * FROM registration_requests WHERE id=?',a.request_id);if(!x)fail('Registration request not found.',404);
 if(!['verified','failed'].includes(a.state))fail('Actual registration outcome required.');
 const observed_at=date(a.observed_at),source_ref=requireText(a.source_ref,300,'Verified source reference'),detail=requireText(a.detail,1200,'Registration outcome detail');
 let pid=null;if(a.state==='verified'){const p=await project(db,a.project_id);if(registrationSource(p.source_url).key!==x.source_key)fail('Registered project must match the requested canonical source.',409);pid=p.id}
 const o=JSON.stringify({source_ref,detail,observed_at});if(x.state===a.state&&x.project_id===pid&&x.outcome===o)return {request_id:x.id,state:x.state,project_id:pid,duplicate:true};
 if(x.state!=='claimed'||observed_at<x.claimed_at)fail('Actual claimed registration required.',409);
 const q=await run(db,"UPDATE registration_requests SET state=?,outcome_at=?,outcome=?,project_id=? WHERE id=? AND state='claimed'",a.state,observed_at,o,pid,x.id);
 if(!changes(q)){const latest=await first(db,'SELECT * FROM registration_requests WHERE id=?',x.id);if(latest.state===a.state&&latest.project_id===pid&&latest.outcome===o)return {request_id:x.id,state:latest.state,project_id:pid,duplicate:true};fail('Registration changed; verify state.',409)}
 return {request_id:x.id,state:a.state,project_id:pid}
}
async function recordSyncHealth(db,a){
 if(!['ok','failed'].includes(a.status))fail('Actual sync outcome required.');
 const t=date(a.observed_at),source=requireText(a.source_ref,300,'Actual reconciliation receipt'),summary=requireText(a.summary,600,'Actual sync outcome'),old=await first(db,'SELECT * FROM sync_health WHERE id=1');
 if(old&&old.observed_at===t&&old.status===a.status&&old.source_ref===source&&old.summary===summary)return {...old,duplicate:true};
 if(old&&old.observed_at>=t)fail('Stale sync receipt.',409);
 const q=await run(db,`INSERT INTO sync_health(id,status,source_ref,summary,observed_at,last_success_at) VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,source_ref=excluded.source_ref,summary=excluded.summary,observed_at=excluded.observed_at,last_success_at=COALESCE(excluded.last_success_at,sync_health.last_success_at) WHERE excluded.observed_at>sync_health.observed_at`,a.status,source,summary,t,a.status==='ok'?t:null);
 if(!changes(q)){const latest=await first(db,'SELECT * FROM sync_health WHERE id=1');if(latest?.observed_at===t&&latest.status===a.status&&latest.source_ref===source&&latest.summary===summary)return {...latest,duplicate:true};fail('Concurrent sync receipt; verify actual reconciliation.',409);}
 return await first(db,'SELECT * FROM sync_health WHERE id=1')
}
async function observePipeline(db,a){
 const p=await project(db,a.project_id);if(p.kind!=='github')fail('GitHub pipeline observation requires GitHub repository.');
 if(!['selected','historical','unclassified','no_current_issue'].includes(a.issue_role))fail('Explicit verified issue classification required.');
 const e=parse(p.evidence)||{},number=a.recorded_issue_number??null;
 if(['selected','historical','unclassified'].includes(a.issue_role)&&(!integer(number)||number===0||number!==e.issue?.number)||a.issue_role==='no_current_issue'&&number!==null&&(!integer(number)||number!==e.issue?.number))fail('Classification must refer to the exact recorded issue.',409);
 if(!Array.isArray(a.backlog)||a.backlog.length>50)fail('Bounded verified backlog required.');
 const seen=new Set(),backlog=a.backlog.map(b=>{if(!integer(b.number)||b.number===0||seen.has(b.number)||a.issue_role==='selected'&&b.number===number)fail('Duplicate or invalid backlog issue.');seen.add(b.number);return {number:b.number,title:requireText(b.title,250,'Backlog issue title'),url:linkGithub(p,b.url,'issues',b.number)}});
 const t=date(a.observed_at),source=requireText(a.source_ref,300,'Verified pipeline receipt'),encoded=JSON.stringify(backlog),old=await first(db,'SELECT * FROM pipeline_observations WHERE project_id=?',p.id);
 if(old&&old.observed_at===t&&old.issue_role===a.issue_role&&old.recorded_issue_number===number&&old.backlog===encoded&&old.source_ref===source)return {...old,backlog,duplicate:true};
 if(old&&old.observed_at>=t)fail('Stale pipeline receipt.',409);const qs=await queueSettings(db,p);if(qs.managed&&a.issue_role==='selected'&&!(old?.issue_role==='selected'&&old.recorded_issue_number===number)&&qs.active_key!==queueKey(number))fail('Use exact durable issue queue selection for a new root.',409);
 const q=await run(db,`INSERT INTO pipeline_observations(project_id,issue_role,recorded_issue_number,backlog,source_ref,observed_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?) ON CONFLICT(project_id) DO UPDATE SET issue_role=excluded.issue_role,recorded_issue_number=excluded.recorded_issue_number,backlog=excluded.backlog,source_ref=excluded.source_ref,observed_at=excluded.observed_at WHERE excluded.observed_at>pipeline_observations.observed_at`,p.id,a.issue_role,number,encoded,source,t,p.id,p.revision);
 if(!changes(q))fail('Concurrent pipeline or source change; verify current issue.',409);
 return {project_id:p.id,issue_role:a.issue_role,recorded_issue_number:number,backlog,observed_at:t}
}
// Private immutable raster boards. Asset publication is separate from owner choice and formal approvals.
const VIS_CHUNK=49152,VIS_MAX=8*1024*1024,VIS_PIXEL_MAX=16000000;
const visId=n=>'V-'+String(n).padStart(4,'0');
function visOwner(owner){if(!str(owner,300))fail('Authenticated visual-board owner required.',401);return owner}
const groupKey=x=>{if(typeof x!=='string'||!/^[a-z0-9][a-z0-9-]{0,47}$/.test(x))fail('Stable visual group key required.');return x};
const shaHex=x=>{if(typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x))fail('Exact lowercase SHA-256 required.');return x};
async function bytesHash(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function visSet(db,id,owner){const x=await first(db,'SELECT * FROM visual_sets WHERE id=? AND owner_id=?',id,visOwner(owner));if(!x)fail('Private visual set not found.',404);return x}
async function visGroup(db,set,key,owner){const visual=await visSet(db,set,owner);if(visual.state==='discarded')fail('Private visual draft discarded.',404);const g=await first(db,'SELECT * FROM visual_groups WHERE set_id=? AND group_key=?',set,groupKey(key));if(!g)fail('Private board group not found.',404);return g}
function visualManifest(p,a){
 if(!['feedback','decision','review'].includes(a.kind))fail('Non-approval visual kind required.');
 if(!Array.isArray(a.groups)||!a.groups.length||a.groups.length>8)fail('One to eight visual groups required.');
 const keys=new Set();
 const groups=a.groups.map((g,i)=>{
 const key=groupKey(g.group_key);if(keys.has(key))fail('Duplicate visual group key.');keys.add(key);
 const image=g.image;if(!obj(image)||!['image/png','image/jpeg'].includes(image.mime)||!integer(image.bytes)||image.bytes<24||image.bytes>VIS_MAX||!integer(image.width)||!integer(image.height)||image.width<8||image.height<8||image.width*image.height>VIS_PIXEL_MAX)fail('Verified raster dimensions, MIME and byte count required.');
 if(!Array.isArray(g.options)||g.options.length<2||g.options.length>12)fail('Two to twelve options per board required.');
 const labels=new Set(),crops=new Set();
 return {group_key:key,title:requireText(g.title,160,'Group title'),source_ref:requireText(g.source_ref,300,'Authorized image source receipt'),image:{sha256:shaHex(image.sha256),bytes:image.bytes,mime:image.mime,width:image.width,height:image.height},options:g.options.map(o=>{
 const label=requireText(o.label,160,'Option title'),crop=o.crop;
 if(labels.has(label.toLowerCase()))fail('Duplicate option title within group.');labels.add(label.toLowerCase());
 if(!Array.isArray(crop)||crop.length!==4||!crop.every(integer)||crop[2]<1||crop[3]<1||crop[0]+crop[2]>image.width||crop[1]+crop[3]>image.height)fail('Exact in-bounds raster crop required.');
 const geometry=JSON.stringify(crop);if(crops.has(geometry))fail('Duplicate option crop within group.');crops.add(geometry);return {label,crop}
 })}
 });
 return {kind:a.kind,title:requireText(a.title,250,'Visual decision title'),detail:requireText(a.detail,12000,'Decision context'),source_ref:requireText(a.source_ref,300,'Verified source reference'),source_url:a.source_url?attentionUrl(p,a.source_url):null,observed_at:date(a.observed_at),groups}
}
async function visDetails(db,x){
 const groups=await rows(db,'SELECT * FROM visual_groups WHERE set_id=? ORDER BY ordinal',x.id),options=await rows(db,'SELECT * FROM visual_options WHERE set_id=? ORDER BY ordinal,number',x.id);
 return {set_id:x.id,project_id:x.project_id,attention_id:x.attention_id,state:x.state,groups:groups.map(g=>({group_key:g.group_key,title:g.title,source_ref:g.source_ref,width:g.width,height:g.height,mime:g.mime,sha256:g.expected_sha,bytes:g.expected_bytes,uploaded:!!g.stored_at,image_url:g.stored_at&&x.state!=='discarded'?'/api/visual-board/'+x.id+'/'+g.group_key:null,options:options.filter(o=>o.group_key===g.group_key).map(o=>({id:visId(o.number),label:o.label,crop:parse(o.crop)}))}))}
}
async function prepareVisual(db,a,owner){
 visOwner(owner);const p=await project(db,a.project_id),scope=requireText(a.scope_key,200,'Stable exact visual decision scope'),manifest=visualManifest(p,a),encoded=canonical(manifest),id='VIS-'+(await digest([p.id,scope])).slice(0,16).toUpperCase();
 const prior=await first(db,'SELECT * FROM visual_sets WHERE id=?',id);if(prior){if(prior.owner_id!==owner||prior.manifest!==encoded)fail('Exact visual scope already bound to different evidence.',409);return {...await visDetails(db,prior),duplicate:true}}
 if(await first(db,'SELECT id FROM owner_attention WHERE project_id=? AND scope_key=?',p.id,scope))fail('Existing attention scope is already recorded; create a distinct verified visual scope.',409);
 const ops=[db.prepare("INSERT INTO visual_sets(id,project_id,owner_id,scope_key,manifest,state,created_at) VALUES(?,?,?,?,?,'staged',?)").bind(id,p.id,owner,scope,encoded,now())];
 for(const [i,g] of manifest.groups.entries()){
 ops.push(db.prepare('INSERT INTO visual_groups(set_id,group_key,ordinal,title,source_ref,expected_sha,expected_bytes,mime,width,height) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,g.group_key,i,g.title,g.source_ref,g.image.sha256,g.image.bytes,g.image.mime,g.image.width,g.image.height));
 for(const [j,o] of g.options.entries())ops.push(db.prepare('INSERT INTO visual_options(set_id,group_key,ordinal,label,crop) VALUES(?,?,?,?,?)').bind(id,g.group_key,j,o.label,JSON.stringify(o.crop)));
 }
 try{await db.batch(ops)}catch{const q=await first(db,'SELECT * FROM visual_sets WHERE id=?',id);if(q?.owner_id===owner&&q.manifest===encoded)return {...await visDetails(db,q),duplicate:true};fail('Concurrent visual scope conflict.',409)}
 return await visDetails(db,await visSet(db,id,owner))
}
const visAssetKey=g=>'board/'+g.set_id+'/'+g.group_key+'/'+g.expected_sha;
const visChunkKey=(g,index)=>'stage/'+g.set_id+'/'+g.group_key+'/'+g.expected_sha+'/'+index;
function r2(env){if(!env?.BOARDS)fail('Private board storage unavailable.',503);return env.BOARDS}
function checkRaster(bytes,g){
 const b=new Uint8Array(bytes),v=new DataView(b.buffer,b.byteOffset,b.byteLength);let w,h;
 if(g.mime==='image/png'){
 const sig=[137,80,78,71,13,10,26,10];if(b.length<33||sig.some((n,i)=>b[i]!==n)||v.getUint32(8)!==13||String.fromCharCode(...b.slice(12,16))!=='IHDR'||String.fromCharCode(...b.slice(-8,-4))!=='IEND')fail('Invalid PNG raster.');
 w=v.getUint32(16);h=v.getUint32(20);
 }else{
 const frame=checkJpegRaster(b);w=frame.width;h=frame.height;
 if(frame.orientation>=5&&frame.orientation<=8&&g.width===h&&g.height===w){[w,h]=[h,w];}
 }
 if(w!==g.width||h!==g.height||w*h>VIS_PIXEL_MAX)fail('Raster dimensions do not match the verified manifest.');
}
async function storeVisual(db,g,bytes,owner,env){
 const s=await visSet(db,g.set_id,owner);if(bytes.byteLength!==g.expected_bytes||await bytesHash(bytes)!==g.expected_sha)fail('Raster bytes do not match the verified image SHA and size.');
 checkRaster(bytes,g);const bucket=r2(env),key=visAssetKey(g);
 if(g.stored_at){if(!await bucket.head(key))fail('Verified raster storage missing; inspect source.',503);return {set_id:g.set_id,group_key:g.group_key,uploaded:true,duplicate:true}}
 if(s.state!=='staged')fail('Published visual board cannot change.',409);
 // Identical verified bytes under immutable manifest-derived key; safe concurrent exact replay.
 await bucket.put(key,bytes,{httpMetadata:{contentType:g.mime}});
 const q=await run(db,"UPDATE visual_groups SET stored_at=? WHERE set_id=? AND group_key=? AND stored_at IS NULL AND EXISTS(SELECT 1 FROM visual_sets WHERE id=? AND owner_id=? AND state='staged')",now(),g.set_id,g.group_key,g.set_id,owner);
 if(!changes(q)){const latest=await visGroup(db,g.set_id,g.group_key,owner);if(!latest.stored_at)fail('Visual set changed; verify current draft.',409);return {set_id:g.set_id,group_key:g.group_key,uploaded:true,duplicate:true}}
 return {set_id:g.set_id,group_key:g.group_key,uploaded:true}
}
async function uploadVisualChunk(db,a,owner,env){
 const g=await visGroup(db,a.set_id,a.group_key,owner);
 if(!integer(a.index)||a.index>=Math.ceil(g.expected_bytes/VIS_CHUNK))fail('Invalid board chunk index.');
 const expected=Math.min(VIS_CHUNK,g.expected_bytes-a.index*VIS_CHUNK);
 if(typeof a.base64!=='string'||a.base64.length!==Math.ceil(expected/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(a.base64))fail('Invalid bounded board chunk.');
 let b;try{b=Uint8Array.from(atob(a.base64),x=>x.charCodeAt(0))}catch{fail('Invalid board chunk encoding.')}
 if(b.byteLength!==expected)fail('Board chunk byte length mismatch.');
 if(g.stored_at)return {set_id:g.set_id,group_key:g.group_key,index:a.index,uploaded:true,duplicate:true};
 const s=await visSet(db,g.set_id,owner);if(s.state!=='staged')fail('Published visual board cannot change.',409);
 const bucket=r2(env),key=visChunkKey(g,a.index),head=await bucket.head(key);if(head){const old=await bucket.get(key);if(await bytesHash(await old.arrayBuffer())!==await bytesHash(b))fail('Conflicting immutable board chunk.',409);return {index:a.index,duplicate:true}}
 await bucket.put(key,b);return {index:a.index,received_bytes:b.byteLength}
}
async function finishVisualAsset(db,a,owner,env){
 const g=await visGroup(db,a.set_id,a.group_key,owner),bucket=r2(env);if(g.stored_at){if(!await bucket.head(visAssetKey(g)))fail('Verified raster missing.',503);return {set_id:g.set_id,group_key:g.group_key,uploaded:true,duplicate:true}}
 const b=new Uint8Array(g.expected_bytes);for(let i=0;i<Math.ceil(b.length/VIS_CHUNK);i++){const chunk=await bucket.get(visChunkKey(g,i));if(!chunk)fail('Missing board chunk '+i+'.',409);const bytes=new Uint8Array(await chunk.arrayBuffer());if(bytes.length!==Math.min(VIS_CHUNK,b.length-i*VIS_CHUNK))fail('Board chunk length mismatch.',409);b.set(bytes,i*VIS_CHUNK)}
 return storeVisual(db,g,b,owner,env)
}
async function uploadVisualBrowser(r,env,owner){
 if(!sameOrigin(r))fail('Same-origin owner upload required.',403);
 const g=await visGroup(env.DB,r.headers.get('X-Visual-Set'),r.headers.get('X-Visual-Group'),owner);
 if(r.headers.get('Content-Type')!=='application/octet-stream')fail('Raster upload content type required.',415);
 const reader=r.body?.getReader();if(!reader)fail('Raster upload bytes required.');
 const b=new Uint8Array(g.expected_bytes);let offset=0;for(;;){const {done,value}=await reader.read();if(done)break;if(offset+value.byteLength>b.length){await reader.cancel();fail('Raster upload exceeds verified size.',413)}b.set(value,offset);offset+=value.byteLength}
 if(offset!==b.length)fail('Raster upload length mismatch.');
 return json(await storeVisual(env.DB,g,b,owner,env))
}
async function publishVisual(db,a,owner,env){
 const x=await visSet(db,a.set_id,owner);if(x.state==='published')return {...await visDetails(db,x),duplicate:true};if(x.state!=='staged')fail('Discarded visual draft cannot publish.',409);
 const groups=await rows(db,'SELECT * FROM visual_groups WHERE set_id=?',x.id),bucket=r2(env);for(const g of groups)if(!g.stored_at||!await bucket.head(visAssetKey(g)))fail('Complete verified private raster uploads for every group before publication.',409);
 const id='ATT-'+(await digest([x.project_id,x.scope_key])).slice(0,12).toUpperCase();
 let q;try{q=await run(db,"UPDATE visual_sets SET attention_id=?,state='published',published_at=? WHERE id=? AND owner_id=? AND state='staged' AND NOT EXISTS(SELECT 1 FROM visual_groups WHERE set_id=? AND stored_at IS NULL)",id,now(),x.id,owner,x.id)}catch{fail('Existing attention or concurrent visual publication conflict.',409)}
 if(!changes(q)){const latest=await visSet(db,x.id,owner);if(latest.state==='published'&&latest.attention_id===id)return {...await visDetails(db,latest),duplicate:true};fail('Visual draft discarded or changed before publication.',409)}
 return await visDetails(db,await visSet(db,x.id,owner))
}
async function discardVisual(db,a,owner){
 const x=await visSet(db,a.set_id,owner),ref=requireText(a.source_ref,300,'Verified discard receipt');
 if(x.state==='discarded'&&x.discard_ref===ref)return {set_id:x.id,state:'discarded',duplicate:true};
 if(x.state!=='staged')fail('Only unpublished visual drafts may be discarded; previous IDs and records remain.',409);
 let q=await run(db,"UPDATE visual_sets SET state='discarded',discarded_at=?,discard_ref=? WHERE id=? AND owner_id=? AND state='staged'",now(),ref,x.id,owner);
 if(!changes(q)){const latest=await visSet(db,x.id,owner);if(latest.state==='discarded'&&latest.discard_ref===ref)return {set_id:x.id,state:'discarded',duplicate:true};fail('Visual draft changed; inspect current state.',409)}
 return {set_id:x.id,state:'discarded'}
}
async function discardVisualBrowser(db,a,owner){
 if(a.confirmed!==true)fail('Explicit discard confirmation required.',409);
 return discardVisual(db,{set_id:a.set_id,source_ref:'dashboard:'+a.set_id},owner)
}
async function getVisualBoard(db,env,id,key,owner){
 const g=await visGroup(db,id,key,owner);if(!g.stored_at)fail('Private raster not uploaded.',404);
 const o=await r2(env).get(visAssetKey(g));if(!o)fail('Private raster unavailable.',503);
 return new Response(o.body,{headers:{'Content-Type':g.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"} })
}
async function recordVisualResponse(db,a,owner,chat=false){
 const x=await first(db,"SELECT * FROM visual_sets WHERE attention_id=? AND project_id=? AND owner_id=? AND state='published'",a.attention_id,a.project_id,visOwner(owner));if(!x)fail('Exact private visual attention not found.',404);
 const g=await visDetails(db,x);if(!Array.isArray(a.option_ids)||a.option_ids.length!==g.groups.length||new Set(a.option_ids).size!==a.option_ids.length)fail('Select exactly one unique option from every group.');
 const ids=[];for(const group of g.groups){const chosen=group.options.filter(o=>a.option_ids.includes(o.id));if(chosen.length!==1)fail('Select exactly one option from each displayed group.');ids.push(chosen[0].id)}
 const notes=a.notes===undefined||typeof a.notes==='string'&&!a.notes.trim()?'':requireText(a.notes,4000,'Optional notes'),encoded=JSON.stringify(ids),stamp=chat?date(a.observed_at):now(),source=chat?requireText(a.source_ref,300,'Verified owner message receipt'):'dashboard:'+a.attention_id;
 if(chat&&a.owner_authored!==true)fail('Actual explicit owner choice required.',403);
 const attention=await first(db,'SELECT * FROM owner_attention WHERE id=?',a.attention_id);if(!attention||stamp<attention.observed_at)fail('Choice predates exact visual decision.',409);
 const prior=await first(db,'SELECT * FROM visual_responses WHERE attention_id=?',a.attention_id);
 if(prior){if(prior.owner_id!==owner||prior.choices!==encoded||prior.notes!==notes)fail('Visual choice already recorded; conflicting response refused.',409);return {attention_id:a.attention_id,state:attention.state,option_ids:ids,duplicate:true}}
 if(attention.state!=='pending')fail('Visual attention is no longer pending.',409);
 try{await run(db,'INSERT INTO visual_responses(attention_id,set_id,owner_id,choices,notes,source_ref,channel,observed_at,recorded_at) VALUES(?,?,?,?,?,?,?,?,?)',a.attention_id,x.id,owner,encoded,notes,source,chat?'owner_chat':'dashboard',stamp,now())}catch{const p=await first(db,'SELECT * FROM visual_responses WHERE attention_id=?',a.attention_id);if(p?.owner_id===owner&&p.choices===encoded&&p.notes===notes)return {attention_id:a.attention_id,state:'responded',option_ids:ids,duplicate:true};fail('Visual response conflict or request already changed.',409)}
 return {attention_id:a.attention_id,state:'responded',option_ids:ids}
}
async function recordVisualChat(db,a,owner){return recordVisualResponse(db,a,owner,true)}
async function visualAttentionRows(db,list,owner){
 const output=[];for(const x of list){const v=await first(db,'SELECT * FROM visual_sets WHERE attention_id=?',x.id);if(v){if(v.owner_id!==owner)continue;const response=await first(db,'SELECT choices,notes,source_ref,channel,observed_at,recorded_at FROM visual_responses WHERE attention_id=?',x.id);output.push({...x,visual:await visDetails(db,v),visual_response:response?{...response,option_ids:parse(response.choices),choices:undefined}:null})}else{const p=await first(db,'SELECT * FROM attention_prompts WHERE attention_id=?',x.id);if(p&&p.owner_id!==owner)continue;const response=p?await first(db,'SELECT prompt_digest,option_id,notes,response,responded_at FROM attention_prompt_responses WHERE attention_id=? AND owner_id=?',x.id,owner):null;output.push({...x,attention_base_digest:await attentionBaseDigest(x),...(p?{prompt:{...parse(p.payload),digest:p.prompt_digest,source_ref:p.source_ref},prompt_response:response}: {})})}}return output
}
async function getVisualDrafts(db,owner){const sets=await rows(db,"SELECT * FROM visual_sets WHERE owner_id=? AND state='staged' ORDER BY created_at DESC LIMIT 30",visOwner(owner));return Promise.all(sets.map(async x=>({...await visDetails(db,x),title:parse(x.manifest).title})))}
async function listRequests(db,a,owner){const showcases=await rows(db,'SELECT * FROM gate_showcases WHERE owner_id=?',owner),gateFiles=await rows(db,'SELECT * FROM gate_attachments WHERE owner_id=?',owner),projects=await rows(db,'SELECT id,evidence FROM projects'),pipelines=await rows(db,'SELECT * FROM pipeline_observations');return {issue_queues:(await rows(db,'SELECT * FROM issue_queue_settings')).map(q=>({project_id:q.project_id,...queueState(q)})),issue_requests:await issueQueue(db,owner),issue_draft_feedback:await draftFeedbackRows(db,owner),site_work_issues:await siteWorkQueue(db,owner),pm_feedback:await rows(db,'SELECT f.* FROM pm_feedback f JOIN gate_showcases s ON s.gate_id=f.gate_id WHERE f.handled_at IS NULL AND s.owner_id=? ORDER BY f.created_at',owner),attention_responses:await visualAttentionRows(db,await rows(db,"SELECT * FROM owner_attention WHERE state='responded' ORDER BY responded_at"),owner),registration_requests:await rows(db,"SELECT * FROM registration_requests WHERE state IN ('pending','claimed') ORDER BY created_at"),tasks:await rows(db,"SELECT * FROM tasks WHERE state='running' ORDER BY observed_at DESC,id"),requests:await rows(db,"SELECT * FROM requests WHERE state IN ('pending','claimed') ORDER BY created_at LIMIT 100"),accepted_decisions:(await rows(db,"SELECT g.* FROM gates g LEFT JOIN issue_requests ir ON ir.gate_id=g.id LEFT JOIN gate_attachments gs ON gs.gate_id=g.id WHERE g.state='accepted' AND g.handled_at IS NULL AND (ir.id IS NULL OR ir.owner_id=?) AND (json_extract(g.scope,'$.attachment_manifest_digest') IS NULL OR gs.owner_id=?) ORDER BY g.accepted_at LIMIT 100",owner,owner)).map(g=>gateView(g,showcases,parse(projects.find(p=>p.id===g.project_id)?.evidence)||{},pipelines.find(p=>p.project_id===g.project_id),gateFiles))}}
async function markHandled(db,a,owner){let g=await first(db,"SELECT * FROM gates WHERE id=? AND state='accepted'",a.decision_id);if(!g)fail('Accepted decision not found.',404);await gateOwner(db,g,owner);if(parse(g.scope).issue_request_id)fail('Use verified issue creation receipt.');if(g.handled_at)return {decision_id:g.id,duplicate:true};const scope=parse(g.scope);
 if(automaticPM(scope)){
  const sealed=await first(db,'SELECT owner_id FROM gate_showcases WHERE gate_id=?',g.id);if(sealed?.owner_id!==owner)fail('Private Showcase owner required.',403);
  const merged=await first(db,"SELECT id FROM pipeline_stage_receipts WHERE decision_id=? AND stage='merged' AND issue_number=? AND pr_number=? AND pr_head=?",g.id,scope.issue_number,scope.pr_number,scope.pr_head);
  if(!merged){const p=await project(db,g.project_id),e=parse(p.evidence)||{},changed=scope.issue_number!==e.issue?.number||scope.pr_number!==e.pr?.number||scope.pr_head!==e.pr?.head;
   if(a.disposition!=='candidate_changed'||!changed)fail('Automatic merge approval remains queued until verified exact merge or explicitly verified changed candidate.',409);
  }
 }
 await run(db,"UPDATE gates SET handled_at=?,handled_ref=? WHERE id=? AND state='accepted' AND handled_at IS NULL",now(),requireText(a.source_ref,300,'Verified handling reference'),g.id);return {decision_id:g.id,handled:true}}
const taskFields={project_id:{type:'string'},task_id:{type:'string'},worker_ref:{type:'string'},source_ref:{type:'string'},summary:{type:'string'},observed_at:{type:'string'}},taskRequired=Object.keys(taskFields);
const schema=(description,properties,required=Object.keys(properties))=>({description,inputSchema:{type:'object',properties:Object.fromEntries(Object.entries(properties).map(([k,v])=>[k,typeof v==='string'?{type:v}:v])),required,additionalProperties:false}});
const visualOptionSchema={type:'object',properties:{label:{type:'string'},crop:{type:'array',items:{type:'integer'},minItems:4,maxItems:4}},required:['label','crop'],additionalProperties:false};
const visualGroupSchema={type:'object',properties:{group_key:{type:'string'},title:{type:'string'},source_ref:{type:'string'},image:{type:'object',properties:{sha256:{type:'string'},bytes:{type:'integer'},mime:{enum:['image/png','image/jpeg']},width:{type:'integer'},height:{type:'integer'}},required:['sha256','bytes','mime','width','height'],additionalProperties:false},options:{type:'array',items:visualOptionSchema}},required:['group_key','title','source_ref','image','options'],additionalProperties:false};
const schemas={
 record_issue_draft_chat_feedback:schema('Record explicit owner feedback on exact pending issue draft, retire only that decision; never creates work.',{project_id:'string',decision_id:'string',request_id:'string',scope:{type:'object'},feedback:'string',owner_authored:'boolean',explicit_feedback:'boolean',source_ref:'string',observed_at:'string'},['project_id','decision_id','scope','feedback','owner_authored','explicit_feedback','source_ref','observed_at']),
 claim_issue_draft_feedback:schema('Lease exact draft feedback and read immutable original scope/request snapshot, not an approval.',{feedback_id:'string',claim_token:'string'}),
 read_issue_draft_feedback_file_chunk:schema('Read one bounded verified original intake attachment chunk by live draft feedback claim.',{feedback_id:'string',claim_token:'string',file_id:'string',index:'integer'}),
 publish_revised_issue_draft:schema('Publish new exact immutable draft revision from claimed owner feedback; original draft and private request attachments retained. Body excludes internal request marker; does not approve/create.',{feedback_id:'string',claim_token:'string',title:'string',body:'string',source_ref:'string'}),
 get_issue_queue:schema('Read durable project queue, actual issue library, independent settings, exact dispatch reservation and receipts.',{project_id:'string'}),
 observe_issue_library:schema('Record verified GitHub issue open/closed status and independently verified owner authority; no external action.',{project_id:'string',source_id:'string',observed_at:'string',source_ref:'string',issues:{type:'array',items:{type:'object',properties:{number:{type:'integer'},title:{type:'string'},description:{type:'string'},url:{type:'string'},state:{enum:['open','closed']},closed_at:{type:'string'},owner_authorized:{type:'boolean'},authority_ref:{type:'string'}},required:['number','title','description','url','state'],additionalProperties:false}}}),
 recommend_issue_order:schema('Record evidence-backed order recommendation without changing active or queued ordering.',{project_id:'string',expected_revision:'integer',operation_id:'string',reason:'string',source_ref:'string',order:{type:'array',items:{type:'string'}}}),
 auto_order_issue_queue:schema('Reorder only eligible queued issues when Auto-Order enabled; never starts work.',{project_id:'string',expected_revision:'integer',operation_id:'string',reason:'string',source_ref:'string',order:{type:'array',items:{type:'string'}}}),
 select_next_issue:schema('Reserve exact next eligible issue via CAS; current auto-implementation or explicit PM Start only. Returns immutable deterministic task reservation; does not launch work.',{project_id:'string',expected_revision:'integer',operation_id:'string',issue_key:'string',worker_ref:'string',source_ref:'string',reason:'string'}),
 reconcile_queue_dispatch:schema('Refresh original dispatch reservation after independently verified no-worker evidence; same worker and task ID only, never launches.',{project_id:'string',expected_revision:'integer',operation_id:'string',issue_key:'string',worker_ref:'string',task_id:'string',no_worker_verified:'boolean',source_ref:'string',reason:'string'}),
 complete_issue_queue_root:schema('Clear exact selected queue root only after verified actual GitHub closure/history or completed Site work and terminal dispatch task; never launches.',{project_id:'string',expected_revision:'integer',operation_id:'string',issue_key:'string',source_ref:'string',reason:'string'}),
 split_issue_request:schema('Split one exact claimed broad request into individually reviewable child scopes, sharing immutable verified private original attachments; no issue creation.',{request_id:'string',claim_token:'string',source_ref:'string',children:{type:'array',items:{type:'object',properties:{key:{type:'string'},request_text:{type:'string'}},required:['key','request_text'],additionalProperties:false}}}),
 prepare_review_attachments:schema('Stage exact owner-private files for immutable PM scope. No external fetch or public URLs.',{project_id:'string',scope:'object',idempotency_key:'string',files:{type:'array',items:{type:'object'}}}),
 upload_review_attachment_chunk:schema('Upload one 49,152 byte exact chunk (last shorter).',{set_id:'string',file_id:'string',index:'integer',base64:'string'}),
 finish_review_attachment:schema('Verify assembled immutable file SHA, size and type.',{set_id:'string',file_id:'string'}),
 claim_issue_request:schema('Lease one exact private owner request; renew using same token. No GitHub mutation.',{request_id:'string',claim_token:'string'}),
 read_issue_request_file_chunk:schema('Read one bounded verified private file chunk by live claim; never export without explicit authorization.',{request_id:'string',claim_token:'string',file_id:'string',index:'integer'}),
 publish_issue_request_draft:schema('Publish exact draft gate for owner approval; no GitHub creation or attachment transfer.',{request_id:'string',claim_token:'string',title:'string',body:'string',source_ref:'string'}),
 record_site_work_issue:schema('Record the exact approved private Site work draft as a durable queued issue; no GitHub issue or publication.',{request_id:'string',decision_id:'string',candidate:'string',source_ref:'string'}),
 select_site_work_issue:schema('Explicitly select one exact approved queued Site work issue when no other work is active; no execution or publication.',{site_work_issue_id:'string',candidate:'string',worker_ref:'string',source_ref:'string'}),
 read_site_work_file_chunk:schema('Read one verified private attachment chunk for selected Site work; no external transfer.',{site_work_issue_id:'string',candidate:'string',worker_ref:'string',file_id:'string',index:'integer'}),
 complete_site_work_issue:schema('Record verified completion of exact selected Site work; does not approve or perform publication.',{site_work_issue_id:'string',candidate:'string',worker_ref:'string',source_ref:'string',detail:'string'}),
 record_issue_request_created:schema('Record actual verified GitHub issue after exact accepted owner draft; preserves current issue and backlog.',{request_id:'string',decision_id:'string',issue_number:'integer',issue_url:'string',source_ref:'string'}),
 fail_issue_request:schema('Record verified failure of exact claimed request.',{request_id:'string',claim_token:'string',detail:'string',source_ref:'string'}),

 record_pipeline_stage:schema('Append verified actual stage receipt tied to current root and designated PR. Merge stages accept exact PM approval with merge_after_pm:true or separately approved legacy merge. Release always separate. New verified selected root may supply previous_root_closed exact historical closure/completion evidence only after prior approvals handled. No external actions.',{project_id:'string',stage:{enum:PIPELINE_STAGES},issue_number:'integer',pr_number:'integer',pr_head:'string',next_action:'string',source_ref:'string',observed_at:'string',decision_id:'string',delivery_url:'string',previous_root_closed:{type:'object',properties:{issue_number:{type:'integer'},issue_url:{type:'string'},closed_at:{type:'string'},source_ref:{type:'string'},completion_ref:{type:'string'}},required:['issue_number','issue_url','closed_at','source_ref','completion_ref'],additionalProperties:false}},['project_id','stage','next_action','source_ref','observed_at']),
 record_pm_chat_feedback:schema('Record explicit owner-authored feedback on exact pending PM Showcase; retire candidate and return same issue/PR to planning. Does not approve or execute.',{project_id:'string',decision_id:'string',scope:{type:'object'},showcase_digest:'string',feedback:'string',owner_authored:'boolean',explicit_feedback:'boolean',source_ref:'string',observed_at:'string'}),
 mark_pm_feedback_handled:schema('Record verified owner feedback handling receipt.',{project_id:'string',feedback_id:'string',source_ref:'string',observed_at:'string'}),
prepare_visual_attention:schema('Stage verified private visual groups, raster manifest and globally unique numbered options. No pending attention until all exact raster bytes are verified and published.',{project_id:'string',scope_key:'string',kind:{enum:['feedback','decision','review']},title:'string',detail:'string',source_ref:'string',source_url:'string',observed_at:'string',groups:{type:'array',items:visualGroupSchema}},['project_id','scope_key','kind','title','detail','source_ref','observed_at','groups']),
upload_visual_asset_chunk:schema('Transfer one exact raw image chunk of 49152 bytes (last chunk shorter) encoded as base64, zero-based index. Owner-only staging; no public URL.',{set_id:'string',group_key:'string',index:'integer',base64:'string'}),
finish_visual_asset:schema('Assemble and validate all raster chunks against immutable size, SHA-256, MIME and dimensions; record only verified private board.',{set_id:'string',group_key:'string'}),
discard_visual_draft:schema('Discard exact unpublished owner visual draft without deleting durable allocated IDs or stored evidence. Hidden from staging, blocks all asset reads/uploads/publication. Never discards a published Attention.',{set_id:'string',source_ref:'string'}),
publish_visual_attention:schema('Publish immutable staged visual decision only when every verified private raster board is stored. Does not execute external action.',{set_id:'string'}),
record_visual_chat_response:schema('Record actual explicit owner-authored visual option IDs cited in chat. Exactly one global ID per group; immutable receipt; not formal approval.',{project_id:'string',attention_id:'string',option_ids:{type:'array',items:{type:'string'}},notes:'string',owner_authored:'boolean',source_ref:'string',observed_at:'string'},['project_id','attention_id','option_ids','owner_authored','source_ref','observed_at']),

publish_attention:schema('Publish exact non-approval owner feedback/decision/review required. Never authorizes external execution.',{project_id:'string',scope_key:'string',kind:{enum:['feedback','decision','review']},title:'string',detail:'string',source_ref:'string',source_url:'string',observed_at:'string'},['project_id','scope_key','kind','title','detail','source_ref','observed_at']),
attach_attention_prompt:schema('Attach one immutable, exact verified pending nonvisual question to its original evidence digest; does not alter original attention or authorize execution.',{project_id:'string',attention_id:'string',expected_base_digest:'string',prompt:{type:'object',properties:{mode:{enum:['choice','text']},question:{type:'string'},context:{type:'string'},options:{type:'array',items:{type:'object',properties:{id:{type:'string'},label:{type:'string'},description:{type:'string'}},required:['id','label'],additionalProperties:false}},recommended_option_id:{type:'string'},allow_notes:{type:'boolean'}},required:['mode','question'],additionalProperties:false},source_ref:'string'}),
resolve_attention:schema('Resolve or supersede only from verified owner response or superseding evidence. Responded dashboard text is a distinct owner intent, never an approval receipt.',{project_id:'string',attention_id:'string',state:{enum:['resolved','superseded']},source_ref:'string',detail:'string',observed_at:'string'}),
claim_registration:schema('Claim exact owner request to verify a project source; use native source connector, never fetch arbitrary URL.',{request_id:'string'}),
finish_registration:schema('Record confirmed native registered project or actual failure; exact registered source must match.',{request_id:'string',state:{enum:['verified','failed']},project_id:'string',source_ref:'string',detail:'string',observed_at:'string'},['request_id','state','source_ref','detail','observed_at']),
record_sync_health:schema('Record finish of actual reconciliation including unsuccessful poll. This does not update worker leases or source evidence.',{status:{enum:['ok','failed']},source_ref:'string',summary:'string',observed_at:'string'}),
observe_pipeline:schema('Record independently verified selected or historical issue and approved backlog. Never selects or mutates GitHub issues.',{project_id:'string',issue_role:{enum:['selected','historical','unclassified','no_current_issue']},recorded_issue_number:'integer',backlog:{type:'array',items:{type:'object',properties:{number:{type:'integer'},title:{type:'string'},url:{type:'string'}},required:['number','title','url'],additionalProperties:false}},source_ref:'string',observed_at:'string'},['project_id','issue_role','backlog','source_ref','observed_at']),

start_task:{description:'Record actual verified running worker start, with stable task ID and optional already claimed request ID. Never infer from claim alone.',inputSchema:{type:'object',properties:{...taskFields,request_id:{type:'string'},started_at:{type:'string'}},required:taskRequired,additionalProperties:false}},
update_task:{description:'Heartbeat or update a verified still-running exact worker. A fresh observation is required; stale lease becomes Verification Pending, never automatic completion.',inputSchema:{type:'object',properties:taskFields,required:taskRequired,additionalProperties:false}},
finish_task:{description:'Record exact verified completed, failed or safely paused worker outcome. Linked completed/failed requests resolve atomically; completed guide requires verified URL, completed shelf/resume requires checkpoint/no-active-work proof, paused requires checkpoint and retains claim.',inputSchema:{type:'object',properties:{...taskFields,state:{enum:['completed','failed','paused']},checkpoint:{type:'string'},guide_url:{type:'string'},proof:{enum:['paused_at_checkpoint','resumed_from_checkpoint','no_active_work']}},required:[...taskRequired,'state'],additionalProperties:false}},

observe_guide:{description:'Register or update an independently verified existing project-specific Guide URL without creating a task or changing shelf/approval.',inputSchema:{type:'object',properties:{project_id:{type:'string'},expected_revision:{type:'integer'},guide_url:{type:'string'},source_ref:{type:'string'},observed_at:{type:'string'}},required:['project_id','expected_revision','guide_url','source_ref','observed_at'],additionalProperties:false}},
record_owner_chat_approval:{description:'Record only an explicitly owner-authored exact chat/voice approval, referencing the verified owner message receipt and exact existing decision scope. Does not execute any external action.',inputSchema:{type:'object',properties:{project_id:{type:'string'},decision_id:{type:'string'},scope:{type:'object'},showcase_digest:{type:'string'},confirmed:{type:'boolean'},owner_authored:{type:'boolean'},explicit_approval:{type:'boolean'},source_ref:{type:'string'},observed_at:{type:'string'}},required:['project_id','decision_id','scope','confirmed','owner_authored','explicit_approval','source_ref','observed_at'],additionalProperties:false}},

get_workspace:{description:'Read verified private projects and exact durable review gates.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
register_project:{description:'Register a verified repository or Sites project, no inferred workflow.',inputSchema:{type:'object',properties:{kind:{enum:['github','sites']},source_id:{type:'string'},name:{type:'string'},source_url:{type:'string'},observed_at:{type:'string'},historical_shelf_ref:{type:'string'}},required:['kind','source_id','name','source_url','observed_at'],additionalProperties:false}},
observe_project:{description:'Record actual evidence and workflow, with exact expected revision. Active requires an agent task. Unverified requires investigation attempts.',inputSchema:{type:'object',properties:{project_id:{type:'string'},expected_revision:{type:'integer'},workflow:{enum:['working','waiting','completed','verification_pending','unverified']},source_ref:{type:'string'},source_kind:{type:'string'},summary:{type:'string'},observed_at:{type:'string'},verification_attempts:{type:'array',items:{type:'string'}},evidence:{type:'object'}},required:['project_id','expected_revision','workflow','source_ref','source_kind','summary','observed_at'],additionalProperties:false}},
publish_review_gate:{description:'Publish exact immutable review decision. New pr_showcase requires explicit scope.merge_after_pm:true for normal automatic verified PR merge (false only explicit exception). Legacy scope/approval remains unchanged; release and local_showcase stay separate. PM Testing/pr_showcase or local_showcase requires verified Showcase payload (candidate, delivery_version, changes, what_to_test, checks, exclusions, approval_scope, boundaries, links with kind/label/url/source_ref). Legacy pending exact gate can attach once.',inputSchema:{type:'object',properties:{project_id:{type:'string'},expected_revision:{type:'integer'},scope:{type:'object'},attachment_set_id:{type:'string'},showcase:{type:'object',properties:{candidate:{type:'string'},attachment_set_id:{type:'string'},delivery_version:{type:'string'},changes:{type:'array',items:{type:'string'}},what_to_test:{type:'array',items:{type:'string'}},checks:{type:'array',items:{type:'string'}},exclusions:{type:'array',items:{type:'string'}},approval_scope:{type:'string'},boundaries:{type:'string'},text_artifacts:{type:'array',items:{type:'object',properties:{name:{type:'string'},sha256:{type:'string'},text:{type:'string'},source_ref:{type:'string'}},required:['name','sha256','text','source_ref'],additionalProperties:false}},links:{type:'array',items:{type:'object',properties:{kind:{enum:['app','guide','artifact','pr','issue']},label:{type:'string'},url:{type:'string'},source_ref:{type:'string'}},required:['kind','label','url','source_ref'],additionalProperties:false}}},required:['candidate','delivery_version','changes','what_to_test','checks','exclusions','approval_scope','boundaries','links'],additionalProperties:false},title:{type:'string'},detail:{type:'string'},source_ref:{type:'string'},observed_at:{type:'string'}},required:['project_id','expected_revision','scope','title','detail','source_ref','observed_at'],additionalProperties:false}},
supersede_review_gate:{description:'Retire one no-longer-valid pending candidate after verified supersession, preserving historical record.',inputSchema:{type:'object',properties:{decision_id:{type:'string'},reason:{type:'string'}},required:['decision_id','reason'],additionalProperties:false}},
list_requests:{description:'Read pending/claimed owner intents and accepted unhandled exact decisions.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
claim_request:{description:'Claim one pending owner request before acting; never implies pause or completion.',inputSchema:{type:'object',properties:{request_id:{type:'string'}},required:['request_id'],additionalProperties:false}},
record_request_outcome:{description:'Record verified outcome after claim; acknowledged shelf/resume requires actual checkpoint or no-active-work proof, guide requires verified URL.',inputSchema:{type:'object',properties:{request_id:{type:'string'},state:{enum:['acknowledged','failed']},source_ref:{type:'string'},detail:{type:'string'},observed_at:{type:'string'},proof:{enum:['paused_at_checkpoint','resumed_from_checkpoint','no_active_work']},checkpoint:{type:'string'},guide_url:{type:'string'}},required:['request_id','state','source_ref','detail','observed_at'],additionalProperties:false}},
mark_approval_handled:{description:'Record actual handling receipt for exact accepted gate. Automatic PM merge remains queued until verified exact merged receipt, or disposition candidate_changed with verified mismatch. Does not merge or deploy.',inputSchema:{type:'object',properties:{decision_id:{type:'string'},source_ref:{type:'string'},disposition:{enum:['candidate_changed']}},required:['decision_id','source_ref'],additionalProperties:false}}};
const handlers={record_issue_draft_chat_feedback:(db,a,owner,env)=>recordDraftFeedback(db,a,'owner_chat',owner,env),claim_issue_draft_feedback:claimDraftFeedback,read_issue_draft_feedback_file_chunk:readDraftFeedbackFile,publish_revised_issue_draft:publishRevisedDraft,get_issue_queue:getIssueQueue,observe_issue_library:observeIssueLibrary,recommend_issue_order:(db,a,owner)=>agentIssueOrder(db,a,owner,true),auto_order_issue_queue:(db,a,owner)=>agentIssueOrder(db,a,owner,false),select_next_issue:selectNextIssue,reconcile_queue_dispatch:reconcileQueueDispatch,complete_issue_queue_root:completeQueueRoot,split_issue_request:splitIssueRequest,prepare_review_attachments:(db,a,owner)=>stageAttachments(db,a,owner,'review'),upload_review_attachment_chunk:putFileChunk,finish_review_attachment:finishFile,claim_issue_request:claimIssue,read_issue_request_file_chunk:readIssueChunk,publish_issue_request_draft:issueDraft,record_issue_request_created:issueCreated,record_site_work_issue:recordSiteWork,select_site_work_issue:selectSiteWork,read_site_work_file_chunk:readSiteWorkFile,complete_site_work_issue:completeSiteWork,fail_issue_request:failIssue,record_pipeline_stage:recordStage,record_pm_chat_feedback:(db,a,owner)=>recordPMFeedback(db,a,'owner_chat',owner),mark_pm_feedback_handled:handlePMFeedback,discard_visual_draft:discardVisual,prepare_visual_attention:prepareVisual,upload_visual_asset_chunk:uploadVisualChunk,finish_visual_asset:finishVisualAsset,publish_visual_attention:publishVisual,record_visual_chat_response:recordVisualChat,publish_attention:publishAttention,attach_attention_prompt:attachAttentionPrompt,resolve_attention:resolveAttention,claim_registration:claimRegistration,finish_registration:finishRegistration,record_sync_health:recordSyncHealth,observe_pipeline:observePipeline,start_task:startTask,update_task:updateTask,finish_task:finishTask,observe_guide:observeGuide,record_owner_chat_approval:chatApproval,get_workspace:getWorkspace,register_project:register,observe_project:observe,publish_review_gate:publishGate,supersede_review_gate:supersedeGate,list_requests:listRequests,claim_request:claim,record_request_outcome:outcome,mark_approval_handled:markHandled};
async function body(r){if(!r.headers.get('Content-Type')?.startsWith('application/json'))fail('JSON required.',415);let t=await r.text();if(t.length>MAX_BODY)fail('Request too large.',413);try{return JSON.parse(t)}catch{fail('Invalid JSON.')}}
async function mcp(r,env){const db=env.DB;const q=await body(r),id=q.id??null;let result;if(q.method==='server/discover')result={supportedVersions:['2026-07-28'],capabilities:{tools:{}}};else if(q.method==='tools/list')result={tools:Object.entries(schemas).map(([name,s])=>({name,...s}))};else if(q.method==='tools/call'){if(!auth(r)||r.headers.has('Origin'))return json({jsonrpc:'2.0',id,error:{code:-32001,message:'Authenticated private Site owner required.'}},401);let h=handlers[q.params?.name];if(!h)return json({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown tool.'}});try{let v=await h(db,q.params.arguments||{},r.headers.get("oai-authenticated-user-id"),env);result={content:[{type:'text',text:JSON.stringify(v)}],structuredContent:v}}catch(e){result={content:[{type:'text',text:e instanceof Fail?e.message:'Operation failed; inspect verified state before retry.'}],isError:true}}}else return json({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method.'}});return json({jsonrpc:'2.0',id,result})}
function asset(path){const d=ASSETS[path==='/'?'/index.html':path];if(!d)return null;const b=Uint8Array.from(atob(d.base64),x=>x.charCodeAt(0));return new Response(b,{headers:{'Content-Type':d.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; connect-src 'self'; script-src 'self'; style-src 'self'"}})}
export default {async fetch(r,env){try{const u=new URL(r.url),p=u.pathname;if(p==='/mcp'&&r.method==='POST')return await mcp(r,env);if(!auth(r))return json({error:'Authenticated private Site owner required.'},401);const owner=r.headers.get('oai-authenticated-user-id');if(r.method==='GET'&&p==='/api/projects')return json(await getWorkspace(env.DB,{},owner));if(r.method==='GET'&&p==='/api/requests')return json(await listRequests(env.DB,{},owner));if(r.method==='GET'&&p==='/api/issue-queue')return json(await getIssueQueue(env.DB,{project_id:u.searchParams.get('project_id')},owner));if(r.method==='POST'&&p==='/api/issue-queue'){if(!sameOrigin(r))fail('Same-origin owner action required.',403);return json(await ownerIssueQueue(env.DB,await body(r),owner))}if(r.method==='POST'&&p==='/api/issue-upload')return await uploadIssueBrowser(r,env,owner);if(r.method==='POST'&&['/api/issue-prepare','/api/issue-submit','/api/issue-cancel'].includes(p)){if(!sameOrigin(r))fail('Same-origin owner action required.',403);const a=await body(r);return json(await (p==='/api/issue-prepare'?stageAttachments(env.DB,a,owner,'issue_request'):p==='/api/issue-submit'?submitIssue(env.DB,a,owner,env):cancelIssue(env.DB,a,owner)))}if(r.method==='GET'&&/^\/api\/(review-artifact|issue-artifact)\//.test(p)){const seg=p.split('/');if(seg.length!==5)fail('Private artifact not found.',404);return await downloadFile(r,env,owner,seg[2]==='review-artifact'?'review':'issue',seg[3],seg[4]);}if(r.method==='POST'&&p==='/api/visual-upload')return await uploadVisualBrowser(r,env,owner);if(r.method==='GET'&&p.startsWith('/api/visual-board/')){const path=p.split('/');if(path.length!==5)fail('Private visual board not found.',404);return await getVisualBoard(env.DB,env,path[3],path[4],owner)}if(r.method==='POST'&&['/api/intent','/api/approval','/api/undo','/api/attention-response','/api/registration','/api/registration-cancel','/api/visual-response','/api/visual-discard','/api/pm-feedback','/api/issue-draft-feedback'].includes(p)){if(!sameOrigin(r))fail('Same-origin owner action required.',403);const a=await body(r);return json(await (({'/api/intent':requestIntent,'/api/approval':(db,a,owner)=>approve(db,a,'dashboard',owner,env),'/api/undo':cancelRequest,'/api/attention-response':respondAttention,'/api/registration':queueRegistration,'/api/registration-cancel':cancelRegistration,'/api/visual-response':recordVisualResponse,'/api/visual-discard':discardVisualBrowser,'/api/pm-feedback':(db,a,owner)=>recordPMFeedback(db,a,'dashboard',owner),'/api/issue-draft-feedback':(db,a,owner)=>recordDraftFeedback(db,a,'dashboard',owner,env)})[p])(env.DB,a,owner))}if(r.method==='GET'){let a=asset(p);if(a)return a}return json({error:'Not found.'},404)}catch(e){return json({error:e instanceof Fail?e.message:'Operation failed; inspect current state before retry.'},e instanceof Fail?e.status:500)}}};
