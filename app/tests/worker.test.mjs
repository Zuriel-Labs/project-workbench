import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import worker from '../dist/server/index.js';import {syntheticBoards,FixtureR2,SHA} from './visual-fixture.mjs';
const ORIGIN='https://workbench.test', identity='fixture-owner';
class D1 {constructor(){this.db=new DatabaseSync(':memory:');this.db.exec(readFileSync(new URL('../drizzle/0000_workbench.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0001_verified_guide_and_owner_receipts.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0002_verified_tasks.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0003_command_workspace.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0004_visual_attention.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0005_pipeline_showcase.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));this.db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'))}prepare(sql){return {bind:(...args)=>({first:async()=>this.db.prepare(sql).get(...args)||null,all:async()=>({results:this.db.prepare(sql).all(...args)}),run:async()=>({meta:{changes:this.db.prepare(sql).run(...args).changes}})})}}async batch(ops){const prior=this.batchTail||Promise.resolve();let release;this.batchTail=new Promise(r=>release=r);await prior;this.db.exec('BEGIN');try{let r=[];for(const o of ops)r.push(await o.run());this.db.exec('COMMIT');return r}catch(e){this.db.exec('ROLLBACK');throw e}finally{release()}}}
async function request(env,path,body,headers={}){let method=body===undefined?'GET':'POST',h={'oai-authenticated-user-id':identity,...headers};if(body!==undefined)h['Content-Type']='application/json';let r=await worker.fetch(new Request(ORIGIN+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)}),env);return {status:r.status,body:await r.json()}}
async function call(env,name,args={},headers={}){let r=await request(env,'/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},headers);return r.body.result}
const ts=()=>new Date().toISOString(),repo={kind:'github',source_id:'123',name:'Fixture',source_url:'https://github.com/owner/fixture',observed_at:ts()},pid='github:123',site={kind:'sites',source_id:'appgprj_abc123',source_url:'https://fixture.chatgpt.site',name:'Fixture Site',observed_at:ts()};
const issue={number:7,title:'Root',description:'Original issue body',url:repo.source_url+'/issues/7',observed_at:ts(),comments:[{author:'Fixture',body:'Original comment',observed_at:ts()}]};
const pr={number:8,issue_number:7,designated:true,showcase_verified:true,head:'abcdef1234',title:'Designated PR',description:'Original PR body',url:repo.source_url+'/pull/8',observed_at:ts(),additions:2,deletions:1,files:[{path:'file.js',additions:2,deletions:1}]};const checks={pr_number:8,head:pr.head,stage:'PR Head',observed_at:ts(),checks:[{name:'CI',status:'Success',detail:'Exact PR head passed'}]};
const showcase=(candidate='exact-build-1')=>({candidate,delivery_version:'1.0.0-preview QA fixture',changes:['Reworked interface visual effects.'],what_to_test:['Open Canary and play a test run.'],checks:['Native fixture UI passed.'],exclusions:['Production not deployed.'],approval_scope:'PM testing for this exact candidate only.',boundaries:'No merge or deployment approval.',links:[{kind:'app',label:'Open Canary',url:'https://preview.example.org',source_ref:'Synthetic fixture URL only; no external calls.'},{kind:'artifact',label:'Open Test Record',url:repo.source_url+'/actions/runs/1',source_ref:'Synthetic exact fixture'}]});
const ok=r=>{assert.equal(r.isError,undefined,JSON.stringify(r));return r.structuredContent};
const bad=r=>assert.equal(r.isError,true,JSON.stringify(r));
async function work(env){return ok(await call(env,'get_workspace'))}
const browser=(env,path,a)=>request(env,path,a,{Origin:ORIGIN});
test('empty authenticated workspace, discovery, no unauthenticated user or cross-site writes',async()=>{const env={DB:new D1()};assert.equal((await work(env)).projects.length,0);let r=await request(env,'/mcp',{jsonrpc:'2.0',id:1,method:'tools/list'},{'oai-authenticated-user-id':''});assert.equal(r.body.result.tools.length,54);assert.equal((await request(env,'/api/projects',undefined,{'oai-authenticated-user-id':''})).status,401);assert.equal((await request(env,'/api/intent',{},{Origin:'https://other.test'})).status,403);assert.equal((await request(env,'/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_workspace',arguments:{}}},{Origin:ORIGIN})).status,401)});
test('verified source registration, historical shelf without invented checkpoint, source-kind constraints',async()=>{let env={DB:new D1()};let q=ok(await call(env,'register_project',repo));assert.equal(q.id,pid);assert.ok(ok(await call(env,'register_project',repo)).duplicate);bad(await call(env,'register_project',{...repo,source_url:'https://evil.example/owner/fixture'}));ok(await call(env,'register_project',{...site,historical_shelf_ref:'Verified owner instruction'}));let p=(await work(env)).projects.find(x=>x.id==='sites:'+site.source_id);assert.equal(p.desired,'shelved');assert.equal(p.checkpoint,null);assert.equal(p.status,'shelved');bad(await call(env,'observe_project',{project_id:p.id,expected_revision:0,workflow:'completed',source_kind:'site',source_ref:'actual ref',summary:'Done',observed_at:ts(),evidence:{issue}}));let a=ok(await call(env,'observe_project',{project_id:p.id,expected_revision:0,workflow:'completed',source_kind:'site',source_ref:'actual ref',summary:'Deployment verified',observed_at:ts(),evidence:{site:{version:2,url:site.source_url,observed_at:ts(),description:'Deployment verified',status:'succeeded'}}}));assert.equal(a.revision,1);p=(await work(env)).projects.find(x=>x.id===p.id);assert.equal(p.workflow_status,'completed');assert.equal(p.status,'shelved')});
test('factual workflow, exact issue/PR/check association, duplicate and stale observation',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',repo));let obs={project_id:pid,expected_revision:0,workflow:'working',source_kind:'github',source_ref:'actual task',summary:'Running',observed_at:ts(),evidence:{issue,pr,checks}};bad(await call(env,'observe_project',obs));bad(await call(env,'observe_project',{...obs,source_kind:'agent_task',evidence:{issue,pr:{...pr,issue_number:99},checks}}));bad(await call(env,'observe_project',{...obs,source_kind:'agent_task',evidence:{issue,pr,checks:{...checks,head:'wrong'}}}));let a=ok(await call(env,'observe_project',{...obs,source_kind:'agent_task'}));assert.equal(a.revision,1);bad(await call(env,'observe_project',{...obs,source_kind:'agent_task'}));let p=(await work(env)).projects[0];assert.equal(p.status,'verification_pending');assert.equal(p.evidence.pr.number,8);assert.equal(p.evidence.checks.head,pr.head);bad(await call(env,'observe_project',{...obs,expected_revision:1,workflow:'unverified',source_kind:'github'}));ok(await call(env,'observe_project',{...obs,expected_revision:1,workflow:'unverified',source_kind:'github',verification_attempts:['Verified source failed after retry'],observed_at:ts()}));assert.equal((await work(env)).projects[0].status,'unverified')});
test('exact review scope, immutable IDs, source head invalidation, duplicate approval and accepted queue',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',repo));let a={project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'verified PR',summary:'Review pending',observed_at:ts(),evidence:{issue,pr,checks}};ok(await call(env,'observe_project',a));const scope={kind:'pr_showcase',merge_after_pm:false,candidate:'exact-build-1',gate:'PM Showcase',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};let g={project_id:pid,expected_revision:1,scope,showcase:showcase(scope.candidate),title:'Review',detail:'Candidate evidence',source_ref:'verified receipt',observed_at:ts()};let v=ok(await call(env,'publish_review_gate',g));assert.equal((await work(env)).projects[0].status,'needs_me');assert.equal(ok(await call(env,'publish_review_gate',g)).decision_id,v.decision_id);assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:v.decision_id,scope:{...scope,candidate:'wrong'},confirmed:true})).status,409);ok(await call(env,'observe_project',{...a,expected_revision:1,evidence:{issue,pr:{...pr,head:'different'},checks:{...checks,head:'different'}},observed_at:ts()}));assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:v.decision_id,scope,confirmed:true})).status,409);ok(await call(env,'supersede_review_gate',{decision_id:v.decision_id,reason:'Observed new exact head'}));let w=ok(await call(env,'publish_review_gate',{...g,expected_revision:2,scope:{...scope,candidate:'exact-build-2',pr_head:'different'},showcase:showcase('exact-build-2')}));assert.notEqual(w.decision_id,v.decision_id);let latest=(await work(env)).projects[0].gate;let approval={project_id:pid,decision_id:w.decision_id,scope:latest.scope,showcase_digest:latest.showcase.digest,confirmed:true};assert.equal((await browser(env,'/api/approval',approval)).status,200);assert.equal((await browser(env,'/api/approval',approval)).body.duplicate,true);let requests=ok(await call(env,'list_requests'));assert.equal(requests.accepted_decisions.length,1);ok(await call(env,'mark_approval_handled',{decision_id:w.decision_id,source_ref:'actual handling receipt'}));assert.equal(ok(await call(env,'list_requests')).accepted_decisions.length,0)});
test('durable safe checkpoint requests, pending cancellation, claimed acknowledgment, undo and verified resume',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',repo));ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'working',source_kind:'agent_task',source_ref:'current native task',summary:'Active',observed_at:ts()}));let a={project_id:pid,expected_revision:1,kind:'shelve',confirmed:true,idempotency_key:'intent-1'};let p=await browser(env,'/api/intent',a);assert.equal(p.status,200);let id=p.body.request_id;assert.equal((await work(env)).projects[0].desired,'available');assert.equal((await browser(env,'/api/intent',a)).body.request_id,id);assert.equal((await browser(env,'/api/undo',{request_id:id})).body.state,'cancelled');a.idempotency_key='intent-2';id=(await browser(env,'/api/intent',a)).body.request_id;ok(await call(env,'claim_request',{request_id:id}));assert.equal((await browser(env,'/api/undo',{request_id:id})).status,409);bad(await call(env,'record_request_outcome',{request_id:id,state:'acknowledged',source_ref:'x',detail:'x',observed_at:ts()}));let out={request_id:id,state:'acknowledged',source_ref:'verified checkpoint receipt',detail:'Worker paused at checkpoint',observed_at:ts(),proof:'paused_at_checkpoint',checkpoint:'actual-checkpoint'};ok(await call(env,'record_request_outcome',out));assert.equal((await work(env)).projects[0].desired,'shelved');assert.ok(ok(await call(env,'record_request_outcome',out)).duplicate);let undo=await browser(env,'/api/undo',{request_id:id});let resume=undo.body.request_id;assert.equal((await work(env)).projects[0].desired,'shelved');ok(await call(env,'claim_request',{request_id:resume}));bad(await call(env,'record_request_outcome',{...out,request_id:resume,observed_at:ts(),proof:'resumed_from_checkpoint',checkpoint:'wrong'}));ok(await call(env,'record_request_outcome',{...out,request_id:resume,observed_at:ts(),proof:'resumed_from_checkpoint'}));let final=(await work(env)).projects[0];assert.equal(final.desired,'available');assert.equal(final.status,'verification_pending')});
test('guide request deduped, failed outcome not fabricated, verified fulfillment independent from shelf',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',{...site,historical_shelf_ref:'verified user instruction'}));const id='sites:'+site.source_id;let a={project_id:id,expected_revision:0,kind:'guide',idempotency_key:'guide-1'};let x=await browser(env,'/api/intent',a);assert.equal(x.status,200);let rid=x.body.request_id;assert.equal((await browser(env,'/api/intent',{...a,idempotency_key:'guide-2'})).body.request_id,rid);ok(await call(env,'claim_request',{request_id:rid}));let out={request_id:rid,state:'acknowledged',source_ref:'verified deployed guide',detail:'Guide available',observed_at:ts(),guide_url:'https://fixture-guide.chatgpt.site'};ok(await call(env,'record_request_outcome',out));let p=(await work(env)).projects[0];assert.equal(p.guide_url,out.guide_url);assert.equal(p.desired,'shelved');assert.equal((await browser(env,'/api/intent',{...a,expected_revision:p.revision,idempotency_key:'guide-3'})).status,409)});
test('HTML and JS entrypoint carry no fake sample or private records',async()=>{let env={DB:new D1()};let r=await worker.fetch(new Request(ORIGIN+'/',{headers:{'oai-authenticated-user-id':identity}}),env);assert.equal(r.status,200);let h=await r.text();assert.ok(h.includes('Project Workbench'));assert.ok(!h.includes('Sample Workspace'));r=await worker.fetch(new Request(ORIGIN+'/app.js',{headers:{'oai-authenticated-user-id':identity}}),env);assert.equal(r.status,200);let s=await r.text();assert.ok(!s.includes('localStorage'));assert.ok(!s.includes('Quill'));assert.ok(!s.includes('sampleApi'))});
test('existing verified guide observation does not dispatch, duplicate and stale updates are safe',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',{...repo,historical_shelf_ref:'Verified prior owner request'}));let a={project_id:pid,expected_revision:0,guide_url:'https://fixture-guide.chatgpt.site',source_ref:'Verified independent guide deployment receipt',observed_at:ts()};let v=ok(await call(env,'observe_guide',a));assert.equal(v.revision,1);let p=(await work(env)).projects[0];assert.equal(p.guide_url,a.guide_url);assert.equal(p.guide_source_ref,a.source_ref);assert.equal(p.desired,'shelved');assert.equal(p.checkpoint,null);assert.equal(ok(await call(env,'list_requests')).requests.length,0);assert.ok(ok(await call(env,'observe_guide',a)).duplicate);bad(await call(env,'observe_guide',{...a,guide_url:'https://evil.example'}));bad(await call(env,'observe_guide',{...a,expected_revision:1,guide_url:'https://other-guide.chatgpt.site',source_ref:'Another source',observed_at:new Date(Date.now()-1000).toISOString()}));bad(await call(env,'observe_guide',{...a,expected_revision:1,guide_url:'https://different-guide.chatgpt.site'}));assert.equal((await work(env)).projects[0].guide_url,a.guide_url)});
test('owner chat approval requires explicit exact authoritative receipt and channel, no external action',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',repo));const draft={kind:'issue_draft',candidate:'draft-hash',gate:'Plan',title:'Draft root issue'};let g={project_id:pid,expected_revision:0,scope:draft,title:'Approve Draft',detail:'Draft evidence',source_ref:'exact draft',observed_at:ts()};let v=ok(await call(env,'publish_review_gate',g));let receipt={project_id:pid,decision_id:v.decision_id,scope:draft,confirmed:true,owner_authored:true,explicit_approval:true,source_ref:'verified-owner-message:fixture001',observed_at:ts()};bad(await call(env,'record_owner_chat_approval',{...receipt,owner_authored:false}));bad(await call(env,'record_owner_chat_approval',{...receipt,explicit_approval:false}));bad(await call(env,'record_owner_chat_approval',{...receipt,scope:{...draft,candidate:'wrong'}}));bad(await call(env,'record_owner_chat_approval',{...receipt,observed_at:new Date(Date.now()-1000).toISOString()}));let a=ok(await call(env,'record_owner_chat_approval',receipt));assert.equal(a.approval_channel,'owner_chat');assert.equal(a.approval_receipt_ref,receipt.source_ref);assert.ok(ok(await call(env,'record_owner_chat_approval',receipt)).duplicate);let queue=ok(await call(env,'list_requests'));assert.equal(queue.requests.length,0);assert.equal(queue.accepted_decisions.length,1);assert.equal(queue.accepted_decisions[0].approval_receipt_ref,receipt.source_ref);assert.equal(queue.accepted_decisions[0].approval_channel,'owner_chat');let p=(await work(env)).projects[0];assert.equal(p.desired,'available');assert.equal(p.status,'verification_pending');let next=ok(await call(env,'publish_review_gate',{...g,scope:{...draft,candidate:'new-hash'}}));bad(await call(env,'record_owner_chat_approval',{...receipt,decision_id:next.decision_id,scope:{...draft,candidate:'new-hash'}}));let newer=(await work(env)).projects[0].gate;assert.equal(newer.state,'pending')});
test('browser/chat concurrent exact approval yields one immutable receipt',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',repo));let scope={kind:'issue_draft',candidate:'candidate',gate:'Plan',title:'Root'};let g=ok(await call(env,'publish_review_gate',{project_id:pid,expected_revision:0,scope,title:'Review',detail:'Exact draft',source_ref:'draft',observed_at:ts()}));let a={project_id:pid,decision_id:g.decision_id,scope,confirmed:true};let [b,c]=await Promise.all([browser(env,'/api/approval',a),call(env,'record_owner_chat_approval',{...a,owner_authored:true,explicit_approval:true,source_ref:'owner-message:concurrent',observed_at:ts()})]);assert.equal(b.status,200);assert.equal(c.isError,undefined);let accepted=ok(await call(env,'list_requests')).accepted_decisions;assert.equal(accepted.length,1);assert.ok(['dashboard','owner_chat'].includes(accepted[0].approval_channel));assert.equal(accepted[0].approval_receipt_ref,accepted[0].approval_channel==='dashboard'?null:'owner-message:concurrent')});
test('append-only migration preserves v1 actual records and pending gate, no fake approval or guide receipt',async()=>{const d=new D1(); // Use a separately created v1 table layout, then apply the exact production migration.
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../drizzle/0000_workbench.sql',import.meta.url),'utf8'));let stamp=ts();db.prepare('INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,desired,revision,workflow) VALUES(?,?,?,?,?,?,?,?,?,?)').run(pid,'github','123','Fixture',repo.source_url,stamp,stamp,'shelved',4,'completed');const scope={kind:'issue_draft',candidate:'old-exact',gate:'Plan',title:'Root'};db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at,state,accepted_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('OLD-ID',pid,'old-scope',JSON.stringify(scope),'Old approval','Old evidence','old-ref',stamp,'accepted',stamp);db.prepare("INSERT INTO requests(id,project_id,kind,state,expected_revision,created_at,idempotency_key) VALUES(?,?,?,?,?,?,?)").run('REQ-OLD',pid,'guide','pending',4,stamp,'req-old');db.exec(readFileSync(new URL('../drizzle/0001_verified_guide_and_owner_receipts.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0002_verified_tasks.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0003_command_workspace.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0004_visual_attention.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0005_pipeline_showcase.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));d.db=db;let env={DB:d};let p=(await work(env)).projects[0];assert.equal(p.revision,4);assert.equal(p.desired,'shelved');assert.equal(p.workflow_status,'completed');assert.equal(p.latest_gate.id,'OLD-ID');assert.equal(p.latest_gate.approval_channel,null);assert.equal(p.latest_gate.approval_receipt_ref,null);assert.equal(p.guide_request.id,'REQ-OLD');assert.equal(p.guide_url,null);assert.equal(ok(await call(env,'list_requests')).accepted_decisions.length,1)});
test('exact same-owner GitHub Pages Guide and safe version cachebuster; unrelated URLs rejected',async()=>{let env={DB:new D1()};ok(await call(env,'register_project',{...repo,source_url:'https://github.com/Owner/Fixture'}));let a={project_id:pid,expected_revision:0,source_ref:'verified exact Pages deployment',observed_at:ts()};for(const guide_url of ['https://other.github.io/fixture/','https://owner.github.io/other/','https://owner.github.io/fixture/subpath','https://owner.github.io/fixture/?v=javascript','https://owner.github.io/fixture/?v=58687576fefa&other=1','https://user@owner.github.io/fixture/','http://owner.github.io/fixture/','https://owner.github.io/fixture/#fragment','https://owner.github.io:444/fixture/','https://owner.github.io/fixture//'])bad(await call(env,'observe_guide',{...a,guide_url}));let v=ok(await call(env,'observe_guide',{...a,guide_url:'https://owner.github.io/fixture/'}));assert.equal(v.guide_url,'https://owner.github.io/fixture/');let b=ok(await call(env,'observe_guide',{...a,expected_revision:1,source_ref:'verified actual Pages version',observed_at:new Date(Date.now()+1000).toISOString(),guide_url:'https://OWNER.github.io/Fixture/?v=58687576fefa'}));assert.equal(b.guide_url,'https://owner.github.io/Fixture/?v=58687576fefa');assert.equal((await work(env)).projects[0].guide_url,b.guide_url)});

const task=(over={})=>({project_id:pid,task_id:'task:fixture:1',worker_ref:'worker:fixture:1',source_ref:'verified:start',summary:'Building guide',observed_at:ts(),...over});
const park=async(env,p=pid)=>ok(await call(env,'observe_project',{project_id:p,expected_revision:0,workflow:'waiting',source_kind:'sites',source_ref:'original evidence',summary:'Waiting before ancillary work',observed_at:ts()}));
test('1.0.3 migration preserves exact v2 records, claim alone does not infer work, and independent tasks restore Waiting',async()=>{
 const d=new D1(),db=new DatabaseSync(':memory:');
 for(const f of ['0000_workbench.sql','0001_verified_guide_and_owner_receipts.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const stamp=ts(),scope={kind:'pr_showcase',candidate:'exact',gate:'PM',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 db.prepare('INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,revision,workflow,observation,evidence,guide_url,guide_source_ref,guide_observed_at,checkpoint) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(pid,'github','123','Fixture',repo.source_url,stamp,stamp,4,'waiting',JSON.stringify({summary:'Original waiting'}),JSON.stringify({issue,pr,checks}),'https://fixture-guide.chatgpt.site','guide-receipt',stamp,'checkpoint-original');
 db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at,state,approval_channel,approval_receipt_ref,approval_observed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run('GATE-OLD',pid,'scope-1',JSON.stringify(scope),'Accepted','Original evidence','gate-source',stamp,'accepted','owner_chat','owner-receipt',stamp);
 db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at) VALUES(?,?,?,?,?,?,?,?)").run('GATE-PENDING',pid,'scope-2',JSON.stringify({...scope,candidate:'next'}),'Attention','Original pending evidence','gate-source-2',stamp);
 const siteid='sites:'+site.source_id;
 db.prepare('INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,revision,workflow) VALUES(?,?,?,?,?,?,?,?,?)').run(siteid,'sites',site.source_id,site.name,site.source_url,stamp,stamp,2,'waiting');
 db.prepare("INSERT INTO requests(id,project_id,kind,state,expected_revision,created_at,claimed_at,idempotency_key) VALUES(?,?,?,?,?,?,?,?)").run('GUIDE-CLAIMED',siteid,'guide','claimed',2,stamp,stamp,'request-key');
 const snapshot=()=>['projects','gates','requests','guide_observations'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY id').all());
 const before=snapshot();
 db.exec(readFileSync(new URL('../drizzle/0002_verified_tasks.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0003_command_workspace.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0004_visual_attention.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0005_pipeline_showcase.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));
 assert.deepEqual(snapshot(),before);db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));d.db=db;const env={DB:d};
 let w=await work(env);assert.equal(w.projects.find(p=>p.id===siteid).status,'waiting');assert.equal(w.projects.find(p=>p.id===pid).gate.id,'GATE-PENDING');
 const start=task({project_id:siteid,request_id:'GUIDE-CLAIMED'});ok(await call(env,'start_task',start));assert.equal((await work(env)).projects.find(p=>p.id===siteid).status,'working');
 const ancillary=task({task_id:'task:ancillary',summary:'Reviewing separate guide'});ok(await call(env,'start_task',ancillary));let attention=(await work(env)).projects.find(p=>p.id===pid);assert.equal(attention.status,'needs_me');assert.equal(attention.tasks.length,1);assert.deepEqual(attention.evidence,{issue,pr,checks});
 ok(await call(env,'finish_task',{...ancillary,state:'completed',source_ref:'verified:done',summary:'Completed ancillary review',observed_at:ts()}));
 assert.equal((await work(env)).projects.find(p=>p.id===pid).status,'needs_me');
 const finished={...start,state:'completed',source_ref:'guide-deployed-receipt',summary:'Guide verified',observed_at:ts(),guide_url:'https://site-guide.chatgpt.site'};
 let done=ok(await call(env,'finish_task',finished));assert.equal(done.state,'completed');assert.ok(ok(await call(env,'finish_task',finished)).duplicate);
 w=await work(env);const sp=w.projects.find(p=>p.id===siteid);assert.equal(sp.status,'waiting');assert.equal(sp.workflow_status,'waiting');assert.equal(sp.revision,3);assert.equal(sp.guide_url,finished.guide_url);assert.equal(sp.guide_request,undefined);assert.equal(sp.last_request.state,'acknowledged');assert.equal(sp.tasks.length,0);
 assert.equal(db.prepare('SELECT approval_receipt_ref FROM gates WHERE id=?').get('GATE-OLD').approval_receipt_ref,'owner-receipt');
 assert.equal(db.prepare('SELECT guide_url FROM projects WHERE id=?').get(pid).guide_url,'https://fixture-guide.chatgpt.site');
});
test('stable task IDs, actual worker evidence, lease expiry/recovery, no false completion, concurrent dedupe',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));await park(env);
 const start=task();const twins=await Promise.all([call(env,'start_task',start),call(env,'start_task',start)]);assert.deepEqual(twins.map(ok).map(x=>x.duplicate).sort(),[false,true]);
 bad(await call(env,'start_task',{...start,worker_ref:'wrong'}));bad(await call(env,'update_task',{...start,worker_ref:'wrong'}));bad(await call(env,'start_task',task({task_id:'old',observed_at:new Date(Date.now()-660000).toISOString()})));
 const second=task({task_id:'parallel',worker_ref:'worker:2',summary:'Independent running task'});ok(await call(env,'start_task',second));
 assert.equal((await work(env)).projects.length,1);assert.equal((await work(env)).projects[0].tasks.length,2);
 // An isolated logical-clock fixture, not a fabricated live worker observation.
 env.DB.db.prepare("UPDATE tasks SET observed_at=? WHERE id=?").run(new Date(Date.now()-660000).toISOString(),start.task_id);
 let p=(await work(env)).projects[0];assert.equal(p.status,'working');assert.equal(p.tasks.find(t=>t.id===start.task_id).verification,'pending');
 ok(await call(env,'finish_task',{...second,state:'completed',source_ref:'verified:parallel-done',observed_at:ts()}));
 p=(await work(env)).projects[0];assert.equal(p.status,'verification_pending');assert.equal(p.workflow_status,'waiting');
 const beat={...start,source_ref:'verified:heartbeat',summary:'Still running',observed_at:ts()};ok(await call(env,'update_task',beat));assert.ok(ok(await call(env,'update_task',beat)).duplicate);assert.equal((await work(env)).projects[0].status,'working');assert.ok(ok(await call(env,'start_task',start)).duplicate);
 bad(await call(env,'update_task',{...beat,summary:'Conflicting heartbeat'}));
 let done={...beat,observed_at:ts(),state:'failed',source_ref:'verified:failure',summary:'Worker actually failed'};
 ok(await call(env,'finish_task',done));assert.ok(ok(await call(env,'finish_task',done)).duplicate);bad(await call(env,'finish_task',{...done,state:'completed'}));bad(await call(env,'update_task',beat));
 p=(await work(env)).projects[0];assert.equal(p.status,'waiting');assert.equal(p.revision,1);assert.equal(p.observation.summary,'Waiting before ancillary work');
 assert.equal(env.DB.db.prepare('SELECT state FROM tasks WHERE id=?').get(start.task_id).state,'failed');
});
test('claimed request atomics: safe pause retains claim; exact completion, failure, shelf, undo and stale worker consistency',async()=>{
 let env={DB:new D1()};ok(await call(env,'register_project',repo));await park(env);
 const guide=(await browser(env,'/api/intent',{project_id:pid,expected_revision:1,kind:'guide',idempotency_key:'guide'})).body.request_id;
 bad(await call(env,'start_task',task({request_id:guide})));
 ok(await call(env,'claim_request',{request_id:guide}));
 const start=task({request_id:guide});ok(await call(env,'start_task',start));bad(await call(env,'start_task',{...start,task_id:'duplicate-worker'}));
 const direct={request_id:guide,state:'acknowledged',source_ref:'verified completion',detail:'Verified guide',observed_at:ts(),guide_url:'https://guide.chatgpt.site'};
 bad(await call(env,'record_request_outcome',direct));bad(await call(env,'finish_task',{...start,state:'completed',observed_at:ts(),summary:'Missing URL'}));
 assert.equal((await work(env)).projects[0].guide_request.state,'claimed');
 const pause={...start,state:'paused',checkpoint:'safe-checkpoint',observed_at:ts(),source_ref:'verified pause',summary:'Paused'};
 ok(await call(env,'finish_task',pause));assert.ok(ok(await call(env,'finish_task',pause)).duplicate);assert.equal((await work(env)).projects[0].status,'waiting');assert.equal((await work(env)).projects[0].guide_request.state,'claimed');
 const resumed=task({task_id:'guide:resumed',request_id:guide});ok(await call(env,'start_task',resumed));
 const shelf=(await browser(env,'/api/intent',{project_id:pid,expected_revision:1,kind:'shelve',confirmed:true,idempotency_key:'shelve'})).body.request_id;
 ok(await call(env,'claim_request',{request_id:shelf}));const shelfTask=task({task_id:'shelf:worker',request_id:shelf,summary:'Safely shelving'});ok(await call(env,'start_task',shelfTask));
 const shelfEnd={...shelfTask,state:'completed',proof:'no_active_work',observed_at:ts(),source_ref:'verified shelf',summary:'Shelved safely'};
 bad(await call(env,'finish_task',shelfEnd));let p=(await work(env)).projects[0];assert.equal(p.desired,'available');assert.equal(p.transition.state,'claimed');
 ok(await call(env,'finish_task',{...resumed,state:'failed',observed_at:ts(),source_ref:'verified failed guide',summary:'Guide failed'}));
 ok(await call(env,'finish_task',{...shelfEnd,observed_at:ts()}));p=(await work(env)).projects[0];assert.equal(p.desired,'shelved');assert.equal(p.status,'shelved');assert.equal(p.workflow_status,'waiting');assert.equal(p.guide_url,null);assert.equal(p.transition,undefined);
 bad(await call(env,'start_task',task({task_id:'shelved independent'})));
 const undo=await browser(env,'/api/undo',{request_id:shelf});assert.equal(undo.status,200);ok(await call(env,'claim_request',{request_id:undo.body.request_id}));
 const restart=task({task_id:'resume:worker',request_id:undo.body.request_id,summary:'Resuming'});ok(await call(env,'start_task',restart));
 ok(await call(env,'finish_task',{...restart,state:'completed',proof:'no_active_work',observed_at:ts(),source_ref:'verified resume',summary:'Resumed safely'}));
 p=(await work(env)).projects[0];assert.equal(p.desired,'available');assert.equal(p.status,'waiting');
});

test('expired request attempt fences replacement until explicit verified safe pause, then late A messages cannot affect B',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));await park(env);
 const guide=(await browser(env,'/api/intent',{project_id:pid,expected_revision:1,kind:'guide',idempotency_key:'guide-attempt-fence'})).body.request_id;
 ok(await call(env,'claim_request',{request_id:guide}));
 const a=task({task_id:'attempt-A',worker_ref:'actual-worker-A',request_id:guide});ok(await call(env,'start_task',a));
 // Isolated clock fixture: expiration is not termination or authorization to take over.
 env.DB.db.prepare('UPDATE tasks SET observed_at=? WHERE id=?').run(new Date(Date.now()-660000).toISOString(),a.task_id);
 assert.equal((await work(env)).projects[0].status,'verification_pending');
 const b=task({task_id:'attempt-B',worker_ref:'actual-worker-B',request_id:guide});
 bad(await call(env,'start_task',b));assert.equal((await work(env)).projects[0].guide_request.state,'claimed');
 ok(await call(env,'finish_task',{...a,state:'paused',checkpoint:'verified-safe-A-checkpoint',source_ref:'verified-A-safely-stopped',summary:'Worker A safely paused',observed_at:ts()}));
 const bStart={...b,observed_at:ts()};ok(await call(env,'start_task',bStart));
 bad(await call(env,'update_task',{...a,source_ref:'late-A-heartbeat',summary:'Delayed A',observed_at:ts()}));
 bad(await call(env,'finish_task',{...a,state:'completed',source_ref:'late-A-done',summary:'Delayed A completion',guide_url:'https://old-guide.chatgpt.site',observed_at:ts()}));
 let p=(await work(env)).projects[0];assert.equal(p.status,'working');assert.equal(p.tasks.length,1);assert.equal(p.tasks[0].id,b.task_id);assert.equal(p.guide_request.state,'claimed');assert.equal(p.guide_url,null);assert.equal(p.revision,1);
 const finish={...bStart,state:'completed',source_ref:'verified B guide publication',summary:'Verified final guide',observed_at:ts(),guide_url:'https://final-guide.chatgpt.site'};
 ok(await call(env,'finish_task',finish));assert.ok(ok(await call(env,'finish_task',finish)).duplicate);
 p=(await work(env)).projects[0];assert.equal(p.status,'waiting');assert.equal(p.workflow_status,'waiting');assert.equal(p.observation.summary,'Waiting before ancillary work');assert.equal(p.revision,2);assert.equal(p.guide_url,finish.guide_url);assert.equal(p.guide_request,undefined);assert.equal(p.last_request.state,'acknowledged');
 bad(await call(env,'finish_task',{...a,state:'failed',source_ref:'delayed A failure',summary:'Late failure',observed_at:ts()}));
 assert.equal((await work(env)).projects[0].guide_url,finish.guide_url);
});

