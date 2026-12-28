// Draft feedback is a distinct owner receipt, not PM feedback or an approval.
// Previous presented scope/body stays immutable; only the same intake's current pointer advances.
const draftFeedbackView=f=>{const {owner_id,claim_token,revision_input_digest,...out}=f;return {...out,scope:parse(f.scope),source_draft:parse(f.source_draft),state:f.revised_gate_id?'revised':f.claim_token&&f.lease_until>now()?'claimed':'pending'}};
async function draftFeedbackRows(db,owner,all=false){return (await rows(db,"SELECT * FROM issue_draft_feedback WHERE owner_id=? "+(all?"":"AND revised_gate_id IS NULL ")+"ORDER BY created_at DESC,id",visOwner(owner))).map(draftFeedbackView)}
async function draftFeedbackRow(db,id,owner){const f=await first(db,'SELECT * FROM issue_draft_feedback WHERE id=? AND owner_id=?',id,visOwner(owner));if(!f)fail('Private draft feedback not found.',404);return f}
async function recordDraftFeedback(db,a,channel='dashboard',owner,env){
 const g=await first(db,'SELECT * FROM gates WHERE id=? AND project_id=?',a.decision_id,a.project_id),scope=g&&parse(g.scope);
 if(!g||scope.kind!=='issue_draft'||pmGate(scope)||!obj(a.scope)||canonical(a.scope)!==canonical(scope)||(a.request_id??null)!==(scope.issue_request_id??null))fail('Exact pending issue draft and request scope required.',409);
 const feedback=requireText(a.feedback,4000,'Owner draft feedback'),t=channel==='dashboard'?now():date(a.observed_at),ownerRef=channel==='dashboard'?'Dashboard owner draft feedback':requireText(a.source_ref,300,'Exact owner message receipt');
 if(channel!=='dashboard'&&(a.owner_authored!==true||a.explicit_feedback!==true))fail('Explicit owner-authored draft feedback required.',403);
 if(t<g.observed_at)fail('Feedback predates exact draft.',409);
 // Owner is checked before returning an existing private feedback receipt, even after a revision.
 const prior=await first(db,'SELECT * FROM issue_draft_feedback WHERE gate_id=?',g.id);
 if(prior){if(prior.owner_id!==owner)fail('Private draft feedback owner required.',404);if(prior.feedback!==feedback||canonical(parse(prior.scope))!==canonical(scope)||prior.channel!==channel||(channel!=='dashboard'&&prior.owner_ref!==ownerRef))fail('Draft feedback is immutable.',409);return {feedback_id:prior.id,decision_id:g.id,request_id:prior.request_id,duplicate:true};}
 await gateOwner(db,g,owner);
 const p=await project(db,g.project_id),e=parse(p.evidence)||{};
 if(g.state!=='pending'||scope.issue_number&&scope.issue_number!==e.issue?.number||scope.pr_number&&(scope.pr_number!==e.pr?.number||scope.pr_head!==e.pr?.head))fail('Draft changed; reopen the current review.',409);
 const r=scope.issue_request_id?await issueRow(db,scope.issue_request_id,owner):null;let manifest=null;
 if(r){if(r.state!=='draft_ready'||r.gate_id!==g.id||r.source_id!==p.source_id||r.source_url!==p.source_url||r.request_digest!==scope.request_digest)fail('Exact current issue request draft required.',409);
 const set=await fileSet(db,r.id,owner);await sealVerified(db,env,set);manifest=set.manifest_digest;}
 const revision=scope.draft_revision||1,root=scope.draft_root_decision||g.id;
 const sourceDraft={decision_id:g.id,title:g.title,detail:g.detail,scope,source_ref:g.source_ref,observed_at:g.observed_at,project_source_id:p.source_id,project_source_url:p.source_url,...(r?{request_id:r.id,request_text:r.request_text,request_digest:r.request_digest,request_outcome:parse(r.outcome),attachment_manifest_digest:manifest}:{} )};
 const id='DFB-'+(await digest([g.id,scope.candidate])).slice(0,16).toUpperCase(),created=now();
 const guards="EXISTS(SELECT 1 FROM gates WHERE id=? AND project_id=? AND state='pending' AND scope=?) AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=? AND source_id=? AND source_url=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND owner_id=? AND state='draft_ready' AND gate_id=? AND request_digest=?))";
 const bindings=[g.id,p.id,g.scope,p.id,p.revision,p.source_id,p.source_url,r?.id??null,r?.id??null,owner,g.id,r?.request_digest??null];
 let inserted;try{inserted=await db.batch([
  db.prepare('INSERT INTO issue_draft_feedback(id,gate_id,project_id,owner_id,request_id,root_gate_id,revision,candidate,scope,source_draft,feedback,channel,owner_ref,observed_at,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE '+guards).bind(id,g.id,p.id,owner,r?.id??null,root,revision,scope.candidate,g.scope,canonical(sourceDraft),feedback,channel,ownerRef,t,created,...bindings),
  db.prepare("UPDATE gates SET state='superseded',handled_ref=?,handled_at=? WHERE id=? AND state='pending' AND EXISTS(SELECT 1 FROM issue_draft_feedback WHERE id=? AND owner_id=? AND gate_id=?)").bind('Draft feedback '+id,created,g.id,id,owner,g.id)
 ])}catch{const old=await first(db,'SELECT * FROM issue_draft_feedback WHERE gate_id=?',g.id);if(old?.owner_id===owner&&old.feedback===feedback&&old.scope===g.scope&&old.channel===channel&&(channel==='dashboard'||old.owner_ref===ownerRef))return {feedback_id:old.id,decision_id:g.id,request_id:old.request_id,duplicate:true};fail('Feedback conflict; inspect current draft.',409)}
 const f=await first(db,'SELECT * FROM issue_draft_feedback WHERE id=? AND owner_id=?',id,owner);const current=await first(db,'SELECT state FROM gates WHERE id=?',g.id);
 if(!f||current.state!=='superseded')fail('Draft no longer pending; inspect exact current decision.',409);
 if(f.feedback!==feedback||f.scope!==g.scope||f.channel!==channel||(channel==='owner_chat'&&f.owner_ref!==ownerRef))fail('Draft feedback is immutable.',409);
 return {feedback_id:id,decision_id:g.id,request_id:r?.id??null,revision,state:'pending',duplicate:!changes(inserted?.[0])};
}
async function claimDraftFeedback(db,a,owner){
 const f=await draftFeedbackRow(db,a.feedback_id,owner),token=requireText(a.claim_token,128,'Stable revision claim token'),t=now(),lease=new Date(Date.now()+TASK_LEASE_MS).toISOString();
 const q=await run(db,"UPDATE issue_draft_feedback SET claim_token=?,claimed_at=COALESCE(claimed_at,?),lease_until=? WHERE id=? AND owner_id=? AND revised_gate_id IS NULL AND (claim_token IS NULL OR claim_token=? OR lease_until<=?)",token,t,lease,f.id,owner,token,t);
 if(!changes(q))fail('Draft feedback is revised or held by another claim.',409);
 const row=await draftFeedbackRow(db,f.id,owner);return {...draftFeedbackView(row),request:row.request_id?await issueView(db,await issueRow(db,row.request_id,owner)):null};
}
async function requireDraftFeedbackClaim(db,a,owner){const f=await draftFeedbackRow(db,a.feedback_id,owner);if(f.revised_gate_id||f.claim_token!==a.claim_token||!f.lease_until||f.lease_until<=now())fail('Exact live draft revision claim required.',409);return f}
async function readDraftFeedbackFile(db,a,owner,env){const f=await requireDraftFeedbackClaim(db,a,owner);if(!f.request_id)fail('Direct draft has no intake attachments.',404);return readVerifiedRequestChunk(db,a,owner,env,f.request_id)}
async function publishRevisedDraft(db,a,owner,env){
 const f=await draftFeedbackRow(db,a.feedback_id,owner),original=parse(f.source_draft),priorScope=parse(f.scope),p=await project(db,f.project_id);
 const title=requireText(a.title,250,'Exact revised issue title'),text=requireText(a.body,11500,'Exact revised issue body'),source=requireText(a.source_ref,300,'Verified revised draft source');
 if(/<!--\s*workbench-request\s*:/i.test(text))fail('Supply revised body without the internal request marker.');
 const input=await digest({feedback_id:f.id,claim_token:a.claim_token,title,text,source});
 if(f.revised_gate_id){if(f.revision_input_digest!==input)fail('Revised draft is already immutable.',409);const g=await first(db,'SELECT * FROM gates WHERE id=?',f.revised_gate_id);return {feedback_id:f.id,request_id:f.request_id,decision_id:g.id,scope:parse(g.scope),revision:f.revision+1,state:g.state,duplicate:true};}
 await requireDraftFeedbackClaim(db,a,owner);
 const old=await first(db,'SELECT * FROM gates WHERE id=? AND project_id=?',f.gate_id,p.id);if(!old||old.state!=='superseded'||old.scope!==f.scope||old.title!==original.title||old.detail!==original.detail||old.source_ref!==original.source_ref||p.source_id!==original.project_source_id||p.source_url!==original.project_source_url)fail('Original draft or registered identity changed.',409);
 const e=parse(p.evidence)||{};if(priorScope.issue_number&&priorScope.issue_number!==e.issue?.number)fail('Exact source issue changed.',409);
 const r=f.request_id?await issueRow(db,f.request_id,owner):null;let body=text,disclosure=null,manifest=null,outcome=null;
 if(r){if(r.state!=='draft_ready'||r.gate_id!==old.id||r.request_digest!==original.request_digest||canonical(parse(r.outcome))!==canonical(original.request_outcome))fail('Exact original issue request changed.',409);
 const set=await fileSet(db,r.id,owner);await sealVerified(db,env,set);manifest=set.manifest_digest;if(manifest!==original.attachment_manifest_digest)fail('Private attachment manifest changed.',409);
 body=text+'\n\n<!-- workbench-request:'+r.id+' -->';disclosure=original.request_outcome.disclosure;outcome={title,body,disclosure,manifest_digest:manifest,source_ref:source};}
 const revision=f.revision+1,candidate=await digest({project_id:p.id,request_id:f.request_id,request_digest:r?.request_digest??null,title,body,disclosure,manifest_digest:manifest,revision,root_gate_id:f.root_gate_id,parent_decision_id:old.id,previous_candidate:f.candidate,feedback_id:f.id,feedback:f.feedback});
 const scope={...priorScope,title,candidate,draft_revision:revision,draft_root_decision:f.root_gate_id,draft_parent_decision:old.id,draft_feedback_id:f.id};
 const key=await digest(scope),id=(p.name.replace(/[^A-Za-z]/g,'').slice(0,3).toUpperCase()||'PRJ')+'-'+(await digest([p.id,key])).slice(0,10).toUpperCase(),t=now();
 const guards="EXISTS(SELECT 1 FROM issue_draft_feedback WHERE id=? AND owner_id=? AND revised_gate_id IS NULL AND claim_token=? AND lease_until>?) AND EXISTS(SELECT 1 FROM gates WHERE id=? AND state='superseded' AND scope=?) AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND owner_id=? AND state='draft_ready' AND gate_id=? AND outcome=?))";
 const originalOutcome=r?r.outcome:null,bindings=[f.id,owner,a.claim_token,t,old.id,old.scope,p.id,p.revision,r?.id??null,r?.id??null,owner,old.id,originalOutcome];
 const steps=[db.prepare('INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at) SELECT ?,?,?,?,?,?,?,? WHERE '+guards).bind(id,p.id,key,JSON.stringify(scope),title,body+(disclosure?'\n\n'+disclosure:''),source,t,...bindings)];
 if(r)steps.push(db.prepare("UPDATE issue_requests SET gate_id=?,outcome=?,outcome_at=? WHERE id=? AND owner_id=? AND state='draft_ready' AND gate_id=? AND outcome=? AND EXISTS(SELECT 1 FROM gates WHERE id=? AND scope_key=?)").bind(id,JSON.stringify(outcome),t,r.id,owner,old.id,originalOutcome,id,key));
 steps.push(db.prepare("UPDATE issue_draft_feedback SET revised_gate_id=?,revision_input_digest=?,revised_at=?,claim_token=NULL,lease_until=NULL WHERE id=? AND owner_id=? AND revised_gate_id IS NULL AND claim_token=? AND lease_until>? AND EXISTS(SELECT 1 FROM gates WHERE id=? AND scope_key=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM issue_requests WHERE id=? AND gate_id=?))").bind(id,input,t,f.id,owner,a.claim_token,t,id,key,r?.id??null,r?.id??null,id));
 let built;try{built=await db.batch(steps)}catch{const v=await draftFeedbackRow(db,f.id,owner);if(v.revised_gate_id===id&&v.revision_input_digest===input)return {feedback_id:f.id,request_id:f.request_id,decision_id:id,scope,revision,state:'pending',duplicate:true};fail('Concurrent revised draft conflict; reread feedback.',409)}
 const v=await draftFeedbackRow(db,f.id,owner);if(v.revised_gate_id!==id||v.revision_input_digest!==input)fail('Draft feedback claim or original source changed.',409);
 return {feedback_id:f.id,request_id:f.request_id,decision_id:id,scope,revision,state:'pending',duplicate:!changes(built?.[0])};
}
