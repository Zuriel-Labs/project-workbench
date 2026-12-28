// Private issue queue ledger. Selection is a durable reservation, never external execution.
const queueKey=n=>'GH-'+n,QUEUE_MAX=200;
const queueState=s=>({revision:s.revision,auto_implementation:!!s.auto_implementation,auto_order:!!s.auto_order,managed:!!s.managed,queue:parse(s.queue_json)||[],active_key:s.active_key,active_worker:s.active_worker,start_key:s.start_key,recommendation:parse(s.recommendation_json),reservation:parse(s.reservation_json)});
async function queueSettings(db,p){
 const s=await first(db,'SELECT * FROM issue_queue_settings WHERE project_id=?',p.id);
 return s||{project_id:p.id,revision:0,auto_implementation:1,auto_order:0,managed:0,queue_json:'[]',active_key:null,active_worker:null,start_key:null,recommendation_json:null,reservation_json:null,last_op:null};
}
async function ensureQueue(db,p){await run(db,'INSERT OR IGNORE INTO issue_queue_settings(project_id) VALUES(?)',p.id);return queueSettings(db,p)}
const queueFresh=t=>typeof t==='string'&&Date.now()-Date.parse(t)<=86400000;
async function queueLibrary(db,p,owner){
 const state=queueState(await queueSettings(db,p)),queue=state.queue,items=[];
 if(p.kind==='github'){
  const observed=await rows(db,"SELECT * FROM issue_library_observations WHERE project_id=? ORDER BY CASE WHEN ('GH-'||issue_number) IN (SELECT value FROM json_each(?)) OR ('GH-'||issue_number)=? THEN 0 ELSE 1 END,issue_number DESC LIMIT 300",p.id,JSON.stringify(queue),state.active_key);
  const receipts=await rows(db,"SELECT ir.id,ir.outcome,ir.outcome_at,g.id gate_id FROM issue_requests ir JOIN gates g ON g.id=ir.gate_id AND g.state='accepted' WHERE ir.project_id=? AND ir.owner_id=? AND ir.state='issue_created' AND json_extract(ir.outcome,'$.issue_number') IS NOT NULL",p.id,owner);
  const receiptMap=new Map(receipts.map(r=>[parse(r.outcome).issue_number,r]));
  const pipeline=await first(db,'SELECT * FROM pipeline_observations WHERE project_id=?',p.id),evidence=parse(p.evidence)||{};
  for(const r of observed){const receipt=receiptMap.get(r.issue_number),key=queueKey(r.issue_number),active=(pipeline?.issue_role==='selected'&&pipeline.recorded_issue_number===r.issue_number)||state.active_key===key,outcome=receipt?parse(receipt.outcome):null,approved=r.authority_ref||(outcome?.title===r.title&&outcome?.body===r.description&&outcome?.issue_url===r.issue_url?receipt.gate_id:null)||null;
   items.push({key,kind:'github',number:r.issue_number,title:r.title,description:r.description,url:r.issue_url,source_state:r.source_state,observed_at:r.observed_at,source_ref:r.source_ref,authority_ref:approved,closed_at:r.closed_at||null,eligible:!!approved&&r.source_state==='open'&&queueFresh(r.observed_at)&&!active,state:active?'active':r.source_state==='closed'?'closed':queue.includes(key)?'queued':pipeline?.issue_role==='historical'&&pipeline.recorded_issue_number===r.issue_number?'historical':r.source_state==='open'?'open':'verification_pending'});}
  for(const r of receipts){const o=parse(r.outcome),key=queueKey(o.issue_number);if(items.some(i=>i.key===key))continue;
   items.push({key,kind:'github',number:o.issue_number,title:o.title,description:o.body,url:o.issue_url,source_state:'unknown',source_ref:o.issue_source_ref,observed_at:r.outcome_at,authority_ref:r.gate_id,eligible:false,state:state.active_key===key?'active':queue.includes(key)?'queued':'verification_pending'});}
  if(evidence.issue&&!items.some(i=>i.number===evidence.issue.number)){const x=evidence.issue,key=queueKey(x.number);items.push({key,kind:'github',number:x.number,title:x.title,description:x.description,url:x.url,source_state:'unknown',observed_at:x.observed_at,eligible:false,state:pipeline?.issue_role==='selected'?'active':pipeline?.issue_role==='historical'?'historical':'verification_pending'})}
 }else{
  for(const w of await rows(db,'SELECT * FROM site_work_issues WHERE owner_id=? AND project_id=? ORDER BY created_at,id',owner,p.id)){const selected=w.state==='selected'||state.active_key===w.id;items.push({key:w.id,kind:'sites',title:w.title,candidate:w.candidate,authority_ref:w.decision_id,source_ref:w.source_ref,observed_at:w.created_at,source_state:w.state==='completed'?'closed':'open',eligible:w.state==='queued'&&!selected,state:w.state==='completed'?'completed':selected?'active':queue.includes(w.id)?'queued':'open',worker_ref:w.worker_ref});}
 }
 const drafts=await rows(db,"SELECT ir.id,ir.request_text,ir.state,ir.gate_id,ir.created_at,ir.outcome,g.state gate_state,f.id feedback_id FROM issue_requests ir LEFT JOIN gates g ON g.id=ir.gate_id LEFT JOIN issue_draft_feedback f ON f.gate_id=ir.gate_id AND f.revised_gate_id IS NULL WHERE ir.owner_id=? AND ir.project_id=? AND ir.state IN ('pending','claimed','draft_ready') AND NOT EXISTS(SELECT 1 FROM issue_intake_splits s WHERE s.parent_id=ir.id) ORDER BY ir.created_at",owner,p.id);
 for(const d of drafts){const o=parse(d.outcome);items.push({key:'DRAFT-'+d.id,kind:'draft',title:o?.title||d.request_text.slice(0,120),request_id:d.id,decision_id:d.gate_id,gate_state:d.gate_state,eligible:false,state:d.feedback_id?'draft_revision_requested':'draft',observed_at:d.created_at});}
 return items;
}
async function getIssueQueue(db,a,owner){
 const p=await project(db,a.project_id),q=queueState(await queueSettings(db,p)),library=await queueLibrary(db,p,owner);
 const receipts=(await rows(db,'SELECT operation_id,revision,actor,action,reason,observed_at,before_json,after_json FROM issue_queue_receipts WHERE project_id=? ORDER BY revision DESC LIMIT 30',p.id)).map(x=>({...x,before:parse(x.before_json),after:parse(x.after_json),before_json:undefined,after_json:undefined}));
 const task=await first(db,"SELECT id FROM tasks WHERE project_id=? AND state='running'",p.id);
 const actualSite=p.kind==='sites'?await first(db,"SELECT id FROM site_work_issues WHERE project_id=? AND state='selected'",p.id):null;
 const pipe=p.kind==='github'?await first(db,'SELECT issue_role,recorded_issue_number FROM pipeline_observations WHERE project_id=?',p.id):null;
 const actualActive=actualSite?.id||(pipe?.issue_role==='selected'?queueKey(pipe.recorded_issue_number):null);
 const decision=await first(db,"SELECT id FROM gates WHERE project_id=? AND (state='pending' OR state='accepted' AND handled_at IS NULL) AND json_extract(scope,'$.kind')<>'issue_draft'",p.id);
 const dispatch=q.reservation?await first(db,'SELECT id,state,observed_at FROM tasks WHERE project_id=? AND id=?',p.id,q.reservation.task_id):null;
 const dispatch_state=q.reservation?(dispatch?dispatch.state:Date.now()-Date.parse(q.reservation.reconciled_at||q.reservation.selected_at)>=TASK_LEASE_MS?'verification_pending':'reserved'):null;
 const active=q.active_key||actualActive,activeItem=library.find(i=>i.key===active);
 const blocked_reason=p.desired!=='available'?'Project Shelved':task?'Active Worker':active?(dispatch_state==='verification_pending'?'Dispatch Verification Pending':activeItem?.kind==='github'&&activeItem.source_state!=='closed'?'Waiting For Issue #'+activeItem.number+' To Close':'Active Issue'):decision?'Unresolved Review':null;
 return {project_id:p.id,...q,actual_active:actualActive,dispatch_state,blocked_reason,library,receipts};
}
async function observeIssueLibrary(db,a,owner){
 const p=await project(db,a.project_id);if(p.kind!=='github'||a.source_id!==p.source_id)fail('Exact registered GitHub repository required.',409);
 if(!Array.isArray(a.issues)||a.issues.length>100)fail('Bounded verified issue observations required.');
 const t=date(a.observed_at),source=requireText(a.source_ref,300,'Verified GitHub observation source'),seen=new Set(),steps=[];
 for(const i of a.issues){
  if(!integer(i.number)||i.number<1||seen.has(i.number)||!['open','closed'].includes(i.state))fail('Unique actual issue number and open/closed state required.');
  seen.add(i.number);const title=requireText(i.title,250,'Verified issue title'),description=typeof i.description==='string'&&i.description.length<=12000?i.description:fail('Bounded original issue description required.'),url=linkGithub(p,i.url,'issues',i.number);
  const closed=i.state==='closed'?date(i.closed_at):null;if(closed&&closed>t)fail('Issue closure postdates observation.');
  const authority=i.owner_authorized===true?requireText(i.authority_ref,300,'Verified owner issue authority receipt'):null;
  if(i.authority_ref!==undefined&&!authority)fail('Owner authority must be explicitly verified.');
  const prev=await first(db,'SELECT * FROM issue_library_observations WHERE project_id=? AND issue_number=?',p.id,i.number);
  if(prev&&prev.observed_at>t)fail('Stale issue observation.',409);
  if(prev&&prev.observed_at===t&&(prev.source_state!==i.state||prev.title!==title||prev.description!==description||prev.issue_url!==url||prev.source_ref!==source||prev.closed_at!==closed||authority&&prev.authority_ref!==authority))fail('Conflicting issue observation at same timestamp.',409);
  steps.push(db.prepare('INSERT INTO issue_library_observations(project_id,issue_number,title,description,issue_url,source_state,observed_at,source_ref,authority_ref,closed_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id,issue_number) DO UPDATE SET title=excluded.title,description=excluded.description,issue_url=excluded.issue_url,source_state=excluded.source_state,observed_at=excluded.observed_at,source_ref=excluded.source_ref,authority_ref=CASE WHEN excluded.authority_ref IS NOT NULL THEN excluded.authority_ref WHEN excluded.title=issue_library_observations.title AND excluded.description=issue_library_observations.description AND excluded.issue_url=issue_library_observations.issue_url THEN issue_library_observations.authority_ref ELSE NULL END,closed_at=excluded.closed_at WHERE excluded.observed_at>issue_library_observations.observed_at').bind(p.id,i.number,title,description,url,i.state,t,source,authority,closed));
 }
 if(steps.length)await db.batch(steps);return getIssueQueue(db,{project_id:p.id},owner);
}
function queuePermutation(before,after){return Array.isArray(after)&&after.length===before.length&&after.every(x=>typeof x==='string')&&new Set(after).size===after.length&&after.every(x=>before.includes(x))}
async function queueReplay(db,p,a,actor,action){
 const op=requireText(a.operation_id,120,'Stable queue operation ID'),reason=requireText(a.reason,500,'Queue change reason');
 if(!integer(a.expected_revision))fail('Exact queue revision required.');
 const input=await digest({actor,action,args:a}),prior=await first(db,'SELECT * FROM issue_queue_receipts WHERE project_id=? AND operation_id=?',p.id,op);
 if(prior){if(prior.input_digest!==input)fail('Queue operation ID reused with different input.',409);return {duplicate:true,receipt:{...prior,after:parse(prior.after_json),before:parse(prior.before_json)}}}
 const s=await ensureQueue(db,p);if(s.revision!==a.expected_revision)fail('Issue queue revision changed; refresh and retry.',409);
 return {s,before:queueState(s),op,reason,input,actor,action,t:now()};
}
async function commitQueue(db,p,q,next,extraGuard='',extraBindings=[],extraSteps=[]){
 const before=q.before;next={...next,revision:before.revision+1,managed:true};
 const query="UPDATE issue_queue_settings SET revision=?,auto_implementation=?,auto_order=?,managed=1,queue_json=?,active_key=?,active_worker=?,start_key=?,recommendation_json=?,reservation_json=?,last_op=? WHERE project_id=? AND revision=? "+extraGuard;
 const steps=[db.prepare(query).bind(next.revision,+next.auto_implementation,+next.auto_order,JSON.stringify(next.queue),next.active_key,next.active_worker,next.start_key,next.recommendation?JSON.stringify(next.recommendation):null,next.reservation?JSON.stringify(next.reservation):null,q.op,p.id,before.revision,...extraBindings),...extraSteps,
 db.prepare('INSERT INTO issue_queue_receipts(project_id,operation_id,input_digest,revision,actor,action,reason,observed_at,before_json,after_json) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM issue_queue_settings WHERE project_id=? AND revision=? AND last_op=?)').bind(p.id,q.op,q.input,next.revision,q.actor,q.action,q.reason,q.t,JSON.stringify(before),JSON.stringify(next),p.id,next.revision,q.op)];
 try{await db.batch(steps)}catch{const old=await first(db,'SELECT * FROM issue_queue_receipts WHERE project_id=? AND operation_id=?',p.id,q.op);if(old?.input_digest===q.input)return {duplicate:true,receipt:{...old,after:parse(old.after_json),before:parse(old.before_json)}};fail('Concurrent queue operation; refresh current state.',409)}
 const receipt=await first(db,'SELECT * FROM issue_queue_receipts WHERE project_id=? AND operation_id=?',p.id,q.op);if(!receipt||receipt.input_digest!==q.input)fail('Queue, selected root or project changed; refresh and retry.',409);
 return {receipt:{...receipt,before:parse(receipt.before_json),after:parse(receipt.after_json)},duplicate:false};
}
async function ownerIssueQueue(db,a,owner){
 const p=await project(db,a.project_id),action=a.action;if(!['settings','enqueue','unqueue','reorder','start','cancel_start'].includes(action))fail('Unknown owner queue action.');
 const q=await queueReplay(db,p,a,'owner',action);if(q.duplicate)return q;const next={...q.before,queue:[...q.before.queue]},library=await queueLibrary(db,p,owner),item=library.find(x=>x.key===a.issue_key);
 if(action==='settings'){if(typeof a.auto_implementation!=='boolean'||typeof a.auto_order!=='boolean')fail('Both independent settings are required.');next.auto_implementation=a.auto_implementation;next.auto_order=a.auto_order;if(next.auto_implementation)next.start_key=null;}
 if(action==='enqueue'){if(!item?.eligible||next.queue.includes(item.key)||next.queue.length>=QUEUE_MAX)fail('Only verified approved unqueued work may be queued.',409);next.queue.push(item.key);}
 if(action==='unqueue'){if(!next.queue.includes(a.issue_key)||next.active_key===a.issue_key)fail('Only queued work may be removed.',409);next.queue=next.queue.filter(k=>k!==a.issue_key);if(next.start_key===a.issue_key)next.start_key=null;}
 if(action==='reorder'){if(!queuePermutation(next.queue,a.order))fail('Reorder must be an exact permutation of queued issues.',409);next.queue=[...a.order];}
 if(action==='start'){const v=await getIssueQueue(db,a,owner);if(next.auto_implementation||v.blocked_reason||!item?.eligible||!next.queue.includes(item.key))fail('Manual Start requires Auto-Implementation off, an eligible queued issue, and no active or blocked project.',409);next.start_key=item.key;}
 if(action==='cancel_start')next.start_key=null;
 let guard='',bind=[];if(action==='start'){guard=" AND EXISTS(SELECT 1 FROM projects WHERE id=? AND desired='available') AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND state='running')";bind=[p.id,p.id];}
 if(action==='enqueue'||action==='start'){if(p.kind==='github'){guard+=" AND EXISTS(SELECT 1 FROM issue_library_observations WHERE project_id=? AND issue_number=? AND source_state='open' AND observed_at=?)";bind.push(p.id,item.number,item.observed_at);}else{guard+=" AND EXISTS(SELECT 1 FROM site_work_issues WHERE project_id=? AND id=? AND state='queued')";bind.push(p.id,item.key);}}
 return commitQueue(db,p,q,next,guard,bind);
}
async function agentIssueOrder(db,a,owner,recommendOnly=false){
 const p=await project(db,a.project_id),q=await queueReplay(db,p,a,'agent',recommendOnly?'recommend':'auto_order');if(q.duplicate)return q;
 if(!queuePermutation(q.before.queue,a.order))fail('Recommendation/order must match exact current queue.',409);
 const library=await queueLibrary(db,p,owner),eligible=new Set(library.filter(i=>i.eligible).map(i=>i.key));if(a.order.some((k,i)=>!eligible.has(k)&&q.before.queue[i]!==k))fail('Agent cannot move currently ineligible queue entries.',409);
 if(!recommendOnly&&!q.before.auto_order)fail('Auto-Order is disabled; record recommendation only.',403);
 const next={...q.before,recommendation:{order:a.order,reason:q.reason,source_ref:requireText(a.source_ref,300,'Verified ordering evidence'),observed_at:q.t},...(!recommendOnly?{queue:[...a.order]}:{})};
 return commitQueue(db,p,q,next);
}
async function selectNextIssue(db,a,owner){
 const p=await project(db,a.project_id),q=await queueReplay(db,p,a,'agent','select');if(q.duplicate)return q;
 const view=await getIssueQueue(db,a,owner);if(view.blocked_reason)fail(view.blocked_reason+'; cannot select another root.',409);
 const eligible=view.library.filter(i=>i.eligible),key=q.before.auto_implementation?q.before.queue.find(k=>eligible.some(i=>i.key===k)):q.before.start_key;
 if(!key||a.issue_key!==key||!q.before.queue.includes(key))fail('Exact next eligible queue issue or explicit PM Start required.',409);
 const item=eligible.find(i=>i.key===key);if(!item)fail('Selected issue is not currently eligible.',409);
 const worker=requireText(a.worker_ref,200,'Stable worker reference'),source=requireText(a.source_ref,300,'Verified selection source'),task_id='queue-'+(await digest({project:p.id,key,op:q.op,worker})).slice(0,32);
 const reservation={operation_id:q.op,issue_key:key,worker_ref:worker,task_id,selected_at:q.t,source_ref:source};
 const next={...q.before,queue:q.before.queue.filter(k=>k!==key),active_key:key,active_worker:worker,start_key:null,reservation};
 let guard=" AND active_key IS NULL AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=? AND desired='available') AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND state='running') AND NOT EXISTS(SELECT 1 FROM gates WHERE project_id=? AND (state='pending' OR state='accepted' AND handled_at IS NULL) AND json_extract(scope,'$.kind')<>'issue_draft')";
 const bindings=[p.id,p.revision,p.id,p.id],checks="EXISTS(SELECT 1 FROM issue_queue_settings WHERE project_id=? AND revision=? AND last_op=?)",cb=[p.id,q.before.revision+1,q.op],steps=[];
 if(p.kind==='sites'){
  guard+=" AND EXISTS(SELECT 1 FROM site_work_issues WHERE id=? AND project_id=? AND owner_id=? AND state='queued' AND candidate=?) AND NOT EXISTS(SELECT 1 FROM site_work_issues WHERE project_id=? AND state='selected')";
  bindings.push(key,p.id,owner,item.candidate,p.id);
  steps.push(db.prepare("UPDATE site_work_issues SET state='selected',worker_ref=?,selected_at=?,selected_ref=? WHERE id=? AND owner_id=? AND state='queued' AND "+checks).bind(worker,q.t,source,key,owner,...cb));
 }else{
  const prev=await first(db,'SELECT * FROM pipeline_observations WHERE project_id=?',p.id),e=parse(p.evidence)||{};
  if(prev?.issue_role==='unclassified'||prev?.issue_role==='selected'||!prev&&e.issue||prev?.issue_role==='historical'&&prev.recorded_issue_number!==e.issue?.number)fail('Prior root must be independently classified and safely complete.',409);
  if(prev?.issue_role==='historical'){const old=view.library.find(x=>x.number===prev.recorded_issue_number);if(old?.source_state!=='closed'||!old.closed_at||!queueFresh(old.observed_at))fail('Verified current closure required for previous GitHub root.',409);guard+=" AND EXISTS(SELECT 1 FROM issue_library_observations WHERE project_id=? AND issue_number=? AND source_state='closed' AND observed_at=?)";bindings.push(p.id,old.number,old.observed_at);}
  guard+=" AND NOT EXISTS(SELECT 1 FROM pipeline_observations WHERE project_id=? AND issue_role IN ('selected','unclassified')) AND EXISTS(SELECT 1 FROM issue_library_observations WHERE project_id=? AND issue_number=? AND source_state='open' AND observed_at=?)";bindings.push(p.id,p.id,item.number,item.observed_at);
  if(prev){guard+=" AND EXISTS(SELECT 1 FROM pipeline_observations WHERE project_id=? AND issue_role=? AND observed_at=?)";bindings.push(p.id,prev.issue_role,prev.observed_at);}
  const issue={number:item.number,title:item.title,description:item.description||'Verified existing issue; inspect source before work.',url:item.url,observed_at:item.observed_at,comments:[]},backlog=next.queue.map(k=>view.library.find(i=>i.key===k)).filter(i=>i?.kind==='github'&&i.source_state==='open').map(i=>({number:i.number,title:i.title,url:i.url}));
  const observation={source_ref:source,source_kind:'github',summary:'Selected queued issue; awaiting actual worker start.',observed_at:q.t};
  steps.push(db.prepare("UPDATE projects SET evidence=?,observation=?,observed_at=?,workflow='waiting',revision=revision+1 WHERE id=? AND revision=? AND "+checks).bind(JSON.stringify({issue}),JSON.stringify(observation),q.t,p.id,p.revision,...cb));
  steps.push(db.prepare("INSERT INTO pipeline_observations(project_id,issue_role,recorded_issue_number,backlog,source_ref,observed_at) SELECT ?,'selected',?,?,?,? WHERE "+checks+" ON CONFLICT(project_id) DO UPDATE SET issue_role='selected',recorded_issue_number=excluded.recorded_issue_number,backlog=excluded.backlog,source_ref=excluded.source_ref,observed_at=excluded.observed_at").bind(p.id,item.number,JSON.stringify(backlog),source,q.t,...cb));
 }
 return commitQueue(db,p,q,next,guard,bindings,steps);
}
async function reconcileQueueDispatch(db,a,owner){
 const p=await project(db,a.project_id),q=await queueReplay(db,p,a,'agent','reconcile_dispatch');if(q.duplicate)return q;
 const r=q.before.reservation;
 if(!r||r.task_id!==a.task_id||r.issue_key!==a.issue_key||r.worker_ref!==a.worker_ref||a.no_worker_verified!==true)fail('Exact original reservation and verified no-worker proof required.',409);
 const proof=requireText(a.source_ref,300,'Verified no-worker observation');
 if(await first(db,"SELECT id FROM tasks WHERE project_id=? AND (id=? OR state='running')",p.id,r.task_id))fail('Reservation already has an actual recorded worker; reconcile it instead.',409);
 return commitQueue(db,p,q,{...q.before,reservation:{...r,reconciled_at:q.t,reconcile_ref:proof}}," AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND (id=? OR state='running')) AND EXISTS(SELECT 1 FROM projects WHERE id=? AND desired='available')",[p.id,r.task_id,p.id]);
}
async function completeQueueRoot(db,a,owner){
 const p=await project(db,a.project_id),q=await queueReplay(db,p,a,'agent','complete');if(q.duplicate)return q;
 const key=q.before.active_key;if(!key||a.issue_key!==key)fail('Exact selected queue root required.',409);
 if(await first(db,"SELECT id FROM tasks WHERE project_id=? AND state='running'",p.id))fail('Active work has not finished.',409);
 if(await first(db,"SELECT id FROM gates WHERE project_id=? AND (state='pending' OR state='accepted' AND handled_at IS NULL) AND json_extract(scope,'$.kind')<>'issue_draft'",p.id))fail('Unresolved root review.',409);
 requireText(a.source_ref,300,'Verified completion source');
 let guard=" AND active_key=? AND NOT EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND state='running') AND NOT EXISTS(SELECT 1 FROM gates WHERE project_id=? AND (state='pending' OR state='accepted' AND handled_at IS NULL) AND json_extract(scope,'$.kind')<>'issue_draft')",bindings=[key,p.id,p.id];
 if(q.before.reservation){const t=await first(db,"SELECT id FROM tasks WHERE project_id=? AND id=? AND state='completed'",p.id,q.before.reservation.task_id);if(!t)fail('Actual completed dispatch task required.',409);guard+=" AND EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND id=? AND state='completed')";bindings.push(p.id,q.before.reservation.task_id);}
 if(p.kind==='sites'){const w=await siteWorkRow(db,key,owner);if(w.state!=='completed')fail('Verified Site completion receipt required.',409);guard+=" AND EXISTS(SELECT 1 FROM site_work_issues WHERE id=? AND state='completed')";bindings.push(key);}
 else{const n=Number(key.slice(3)),i=await first(db,'SELECT * FROM issue_library_observations WHERE project_id=? AND issue_number=?',p.id,n),pipe=await first(db,'SELECT * FROM pipeline_observations WHERE project_id=?',p.id);if(!i||i.source_state!=='closed'||!i.closed_at||!queueFresh(i.observed_at)||pipe?.issue_role!=='historical'||pipe.recorded_issue_number!==n)fail('Actual GitHub closure and historical root evidence required.',409);guard+=" AND EXISTS(SELECT 1 FROM issue_library_observations WHERE project_id=? AND issue_number=? AND source_state='closed' AND observed_at=?) AND EXISTS(SELECT 1 FROM pipeline_observations WHERE project_id=? AND recorded_issue_number=? AND issue_role='historical')";bindings.push(p.id,n,i.observed_at,p.id,n);}
 return commitQueue(db,p,q,{...q.before,active_key:null,active_worker:null,reservation:null},guard,bindings);
}
async function queueAppendApproved(db,p,key,requestId,source,owner){
 // A verified creation receipt enters the queue exactly once, preserving manual unqueue afterward.
 const op='intake-created:'+requestId;
 for(let retry=0;retry<2;retry++){
  if(await first(db,'SELECT operation_id FROM issue_queue_receipts WHERE project_id=? AND operation_id=?',p.id,op))return;
  const current=await ensureQueue(db,p),a={project_id:p.id,expected_revision:current.revision,operation_id:op,reason:'Verified approved issue creation: '+source.slice(0,400),issue_key:key};
  try{const q=await queueReplay(db,p,a,'agent','intake_created');if(q.duplicate)return;
   const next={...q.before,queue:[...q.before.queue]};if(!next.queue.includes(key)&&next.active_key!==key){if(next.queue.length>=QUEUE_MAX)return;next.queue.push(key);}
   await commitQueue(db,p,q,next);return;
  }catch(e){if(retry===1)throw e;}
 }
}
async function splitIssueRequest(db,a,owner,env){
 const parent=await issueRow(db,a.request_id,owner),p=await project(db,parent.project_id);
 if(!Array.isArray(a.children)||a.children.length<2||a.children.length>10)fail('Split requires two to ten distinct scoped child requests.');
 const keys=new Set(),children=a.children.map(c=>{const key=requireText(c.key,60,'Stable child key');if(!/^[a-z0-9][a-z0-9-]{0,59}$/.test(key)||keys.has(key))fail('Unique stable child keys required.');keys.add(key);return {key,request_text:requireText(c.request_text,12000,'Exact child request scope')}});
 if(new Set(children.map(c=>c.request_text)).size!==children.length)fail('Child issue scopes must be distinct.');
 const source=requireText(a.source_ref,300,'Verified split source'),hash=await digest({parent:parent.id,request_digest:parent.request_digest,children,source});
 const prior=await first(db,'SELECT * FROM issue_intake_splits WHERE parent_id=? AND owner_id=?',parent.id,owner);
 const result=async()=>({parent_id:parent.id,split_digest:hash,children:await rows(db,'SELECT child_id,child_key,ordinal FROM issue_intake_children WHERE parent_id=? ORDER BY ordinal',parent.id)});
 if(prior){if(prior.split_digest!==hash)fail('Existing intake split is immutable.',409);return {...await result(),duplicate:true}}
 if(await first(db,'SELECT child_id FROM issue_intake_children WHERE child_id=?',parent.id))fail('Nested split not supported.',409);
 await requireClaim(db,a,owner);
 if(p.source_id!==parent.source_id||p.source_url!==parent.source_url)fail('Registered source changed.',409);
 const set=await fileSet(db,parent.id,owner);await sealVerified(db,env,set);const originals=await setFiles(db,set),t=now(),ops=[];
 // The parent retains its original content, file set and receipt. It is excluded from active intake by the split record.
 ops.push(db.prepare("INSERT INTO issue_intake_splits(parent_id,owner_id,project_id,split_digest,source_ref,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND owner_id=? AND state='claimed' AND claim_token=? AND lease_until>?)").bind(parent.id,owner,p.id,hash,source,t,parent.id,owner,a.claim_token,t));
 for(let n=0;n<children.length;n++){
  const c=children[n],id=crypto.randomUUID(),context={source_id:parent.source_id,source_url:parent.source_url,expected_revision:p.revision,request_text:c.request_text},reqDigest=await digest({project_id:p.id,context,manifest_digest:set.manifest_digest}),condition='EXISTS(SELECT 1 FROM issue_intake_splits WHERE parent_id=? AND owner_id=? AND split_digest=?)',args=[parent.id,owner,hash];
  ops.push(db.prepare("INSERT INTO attachment_sets(id,owner_id,project_id,direction,context,manifest,manifest_digest,idempotency_key,created_at,state) SELECT ?,?,?,'issue_request',?,?,?,?,?,'sealed' WHERE "+condition).bind(id,owner,p.id,canonical(context),set.manifest,set.manifest_digest,'split:'+parent.id+':'+c.key,t,...args));
  for(const f of originals){ops.push(db.prepare("INSERT INTO attachment_files(id,set_id,ordinal,name,mime,bytes,sha256,width,height,source_ref,chunk_hashes,stored_at,storage_set_id,storage_file_id) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE "+condition).bind(crypto.randomUUID(),id,f.ordinal,f.name,f.mime,f.bytes,f.sha256,f.width,f.height,f.source_ref,f.chunk_hashes,f.stored_at,f.storage_set_id||f.set_id,f.storage_file_id||f.id,...args));}
  ops.push(db.prepare("INSERT INTO issue_requests(id,owner_id,project_id,source_id,source_url,expected_revision,request_text,request_digest,state,created_at,submitted_at) SELECT ?,?,?,?,?,?,?,?,'pending',?,? WHERE "+condition).bind(id,owner,p.id,parent.source_id,parent.source_url,p.revision,c.request_text,reqDigest,t,t,...args));
  ops.push(db.prepare('INSERT INTO issue_intake_children(child_id,parent_id,child_key,ordinal) SELECT ?,?,?,? WHERE '+condition).bind(id,parent.id,c.key,n,...args));
 }
 ops.push(db.prepare("UPDATE issue_requests SET claim_token=NULL,lease_until=NULL WHERE id=? AND owner_id=? AND state='claimed' AND EXISTS(SELECT 1 FROM issue_intake_splits WHERE parent_id=? AND split_digest=?)").bind(parent.id,owner,parent.id,hash));
 try{await db.batch(ops)}catch{const old=await first(db,'SELECT split_digest FROM issue_intake_splits WHERE parent_id=? AND owner_id=?',parent.id,owner);if(old?.split_digest===hash)return {...await result(),duplicate:true};fail('Concurrent intake split conflict.',409)}
 const r=await result();if(r.children.length!==children.length)fail('Exact parent claim changed before split.',409);return r;
}