test('1.1.0 schema-only migration preserves all v3 durable records, including active tasks and original receipts',async()=>{
 const d=new D1(),db=new DatabaseSync(':memory:');for(const f of ['0000_workbench.sql','0001_verified_guide_and_owner_receipts.sql','0002_verified_tasks.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const stamp=ts(),scope={kind:'pr_showcase',candidate:'actual-head',gate:'PM',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 db.prepare('INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,revision,workflow,observation,evidence,guide_url,guide_source_ref,guide_observed_at,checkpoint) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(pid,'github','123','Fixture',repo.source_url,stamp,stamp,4,'waiting',JSON.stringify({summary:'Original waiting'}),JSON.stringify({issue,pr,checks}),'https://fixture-guide.chatgpt.site','guide-receipt',stamp,'checkpoint-original');
 db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at,state,approval_channel,approval_receipt_ref,approval_observed_at,handled_at,handled_ref) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run('GATE-OLD',pid,'scope-1',JSON.stringify(scope),'Accepted','Original evidence','gate-source',stamp,'accepted','owner_chat','owner-receipt',stamp,stamp,'handled-receipt');
 db.prepare("INSERT INTO requests(id,project_id,kind,state,expected_revision,created_at,claimed_at,idempotency_key) VALUES(?,?,?,?,?,?,?,?)").run('REQ-CLAIMED',pid,'guide','claimed',4,stamp,stamp,'request-key');
 db.prepare("INSERT INTO tasks(id,project_id,request_id,worker_ref,start_source_ref,start_summary,started_at,start_observed_at,source_ref,summary,observed_at,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run('TASK-REAL',pid,'REQ-CLAIMED','actual worker','source','Start',stamp,stamp,'source','Actual active work',stamp,'running');
 const snapshot=()=>['projects','gates','requests','guide_observations','tasks'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY id').all());const before=snapshot();
 db.exec(readFileSync(new URL('../drizzle/0003_command_workspace.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0004_visual_attention.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0005_pipeline_showcase.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));assert.deepEqual(snapshot(),before);db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));d.db=db;const env={DB:d};let w=await work(env);assert.equal(w.release,'1.7.0');assert.equal(w.projects[0].status,'working');assert.equal(w.projects[0].latest_gate.handled_ref,'handled-receipt');assert.equal(w.projects[0].guide_url,'https://fixture-guide.chatgpt.site');assert.equal(w.projects[0].pipeline,null);assert.equal(w.sync_health,null);assert.equal(w.registration.length,0);assert.deepEqual(w.projects[0].evidence,{issue,pr,checks});
});
test('nonapproval attention dominates working, exact response is durable and never an approval; safely resolves to prior lane',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));await park(env);
 const a={project_id:pid,scope_key:'actual-design-choice-v1',kind:'feedback',title:'Choose design',detail:'Choose one of the actual preview options.',source_ref:'verified owner-visible message',source_url:'https://fixture-guide.chatgpt.site',observed_at:ts()};
 const published=ok(await call(env,'publish_attention',a));assert.equal(published.state,'pending');assert.ok(ok(await call(env,'publish_attention',a)).duplicate);
 bad(await call(env,'publish_attention',{...a,detail:'Unrelated scope'}));bad(await call(env,'publish_attention',{...a,scope_key:'evil',source_url:'javascript:alert(1)'}));
 const start=task();ok(await call(env,'start_task',start));let p=(await work(env)).projects[0];assert.equal(p.status,'needs_me');assert.equal(p.attention.length,1);assert.equal(p.tasks.length,1);assert.equal(p.gate,null);
 const response={project_id:pid,attention_id:published.attention_id,response:'Option B'};
 assert.equal((await request(env,'/api/attention-response',response,{Origin:'https://evil.example'})).status,403);assert.equal((await request(env,'/api/attention-response',response,{Origin:ORIGIN,'oai-authenticated-user-id':''})).status,401);
 const result=await browser(env,'/api/attention-response',response);assert.equal(result.status,200);assert.equal(result.body.state,'responded');assert.ok((await browser(env,'/api/attention-response',response)).body.duplicate);assert.equal((await browser(env,'/api/attention-response',{...response,response:'Different'})).status,409);
 let q=ok(await call(env,'list_requests'));assert.equal(q.attention_responses.length,1);assert.equal(q.attention_responses[0].response,'Option B');assert.equal(q.accepted_decisions.length,0);
 assert.equal((await work(env)).projects[0].status,'working');
 const resolution={project_id:pid,attention_id:published.attention_id,state:'resolved',source_ref:'actual recorded owner response',detail:'Owner selected B',observed_at:ts()};
 ok(await call(env,'resolve_attention',resolution));assert.ok(ok(await call(env,'resolve_attention',resolution)).duplicate);assert.equal(ok(await call(env,'list_requests')).attention_responses.length,0);
 ok(await call(env,'finish_task',{...start,state:'completed',source_ref:'actual done',summary:'Finished independent task',observed_at:ts()}));
 p=(await work(env)).projects[0];assert.equal(p.status,'waiting');assert.equal(p.revision,1);assert.equal(p.attention[0].state,'resolved');assert.equal(p.last_task.state,'completed');assert.equal(p.latest_gate,null);
});
test('registration requires owner same-origin intent, no remote fetch, claim and exact native verified registration, duplicates and cancellation',async()=>{
 const env={DB:new D1()};const url='https://github.com/Owner/Fixture';
 let a={source_url:url,idempotency_key:'reg-1'};assert.equal((await request(env,'/api/registration',a,{Origin:'https://else.test'})).status,403);
 for(const source_url of ['http://github.com/owner/fixture','https://github.com/owner/fixture/issues','https://github.com/owner/fixture?x=1','https://username:secret@github.com/owner/fixture','https://localhost/','https://fixture.chatgpt.site/path','https://fixture.chatgpt.site:123/'])assert.equal((await browser(env,'/api/registration',{...a,source_url})).status,400);
 const r=await browser(env,'/api/registration',a);assert.equal(r.status,200);assert.equal(r.body.state,'pending');const id=r.body.request_id;
 assert.equal((await browser(env,'/api/registration',{source_url:'https://github.com/owner/fixture/',idempotency_key:'reg-2'})).body.request_id,id);assert.equal((await work(env)).projects.length,0);
 assert.equal((await browser(env,'/api/registration-cancel',{request_id:id})).body.state,'cancelled');
 const second=(await browser(env,'/api/registration',{...a,idempotency_key:'reg-3'})).body.request_id;ok(await call(env,'claim_registration',{request_id:second}));assert.equal((await browser(env,'/api/registration-cancel',{request_id:second})).status,409);
 let finish={request_id:second,state:'verified',project_id:pid,source_ref:'verified native repository',detail:'Exact source registered',observed_at:ts()};
 bad(await call(env,'finish_registration',finish));ok(await call(env,'register_project',repo));ok(await call(env,'finish_registration',{...finish,observed_at:ts()}));assert.equal((await work(env)).projects.length,1);assert.equal((await work(env)).registration.find(r=>r.id===second).state,'verified');assert.equal((await browser(env,'/api/registration',{...a,idempotency_key:'reg-4'})).body.project_id,pid);
 const siteReq=(await browser(env,'/api/registration',{source_url:'https://missing.chatgpt.site',idempotency_key:'reg-5'})).body.request_id;ok(await call(env,'claim_registration',{request_id:siteReq}));bad(await call(env,'finish_registration',{...finish,request_id:siteReq,observed_at:ts()}));ok(await call(env,'finish_registration',{...finish,request_id:siteReq,state:'failed',source_ref:'verified ownership unavailable',detail:'Could not confirm ownership',observed_at:ts()}));assert.equal((await work(env)).registration.find(r=>r.id===siteReq).state,'failed');assert.equal(ok(await call(env,'list_requests')).registration_requests.length,0);
});
test('actual sync receipts are independent of worker/evidence age; stale or failed receipt does not imply fresh activity',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));await park(env);
 const a={status:'ok',source_ref:'actual completed reconciliation',summary:'Verified sources and queue',observed_at:new Date(Date.now()-500).toISOString()};
 let sync=ok(await call(env,'record_sync_health',a));assert.equal(sync.last_success_at,a.observed_at);assert.ok(ok(await call(env,'record_sync_health',a)).duplicate);
 const failure={status:'failed',source_ref:'actual source error',summary:'Could not verify connector',observed_at:ts()};ok(await call(env,'record_sync_health',failure));bad(await call(env,'record_sync_health',a));
 let w=await work(env);assert.equal(w.sync_health.status,'failed');assert.equal(w.sync_health.last_success_at,a.observed_at);assert.equal(w.projects[0].status,'waiting');assert.equal(w.projects[0].revision,1);assert.equal(w.projects[0].observation.summary,'Waiting before ancillary work');
});
test('pipeline classification must match exact observed root issue; bounded backlog cannot include selected issue; newer evidence hides stale classification',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'actual verified issue',summary:'Waiting for review',observed_at:ts(),evidence:{issue,pr,checks}}));
 const a={project_id:pid,issue_role:'selected',recorded_issue_number:7,backlog:[{number:9,title:'Verified backlog',url:repo.source_url+'/issues/9'}],source_ref:'verified pipeline',observed_at:ts()};
 bad(await call(env,'observe_pipeline',{...a,recorded_issue_number:99}));bad(await call(env,'observe_pipeline',{...a,backlog:[{number:7,title:'Selected issue',url:issue.url}]}));bad(await call(env,'observe_pipeline',{...a,backlog:[{...a.backlog[0],url:'https://github.com/other/repo/issues/9'}]}));
 ok(await call(env,'observe_pipeline',a));assert.ok(ok(await call(env,'observe_pipeline',a)).duplicate);
 let p=(await work(env)).projects[0];assert.equal(p.pipeline.issue_role,'selected');assert.equal(p.pipeline.backlog[0].number,9);assert.deepEqual(p.evidence,{issue,pr:{...pr,comments:[]},checks});assert.equal(p.revision,1);
 const changed={...issue,number:10,url:repo.source_url+'/issues/10'};ok(await call(env,'observe_project',{project_id:pid,expected_revision:1,workflow:'waiting',source_kind:'github',source_ref:'new exact issue',summary:'New observed issue',observed_at:ts(),evidence:{issue:changed}}));
 p=(await work(env)).projects[0];assert.equal(p.pipeline,null);assert.equal(p.evidence.issue.number,10);
});

const visualBase=(project_id,groups,scope_key='visual-scope')=>({project_id,scope_key,kind:'decision',title:'Choose Visual Options',detail:'One exact choice per group; no approval.',source_ref:'isolated verified design workshop',observed_at:ts(),groups});
function smallBoard(group_key='board-one'){
 const bytes=readFileSync(new URL('../web/approval-check.png',import.meta.url)),width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 return {bytes,group:{group_key,title:'Board '+group_key,source_ref:'local raster fixture',image:{sha256:SHA(bytes),bytes:bytes.length,mime:'image/png',width,height},options:[{label:'First',crop:[0,0,Math.floor(width/2),height]},{label:'Second',crop:[Math.floor(width/2),0,width-Math.floor(width/2),height]}]}}
}
async function uploadChunks(env,set_id,board,ownerHeaders={}){
 for(let i=0,j=0;i<board.bytes.length;i+=49152,j++)ok(await call(env,'upload_visual_asset_chunk',{set_id,group_key:board.group.group_key,index:j,base64:board.bytes.subarray(i,i+49152).toString('base64')},ownerHeaders));
 return ok(await call(env,'finish_visual_asset',{set_id,group_key:board.group.group_key},ownerHeaders))
}
async function privateUpload(env,set_id,board,headers={}){
 return worker.fetch(new Request(ORIGIN+'/api/visual-upload',{method:'POST',headers:{'oai-authenticated-user-id':identity,Origin:ORIGIN,'Content-Type':'application/octet-stream','X-Visual-Set':set_id,'X-Visual-Group':board.group.group_key,...headers},body:board.bytes}),env)
}
test('visual 1.2.0 schema-only migration retains all 1.1.0 records including actual attention/response, task, approval, guide and pipeline evidence',async()=>{
 const d=new D1(),db=new DatabaseSync(':memory:');for(const f of ['0000_workbench.sql','0001_verified_guide_and_owner_receipts.sql','0002_verified_tasks.sql','0003_command_workspace.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const stamp=ts();db.prepare('INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,revision,workflow,evidence,guide_url) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(pid,'github','123','Fixture',repo.source_url,stamp,stamp,4,'waiting',JSON.stringify({issue,pr,checks}),'https://guide.chatgpt.site');
 db.prepare("INSERT INTO owner_attention(id,project_id,scope_key,kind,title,detail,source_ref,observed_at,state,response,responded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run('ATT-OLD',pid,'existing','feedback','Old feedback','Original','receipt',stamp,'responded','Owner exact response',stamp);
 db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at,state,approval_channel,approval_receipt_ref,approval_observed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run('GATE-OLD',pid,'gate',JSON.stringify({kind:'issue_draft',candidate:'verified',gate:'PM',title:'Original'}),'Original','Original','receipt',stamp,'accepted','owner_chat','owner-message-old',stamp);
 db.prepare("INSERT INTO tasks(id,project_id,worker_ref,start_source_ref,start_summary,started_at,start_observed_at,source_ref,summary,observed_at,state) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run('TASK-OLD',pid,'actual-worker','receipt','Started',stamp,stamp,'receipt','Active',stamp,'running');
 db.prepare("INSERT INTO pipeline_observations(project_id,issue_role,recorded_issue_number,backlog,source_ref,observed_at) VALUES(?,?,?,?,?,?)").run(pid,'selected',7,'[]','actual pipeline',stamp);
 db.prepare("INSERT INTO sync_health(id,status,source_ref,summary,observed_at,last_success_at) VALUES(1,?,?,?,?,?)").run('ok','actual sync','Verified',stamp,stamp);
 const tabs=['projects','gates','requests','guide_observations','tasks','owner_attention','registration_requests','sync_health','pipeline_observations'];const snap=()=>tabs.map(t=>db.prepare('SELECT * FROM '+t).all());const before=snap();
 db.exec(readFileSync(new URL('../drizzle/0004_visual_attention.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0005_pipeline_showcase.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));assert.deepEqual(snap(),before);db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));d.db=db;const w=await work({DB:d,BOARDS:new FixtureR2()});assert.equal(w.release,'1.7.0');assert.equal(w.projects[0].attention[0].response,'Owner exact response');assert.equal(w.projects[0].status,'working');assert.equal(w.projects[0].guide_url,'https://guide.chatgpt.site');assert.equal(w.projects[0].latest_gate.id,'GATE-OLD');
});
test('visual staging, global monotonic IDs across projects and groups, exact private owner and one-per-group response',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));ok(await call(env,'register_project',site));await park(env);
 const one=smallBoard('one'),two=smallBoard('two'),a=visualBase(pid,[one.group,two.group]);
 const set=ok(await call(env,'prepare_visual_attention',a));assert.equal(set.state,'staged');assert.deepEqual(set.groups.flatMap(g=>g.options.map(o=>o.id)),['V-0001','V-0002','V-0003','V-0004']);assert.ok(ok(await call(env,'prepare_visual_attention',a)).duplicate);
 bad(await call(env,'prepare_visual_attention',{...a,detail:'Changed'}));bad(await call(env,'prepare_visual_attention',a,{'oai-authenticated-user-id':'other-owner'}));bad(await call(env,'publish_visual_attention',{set_id:set.set_id}));assert.equal((await work(env)).projects[0].status,'waiting');
 const other=ok(await call(env,'prepare_visual_attention',visualBase('sites:'+site.source_id,[one.group],'other-project')));assert.deepEqual(other.groups[0].options.map(o=>o.id),['V-0005','V-0006']);
 bad(await call(env,'prepare_visual_attention',{...a,scope_key:'duplicate-crop',groups:[{...one.group,options:[one.group.options[0],{label:'Other',crop:one.group.options[0].crop}]}]}));
 bad(await call(env,'finish_visual_asset',{set_id:set.set_id,group_key:'one'}));bad(await call(env,'upload_visual_asset_chunk',{set_id:set.set_id,group_key:'one',index:0,base64:one.bytes.toString('base64')},{'oai-authenticated-user-id':'other-owner'}));
 assert.equal((await privateUpload(env,set.set_id,one,{'oai-authenticated-user-id':'other-owner'})).status,404);assert.equal((await privateUpload(env,set.set_id,one,{Origin:'https://evil.example'})).status,403);
 const corrupt=Buffer.from(one.bytes);corrupt[33]^=1;assert.equal((await privateUpload(env,set.set_id,{...one,bytes:corrupt})).status,400);
 ok(await call(env,'upload_visual_asset_chunk',{set_id:set.set_id,group_key:'one',index:0,base64:one.bytes.toString('base64')}));
 bad(await call(env,'upload_visual_asset_chunk',{set_id:set.set_id,group_key:'one',index:0,base64:corrupt.toString('base64')}));
 ok(await call(env,'finish_visual_asset',{set_id:set.set_id,group_key:'one'}));assert.ok(ok(await call(env,'finish_visual_asset',{set_id:set.set_id,group_key:'one'})).duplicate);
 assert.equal((await privateUpload(env,set.set_id,two)).status,200);const ready=ok(await call(env,'publish_visual_attention',{set_id:set.set_id}));assert.equal(ready.state,'published');assert.ok(ok(await call(env,'publish_visual_attention',{set_id:set.set_id})).duplicate);
 const uri=ready.groups[0].image_url;const readRaster=async who=>worker.fetch(new Request(ORIGIN+uri,{headers:{'oai-authenticated-user-id':who}}),env);
 assert.equal((await readRaster('')).status,401);assert.equal((await readRaster('other-owner')).status,404);const img=await readRaster(identity);assert.equal(img.status,200);assert.equal(img.headers.get('Cache-Control'),'private, no-store');assert.equal(img.headers.get('Content-Type'),'image/png');assert.equal(SHA(new Uint8Array(await img.arrayBuffer())),one.group.image.sha256);
 const wrong=(await request(env,'/api/projects',undefined,{'oai-authenticated-user-id':'other-owner'})).body;assert.equal(wrong.visual_drafts.length,0);assert.ok(!wrong.projects.find(p=>p.id===pid).attention.length);
 let p=(await work(env)).projects.find(p=>p.id===pid);assert.equal(p.status,'needs_me');assert.equal(p.gate,null);assert.equal(p.attention[0].visual.groups.length,2);
 const response={project_id:pid,attention_id:ready.attention_id,option_ids:['V-0004','V-0002'],notes:'Fixture selection'};
 for(const option_ids of [['V-0002'],['V-0002','V-0002'],['V-0001','V-0002'],['V-0002','V-0005']])assert.equal((await browser(env,'/api/visual-response',{...response,option_ids})).status,400);
 assert.equal((await request(env,'/api/visual-response',response,{Origin:ORIGIN,'oai-authenticated-user-id':'other-owner'})).status,404);assert.equal((await request(env,'/api/visual-response',response,{Origin:'https://else.test'})).status,403);
 assert.equal((await browser(env,'/api/attention-response',{project_id:pid,attention_id:ready.attention_id,response:'V-0002'})).status,409);
 const sent=await browser(env,'/api/visual-response',response);assert.equal(sent.status,200);assert.deepEqual(sent.body.option_ids,['V-0002','V-0004']);assert.ok((await browser(env,'/api/visual-response',{...response,option_ids:['V-0002','V-0004']})).body.duplicate);assert.equal((await browser(env,'/api/visual-response',{...response,option_ids:['V-0001','V-0004']})).status,409);
 const queue=ok(await call(env,'list_requests'));assert.deepEqual(queue.attention_responses[0].visual_response.option_ids,['V-0002','V-0004']);assert.equal(queue.accepted_decisions.length,0);p=(await work(env)).projects.find(p=>p.id===pid);assert.equal(p.status,'waiting');assert.equal(p.revision,1);
 const resolution={project_id:pid,attention_id:ready.attention_id,state:'resolved',source_ref:'actual fixture response',detail:'Recorded exact choices',observed_at:ts()};bad(await call(env,'resolve_attention',resolution,{'oai-authenticated-user-id':'other-owner'}));ok(await call(env,'resolve_attention',resolution));assert.equal((await work(env)).projects.find(p=>p.id===pid).attention[0].visual_response.option_ids[0],'V-0002');
 const next=ok(await call(env,'prepare_visual_attention',visualBase(pid,[two.group],'new-scope')));assert.deepEqual(next.groups[0].options.map(o=>o.id),['V-0007','V-0008']);
});
test('exact chat-cited visual IDs from verified owner are immutable and do not create approval',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));const b=smallBoard(),set=ok(await call(env,'prepare_visual_attention',visualBase(pid,[b.group])));await uploadChunks(env,set.set_id,b);const v=ok(await call(env,'publish_visual_attention',{set_id:set.set_id}));
 const a={project_id:pid,attention_id:v.attention_id,option_ids:['V-0002'],owner_authored:true,source_ref:'actual owner message fixture',observed_at:ts()};
 bad(await call(env,'record_visual_chat_response',{...a,owner_authored:false}));bad(await call(env,'record_visual_chat_response',{...a,option_ids:['2']}));ok(await call(env,'record_visual_chat_response',a));assert.ok(ok(await call(env,'record_visual_chat_response',a)).duplicate);const q=ok(await call(env,'list_requests'));assert.equal(q.attention_responses[0].visual_response.channel,'owner_chat');assert.equal(q.attention_responses[0].visual_response.source_ref,a.source_ref);assert.equal(q.accepted_decisions.length,0);
});
test('four generated synthetic raster boards: byte exact ingress, 20 global IDs, unordered exact chosen IDs', async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));await park(env);
 const boards=syntheticBoards(),set=ok(await call(env,'prepare_visual_attention',visualBase(pid,boards.map(b=>b.group),'actual-board-fixture')));
 assert.equal(set.groups.length,4);assert.equal(new Set(set.groups.flatMap(g=>g.options.map(o=>o.id))).size,20);
 for(const [i,b] of boards.entries()){if(i%2===0)await uploadChunks(env,set.set_id,b);else assert.equal((await privateUpload(env,set.set_id,b)).status,200)}
 const published=ok(await call(env,'publish_visual_attention',{set_id:set.set_id}));
 for(const [i,g] of published.groups.entries()){const r=await worker.fetch(new Request(ORIGIN+g.image_url,{headers:{'oai-authenticated-user-id':identity}}),env);assert.equal(SHA(new Uint8Array(await r.arrayBuffer())),boards[i].group.image.sha256)}
 const sent=await browser(env,'/api/visual-response',{project_id:pid,attention_id:published.attention_id,option_ids:['V-0017','V-0010','V-0002','V-0015'],notes:'Isolated fixture only'});
 assert.equal(sent.status,200);assert.deepEqual(sent.body.option_ids,['V-0002','V-0010','V-0015','V-0017']);assert.equal((await work(env)).projects[0].status,'waiting');
});

test('unpublished visual draft discard is owner-only, idempotent and immutable; cannot publish/read/upload discarded assets or reuse allocated IDs',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));const b=smallBoard(),a=visualBase(pid,[b.group],'discard-scope'),stage=ok(await call(env,'prepare_visual_attention',a));await uploadChunks(env,stage.set_id,b);
 const image=(await work(env)).visual_drafts[0].groups[0].image_url;
 bad(await call(env,'discard_visual_draft',{set_id:stage.set_id,source_ref:'verified discard'},{'oai-authenticated-user-id':'other-owner'}));
 assert.equal((await browser(env,'/api/visual-discard',{set_id:stage.set_id,confirmed:false})).status,409);
 const receipt={set_id:stage.set_id,source_ref:'actual isolated discard'};assert.equal(ok(await call(env,'discard_visual_draft',receipt)).state,'discarded');assert.ok(ok(await call(env,'discard_visual_draft',receipt)).duplicate);
 assert.equal((await work(env)).visual_drafts.length,0);assert.equal((await work(env)).projects[0].attention.length,0);
 assert.equal((await worker.fetch(new Request(ORIGIN+image,{headers:{'oai-authenticated-user-id':identity}}),env)).status,404);
 bad(await call(env,'finish_visual_asset',{set_id:stage.set_id,group_key:b.group.group_key}));bad(await call(env,'publish_visual_attention',{set_id:stage.set_id}));
 const old=ok(await call(env,'prepare_visual_attention',a));assert.equal(old.state,'discarded');assert.deepEqual(old.groups[0].options.map(o=>o.id),['V-0001','V-0002']);
 const newSet=ok(await call(env,'prepare_visual_attention',{...a,scope_key:'new-scope'}));assert.deepEqual(newSet.groups[0].options.map(o=>o.id),['V-0003','V-0004']);await uploadChunks(env,newSet.set_id,b);ok(await call(env,'publish_visual_attention',{set_id:newSet.set_id}));
 bad(await call(env,'discard_visual_draft',{set_id:newSet.set_id,source_ref:'must not discard published'}));
 assert.equal((await work(env)).projects[0].attention.length,1);assert.equal(env.DB.db.prepare('SELECT count(*) AS n FROM visual_options').get().n,4);
});
test('concurrent publish versus discard cannot create an orphan pending attention',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));const b=smallBoard(),stage=ok(await call(env,'prepare_visual_attention',visualBase(pid,[b.group],'racing-draft')));await uploadChunks(env,stage.set_id,b);
 const results=await Promise.all([call(env,'publish_visual_attention',{set_id:stage.set_id}),call(env,'discard_visual_draft',{set_id:stage.set_id,source_ref:'verified fixture discard'})]);assert.equal(results.filter(r=>!r.isError).length,1);
 const final=env.DB.db.prepare('SELECT state,attention_id FROM visual_sets WHERE id=?').get(stage.set_id),p=(await work(env)).projects[0];
 if(final.state==='published'){assert.equal(p.attention.length,1);assert.equal(p.attention[0].id,final.attention_id)}else{assert.equal(final.state,'discarded');assert.equal(final.attention_id,null);assert.equal(p.attention.length,0)}
});

test('PM Showcase requires actual verified payload, scope and links; refuses stale/changed and pre-Showcase approval',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Fixture actual source',summary:'Ready for QA',observed_at:ts(),evidence:{issue,pr,checks}}));
 const scope={kind:'pr_showcase',merge_after_pm:false,candidate:'exact-build-1',gate:'PM Testing',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 const g={project_id:pid,expected_revision:1,scope,title:'Review',detail:'Detailed fixture',source_ref:'Fixture evidence',observed_at:ts()};
 bad(await call(env,'publish_review_gate',g));assert.equal((await work(env)).projects[0].gate,null);
 const original=showcase();for(const v of [{...original,candidate:'wrong'},{...original,what_to_test:[]},{...original,checks:[]},{...original,links:[{...original.links[0],url:'javascript:alert(1)'}]},{...original,links:[{...original.links[0],url:'https://10.0.0.1/'}]},{...original,links:[{...original.links[0],url:'https://app.real.example.com/?token=secret'}]},{...original,links:[{kind:'guide',label:'Wrong',url:'https://wrong.chatgpt.site',source_ref:'fixture'}]},{...original,links:[{kind:'pr',label:'PR',url:pr.url,source_ref:'fixture'}]}])bad(await call(env,'publish_review_gate',{...g,showcase:v}));
 const receipt=ok(await call(env,'publish_review_gate',{...g,showcase:original})),gate=(await work(env)).projects[0].gate;
 assert.equal(gate.showcase.digest,receipt.showcase_digest);assert.equal(gate.showcase.links[0].url,pr.url);assert.deepEqual(gate.showcase.what_to_test,original.what_to_test);
 const approval={project_id:pid,decision_id:gate.id,scope,confirmed:true};
 assert.equal((await browser(env,'/api/approval',approval)).status,409);
 assert.equal((await browser(env,'/api/approval',{...approval,showcase_digest:'wrong'})).status,409);
 bad(await call(env,'publish_review_gate',{...g,showcase:{...original,what_to_test:['Different instructions']}}));
 const exact={...approval,showcase_digest:receipt.showcase_digest};assert.equal((await request(env,'/api/approval',exact,{Origin:'https://bad.invalid'})).status,403);
 assert.equal((await request(env,'/api/approval',exact,{'oai-authenticated-user-id':'',Origin:ORIGIN})).status,401);
 assert.equal((await request(env,'/api/projects',undefined,{'oai-authenticated-user-id':'other-fixture-owner'})).body.projects[0].gate.showcase,null);
 assert.equal((await request(env,'/api/approval',exact,{Origin:ORIGIN,'oai-authenticated-user-id':'other-fixture-owner'})).status,403);
 assert.equal((await browser(env,'/api/approval',exact)).status,200);
 assert.equal(ok(await call(env,'list_requests')).accepted_decisions[0].showcase.digest,receipt.showcase_digest);
});

test('additive 1.3.0 migration retains historical gates; legacy incomplete PM gate blocked then exactly attached once',async()=>{
 const d=new D1();const db=d.db,stamp=ts();const env={DB:d};ok(await call(env,'register_project',repo));
 ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Fixture source',summary:'Current evidence',observed_at:ts(),evidence:{issue,pr,checks}}));
 const scope={kind:'pr_showcase',candidate:'exact-build-1',gate:'PM Testing',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
 const key=SHA(Buffer.from(canonical(scope)));
 db.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at) VALUES(?,?,?,?,?,?,?,?)").run('OLD-PM',pid,key,JSON.stringify(scope),'Original gate','Original detail','Old receipt',stamp);
 const original=db.prepare('SELECT * FROM gates WHERE id=?').get('OLD-PM');
 assert.equal((await work(env)).projects[0].gate.showcase,null);
 const approval={project_id:pid,decision_id:'OLD-PM',scope,confirmed:true};
 assert.equal((await browser(env,'/api/approval',approval)).status,409);
 let a=ok(await call(env,'publish_review_gate',{project_id:pid,expected_revision:1,scope,title:'Ignored replacement',detail:'Ignored replacement',source_ref:'Verified attached Showcase',observed_at:ts(),showcase:showcase()}));
 assert.equal(a.decision_id,'OLD-PM');assert.equal(a.attached,true);assert.deepEqual(db.prepare('SELECT * FROM gates WHERE id=?').get('OLD-PM'),original);
 assert.equal((await browser(env,'/api/approval',{...approval,showcase_digest:a.showcase_digest})).status,200);
});

test('pipeline stages exact root and head, Gate1, PM feedback loop same PR, separate merge/release, delivered receipt',async()=>{
 const env={DB:new D1()};ok(await call(env,'register_project',repo));let draft={project_id:pid,expected_revision:0,scope:{kind:'issue_draft',candidate:'draft-1',gate:'Gate 1',title:'Issue draft'},title:'Gate 1',detail:'Owner scope',source_ref:'Verified draft',observed_at:ts()};
 const initial=ok(await call(env,'publish_review_gate',draft));const step=(stage,extra={})=>({project_id:pid,stage,next_action:'Verified next action for '+stage,source_ref:'Fixture actual receipt '+stage,observed_at:ts(),...extra});
 ok(await call(env,'record_pipeline_stage',step('issue_draft',{decision_id:initial.decision_id})));
 let a={project_id:pid,decision_id:initial.decision_id,scope:draft.scope,confirmed:true};assert.equal((await browser(env,'/api/approval',a)).status,200);
 ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Fixture root evidence',summary:'Ready',observed_at:ts(),evidence:{issue,pr,checks}}));
 ok(await call(env,'observe_pipeline',{project_id:pid,issue_role:'selected',recorded_issue_number:7,backlog:[],source_ref:'Verified pipeline selected',observed_at:ts()}));
 const root={issue_number:7},head={...root,pr_number:8,pr_head:pr.head};
 bad(await call(env,'record_pipeline_stage',step('implementation',root)));ok(await call(env,'record_pipeline_stage',step('selected',root)));
 ok(await call(env,'record_pipeline_stage',step('planning',root)));ok(await call(env,'record_pipeline_stage',step('implementation',head)));
 ok(await call(env,'record_pipeline_stage',step('qa',head)));ok(await call(env,'record_pipeline_stage',step('showcase',head)));
 const scope={kind:'pr_showcase',merge_after_pm:false,candidate:'exact-build-1',gate:'PM Testing',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 const g={project_id:pid,expected_revision:1,scope,title:'Review',detail:'Candidate evidence',source_ref:'Verified fixture showcase',observed_at:ts(),showcase:showcase()};
 const review=ok(await call(env,'publish_review_gate',g));
 ok(await call(env,'record_pipeline_stage',step('pm_testing',{...head,decision_id:review.decision_id})));
 bad(await call(env,'record_pipeline_stage',step('planning',head)));
 const feedback={project_id:pid,decision_id:review.decision_id,scope,showcase_digest:review.showcase_digest,feedback:'Please refine the needles.'};
 assert.equal((await browser(env,'/api/pm-feedback',{...feedback,showcase_digest:'wrong'})).status,409);
 const f=await browser(env,'/api/pm-feedback',feedback);assert.equal(f.status,200);
 let p=(await work(env)).projects[0];assert.equal(p.pipeline_stage.stage,'planning');assert.equal(p.pipeline_stage.issue_number,7);assert.equal(p.pipeline_stage.pr_number,8);assert.equal(p.gate,null);assert.equal(p.pm_feedback[0].feedback,feedback.feedback);
 assert.equal(ok(await call(env,'list_requests')).pm_feedback.length,1);
 assert.equal((await browser(env,'/api/approval',{...feedback,confirmed:true})).status,409);
 ok(await call(env,'mark_pm_feedback_handled',{project_id:pid,feedback_id:f.body.feedback_id,source_ref:'Fixture handled feedback',observed_at:ts()}));
 assert.equal(ok(await call(env,'list_requests')).pm_feedback.length,0);
 ok(await call(env,'record_pipeline_stage',step('implementation',head)));ok(await call(env,'record_pipeline_stage',step('qa',head)));ok(await call(env,'record_pipeline_stage',step('showcase',head)));
 const scope2={...scope,candidate:'exact-build-2'},review2=ok(await call(env,'publish_review_gate',{...g,scope:scope2,showcase:showcase('exact-build-2')}));
 ok(await call(env,'record_pipeline_stage',step('pm_testing',{...head,decision_id:review2.decision_id})));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:review2.decision_id,scope:scope2,showcase_digest:review2.showcase_digest,confirmed:true})).status,200);
 ok(await call(env,'record_pipeline_stage',step('independent_review',{...head,decision_id:review2.decision_id})));
 bad(await call(env,'record_pipeline_stage',step('merge_ready',{...head,decision_id:review2.decision_id})));
 const mergeScope={...scope2,kind:'merge',merge_after_pm:undefined,gate:'Merge',candidate:'merge-exact'},merge=ok(await call(env,'publish_review_gate',{...g,scope:mergeScope,showcase:undefined}));
 ok(await call(env,'record_pipeline_stage',step('merge_ready',{...head,decision_id:merge.decision_id})));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:merge.decision_id,scope:mergeScope,confirmed:true})).status,200);
 ok(await call(env,'record_pipeline_stage',step('merged',{...head,decision_id:merge.decision_id,delivery_url:pr.url})));
 const releaseScope={...scope2,kind:'release',merge_after_pm:undefined,gate:'Release',candidate:'release-exact'},release=ok(await call(env,'publish_review_gate',{...g,scope:releaseScope,showcase:undefined}));
 ok(await call(env,'record_pipeline_stage',step('release_ready',{...head,decision_id:release.decision_id})));
 bad(await call(env,'record_pipeline_stage',step('deployed',{...head,decision_id:release.decision_id,delivery_url:'https://release.example.org'})));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:release.decision_id,scope:releaseScope,confirmed:true})).status,200);
 ok(await call(env,'record_pipeline_stage',step('deployed',{...head,decision_id:release.decision_id,delivery_url:'https://release.example.org'})));
 bad(await call(env,'record_pipeline_stage',step('completed',head)));
 ok(await call(env,'record_pipeline_stage',step('completed',{...head,delivery_url:'https://release.example.org'})));
 assert.equal((await work(env)).projects[0].pipeline_stage.stage,'completed');
});

test('local documentation Showcase uses exact root and SHA with verified artifact without invented PR; feedback returns same issue',async()=>{
 const env={DB:new D1()},sha='d'.repeat(40);ok(await call(env,'register_project',repo));
 ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Actual isolated docs source',summary:'Local candidate before publication',observed_at:ts(),evidence:{issue}}));
 ok(await call(env,'observe_pipeline',{project_id:pid,issue_role:'selected',recorded_issue_number:7,backlog:[],source_ref:'Exact root',observed_at:ts()}));
 const scope={kind:'local_showcase',candidate:sha,gate:'PM Testing',title:'Docs only',issue_number:7,issue_url:issue.url};
 const sc={candidate:sha,delivery_version:'Docs revision SHA '+sha.slice(0,8),changes:['Revised migration instructions.'],what_to_test:['Review exact isolated diff against authorized scope.'],checks:['Whitespace and docs validation passed.'],exclusions:['No publication, PR, deployment or deletion.'],approval_scope:'PM review of local documentation before publication only.',boundaries:'GitOps publication does not execute from this dashboard.',links:[{kind:'artifact',label:'Private diff fixture',url:'https://chatgpt.com/dots?id=11111111-1111-1111-1111-111111111111~11111111111111111111111111111111&message_id=Sentinel_11111111111111111111111111111111',source_ref:'Verified private native chat attachment fixture'}],text_artifacts:[{name:'fixture.diff',text:'--- old\n+++ new\n+<script>alert(1)</script>\n',sha256:SHA(Buffer.from('--- old\n+++ new\n+<script>alert(1)</script>\n')),source_ref:'Exact fixture artifact receipt'}]};
 const draft={project_id:pid,expected_revision:1,scope,title:'Review local documentation',detail:'Local only before publication',source_ref:'Verified fixture source',observed_at:ts(),showcase:sc};
 bad(await call(env,'publish_review_gate',{...draft,showcase:{...sc,text_artifacts:[{...sc.text_artifacts[0],sha256:'0'.repeat(64)}]}}));bad(await call(env,'publish_review_gate',{...draft,scope:{...scope,candidate:'not-a-sha'}}));bad(await call(env,'publish_review_gate',{...draft,scope:{...scope,kind:'pr_showcase'}}));bad(await call(env,'publish_review_gate',{...draft,scope:{...scope,pr_number:8}}));bad(await call(env,'publish_review_gate',{...draft,scope:{...scope,merge_after_pm:true}}));
 const g=ok(await call(env,'publish_review_gate',draft));let p=(await work(env)).projects[0];assert.equal(p.gate.scope.pr_number,undefined);assert.equal(p.gate.showcase.links.length,2);assert.deepEqual(p.gate.showcase.text_artifacts,sc.text_artifacts);
 ok(await call(env,'record_pipeline_stage',{project_id:pid,stage:'pm_testing',issue_number:7,decision_id:g.decision_id,next_action:'Review exact private diff',source_ref:'Fixture review',observed_at:ts()}));
 const f=await browser(env,'/api/pm-feedback',{project_id:pid,decision_id:g.decision_id,scope,showcase_digest:g.showcase_digest,feedback:'Revise the documentation.'});assert.equal(f.status,200);
 p=(await work(env)).projects[0];assert.equal(p.pipeline_stage.stage,'planning');assert.equal(p.pipeline_stage.issue_number,7);assert.equal(p.pipeline_stage.pr_number,null);
});
test('1.3.0 append-only migration preserves actual 1.2.0 visual allocation, response and prior records byte-for-byte',async()=>{
 const db=new DatabaseSync(':memory:'),d=new D1();for(const name of ['0000_workbench','0001_verified_guide_and_owner_receipts','0002_verified_tasks','0003_command_workspace','0004_visual_attention'])db.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'));d.db=db;
 const env={DB:d,BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));db.prepare("UPDATE projects SET workflow='waiting',revision=1 WHERE id=?").run(pid);
 const board=smallBoard('before');const v=ok(await call(env,'prepare_visual_attention',visualBase(pid,[board.group],'pre-migration')));
 assert.equal((await privateUpload(env,v.set_id,board)).status,200);const ready=ok(await call(env,'publish_visual_attention',{set_id:v.set_id}));
 const sent=await browser(env,'/api/visual-response',{project_id:pid,attention_id:ready.attention_id,option_ids:['V-0002'],notes:'Original owner response'});assert.equal(sent.status,200);
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(x=>x.name),snapshot=()=>tables.map(t=>db.prepare('SELECT * FROM '+t).all()),before=snapshot();
 db.exec(readFileSync(new URL('../drizzle/0005_pipeline_showcase.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));assert.deepEqual(snapshot(),before);db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));
 const p=(await work(env)).projects[0];assert.equal(p.pipeline_stage,null);assert.equal(p.attention[0].visual_response.option_ids[0],'V-0002');
 const next=ok(await call(env,'prepare_visual_attention',visualBase(pid,[board.group],'post-migration')));assert.equal(next.groups[0].options[0].id,'V-0003');
});

async function pmMergeFixture(){
 const env={DB:new D1()};ok(await call(env,'register_project',repo));
 const a={project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Exact fixture source',summary:'PM ready',observed_at:ts(),evidence:{issue,pr,checks}};
 ok(await call(env,'observe_project',a));ok(await call(env,'observe_pipeline',{project_id:pid,issue_role:'selected',recorded_issue_number:7,backlog:[],source_ref:'Exact fixture selected',observed_at:ts()}));
 const scope={kind:'pr_showcase',merge_after_pm:true,candidate:'exact-build-1',gate:'PM Testing',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 const g={project_id:pid,expected_revision:1,scope,title:'Review',detail:'Exact PM approval and verified merge only',source_ref:'Verified fixture showcase',observed_at:ts(),showcase:{...showcase(),approval_scope:'Exact PM approval and normal verified PR merge.',boundaries:'Production release requires separate approval.'}};
 const step=(stage,decision_id,extra={})=>({project_id:pid,stage,issue_number:7,pr_number:8,pr_head:pr.head,decision_id,next_action:'Verified next '+stage,source_ref:'Actual fixture '+stage,observed_at:ts(),...extra});
 return {env,a,scope,g,step};
}

test('PM approval automatically authorizes only exact verified normal merge, no separate merge or production authority',async()=>{
 const {env,scope,g,step}=await pmMergeFixture();
 bad(await call(env,'publish_review_gate',{...g,scope:{...scope,merge_after_pm:undefined}}));
 bad(await call(env,'publish_review_gate',{...g,scope:{...scope,merge_after_pm:'true'}}));
 const r=ok(await call(env,'publish_review_gate',g));ok(await call(env,'record_pipeline_stage',step('pm_testing',r.decision_id)));
 bad(await call(env,'record_pipeline_stage',step('merge_ready',r.decision_id)));
 const approval={project_id:pid,decision_id:r.decision_id,scope,showcase_digest:r.showcase_digest,confirmed:true};
 assert.equal((await browser(env,'/api/approval',{...approval,scope:{...scope,merge_after_pm:false}})).status,409);
 assert.equal((await browser(env,'/api/approval',approval)).status,200);
 let q=ok(await call(env,'list_requests'));assert.equal(q.accepted_decisions[0].automatic_merge_authority,true);
 bad(await call(env,'mark_approval_handled',{decision_id:r.decision_id,source_ref:'Premature acknowledgement'}));
 bad(await call(env,'record_pipeline_stage',step('merge_ready',r.decision_id),{'oai-authenticated-user-id':'other-owner'}));
 ok(await call(env,'record_pipeline_stage',step('independent_review',r.decision_id)));
 ok(await call(env,'record_pipeline_stage',step('merge_ready',r.decision_id)));
 bad(await call(env,'record_pipeline_stage',step('merged',r.decision_id,{delivery_url:'https://github.com/other/project/pull/8'})));
 ok(await call(env,'record_pipeline_stage',step('merged',r.decision_id,{delivery_url:pr.url})));
 ok(await call(env,'mark_approval_handled',{decision_id:r.decision_id,source_ref:'Verified exact merge'}));
 assert.equal(ok(await call(env,'list_requests')).accepted_decisions.length,0);
 bad(await call(env,'record_pipeline_stage',step('release_ready',r.decision_id)));
 bad(await call(env,'record_pipeline_stage',step('deployed',r.decision_id,{delivery_url:'https://release.example.org'})));
 const releaseScope={...scope,kind:'release',merge_after_pm:undefined,gate:'Production',candidate:'production-digest'};
 const release=ok(await call(env,'publish_review_gate',{...g,scope:releaseScope,showcase:undefined,title:'Production promotion'}));
 ok(await call(env,'record_pipeline_stage',step('release_ready',release.decision_id)));
 bad(await call(env,'record_pipeline_stage',step('deployed',release.decision_id,{delivery_url:'https://release.example.org'})));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:release.decision_id,scope:releaseScope,confirmed:true})).status,200);
 ok(await call(env,'record_pipeline_stage',step('deployed',release.decision_id,{delivery_url:'https://release.example.org'})));
});

test('changed head removes automatic authority; stale approval cannot merge or be silently reused; explicit retirement preserves original receipt',async()=>{
 const {env,a,scope,g,step}=await pmMergeFixture(),r=ok(await call(env,'publish_review_gate',g));
 ok(await call(env,'record_pipeline_stage',step('pm_testing',r.decision_id)));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:r.decision_id,scope,showcase_digest:r.showcase_digest,confirmed:true})).status,200);
 bad(await call(env,'mark_approval_handled',{decision_id:r.decision_id,source_ref:'Unchanged candidate',disposition:'candidate_changed'}));
 const before=env.DB.db.prepare('SELECT scope,accepted_at,approval_channel FROM gates WHERE id=?').get(r.decision_id);
 ok(await call(env,'observe_project',{...a,expected_revision:1,observed_at:ts(),evidence:{issue,pr:{...pr,head:'new-exact-head'},checks:{...checks,head:'new-exact-head'}}}));
 const q=ok(await call(env,'list_requests')).accepted_decisions[0];assert.equal(q.automatic_merge_authority,false);assert.equal(q.candidate_changed,true);
 bad(await call(env,'record_pipeline_stage',step('merge_ready',r.decision_id)));
 bad(await call(env,'record_pipeline_stage',step('merge_ready',r.decision_id,{pr_head:'new-exact-head'})));
 ok(await call(env,'mark_approval_handled',{decision_id:r.decision_id,source_ref:'Verified head changed; no merge',disposition:'candidate_changed'}));
 assert.deepEqual(env.DB.db.prepare('SELECT scope,accepted_at,approval_channel FROM gates WHERE id=?').get(r.decision_id),before);
 assert.equal(ok(await call(env,'list_requests')).accepted_decisions.length,0);
 ok(await call(env,'record_pipeline_stage',step('planning',undefined,{pr_head:'new-exact-head'})));
 const newScope={...scope,candidate:'new-candidate',pr_head:'new-exact-head'},next={...g,expected_revision:2,scope:newScope,showcase:{...g.showcase,candidate:'new-candidate'}};
 const newGate=ok(await call(env,'publish_review_gate',next));assert.notEqual(newGate.decision_id,r.decision_id);
 assert.equal((await work(env)).projects[0].gate.automatic_merge_authority,false);
});

test('legacy PM-only accepted records retain scope; explicit separate merge still supported; stale observation disables automatic authority',async()=>{
 const {env,scope,g,step}=await pmMergeFixture();const oldScope={...scope,merge_after_pm:false};
 const legacy=ok(await call(env,'publish_review_gate',{...g,scope:oldScope}));ok(await call(env,'record_pipeline_stage',step('pm_testing',legacy.decision_id)));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:legacy.decision_id,scope:oldScope,showcase_digest:legacy.showcase_digest,confirmed:true})).status,200);
 assert.equal(ok(await call(env,'list_requests')).accepted_decisions[0].automatic_merge_authority,false);
 bad(await call(env,'record_pipeline_stage',step('merge_ready',legacy.decision_id)));
 const separateScope={...scope,kind:'merge',merge_after_pm:undefined,candidate:'separate-owner-approved-merge',gate:'Merge'};
 const separate=ok(await call(env,'publish_review_gate',{...g,scope:separateScope,showcase:undefined}));ok(await call(env,'record_pipeline_stage',step('merge_ready',separate.decision_id)));
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:separate.decision_id,scope:separateScope,confirmed:true})).status,200);
 ok(await call(env,'record_pipeline_stage',step('merged',separate.decision_id,{delivery_url:pr.url})));
 const f=await pmMergeFixture(),auto=ok(await call(f.env,'publish_review_gate',f.g));ok(await call(f.env,'record_pipeline_stage',f.step('pm_testing',auto.decision_id)));
 assert.equal((await browser(f.env,'/api/approval',{project_id:pid,decision_id:auto.decision_id,scope:f.scope,showcase_digest:auto.showcase_digest,confirmed:true})).status,200);
 f.env.DB.db.prepare('UPDATE pipeline_observations SET observed_at=? WHERE project_id=?').run(new Date(Date.now()-90000000).toISOString(),pid);
 assert.equal(ok(await call(f.env,'list_requests')).accepted_decisions[0].automatic_merge_authority,false);
 bad(await call(f.env,'record_pipeline_stage',f.step('merge_ready',auto.decision_id)));
});

test('verified new root rollover after actual historical closure preserves old stage and handled approval; active roots cannot skip',async()=>{
 const {env,a,scope,g,step}=await pmMergeFixture(),oldScope={...scope,merge_after_pm:false};
 const review=ok(await call(env,'publish_review_gate',{...g,scope:oldScope}));ok(await call(env,'record_pipeline_stage',step('pm_testing',review.decision_id)));
 const approv={project_id:pid,decision_id:review.decision_id,scope:oldScope,showcase_digest:review.showcase_digest,confirmed:true};
 assert.equal((await browser(env,'/api/approval',approv)).status,200);
 const oldStage=env.DB.db.prepare('SELECT * FROM pipeline_stage_receipts ORDER BY id DESC LIMIT 1').get();
 const at=n=>new Date(Date.parse(oldStage.observed_at)+n*100).toISOString();const nextIssue={...issue,number:9,url:repo.source_url+'/issues/9',title:'Verified new root',observed_at:at(3)};
 ok(await call(env,'observe_project',{...a,expected_revision:1,observed_at:at(2),workflow:'completed',summary:'Actual prior root completed',evidence:{issue}}));
 ok(await call(env,'observe_pipeline',{project_id:pid,issue_role:'historical',recorded_issue_number:7,backlog:[],source_ref:'Verified old root historical closed',observed_at:at(2)}));
 ok(await call(env,'observe_project',{...a,expected_revision:2,observed_at:at(3),workflow:'waiting',summary:'New root selected',evidence:{issue:nextIssue}}));
 ok(await call(env,'observe_pipeline',{project_id:pid,issue_role:'selected',recorded_issue_number:9,backlog:[],source_ref:'Verified new root',observed_at:at(4)}));
 const next={project_id:pid,stage:'selected',issue_number:9,next_action:'Plan new root',source_ref:'Exact new selection',observed_at:at(5)};
 const proof={issue_number:7,issue_url:issue.url,closed_at:at(1),source_ref:'Verified issue closed from actual GitHub receipt',completion_ref:'Verified previous PR merged and delivered'};
 bad(await call(env,'record_pipeline_stage',next));
 bad(await call(env,'record_pipeline_stage',{...next,previous_root_closed:proof})); // accepted but unhandled previous gate
 ok(await call(env,'mark_approval_handled',{decision_id:review.decision_id,source_ref:'Actual verified prior merge closure receipt'}));
 const accepted=env.DB.db.prepare('SELECT * FROM gates WHERE id=?').get(review.decision_id);
 bad(await call(env,'record_pipeline_stage',{...next,previous_root_closed:{...proof,issue_number:8,issue_url:repo.source_url+'/issues/8'}}));
 bad(await call(env,'record_pipeline_stage',{...next,previous_root_closed:{...proof,closed_at:new Date(Date.now()-3600000).toISOString()}}));
 bad(await call(env,'record_pipeline_stage',{...next,stage:'implementation',previous_root_closed:proof}));
 const good={...next,observed_at:at(6),previous_root_closed:proof};
 const recorded=ok(await call(env,'record_pipeline_stage',good));assert.equal(recorded.stage,'selected');
 assert.equal(ok(await call(env,'record_pipeline_stage',good)).duplicate,true);
 assert.deepEqual(env.DB.db.prepare('SELECT * FROM pipeline_stage_receipts WHERE id=?').get(oldStage.id),oldStage);
 assert.deepEqual(env.DB.db.prepare('SELECT * FROM gates WHERE id=?').get(review.decision_id),accepted);
 const p=(await work(env)).projects[0];assert.equal(p.pipeline_stage.issue_number,9);assert.equal(p.pipeline_stage.stage,'selected');assert.equal(JSON.parse(p.pipeline_stage.source_ref).previous_root_closed.issue_number,7);
});

const ATT_PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMIaOoBAAKEAV/7h/j8AAAAAElFTkSuQmCC','base64');
const ATT_TXT=Buffer.from('Synthetic private evidence only.','utf8');
const att=(name,mime,bytes,extra={})=>({name,mime,bytes:bytes.length,sha256:SHA(bytes),...extra});
const attPNG=att('proof.png','image/png',ATT_PNG,{width:1,height:1}),attTXT=att('notes.txt','text/plain',ATT_TXT);
async function rawUpload(env,set,f,bytes,headers={}){const r=await worker.fetch(new Request(ORIGIN+'/api/issue-upload',{method:'POST',headers:{'oai-authenticated-user-id':identity,Origin:ORIGIN,'Content-Type':'application/octet-stream','X-Attachment-Set':set,'X-Attachment-File':f,...headers},body:bytes}),env);return {status:r.status,body:await r.json()}}
async function artifact(env,path,owner=identity){return worker.fetch(new Request(ORIGIN+path,{headers:{'oai-authenticated-user-id':owner}}),env)}
test('1.4.0 private issue request attachment submit, retry, exact lease, private draft gate and verified receipt without changing selected root',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'fixture',summary:'Existing root',observed_at:ts(),evidence:{issue}}));
 const payload={project_id:pid,expected_revision:1,request_text:'Add accessible controls',idempotency_key:'issue-request-1',files:[attPNG,attTXT]};
 assert.equal((await request(env,'/api/issue-prepare',payload,{Origin:'https://other.test'})).status,403);
 let a=(await browser(env,'/api/issue-prepare',payload)).body;assert.equal(a.request_state,'staged');assert.equal((await browser(env,'/api/issue-prepare',payload)).body.set_id,a.set_id);
 assert.equal((await browser(env,'/api/issue-prepare',{...payload,request_text:'different'})).status,409);
 assert.equal((await browser(env,'/api/issue-submit',{request_id:a.set_id})).status,409);
 assert.equal(ok(await call(env,'list_requests')).issue_requests.length,0);
 assert.equal((await rawUpload(env,a.set_id,a.files[0].id,ATT_PNG,{'oai-authenticated-user-id':'other-owner'})).status,404);
 assert.equal((await rawUpload(env,a.set_id,a.files[0].id,ATT_PNG,{Origin:'https://wrong.test'})).status,403);
 const tampered=Buffer.from(ATT_PNG);tampered[44]^=1;assert.equal((await rawUpload(env,a.set_id,a.files[0].id,tampered)).status,400);
 assert.equal((await rawUpload(env,a.set_id,a.files[0].id,ATT_PNG)).body.verified,true);assert.equal((await rawUpload(env,a.set_id,a.files[0].id,ATT_PNG)).body.duplicate,true);
 assert.equal((await rawUpload(env,a.set_id,a.files[1].id,ATT_TXT)).body.verified,true);
 const twin=await Promise.all([browser(env,'/api/issue-submit',{request_id:a.set_id}),browser(env,'/api/issue-submit',{request_id:a.set_id})]);assert.ok(twin.every(x=>x.status===200));assert.equal(ok(await call(env,'list_requests')).issue_requests.length,1);
 const claim={request_id:a.set_id,claim_token:'worker-token-1'};
 bad(await call(env,'claim_issue_request',claim,{'oai-authenticated-user-id':'other-owner'}));const leases=await Promise.all([call(env,'claim_issue_request',claim),call(env,'claim_issue_request',{...claim,claim_token:'worker-token-2'})]);assert.equal(leases.filter(x=>!x.isError).length,1);
 const actualClaim=leases[0].isError?{...claim,claim_token:'worker-token-2'}:claim;
 assert.equal((await browser(env,'/api/issue-cancel',{request_id:a.set_id})).status,409);
 const file=ok(await call(env,'read_issue_request_file_chunk',{...actualClaim,file_id:a.files[0].id,index:0}));assert.deepEqual(Buffer.from(file.base64,'base64'),ATT_PNG);
 bad(await call(env,'read_issue_request_file_chunk',{...actualClaim,claim_token:'wrong',file_id:a.files[0].id,index:0}));
 let d=await artifact(env,'/api/issue-artifact/'+a.set_id+'/'+a.files[0].id);assert.equal(d.headers.get('content-type'),'application/octet-stream');assert.deepEqual(Buffer.from(await d.arrayBuffer()),ATT_PNG);
 assert.equal((await artifact(env,'/api/issue-artifact/'+a.set_id+'/'+a.files[0].id,'other-owner')).status,404);
 const draft={...actualClaim,title:'Accessible controls',body:'Implement keyboard controls.',source_ref:'Verified isolated fixture draft'};
 let gate=ok(await call(env,'publish_issue_request_draft',draft));assert.equal(gate.state,'draft_ready');assert.ok(ok(await call(env,'publish_issue_request_draft',draft)).duplicate);
 let p=(await work(env)).projects[0];assert.equal(p.evidence.issue.number,7);assert.equal(p.revision,1);assert.equal(p.gate.scope.issue_request_id,a.set_id);assert.match(p.gate.detail,/workbench-request:/);
 const approveReq={project_id:pid,decision_id:gate.decision_id,scope:p.gate.scope,confirmed:true};
 assert.equal((await request(env,'/api/approval',approveReq,{Origin:ORIGIN,'oai-authenticated-user-id':'other-owner'})).status,404);
 bad(await call(env,'record_issue_request_created',{request_id:a.set_id,decision_id:gate.decision_id,issue_number:9,issue_url:repo.source_url+'/issues/9',source_ref:'fixture-created'}));
 assert.equal((await browser(env,'/api/approval',approveReq)).status,200);
 const created={request_id:a.set_id,decision_id:gate.decision_id,issue_number:9,issue_url:repo.source_url+'/issues/9',source_ref:'fixture-created'};assert.equal(ok(await call(env,'record_issue_request_created',created)).state,'issue_created');assert.ok(ok(await call(env,'record_issue_request_created',created)).duplicate);
 assert.equal((await work(env)).projects[0].evidence.issue.number,7);assert.equal(ok(await call(env,'list_requests')).accepted_decisions.length,0);
});
test('issue attachment limits, invalid input, source binding, cancellation, stale claim and occupied decision',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));ok(await call(env,'register_project',site));
 const a={project_id:pid,expected_revision:0,request_text:'Fixture',idempotency_key:'bound-request',files:[]};
 for(const files of [[{...attTXT,name:'../notes.txt'}],[{...attTXT,mime:'text/html'}],[{...attPNG,width:16000001}],[{...attTXT,bytes:5242881}],Array(6).fill(attTXT)])assert.equal((await browser(env,'/api/issue-prepare',{...a,files})).status,400);
 assert.equal((await browser(env,'/api/issue-prepare',{...a,project_id:'sites:'+site.source_id,idempotency_key:'site-bound-request'})).status,200);
 assert.equal((await browser(env,'/api/issue-prepare',{...a,expected_revision:4})).status,409);
 const stage=(await browser(env,'/api/issue-prepare',a)).body;
 assert.equal((await browser(env,'/api/issue-cancel',{request_id:stage.set_id})).body.state,'cancelled');
 assert.equal((await browser(env,'/api/issue-submit',{request_id:stage.set_id})).status,409);
 let b=(await browser(env,'/api/issue-prepare',{...a,idempotency_key:'next'})).body;assert.equal((await browser(env,'/api/issue-submit',{request_id:b.set_id})).status,200);
 const claim={request_id:b.set_id,claim_token:'old'};ok(await call(env,'claim_issue_request',claim));
 env.DB.db.prepare('UPDATE issue_requests SET lease_until=? WHERE id=?').run(new Date(Date.now()-1000).toISOString(),b.set_id);
 const current={...claim,claim_token:'new'};ok(await call(env,'claim_issue_request',current));
 const draft={title:'Synthetic title',body:'Synthetic exact body',source_ref:'fixture'};
 bad(await call(env,'publish_issue_request_draft',{...claim,...draft}));
 let gate=ok(await call(env,'publish_review_gate',{project_id:pid,expected_revision:0,scope:{kind:'issue_draft',candidate:'existing',gate:'Plan',title:'Existing'},title:'Existing',detail:'Existing',source_ref:'fixture',observed_at:ts()}));
 const second=ok(await call(env,'publish_issue_request_draft',{...current,...draft}));assert.deepEqual(new Set((await work(env)).projects[0].gates.map(g=>g.id)),new Set([gate.decision_id,second.decision_id]));
});
test('private outgoing exact review artifact bytes, owner binding, old gate untouched, download and integrity approval',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));
 ok(await call(env,'observe_project',{project_id:pid,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'fixture',summary:'Existing issue',observed_at:ts(),evidence:{issue,pr,checks}}));
 const scope={kind:'pr_showcase',candidate:'exact-build-1',gate:'PM Testing',title:'Root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head,merge_after_pm:false};
 const common={project_id:pid,expected_revision:1,title:'Review',detail:'Exact review',source_ref:'fixture',observed_at:ts()};
 const old=ok(await call(env,'publish_review_gate',{...common,scope,showcase:showcase()}));const orig=(await work(env)).projects[0].gate;
 const set=ok(await call(env,'prepare_review_attachments',{project_id:pid,scope,idempotency_key:'review-v1',files:[{...attPNG,source_ref:'Synthetic raster'},{...attTXT,source_ref:'Synthetic text'}]}));
 const bound={...scope,attachment_manifest_digest:set.manifest_digest},sc={...showcase(),attachment_set_id:set.set_id};
 bad(await call(env,'publish_review_gate',{...common,scope:bound,showcase:sc}));
 for(const [i,bytes] of [[0,ATT_PNG],[1,ATT_TXT]]){const args={set_id:set.set_id,file_id:set.files[i].id,index:0,base64:bytes.toString('base64')};ok(await call(env,'upload_review_attachment_chunk',args));assert.ok(ok(await call(env,'upload_review_attachment_chunk',args)).duplicate);ok(await call(env,'finish_review_attachment',{set_id:set.set_id,file_id:set.files[i].id}));}
 bad(await call(env,'publish_review_gate',{...common,scope:bound,showcase:sc}));assert.equal((await work(env)).projects[0].gate.id,old.decision_id);
 ok(await call(env,'supersede_review_gate',{decision_id:old.decision_id,reason:'Owner review needs actual file'}));
 const next=ok(await call(env,'publish_review_gate',{...common,scope:bound,showcase:sc}));assert.notEqual(next.decision_id,old.decision_id);assert.notEqual(next.showcase_digest,old.showcase_digest);
 assert.equal(env.DB.db.prepare('SELECT digest FROM gate_showcases WHERE gate_id=?').get(old.decision_id).digest,orig.showcase.digest);
 const url='/api/review-artifact/'+next.decision_id+'/'+set.files[0].id;
 const img=await artifact(env,url);assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/png');assert.equal(img.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await img.arrayBuffer()),ATT_PNG);
 const download=await artifact(env,url+'?download=1');assert.equal(download.headers.get('content-type'),'application/octet-stream');assert.match(download.headers.get('content-disposition'),/^attachment/);
 assert.equal((await artifact(env,url,'other-owner')).status,404);
 assert.equal((await artifact(env,'/api/review-artifact/'+old.decision_id+'/'+set.files[0].id)).status,404);
 const a={project_id:pid,decision_id:next.decision_id,scope:bound,showcase_digest:next.showcase_digest,confirmed:true};
 const key='attachments/v1/'+set.set_id+'/'+set.files[0].id+'/'+attPNG.sha256;
 env.BOARDS.files.set(key,ATT_TXT);assert.equal((await browser(env,'/api/approval',a)).status,409);
 env.BOARDS.files.set(key,ATT_PNG);assert.equal((await browser(env,'/api/approval',a)).status,200);
 assert.equal((await call(env,'get_workspace',{}, {'oai-authenticated-user-id':'other-owner'})).structuredContent.projects[0].latest_gate,null);
});
test('ordinary Site review files bind exact non-PM candidate and preserve owner isolation',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};const reg=ok(await call(env,'register_project',site));const pid=reg.id;
 const scope={kind:'site_review',candidate:'exact-site-revision',gate:'Site Review',title:'Site candidate'};
 const set=ok(await call(env,'prepare_review_attachments',{project_id:pid,scope,idempotency_key:'site-attachment',files:[{...attPNG,source_ref:'Verified synthetic screenshot'}]}));
 const f=set.files[0];ok(await call(env,'upload_review_attachment_chunk',{set_id:set.set_id,file_id:f.id,index:0,base64:ATT_PNG.toString('base64')}));ok(await call(env,'finish_review_attachment',{set_id:set.set_id,file_id:f.id}));
 const bound={...scope,attachment_manifest_digest:set.manifest_digest},args={project_id:pid,expected_revision:0,scope:bound,title:'Site review',detail:'Review actual screenshot',source_ref:'Fixture',observed_at:ts(),attachment_set_id:set.set_id};
 bad(await call(env,'publish_review_gate',{...args,scope:{...bound,candidate:'changed-site-revision'}}));
 const gate=ok(await call(env,'publish_review_gate',args));assert.ok(ok(await call(env,'publish_review_gate',args)).duplicate);
 const w=(await work(env)).projects[0].gate;assert.equal(w.showcase_required,false);assert.equal(w.showcase,null);assert.equal(w.attachments.files[0].source_ref,'Verified synthetic screenshot');
 const a={project_id:pid,decision_id:gate.decision_id,scope:bound,confirmed:true};
 assert.equal((await request(env,'/api/approval',a,{Origin:ORIGIN,'oai-authenticated-user-id':'other'})).status,403);
 assert.equal((await browser(env,'/api/approval',a)).status,200);
 bad(await call(env,'mark_approval_handled',{decision_id:gate.decision_id,source_ref:'Other owner'},{'oai-authenticated-user-id':'other'}));
 assert.equal(ok(await call(env,'mark_approval_handled',{decision_id:gate.decision_id,source_ref:'Actual fixture handled'})).handled,true);
});
test('1.4 additive schema retains verified prior gates, approvals, feedback, visual receipts and all project state',async()=>{
 const prior=new DatabaseSync(':memory:');
 for(const f of ['0000_workbench.sql','0001_verified_guide_and_owner_receipts.sql','0002_verified_tasks.sql','0003_command_workspace.sql','0004_visual_attention.sql','0005_pipeline_showcase.sql'])prior.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const stamp=ts(),scope={kind:'issue_draft',candidate:'previous-exact',gate:'Plan',title:'Existing'};
 prior.prepare('INSERT INTO projects(id,kind,source_id,name,source_url,registered_at,observed_at,revision,desired) VALUES(?,?,?,?,?,?,?,?,?)').run(pid,'github','123','Fixture',repo.source_url,stamp,stamp,7,'shelved');
 prior.prepare("INSERT INTO gates(id,project_id,scope_key,scope,title,detail,source_ref,observed_at,state,accepted_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run('BASE-APPROVAL',pid,'base-scope',JSON.stringify(scope),'Historic gate','Evidence','receipt',stamp,'accepted',stamp);
 prior.prepare("INSERT INTO requests(id,project_id,kind,state,expected_revision,created_at,idempotency_key) VALUES(?,?,?,?,?,?,?)").run('BASE-REQUEST',pid,'guide','pending',7,stamp,'base-key');
 const tables=prior.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
 const snapshot=()=>tables.map(t=>[t,prior.prepare('SELECT * FROM '+t).all()]);
 const before=snapshot();prior.exec(readFileSync(new URL('../drizzle/0006_private_attachments_and_issue_requests.sql',import.meta.url),'utf8'));prior.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));prior.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));assert.deepEqual(snapshot(),before);prior.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));prior.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));
 const d=new D1();d.db=prior;const w=await work({DB:d});assert.equal(w.issue_requests.length,0);assert.equal(w.projects[0].latest_gate.id,'BASE-APPROVAL');assert.equal(w.projects[0].guide_request.id,'BASE-REQUEST');
});
test('owner claim versus cancellation has exactly one winning transition, and malformed true-hash raster/text are refused',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));
 const base={project_id:pid,expected_revision:0,request_text:'Fixture',idempotency_key:'claim-cancel',files:[]};
 let s=(await browser(env,'/api/issue-prepare',base)).body;assert.equal((await browser(env,'/api/issue-submit',{request_id:s.set_id})).status,200);
 const [claim,cancel]=await Promise.all([call(env,'claim_issue_request',{request_id:s.set_id,claim_token:'claim-race'}),browser(env,'/api/issue-cancel',{request_id:s.set_id})]);
 assert.equal(Number(!claim.isError)+Number(cancel.status===200),1);
 const badPng=Buffer.from(ATT_PNG);badPng[45]^=1;const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),badText=Buffer.from([0x41,0,0x42]);
 for(const [i,manifest,bytes] of [[0,att('fixture.png','image/png',badPng,{width:1,height:1}),badPng],[1,att('svg.txt','text/plain',svg),svg],[2,att('bad.txt','text/plain',badText),badText]]){
  const r=(await browser(env,'/api/issue-prepare',{...base,idempotency_key:'bad-'+i,files:[manifest]})).body;
  assert.equal((await rawUpload(env,r.set_id,r.files[0].id,bytes)).status,400);assert.equal((await browser(env,'/api/issue-submit',{request_id:r.set_id})).status,409);
 }
});
test('bounded native chunk reads verify every range including last chunk against sealed file hash',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));
 const b=Buffer.alloc(49152*2+17,'x'),f=att('large.txt','text/plain',b);
 const s=(await browser(env,'/api/issue-prepare',{project_id:pid,expected_revision:0,request_text:'Large fixture',idempotency_key:'large',files:[f]})).body;
 assert.equal((await rawUpload(env,s.set_id,s.files[0].id,b)).status,200);
 assert.equal((await browser(env,'/api/issue-submit',{request_id:s.set_id})).status,200);
 const a={request_id:s.set_id,claim_token:'range-claim'};ok(await call(env,'claim_issue_request',a));
 const parts=[];for(let i=0;i<3;i++){const x=ok(await call(env,'read_issue_request_file_chunk',{...a,file_id:s.files[0].id,index:i}));parts.push(Buffer.from(x.base64,'base64'));}
 assert.deepEqual(Buffer.concat(parts),b);assert.equal(parts[2].length,17);
 const key='attachments/v1/'+s.set_id+'/'+s.files[0].id+'/'+f.sha256;const changed=Buffer.from(b);changed[49153]=0x79;env.BOARDS.files.set(key,changed);
 bad(await call(env,'read_issue_request_file_chunk',{...a,file_id:s.files[0].id,index:1}));bad(await call(env,'read_issue_request_file_chunk',{...a,file_id:s.files[0].id,index:3}));
});

test('1.5.1 Site request approval creates exact private local issue, supports image, queue, selected task and verified completion; GitHub cross route denied',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()},id='sites:'+site.source_id;
 ok(await call(env,'register_project',site));ok(await call(env,'register_project',repo));
 async function localDraft(key){
 const stage=(await browser(env,'/api/issue-prepare',{project_id:id,expected_revision:0,request_text:'Improve Site control '+key,idempotency_key:key,files:[attPNG]})).body;
 assert.ok(stage.set_id);assert.equal((await rawUpload(env,stage.set_id,stage.files[0].id,ATT_PNG)).body.verified,true);
 assert.equal((await browser(env,'/api/issue-submit',{request_id:stage.set_id})).status,200);
 const claim={request_id:stage.set_id,claim_token:'site-'+key};ok(await call(env,'claim_issue_request',claim));
 const gate=ok(await call(env,'publish_issue_request_draft',{...claim,title:'Site work '+key,body:'Exact approved local work.',source_ref:'Synthetic Site draft'}));
 const scope=(await work(env)).projects.find(x=>x.id===id).gate.scope;
 assert.equal(scope.source_kind,'sites');assert.equal(scope.issue_number,undefined);assert.equal(scope.issue_url,undefined);
 const receipt={request_id:stage.set_id,decision_id:gate.decision_id,candidate:scope.candidate,source_ref:'Synthetic approved Site issue '+key};
 bad(await call(env,'record_site_work_issue',receipt));
 assert.equal((await browser(env,'/api/approval',{project_id:id,decision_id:gate.decision_id,scope,confirmed:true})).status,200);
 bad(await call(env,'record_issue_request_created',{request_id:stage.set_id,decision_id:gate.decision_id,issue_number:2,issue_url:'https://github.com/owner/fixture/issues/2',source_ref:'wrong route'}));
 bad(await call(env,'record_site_work_issue',{...receipt,candidate:'wrong'}));
 const w=ok(await call(env,'record_site_work_issue',receipt));assert.equal(w.state,'queued');assert.equal(w.id,'SWI-'+stage.set_id);assert.ok(ok(await call(env,'record_site_work_issue',receipt)).duplicate);return {w,stage,receipt};
 }
 const a=await localDraft('site-a'),b=await localDraft('site-b');const sel=x=>({site_work_issue_id:x.w.id,candidate:x.w.candidate,worker_ref:'fixture-worker:'+x.w.id,source_ref:'Actual synthetic selection'});
 const q=ok(await call(env,'list_requests'));assert.equal(q.site_work_issues.length,2);assert.equal(q.site_work_issues[0].request.files.length,1);assert.equal(q.site_work_issues[0].request.source_kind,'sites');
 assert.equal(ok(await call(env,'list_requests',{}, {'oai-authenticated-user-id':'other-owner'})).site_work_issues.length,0);
 let queue=ok(await call(env,'get_issue_queue',{project_id:id}));const select=x=>({project_id:id,expected_revision:queue.revision,operation_id:'select-'+x.w.id,issue_key:x.w.id,worker_ref:sel(x).worker_ref,source_ref:'Actual synthetic selection',reason:'Next verified approved work'});
 const winners=await Promise.all([call(env,'select_next_issue',select(a)),call(env,'select_next_issue',select(b))]);assert.equal(winners.filter(x=>!x.isError).length,1);
 const x=winners[0].isError?b:a,y=x===a?b:a,s=sel(x),reservation=ok(winners.find(w=>!w.isError)).receipt.after.reservation;assert.ok(ok(await call(env,'select_next_issue',select(x))).duplicate);
 bad(await call(env,'select_site_work_issue',sel(y)));bad(await call(env,'read_site_work_file_chunk',{...s,file_id:x.stage.files[0].id,index:0,worker_ref:'bad'}));
 const bytes=ok(await call(env,'read_site_work_file_chunk',{...s,file_id:x.stage.files[0].id,index:0}));assert.deepEqual(Buffer.from(bytes.base64,'base64'),ATT_PNG);
 const finish={...s,source_ref:'Actual verified completion',detail:'Verified exact synthetic local work.'};bad(await call(env,'complete_site_work_issue',finish));
 await new Promise(r=>setTimeout(r,2));const task={project_id:id,task_id:reservation.task_id,worker_ref:s.worker_ref,source_ref:'Actual isolated start',summary:'Actually implementing selected Site issue',observed_at:ts()};
 bad(await call(env,'start_task',{...task,worker_ref:'wrong worker'}));ok(await call(env,'start_task',task));bad(await call(env,'complete_site_work_issue',finish));
 await new Promise(r=>setTimeout(r,2));ok(await call(env,'finish_task',{...task,state:'completed',source_ref:'Actual isolated verification',observed_at:ts()}));
 assert.equal(ok(await call(env,'complete_site_work_issue',finish)).state,'completed');assert.ok(ok(await call(env,'complete_site_work_issue',finish)).duplicate);
 queue=ok(await call(env,'get_issue_queue',{project_id:id}));ok(await call(env,'complete_issue_queue_root',{project_id:id,expected_revision:queue.revision,operation_id:'complete-'+x.w.id,issue_key:x.w.id,source_ref:'Verified local completion receipt',reason:'Actual root complete'}));queue=ok(await call(env,'get_issue_queue',{project_id:id}));assert.equal(ok(await call(env,'select_next_issue',select(y))).receipt.after.active_key,y.w.id);
 assert.deepEqual((await work(env)).projects.find(x=>x.id===id).evidence,{});assert.equal(ok(await call(env,'list_requests')).accepted_decisions.length,0);
});
test('1.5.1 additive Site ledger migration preserves exact prior schema and actual GitHub request, file, and approval rows',async()=>{
 const d=new D1(),db=d.db,env={DB:d,BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));ok(await call(env,'register_project',site));
 const staged=(await browser(env,'/api/issue-prepare',{project_id:pid,expected_revision:0,request_text:'Legacy GitHub request',idempotency_key:'legacy-v150',files:[attTXT]})).body;
 assert.equal((await rawUpload(env,staged.set_id,staged.files[0].id,ATT_TXT)).status,200);
 assert.equal((await browser(env,'/api/issue-submit',{request_id:staged.set_id})).status,200);
 const claim={request_id:staged.set_id,claim_token:'legacy-claim'};ok(await call(env,'claim_issue_request',claim));
 const gate=ok(await call(env,'publish_issue_request_draft',{...claim,title:'Legacy draft',body:'Exact original GitHub body',source_ref:'Legacy fixture'}));const scope=(await work(env)).projects.find(x=>x.id===pid).gate.scope;
 assert.equal((await browser(env,'/api/approval',{project_id:pid,decision_id:gate.decision_id,scope,confirmed:true})).status,200);
 ok(await call(env,'record_issue_request_created',{request_id:staged.set_id,decision_id:gate.decision_id,issue_number:9,issue_url:repo.source_url+'/issues/9',source_ref:'Legacy issue receipt'}));
 db.exec('DROP TABLE site_work_issues');
 const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
 const snapshot=()=>Object.fromEntries(names.map(n=>[n,db.prepare('SELECT * FROM "'+n+'" ORDER BY rowid').all()]));
 const before=snapshot(),schema=db.prepare("SELECT name,sql FROM sqlite_master WHERE type IN ('table','index','trigger') ORDER BY name").all();
 db.exec(readFileSync(new URL('../drizzle/0007_site_work_issues.sql',import.meta.url),'utf8'));const after=db.prepare("SELECT name,sql FROM sqlite_master WHERE type IN ('table','index','trigger') ORDER BY name").all();assert.deepEqual(after.filter(x=>schema.some(y=>y.name===x.name)),schema);assert.deepEqual(snapshot(),before);
 assert.equal((await work(env)).site_work_issues.length,0);assert.equal((await work(env)).issue_requests.find(x=>x.id===staged.set_id).state,'issue_created');
});

const attentionFixture=(scope='structured-fixture')=>({project_id:pid,scope_key:scope,kind:'decision',title:'Choose Workflow Handling',detail:'Original evidence: a combined PR changes only the Party folder. Existing main workflow also builds unrelated images. Recommend narrowing trigger; alternatively keep its builds if explicitly authorized.',source_ref:'Original isolated evidence',source_url:repo.source_url+'/pull/3',observed_at:ts()});
const choicePrompt={mode:'choice',question:'How should the merge workflow be handled?',context:'The Party changes do not require unrelated image builds.',options:[{id:'fix-trigger',label:'Fix Workflow Trigger',description:'Narrow the existing workflow to relevant changes.'},{id:'keep-builds',label:'Keep Workflow And Allow Its Builds',description:'Leave the existing trigger and explicitly record this preference.'}],recommended_option_id:'fix-trigger',allow_notes:true};
test('structured Attention prompt preserves original scope, exact recommendation/selection, immutable typed receipt, no approval or execution',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));const a=attentionFixture(),id=ok(await call(env,'publish_attention',a)).attention_id;
 const pending=async()=> (await work(env)).projects[0].attention.find(x=>x.id===id);
 const original=await pending(),base={project_id:pid,attention_id:id,expected_base_digest:original.attention_base_digest,prompt:choicePrompt,source_ref:'Verified exact fixture choices'};
 bad(await call(env,'attach_attention_prompt',{...base,expected_base_digest:'a'.repeat(64)}));
 bad(await call(env,'attach_attention_prompt',{...base,prompt:{...choicePrompt,recommended_option_id:'unknown'}}));
 bad(await call(env,'attach_attention_prompt',{...base,prompt:{...choicePrompt,options:[choicePrompt.options[0],choicePrompt.options[0]]}}));
 const b=ok(await call(env,'attach_attention_prompt',base));assert.ok(ok(await call(env,'attach_attention_prompt',base)).duplicate);
 bad(await call(env,'attach_attention_prompt',{...base,prompt:{...choicePrompt,question:'Different scope?'}}));
 const current=await pending();assert.equal(current.detail,original.detail);assert.equal(current.scope_key,original.scope_key);assert.equal(current.title,original.title);assert.equal(current.attention_base_digest,original.attention_base_digest);assert.equal(current.prompt.digest,b.prompt_digest);
 assert.equal(ok(await call(env,'get_workspace',{}, {'oai-authenticated-user-id':'other-owner'})).projects[0].attention.length,0);
 const route={project_id:pid,attention_id:id,prompt_digest:b.prompt_digest};
 assert.equal((await browser(env,'/api/attention-response',{project_id:pid,attention_id:id,response:'Unstructured bypass'})).status,409);
 assert.equal((await browser(env,'/api/attention-response',{...route,option_id:'unknown'})).status,409);
 assert.equal((await browser(env,'/api/attention-response',{...route,option_id:'fix-trigger',prompt_digest:'changed'})).status,409);
 assert.equal((await request(env,'/api/attention-response',{...route,option_id:'fix-trigger'},{Origin:ORIGIN,'oai-authenticated-user-id':'other-owner'})).status,404);
 const first={...route,option_id:'fix-trigger',notes:'Owner exact notes'},second={...route,option_id:'keep-builds'};
 const twin=await Promise.all([browser(env,'/api/attention-response',first),browser(env,'/api/attention-response',second)]);assert.equal(twin.filter(x=>x.status===200).length,1);
 const accepted=twin[0].status===200?first:second;assert.ok((await browser(env,'/api/attention-response',accepted)).body.duplicate);
 const q=ok(await call(env,'list_requests'));assert.equal(q.accepted_decisions.length,0);assert.equal(q.attention_responses.length,1);assert.equal(q.attention_responses[0].prompt_response.option_id,accepted.option_id);assert.equal(q.attention_responses[0].prompt_response.notes,accepted.notes||'');assert.equal(q.attention_responses[0].detail,original.detail);
 bad(await call(env,'attach_attention_prompt',{...base,prompt:{...choicePrompt,question:'Changed after response'}}));
});
test('legacy free text unchanged, structured text requires exact digest, attach and legacy response cannot race into inconsistent state',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));
 const a=attentionFixture('legacy-before'),id=ok(await call(env,'publish_attention',a)).attention_id;const r=(await work(env)).projects[0].attention.find(x=>x.id===id);
 assert.ok(!r.prompt);assert.equal((await browser(env,'/api/attention-response',{project_id:pid,attention_id:id,response:'Legacy answer'})).status,200);
 bad(await call(env,'attach_attention_prompt',{project_id:pid,attention_id:id,expected_base_digest:r.attention_base_digest,prompt:{mode:'text',question:'What should happen?'},source_ref:'fixture'}));
 const a2=attentionFixture('structured-text'),id2=ok(await call(env,'publish_attention',a2)).attention_id,r2=(await work(env)).projects[0].attention.find(x=>x.id===id2);
 const base={project_id:pid,attention_id:id2,expected_base_digest:r2.attention_base_digest,prompt:{mode:'text',question:'What should happen?'},source_ref:'fixture'};
 const p=ok(await call(env,'attach_attention_prompt',base));assert.equal((await browser(env,'/api/attention-response',{project_id:pid,attention_id:id2,response:'No digest'})).status,409);
 assert.equal((await browser(env,'/api/attention-response',{project_id:pid,attention_id:id2,prompt_digest:p.prompt_digest,response:'Exact answer'})).status,200);
 const a3=attentionFixture('race'),id3=ok(await call(env,'publish_attention',a3)).attention_id,r3=(await work(env)).projects[0].attention.find(x=>x.id===id3);
 const [attach,reply]=await Promise.all([call(env,'attach_attention_prompt',{...base,attention_id:id3,expected_base_digest:r3.attention_base_digest}),browser(env,'/api/attention-response',{project_id:pid,attention_id:id3,response:'Legacy at race'})]);assert.equal(Number(!attach.isError)+Number(reply.status===200),1);
});
test('0008 schema additive preserves exact prior legacy attention and response rows',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()},db=env.DB.db;ok(await call(env,'register_project',repo));const a=attentionFixture('before-0008'),id=ok(await call(env,'publish_attention',a)).attention_id;
 assert.equal((await browser(env,'/api/attention-response',{project_id:pid,attention_id:id,response:'Legacy exact reply'})).status,200);
 db.exec('DROP TABLE attention_prompt_responses;DROP TABLE attention_prompts');
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name),snapshot=()=>Object.fromEntries(tables.map(n=>[n,db.prepare('SELECT * FROM "'+n+'" ORDER BY rowid').all()])),before=snapshot();
 db.exec(readFileSync(new URL('../drizzle/0008_attention_prompts.sql',import.meta.url),'utf8'));assert.deepEqual(snapshot(),before);
 assert.equal(ok(await call(env,'list_requests')).attention_responses[0].response,'Legacy exact reply');
});
test('1.5.2 JPEG baseline/progressive EXIF/ICC inert padding exact private bytes and strict invalid-content limits',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()};ok(await call(env,'register_project',repo));const read=n=>readFileSync(new URL('./fixtures/'+n,import.meta.url)),baseline=read('mobile-baseline.jpg'),progressive=read('mobile-progressive.jpg'),rotated=read('mobile-rotated.jpg');
 const upload=async(b,key,width=64,height=48)=>{const file=att(key+'.jpg','image/jpeg',b,{width,height});const a=(await browser(env,'/api/issue-prepare',{project_id:pid,expected_revision:0,request_text:'Synthetic JPEG '+key,idempotency_key:key,files:[file]})).body;assert.ok(a.set_id);return {a,result:await rawUpload(env,a.set_id,a.files[0].id,b)}};
 for(const [key,b,w,h] of [['baseline',baseline,64,48],['progressive',progressive,64,48],['padded',Buffer.concat([baseline,Buffer.alloc(4096),Buffer.alloc(64,255)]),64,48],['progressive-padded',Buffer.concat([progressive,Buffer.alloc(123)]),64,48],['rotated',rotated,48,64]]){
  const {a,result}=await upload(b,key,w,h);assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.body.verified,true);assert.equal((await browser(env,'/api/issue-submit',{request_id:a.set_id})).status,200);const r=await artifact(env,'/api/issue-artifact/'+a.set_id+'/'+a.files[0].id);assert.deepEqual(Buffer.from(await r.arrayBuffer()),b);assert.equal((await artifact(env,'/api/issue-artifact/'+a.set_id+'/'+a.files[0].id,'other-owner')).status,404)
 }
 const fake=Buffer.from(baseline),sos=fake.indexOf(Buffer.from([255,218]));fake.fill(0,sos+2+fake.readUInt16BE(sos+2),fake.length-2);
 for(const [key,b] of [['active-trailer',Buffer.concat([baseline,Buffer.from('<script>alert(1)</script>')])],['concatenated-raster',Buffer.concat([baseline,progressive])],['truncated',baseline.subarray(0,baseline.length-2)],['truncated-scan',Buffer.concat([baseline.subarray(0,baseline.length-70),Buffer.from([255,217])])],['fake-entropy',fake],['oversized-padding',Buffer.concat([baseline,Buffer.alloc(65537)])]]){
  const {a,result}=await upload(b,key);assert.equal(result.status,400,key+JSON.stringify(result));assert.equal((await browser(env,'/api/issue-submit',{request_id:a.set_id})).status,409)
 }
 const mismatch=await upload(baseline,'dimension-mismatch',65,48);assert.equal(mismatch.result.status,400);
 const {a}=await upload(baseline,'hash-original');const altered=Buffer.from(baseline);altered[30]^=1;assert.equal((await rawUpload(env,a.set_id,a.files[0].id,altered)).status,400)
});

test('1.6 durable queue: actual Example #9 stays selected until independently verified closure; concurrent #11 reservation and exact task receipt',async()=>{
 const env={DB:new D1()},db=env.DB.db,p='github:901',url='https://github.com/fixture/example-queue';let t=ts();
 ok(await call(env,'register_project',{kind:'github',source_id:'901',name:'Example Queue Fixture',source_url:url,observed_at:t}));
 const source=(n,state='open')=>({number:n,title:n===9?'Release tracking':'Atlas visual work',description:'Exact synthetic verified issue body',url:url+'/issues/'+n,state,...(state==='closed'?{closed_at:ts()}:{}),owner_authorized:true,authority_ref:'Fixture owner approved issue '+n});
 const i={...source(9),observed_at:t,comments:[]};delete i.state;delete i.owner_authorized;delete i.authority_ref;
 ok(await call(env,'observe_project',{project_id:p,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Merged PR #10, actual root still open',summary:'Awaiting verified release closure',observed_at:t,evidence:{issue:i,pr:{number:10,issue_number:9,url:url+'/pull/10',title:'Merged fixture',description:'PR merged, issue remains open',head:'verified-head-10',designated:true,showcase_verified:true,observed_at:t,additions:1,deletions:0,files:[{path:'fixture.js',additions:1,deletions:0}]}}}));
 ok(await call(env,'observe_pipeline',{project_id:p,issue_role:'selected',recorded_issue_number:9,backlog:[{number:11,title:'Atlas visual work',url:url+'/issues/11'}],source_ref:'Verified selected #9',observed_at:t}));
 // Exercise the actual migration backfill against pre-1.6 selected/queued ledger.
 db.exec('DROP TABLE issue_intake_children;DROP TABLE issue_intake_splits;DROP INDEX one_pending_non_draft_gate;DROP INDEX one_pending_intake_draft;CREATE UNIQUE INDEX one_pending_gate ON gates(project_id) WHERE state=\'pending\';DROP TABLE issue_queue_receipts;DROP TABLE issue_library_observations;DROP TABLE issue_queue_settings;ALTER TABLE attachment_files DROP COLUMN storage_set_id;ALTER TABLE attachment_files DROP COLUMN storage_file_id');
 const before=db.prepare('SELECT * FROM projects WHERE id=?').get(p);db.exec(readFileSync(new URL('../drizzle/0009_issue_queue.sql',import.meta.url),'utf8'));assert.deepEqual(db.prepare('SELECT * FROM projects WHERE id=?').get(p),before);
 let q=ok(await call(env,'get_issue_queue',{project_id:p}));assert.equal(q.active_key,'GH-9');assert.equal(q.reservation,null);assert.equal(q.auto_implementation,true);assert.equal(q.auto_order,false);assert.deepEqual(q.queue,['GH-11']);
 await new Promise(r=>setTimeout(r,3));
 const observe=async(issues)=>ok(await call(env,'observe_issue_library',{project_id:p,source_id:'901',source_ref:'Exact synthetic GitHub observation',observed_at:ts(),issues}));
 q=await observe([source(9),source(11)]);assert.equal(q.blocked_reason,'Waiting For Issue #9 To Close');
 const select=(op='example-select')=>({project_id:p,expected_revision:q.revision,operation_id:op,issue_key:'GH-11',worker_ref:'example-worker',source_ref:'Verified queue processor',reason:'Dispatch first approved issue'});
 bad(await call(env,'select_next_issue',select()));bad(await call(env,'complete_issue_queue_root',{...select('premature'),issue_key:'GH-9'}));
 await new Promise(r=>setTimeout(r,3));q=await observe([source(9,'closed')]);ok(await call(env,'observe_pipeline',{project_id:p,issue_role:'historical',recorded_issue_number:9,backlog:[],source_ref:'Actual closed #9',observed_at:ts()}));
 ok(await call(env,'complete_issue_queue_root',{...select('complete9'),issue_key:'GH-9'}));q=ok(await call(env,'get_issue_queue',{project_id:p}));
 const args=select(),second=select('different-op'),out=await Promise.all([call(env,'select_next_issue',args),call(env,'select_next_issue',second)]);
 assert.equal(out.filter(x=>!x.isError).length,1);const win=out[0].isError?second:args,res=ok(out.find(x=>!x.isError)).receipt.after.reservation;
 assert.equal(res.issue_key,'GH-11');assert.equal(res.worker_ref,'example-worker');assert.equal(ok(await call(env,'select_next_issue',win)).receipt.after.reservation.task_id,res.task_id);
 q=ok(await call(env,'get_issue_queue',{project_id:p}));assert.equal(q.dispatch_state,'reserved');assert.equal((await work(env)).projects[0].tasks.length,0);
 const actual={project_id:p,task_id:res.task_id,worker_ref:res.worker_ref,source_ref:'Actual verified worker launch',summary:'Actual Atlas work started',observed_at:ts()};
 bad(await call(env,'start_task',{...actual,task_id:'not-reserved'}));ok(await call(env,'start_task',actual));assert.equal(ok(await call(env,'get_issue_queue',{project_id:p})).dispatch_state,'running');
 assert.equal(ok(await call(env,'start_task',actual)).duplicate,true);
});

test('1.6 independent queue controls, owner manual start, agent recommendation vs exact reorder, safe shelving and stale CAS',async()=>{
 const env={DB:new D1()},p='github:123';ok(await call(env,'register_project',repo));
 const observation={project_id:p,source_id:repo.source_id,observed_at:ts(),source_ref:'Fixture actual issue source',issues:[1,2,3].map(n=>({number:n,title:'Issue '+n,description:'Exact verified scope',url:repo.source_url+'/issues/'+n,state:'open',owner_authorized:n!==3,...(n!==3?{authority_ref:'Exact owner approval '+n}:{})}))};
 let q=ok(await call(env,'observe_issue_library',observation)),counter=0;
 const owner=async(action,extra={})=>{let a={project_id:p,expected_revision:q.revision,operation_id:'owner-'+(++counter),reason:'Explicit owner fixture action',action,...extra};let r=await browser(env,'/api/issue-queue',a);q=ok(await call(env,'get_issue_queue',{project_id:p}));return r};
 assert.equal((await owner('enqueue',{issue_key:'GH-3'})).status,409);assert.equal((await owner('enqueue',{issue_key:'GH-1'})).status,200);assert.equal((await owner('enqueue',{issue_key:'GH-2'})).status,200);
 const agent=async(name,extra={})=>{const a={project_id:p,expected_revision:q.revision,operation_id:'agent-'+(++counter),source_ref:'Verified source',reason:'Fixture operation',...extra};const r=await call(env,name,a);q=ok(await call(env,'get_issue_queue',{project_id:p}));return r};
 bad(await agent('auto_order_issue_queue',{order:['GH-2','GH-1']}));ok(await agent('recommend_issue_order',{order:['GH-2','GH-1']}));assert.deepEqual(q.queue,['GH-1','GH-2']);
 assert.equal((await owner('settings',{auto_implementation:false,auto_order:false})).status,200);assert.equal(q.auto_implementation,false);assert.equal(q.auto_order,false);
 bad(await agent('select_next_issue',{issue_key:'GH-1',worker_ref:'worker'}));
 assert.equal((await owner('settings',{auto_implementation:false,auto_order:true})).status,200);ok(await agent('auto_order_issue_queue',{order:['GH-2','GH-1']}));assert.deepEqual(q.queue,['GH-2','GH-1']);assert.equal(q.auto_implementation,false);
 assert.equal((await owner('settings',{auto_implementation:true,auto_order:true})).status,200);assert.equal(q.auto_order,true);assert.equal(q.auto_implementation,true);
 assert.equal((await owner('settings',{auto_implementation:false,auto_order:true})).status,200);assert.equal((await owner('reorder',{order:['GH-1','GH-2']})).status,200);
 assert.equal((await owner('start',{issue_key:'GH-2'})).status,200);assert.equal(q.start_key,'GH-2');
 const before=q.revision;assert.equal((await browser(env,'/api/issue-queue',{project_id:p,expected_revision:before-1,operation_id:'stale',reason:'Stale owner update',action:'reorder',order:['GH-2','GH-1']})).status,409);
 env.DB.db.prepare("UPDATE projects SET desired='shelved' WHERE id=?").run(p);bad(await agent('select_next_issue',{issue_key:'GH-2',worker_ref:'worker'}));assert.equal(q.blocked_reason,'Project Shelved');
 env.DB.db.prepare("UPDATE projects SET desired='available' WHERE id=?").run(p);bad(await agent('select_next_issue',{issue_key:'GH-1',worker_ref:'worker'}));
 const res=ok(await agent('select_next_issue',{issue_key:'GH-2',worker_ref:'worker'})).receipt.after.reservation;assert.equal(res.issue_key,'GH-2');assert.equal(q.start_key,null);
 ok(await agent('reconcile_queue_dispatch',{issue_key:'GH-2',worker_ref:'worker',task_id:res.task_id,no_worker_verified:true}));assert.equal(q.reservation.task_id,res.task_id);assert.equal(q.reservation.operation_id,res.operation_id);
});

test('1.6 split broad intake preserves original and private bytes; individually exact pending drafts coexist with existing PM gate',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()},id='sites:'+site.source_id;ok(await call(env,'register_project',site));
 const scope={kind:'site_review',candidate:'exact-fixture-site-candidate',gate:'PM Testing',title:'Current Site Candidate'};
 const current=ok(await call(env,'publish_review_gate',{project_id:id,expected_revision:0,scope,showcase:{...showcase(scope.candidate),links:[{kind:'app',label:'Open Synthetic Site',url:site.source_url,source_ref:'Exact synthetic Site'}]},title:'Current PM Review',detail:'Current work intact',source_ref:'Exact synthetic current work',observed_at:ts()}));
 const stage=(await browser(env,'/api/issue-prepare',{project_id:id,expected_revision:0,request_text:'Broad owner scope one and two',idempotency_key:'split-fixture',files:[attPNG]})).body;
 assert.equal((await rawUpload(env,stage.set_id,stage.files[0].id,ATT_PNG)).body.verified,true);assert.equal((await browser(env,'/api/issue-submit',{request_id:stage.set_id})).status,200);
 const claim={request_id:stage.set_id,claim_token:'split-claim'};ok(await call(env,'claim_issue_request',claim));
 const split={...claim,source_ref:'Explicit split of owner scope',children:[{key:'one',request_text:'Exact child scope one'},{key:'two',request_text:'Exact child scope two'}]};
 const s=ok(await call(env,'split_issue_request',split));assert.equal(s.children.length,2);assert.equal(ok(await call(env,'split_issue_request',split)).duplicate,true);bad(await call(env,'split_issue_request',{...split,children:[...split.children,{key:'three',request_text:'Unapproved third'}]}));
 const rows=(await work(env)).issue_requests,parent=rows.find(x=>x.id===stage.set_id);assert.equal(parent.request_text,'Broad owner scope one and two');assert.equal(parent.split_parent,true);assert.equal(parent.files[0].sha256,attPNG.sha256);assert.equal(ok(await call(env,'list_requests')).issue_requests.some(x=>x.id===parent.id),false);
 const gates=[];
 for(const x of s.children){const child=rows.find(r=>r.id===x.child_id);assert.equal(child.parent_request_id,parent.id);assert.equal(child.files[0].sha256,parent.files[0].sha256);let c={request_id:child.id,claim_token:'claim-'+x.child_key};ok(await call(env,'claim_issue_request',c));const b=ok(await call(env,'read_issue_request_file_chunk',{...c,file_id:child.files[0].id,index:0}));assert.deepEqual(Buffer.from(b.base64,'base64'),ATT_PNG);gates.push({child,gate:ok(await call(env,'publish_issue_request_draft',{...c,title:'Child '+x.child_key,body:child.request_text,source_ref:'Exact draft of child'}))});}
 assert.equal((await work(env)).projects[0].gates.length,3);assert.ok((await work(env)).projects[0].gates.find(g=>g.id===current.decision_id));bad(await call(env,'publish_review_gate',{project_id:id,expected_revision:0,scope:{...scope,candidate:'different'},title:'Second PM',detail:'No duplicate PM',source_ref:'Fixture',observed_at:ts()}));
 for(const {child,gate} of gates){const exact=(await work(env)).projects[0].gates.find(g=>g.id===gate.decision_id).scope;assert.equal((await browser(env,'/api/approval',{project_id:id,decision_id:gate.decision_id,scope:exact,confirmed:true})).status,200);
 const w=ok(await call(env,'record_site_work_issue',{request_id:child.id,decision_id:gate.decision_id,candidate:exact.candidate,source_ref:'Verified independent Site issue'}));assert.equal(w.state,'queued');}
 const q=ok(await call(env,'get_issue_queue',{project_id:id}));assert.equal(q.queue.length,2);assert.equal(q.blocked_reason,'Unresolved Review');assert.equal((await work(env)).projects[0].gates.length,1);
});

test('1.6 changed GitHub scope cannot inherit old owner authority or exact approved intake receipt',async()=>{
 const env={DB:new D1()},p=pid;ok(await call(env,'register_project',repo));const s=(await browser(env,'/api/issue-prepare',{project_id:p,expected_revision:0,request_text:'Owner approved fixture scope',idempotency_key:'scope-change',files:[]})).body;
 assert.equal((await browser(env,'/api/issue-submit',{request_id:s.set_id})).status,200);const claim={request_id:s.set_id,claim_token:'exact-scope-change'};ok(await call(env,'claim_issue_request',claim));const g=ok(await call(env,'publish_issue_request_draft',{...claim,title:'Owner Scope',body:'Original exact body',source_ref:'Verified owner request'}));
 const scope=(await work(env)).projects[0].gates[0].scope;assert.equal((await browser(env,'/api/approval',{project_id:p,decision_id:g.decision_id,scope,confirmed:true})).status,200);
 ok(await call(env,'record_issue_request_created',{request_id:s.set_id,decision_id:g.decision_id,issue_number:45,issue_url:repo.source_url+'/issues/45',source_ref:'Exact verified GitHub issue creation'}));
 let q=ok(await call(env,'get_issue_queue',{project_id:p})),item=q.library.find(x=>x.key==='GH-45');assert.equal(item.eligible,true);assert.deepEqual(q.queue,['GH-45']);
 const observe=async(title,description,authority)=>{await new Promise(r=>setTimeout(r,3));return ok(await call(env,'observe_issue_library',{project_id:p,source_id:repo.source_id,observed_at:ts(),source_ref:'Actual verified source observation',issues:[{number:45,title,description,url:repo.source_url+'/issues/45',state:'open',...(authority?{owner_authorized:true,authority_ref:authority}:{})}]}))};
 q=await observe(item.title,item.description);assert.equal(q.library.find(x=>x.key==='GH-45').eligible,true);
 q=await observe(item.title,'Third party changed unapproved scope');assert.equal(q.library.find(x=>x.key==='GH-45').eligible,false);
 bad(await call(env,'select_next_issue',{project_id:p,expected_revision:q.revision,operation_id:'unapproved-change',issue_key:'GH-45',worker_ref:'fixture-worker',source_ref:'Unverified changed scope',reason:'Must not dispatch'}));
 q=await observe('New verified owner title','New exact body','Fresh exact owner approval receipt');assert.equal(q.library.find(x=>x.key==='GH-45').eligible,true);
 q=await observe('New verified owner title','Third party edit again');assert.equal(q.library.find(x=>x.key==='GH-45').eligible,false);
});

test('1.6.1 independent intake drafts: owner feedback atomically retires only A, preserves exact source/attachments, and revised approval creates once',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()},p=pid;ok(await call(env,'register_project',repo));
 ok(await call(env,'observe_project',{project_id:p,expected_revision:0,workflow:'waiting',source_kind:'github',source_ref:'Exact synthetic selected issue',summary:'Existing PM fixture',observed_at:ts(),evidence:{issue,pr,checks}}));
 const pmScope={kind:'pr_showcase',merge_after_pm:true,candidate:'current-pm-fixture',gate:'PM Testing',title:'Current PM root',issue_number:7,issue_url:issue.url,pr_number:8,pr_url:pr.url,pr_head:pr.head};
 const pm=ok(await call(env,'publish_review_gate',{project_id:p,expected_revision:1,scope:pmScope,showcase:showcase(pmScope.candidate),title:'Existing PM',detail:'Existing exact PM',source_ref:'Verified independent PM fixture',observed_at:ts()}));
 const make=async(key,files)=>{const stage=(await browser(env,'/api/issue-prepare',{project_id:p,expected_revision:1,request_text:'Original owner scope '+key,idempotency_key:'feedback-'+key,files})).body;if(files.length)assert.equal((await rawUpload(env,stage.set_id,stage.files[0].id,ATT_PNG)).body.verified,true);assert.equal((await browser(env,'/api/issue-submit',{request_id:stage.set_id})).status,200);const claim={request_id:stage.set_id,claim_token:'original-'+key};ok(await call(env,'claim_issue_request',claim));const gate=ok(await call(env,'publish_issue_request_draft',{...claim,title:'Draft '+key,body:'Exact original body '+key,source_ref:'Original verified draft '+key}));const scope=(await work(env)).projects[0].gates.find(g=>g.id===gate.decision_id).scope;return {stage,claim,gate,scope}};
 const a=await make('A',[attPNG]),b=await make('B',[]),original=env.DB.db.prepare('SELECT * FROM issue_requests WHERE id=?').get(a.stage.set_id),originalGate=env.DB.db.prepare('SELECT * FROM gates WHERE id=?').get(a.gate.decision_id),otherBefore=env.DB.db.prepare('SELECT * FROM gates WHERE id IN (?,?) ORDER BY id').all(pm.decision_id,b.gate.decision_id);
 const src={project_id:p,request_id:a.stage.set_id,decision_id:a.gate.decision_id,scope:a.scope,feedback:'Please change only A to exact revised scope.'};
 assert.equal((await browser(env,'/api/issue-draft-feedback',{...src,scope:b.scope})).status,409);assert.equal((await browser(env,'/api/issue-draft-feedback',{...src,request_id:b.stage.set_id})).status,409);assert.equal((await request(env,'/api/issue-draft-feedback',src,{Origin:'https://evil.test'})).status,403);
 assert.equal((await request(env,'/api/issue-draft-feedback',src,{'oai-authenticated-user-id':'other-owner',Origin:ORIGIN})).status,404);
 const [f1,f2]=await Promise.all([browser(env,'/api/issue-draft-feedback',src),browser(env,'/api/issue-draft-feedback',src)]);assert.equal(f1.status,200,JSON.stringify(f1));assert.equal(f2.status,200,JSON.stringify(f2));assert.equal(f1.body.feedback_id,f2.body.feedback_id);
 const fb=f1.body.feedback_id;assert.equal((await browser(env,'/api/issue-draft-feedback',{...src,feedback:'Conflicting feedback'})).status,409);
 assert.equal((await browser(env,'/api/approval',{project_id:p,decision_id:a.gate.decision_id,scope:a.scope,confirmed:true})).status,409);
 bad(await call(env,'record_issue_request_created',{request_id:a.stage.set_id,decision_id:a.gate.decision_id,issue_number:90,issue_url:repo.source_url+'/issues/90',source_ref:'No old draft authority'}));
 assert.deepEqual(env.DB.db.prepare('SELECT * FROM issue_requests WHERE id=?').get(a.stage.set_id),original);
 assert.deepEqual(env.DB.db.prepare('SELECT * FROM gates WHERE id IN (?,?) ORDER BY id').all(pm.decision_id,b.gate.decision_id),otherBefore);
 const f=ok(await call(env,'list_requests')).issue_draft_feedback[0];assert.equal(f.id,fb);assert.equal(f.source_draft.detail,originalGate.detail);assert.equal(f.source_draft.request_text,original.request_text);assert.equal(f.source_draft.attachment_manifest_digest,JSON.parse(original.outcome).manifest_digest);
 assert.equal(ok(await call(env,'list_requests',{}, {'oai-authenticated-user-id':'other-owner'})).issue_draft_feedback.length,0);
 const c={feedback_id:fb,claim_token:'rev-claim'};bad(await call(env,'claim_issue_request',a.claim));const got=ok(await call(env,'claim_issue_draft_feedback',c));assert.equal(got.request.id,a.stage.set_id);assert.equal(got.request.files[0].sha256,attPNG.sha256);bad(await call(env,'claim_issue_draft_feedback',{...c,claim_token:'other-claim'}));
 const chunk=ok(await call(env,'read_issue_draft_feedback_file_chunk',{...c,file_id:a.stage.files[0].id,index:0}));assert.deepEqual(Buffer.from(chunk.base64,'base64'),ATT_PNG);bad(await call(env,'read_issue_draft_feedback_file_chunk',{...c,file_id:a.stage.files[0].id,index:0,claim_token:'wrong'}));
 const revision={...c,title:'Revised Draft A',body:'Exact revised body A',source_ref:'Verified owner feedback addressed'};
 const [one,two]=await Promise.all([call(env,'publish_revised_issue_draft',revision),call(env,'publish_revised_issue_draft',revision)]);const rev=ok(one);assert.equal(ok(two).decision_id,rev.decision_id);assert.equal(rev.revision,2);assert.notEqual(rev.scope.candidate,a.scope.candidate);assert.equal(rev.scope.draft_parent_decision,a.gate.decision_id);assert.equal(rev.scope.draft_feedback_id,fb);assert.equal(rev.scope.request_digest,a.scope.request_digest);
 bad(await call(env,'publish_revised_issue_draft',{...revision,body:'Unapproved mutated retry'}));bad(await call(env,'read_issue_draft_feedback_file_chunk',{...c,file_id:a.stage.files[0].id,index:0}));
 const after=env.DB.db.prepare('SELECT * FROM issue_requests WHERE id=?').get(a.stage.set_id);assert.equal(after.request_text,original.request_text);assert.equal(after.request_digest,original.request_digest);assert.equal(after.gate_id,rev.decision_id);assert.equal(JSON.parse(after.outcome).manifest_digest,JSON.parse(original.outcome).manifest_digest);
 const old=env.DB.db.prepare('SELECT * FROM gates WHERE id=?').get(a.gate.decision_id);assert.equal(old.detail,originalGate.detail);assert.equal(old.scope,originalGate.scope);assert.equal(old.state,'superseded');
 assert.equal((await browser(env,'/api/approval',{project_id:p,decision_id:a.gate.decision_id,scope:a.scope,confirmed:true})).status,409);assert.equal((await browser(env,'/api/approval',{project_id:p,decision_id:rev.decision_id,scope:a.scope,confirmed:true})).status,409);
 const approval={project_id:p,decision_id:rev.decision_id,scope:rev.scope,confirmed:true};const accepted=await Promise.all([browser(env,'/api/approval',approval),browser(env,'/api/approval',approval)]);assert.equal(accepted.filter(x=>x.status===200).length,2);assert.equal(accepted.filter(x=>x.body.duplicate).length,1);
 const real={request_id:a.stage.set_id,decision_id:rev.decision_id,issue_number:90,issue_url:repo.source_url+'/issues/90',source_ref:'Synthetic actual issue receipt'};assert.equal(ok(await call(env,'record_issue_request_created',real)).state,'issue_created');assert.equal(ok(await call(env,'record_issue_request_created',real)).duplicate,true);bad(await call(env,'record_issue_request_created',{...real,issue_number:91,issue_url:repo.source_url+'/issues/91'}));
 const final=(await work(env));assert.deepEqual(new Set(final.projects[0].gates.map(g=>g.id)),new Set([pm.decision_id,b.gate.decision_id]));assert.equal(final.issue_draft_feedback[0].revised_gate_id,rev.decision_id);assert.equal(ok(await call(env,'list_requests')).issue_draft_feedback.length,0);
 assert.deepEqual(env.DB.db.prepare('SELECT * FROM gates WHERE id IN (?,?) ORDER BY id').all(pm.decision_id,b.gate.decision_id),otherBefore);
});

test('1.6.1 exact owner feedback versus approval races, direct draft revision lineage and same-project PM coexistence',async()=>{
 const env={DB:new D1()},p=pid;ok(await call(env,'register_project',repo));
 const direct=async(key)=>{const scope={kind:'issue_draft',candidate:'direct-'+key,gate:'Issue Draft Approval',title:'Direct '+key};const g=ok(await call(env,'publish_review_gate',{project_id:p,expected_revision:0,scope,title:scope.title,detail:'Exact original direct draft '+key,source_ref:'Direct owner request evidence',observed_at:ts()}));return {g,scope}};
 const a=await direct('A'),b=await direct('B'),args={project_id:p,decision_id:a.g.decision_id,scope:a.scope,feedback:'Revise direct A'},approval={project_id:p,decision_id:a.g.decision_id,scope:a.scope,confirmed:true};
 const outputs=await Promise.all([browser(env,'/api/issue-draft-feedback',args),browser(env,'/api/approval',approval)]);assert.equal(outputs.filter(x=>x.status===200).length,1);assert.equal(outputs.filter(x=>x.status===409).length,1);
 const c=await direct('C'),feedback={project_id:p,decision_id:c.g.decision_id,scope:c.scope,feedback:'Fresh direct feedback',owner_authored:true,explicit_feedback:true,source_ref:'Exact owner message direct C',observed_at:ts()};
 bad(await call(env,'record_issue_draft_chat_feedback',{...feedback,owner_authored:false}));const fb=ok(await call(env,'record_issue_draft_chat_feedback',feedback));assert.equal(ok(await call(env,'record_issue_draft_chat_feedback',feedback)).duplicate,true);
 const claim={feedback_id:fb.feedback_id,claim_token:'direct-claim'};const read=ok(await call(env,'claim_issue_draft_feedback',claim));assert.equal(read.request,null);assert.equal(read.source_draft.detail,'Exact original direct draft C');
 bad(await call(env,'read_issue_draft_feedback_file_chunk',{...claim,file_id:'not-a-file',index:0}));
 const result=ok(await call(env,'publish_revised_issue_draft',{...claim,title:'Direct C Revised',body:'New exact direct draft',source_ref:'Verified direct owner feedback'}));
 assert.equal(result.revision,2);assert.equal(result.scope.issue_request_id,undefined);assert.equal(result.scope.draft_parent_decision,c.g.decision_id);
 bad(await call(env,'record_owner_chat_approval',{project_id:p,decision_id:c.g.decision_id,scope:c.scope,confirmed:true,owner_authored:true,explicit_approval:true,source_ref:'Obsolete direct approval',observed_at:ts()}));
 assert.equal((await browser(env,'/api/approval',{project_id:p,decision_id:result.decision_id,scope:result.scope,confirmed:true})).status,200);
 assert.ok((await work(env)).projects[0].gates.find(g=>g.id===b.g.decision_id));
});

test('1.6.1 migration is append-only and Site revised draft may record only current exact SWI once',async()=>{
 const env={DB:new D1(),BOARDS:new FixtureR2()},p='sites:'+site.source_id;ok(await call(env,'register_project',site));
 const stage=(await browser(env,'/api/issue-prepare',{project_id:p,expected_revision:0,request_text:'Owner exact Site scope',idempotency_key:'site-revise',files:[attPNG]})).body;assert.equal((await rawUpload(env,stage.set_id,stage.files[0].id,ATT_PNG)).body.verified,true);assert.equal((await browser(env,'/api/issue-submit',{request_id:stage.set_id})).status,200);
 const claim={request_id:stage.set_id,claim_token:'site-revise-original'};ok(await call(env,'claim_issue_request',claim));const initial=ok(await call(env,'publish_issue_request_draft',{...claim,title:'Site Revision One',body:'Original exact Site draft',source_ref:'Fixture original draft'})),scope=(await work(env)).projects[0].gates[0].scope;
 const db=env.DB.db;db.exec('DROP TABLE issue_draft_feedback');const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name),snapshot=()=>tables.map(n=>[n,db.prepare('SELECT * FROM "'+n+'" ORDER BY rowid').all()]);const original=snapshot();db.exec(readFileSync(new URL('../drizzle/0010_issue_draft_feedback.sql',import.meta.url),'utf8'));assert.deepEqual(snapshot(),original);
 const f=await browser(env,'/api/issue-draft-feedback',{project_id:p,request_id:stage.set_id,decision_id:initial.decision_id,scope,feedback:'Revise only Site draft.'});assert.equal(f.status,200);
 const c={feedback_id:f.body.feedback_id,claim_token:'site-revision-claim'};ok(await call(env,'claim_issue_draft_feedback',c));const v=ok(await call(env,'publish_revised_issue_draft',{...c,title:'Site Revision Two',body:'New exact Site draft',source_ref:'Verified exact feedback addressed'}));assert.equal(v.revision,2);
 bad(await call(env,'record_site_work_issue',{request_id:stage.set_id,decision_id:initial.decision_id,candidate:scope.candidate,source_ref:'Old unsafe fixture'}));
 assert.equal((await browser(env,'/api/approval',{project_id:p,decision_id:v.decision_id,scope:v.scope,confirmed:true})).status,200);
 const args={request_id:stage.set_id,decision_id:v.decision_id,candidate:v.scope.candidate,source_ref:'Synthetic exact Site receipt'};const w=ok(await call(env,'record_site_work_issue',args));assert.equal(w.id,'SWI-'+stage.set_id);assert.equal(ok(await call(env,'record_site_work_issue',args)).duplicate,true);assert.equal(ok(await call(env,'list_requests')).site_work_issues.length,1);
 const q=ok(await call(env,'get_issue_queue',{project_id:p}));assert.deepEqual(q.queue,[w.id]);const restored=await artifact(env,'/api/issue-artifact/'+stage.set_id+'/'+stage.files[0].id);assert.deepEqual(Buffer.from(await restored.arrayBuffer()),ATT_PNG);
});
