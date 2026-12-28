'use strict';
const $=id=>document.getElementById(id),detail=$('detail'),groups=$('groups'),notice=$('notice'),shelf=$('shelf'),evidence=$('evidence-dialog'),approval=$('approval-dialog');
let data={projects:[]},selected=null,query='',mobileDetail=false,shelfOpen=false,unknownOpen=false,verificationOpen=null,noticeTimer,noticeRequired=false,refreshing=null,lastSuccessfulRead=null,noticeRequests=new Map(),attentionTarget=null, mobileScreen='projects',deskReview=null,deskReviewDialog=null,deskReviewKey=null,lastInboxKey='',lastActivityKey='',returnDeskEvidence=null,draftReturn=null;
const dt=x=>x?new Date(x).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC':'';
function el(t,v,c){const n=document.createElement(t);if(v!==undefined)n.textContent=v;if(c)n.className=c;return n}
function ref(n,r){n.dataset.ref=r;return n}
function button(v,action,cls='',id){const n=el('button',v,cls);n.type='button';n.onclick=action;if(id)ref(n,id);return n}
function link(text,url){const n=el('a',text,'quiet');n.href=url;n.target='_blank';n.rel='noopener noreferrer';return n}
function status(p){return {working:['Actively Working','working'],needs_me:['Attention','needs'],waiting:['Waiting','waiting'],completed:['Completed','completed'],shelved:['Shelved','shelf'],paused:['Paused','shelf'],verification_pending:['Verification Pending','verification'],unverified:['No Verified Status','unknown']}[p.status]||['Verification Pending','verification']}
function group(p){return status(p)[1]}
function noticeHide(){if(noticeRequired||notice.contains(document.activeElement)){noticeTimer=setTimeout(noticeHide,800);return}notice.classList.add('notice-idle');notice.setAttribute('aria-hidden','true')}
function show(msg,undo=null,required=false){clearTimeout(noticeTimer);noticeRequired=required;notice.replaceChildren(el('span',msg));notice.classList.remove('notice-idle');notice.setAttribute('aria-hidden','false');if(undo)notice.append(button('Undo',async()=>{try{await api('/api/undo',{request_id:undo});await refresh();show('Undo Requested.')}catch(e){show(e.message,null,true)}}));else if(required)notice.append(button('Dismiss',()=>{noticeRequired=false;noticeHide()}));if(!required)noticeTimer=setTimeout(noticeHide,5000)}
async function api(url,body){const r=await fetch(url,{signal:AbortSignal.timeout(12000),...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});let b;try{b=await r.json()}catch{throw Error('Could not verify server response.')}if(!r.ok)throw Error(b.error||'Request failed.');if(body!==undefined&&refreshing)await refreshing;return b}
const pendingGates=p=>p.gates|| (p.gate?[p.gate]:[]),gateById=(p,id)=>pendingGates(p).find(g=>g.id===id),withGate=(p,g)=>({...p,gate:g});
const pendingAttention=p=>(p.attention||[]).filter(a=>a.state==='pending'),respondedAttention=p=>(p.attention||[]).filter(a=>a.state==='responded');
function taskSummary(p){const list=p.tasks||[],live=list.filter(t=>t.verification==='verified'),stale=list.length-live.length;return live.length?live[0].summary+(live.length>1?' · +'+(live.length-1)+' more':'')+(stale?' · '+stale+' awaiting verification':''):stale?'Task activity awaiting verification':null}
function row(p){const [label,g]=status(p),b=button('',()=>{selectDeskProject(p.id)},'row'+(selected===p.id?' active':''),'row-'+p.id);b.setAttribute('aria-current',String(selected===p.id));let texts=el('div');texts.append(el('strong',p.name),el('small',p.gate?.title||pendingAttention(p)[0]?.title||taskSummary(p)||p.observation?.summary||'No work observation recorded'));if(respondedAttention(p).length)texts.append(el('small','Response Recorded · Awaiting Agent Review','task-row-summary'));let m=p.transition?(p.transition.kind==='shelve'?'Shelving…':'Unshelving…'):label;if(p.desired==='shelved'&&p.status==='needs_me')m='Shelved · Attention';if(!p.transition&&p.status==='working'&&p.desired==='shelved')m='Working · Shelved';b.append(texts);if(p.transition||m!==label)b.append(el('span',m,'row-meta '+(g==='needs'?'need':'')));return b}
const lanes=[['needs','Attention'],['working','Actively Working'],['waiting','Waiting'],['completed','Completed'],['shelf','Shelved Projects'],['verification','Verification Pending'],['unknown','No Verified Status']];
function buildLane(k,title){const list=data.projects.filter(p=>group(p)===k&&(!query||[p.name,p.source,p.observation?.summary,p.gate?.title,...(p.attention||[]).map(a=>a.title),taskSummary(p)].some(x=>x?.toLowerCase().includes(query))));if(['shelf','unknown','verification'].includes(k)){let d=ref(el('details',undefined,'shelf-list'+(k==='unknown'?' exceptional-list':'')),k+'-list');d.open=query!==''||(k==='shelf'?shelfOpen:k==='unknown'?unknownOpen:(verificationOpen??list.some(p=>p.tasks?.some(t=>t.verification==='pending'))));d.append(el('summary',title+' · '+list.length));d.ontoggle=()=>{if(!query&&d.isConnected){if(k==='shelf')shelfOpen=d.open;else if(k==='unknown')unknownOpen=d.open;else verificationOpen=d.open}};if(list.length){let r=el('div',undefined,'rows');list.forEach(p=>r.append(row(p)));d.append(r)}else d.append(el('div','No Projects Here.','empty'));return d}let s=ref(el('section',undefined,'group'),'group-'+k),h=el('div',undefined,'group-head');h.append(el('span',undefined,'dot '+k),el('h3',title));s.append(h);s.hidden=!list.length;if(list.length){let r=el('div',undefined,'rows');list.forEach(p=>r.append(row(p)));s.append(r)}return s}
function renderList(only=null){for(const [k,title] of lanes){const id=['shelf','verification','unknown'].includes(k)?k+'-list':'group-'+k,old=groups.querySelector('[data-ref="'+id+'"]');if(old){if(!only||only.has(k))old.replaceWith(buildLane(k,title))}else groups.append(buildLane(k,title))}groups.querySelector('.search-empty')?.remove();if(query&&!groups.querySelector('.row'))groups.prepend(el('p','No Matching Projects.','empty search-empty'))}
function item(title,cls='detail-item'){const e=el('section',undefined,cls);if(title)e.append(el('h3',title));return e}
function bindCopy(b,id,s){b.textContent=id;b.setAttribute('aria-label','Copy Decision ID '+id);s.textContent='';b.onclick=async()=>{try{await navigator.clipboard.writeText(id);s.textContent='Copied.'}catch{s.textContent='Clipboard unavailable.'}}}
const md=(source,copy=false)=>window.WorkbenchMarkdown.block(source,copy);
function scopeValue(label,value){
 const raw=String(value??''),row=el('div',undefined,'scope-value');row.append(el('span',label+':','scope-label'));
 if(raw.length<=34){row.append(el('span',raw,'scope-short'));return row}
 const compact=el('code',raw.slice(0,12)+'…'+raw.slice(-8),'scope-compact');compact.title=raw;row.append(compact);
 row.append(window.WorkbenchMarkdown.copyButton(raw,'Copy '+label));return row;
}
function resetEvidence(){$('evidence-scope').open=false;$('pm-approve-button').disabled=false;$('pm-feedback-button').disabled=false;$('desk-review-context').hidden=true;$('desk-review-jumps').hidden=true;$('desk-review-jumps').replaceChildren();for(const id of ['evidence-decision','evidence-decision-scope','evidence-record-title','evidence-github-link','evidence-pr-summary','evidence-checks','evidence-comments','evidence-showcase','pm-feedback-button','pm-approve-button'])$(id).hidden=true;for(const id of ['evidence-comment-list','evidence-file-list','evidence-check-list','evidence-decision-scope','evidence-source','evidence-showcase'])$(id).replaceChildren();$('evidence-files').open=false}
function openEvidence(type,p,inDesk=false){if(type==='gate'&&!inDesk&&p.gate?.scope?.kind==='issue_draft'){openDraftReview(p,p.gate,'projects');return}if(!inDesk&&deskReviewDialog?.open)closeDeskReview();resetEvidence();let o=type==='gate'?p.gate:p.evidence[type];if(!o)return;$('evidence-title').textContent={gate:o.title,issue:'GitHub Issue #'+o.number,pr:'GitHub PR #'+o.number,checks:'GitHub Checks',site:'Site Evidence'}[type];window.WorkbenchMarkdown.replace($('evidence-description'),o.description||o.detail||'',true);$('evidence-description').hidden=!!(type==='gate'&&o.showcase);$('evidence-source').append(el('span',type==='gate'?o.source_ref:'Observed'),el('time',dt(o.observed_at)));$('evidence-disclosure').textContent='';$('evidence-scope').open=type!=='gate';
 if(type==='gate'){const ctx=$('desk-review-context');ctx.hidden=false;ctx.textContent=[p.name,o.scope.issue_number?'Issue #'+o.scope.issue_number:null,o.scope.gate].filter(Boolean).join(' · ');if(inDesk){const jumps=$('desk-review-jumps');for(const [key,label] of [['issue','Issue Details'],['pr','PR Details'],['checks','Check Details']])if(p.evidence[key])jumps.append(button(label,()=>{closeDeskReview();returnDeskEvidence={projectId:p.id,decisionId:o.id};openEvidence(key,p)}));jumps.hidden=!jumps.childElementCount;} $('evidence-decision').hidden=false;$('evidence-decision-scope').hidden=false;bindCopy($('evidence-decision-id'),o.id,$('decision-copy-status'));for(const [label,val] of [[o.scope.pr_head===o.scope.candidate?'Candidate / PR Head':'Candidate',o.scope.candidate],['Gate',o.scope.gate],...(!o.showcase?[[o.scope.kind==='site_review'?'Review':o.scope.source_kind==='sites'?'Site Work Issue':'Issue',o.scope.issue_number?'#'+o.scope.issue_number:o.scope.title]]:[]),...(o.scope.pr_number?[...(!o.showcase?[['PR','#'+o.scope.pr_number]]:[]),...(o.scope.pr_head===o.scope.candidate?[]:[['PR Head',o.scope.pr_head]])]:[])])$('evidence-decision-scope').append(scopeValue(label,val))}
 if(type==='gate'&&o.showcase_required)renderShowcase(p,o);
 if(type==='gate'&&!o.showcase_required&&!o.candidate_changed){const a=$('pm-approve-button');a.hidden=false;a.onclick=()=>{evidence.close();requestApproval(p,inDesk)};if(o.scope.kind==='issue_draft'){const feedback=$('pm-feedback-button');feedback.hidden=false;feedback.onclick=()=>{pmTarget={p,g:o,inDesk:true,draft:true};$('pm-feedback-context').textContent=p.name+' · '+o.id+' · Draft Revision '+(o.scope.draft_revision||1);$('pm-feedback-text').value='';$('pm-feedback-error').textContent='';evidence.close();pmFeedback.showModal()};}}
 if(type==='gate'&&!o.showcase_required&&o.attachments?.files?.length){const section=$('evidence-showcase');section.hidden=false;renderGateFiles(section,o);}
 if(type==='gate'&&o.scope.kind==='issue_draft'&&o.scope.draft_revision){const section=$('evidence-showcase');section.hidden=false;const f=(data.issue_draft_feedback||[]).find(x=>x.id===o.scope.draft_feedback_id);section.append(el('h3','Draft Revision '+o.scope.draft_revision));if(f){const lineage=el('details',undefined,'draft-lineage');lineage.append(el('summary','Previous Draft And Feedback'),el('p','Previous Decision: '+(f.gate_id||f.source_draft.decision_id)),el('strong','Owner Feedback'),md(f.feedback,true),el('strong','Previous Exact Draft'),md(f.source_draft.detail,true),scopeValue('Previous Candidate',f.candidate));section.append(lineage)}}
 if(type==='gate'&&o.scope.issue_request_id){const request=(data.issue_requests||[]).find(x=>x.id===o.scope.issue_request_id);if(request?.files?.length){const section=$('evidence-showcase');section.hidden=false;section.append(el('h3','Private Request Attachments'));for(const f of request.files)section.append(attachmentCard(f,'/api/issue-artifact/'+encodeURIComponent(request.id)+'/'+encodeURIComponent(f.id),false));}}
 if(o.title&&type!=='gate'){$('evidence-record-title').hidden=false;$('evidence-record-title').textContent=o.title}if(o.url){const a=$('evidence-github-link');a.hidden=false;a.href=o.url;a.textContent=type==='site'?'Open Verified Site':'Open GitHub Record'}
 if(o.comments?.length){$('evidence-comments').hidden=false;for(const c of o.comments){let li=el('li');li.append(el('strong',c.author),el('time',dt(c.observed_at)),md(c.body,true));$('evidence-comment-list').append(li)}}
 if(type==='pr'){$('evidence-pr-summary').hidden=false;$('evidence-line-count').replaceChildren(el('strong','+'+o.additions,'added'),el('strong','−'+o.deletions,'removed'));$('evidence-files').querySelector('summary').textContent='Changed Files ('+o.files.length+')';for(const f of o.files){let li=el('li');li.append(el('span',f.path),el('small','+'+f.additions+' / −'+f.deletions));$('evidence-file-list').append(li)}}
 if(type==='checks'){$('evidence-checks').hidden=false;$('evidence-check-scope').replaceChildren(el('div','Stage: '+o.stage),scopeValue('Head',o.head));for(const c of o.checks){let li=el('li');li.append(el('strong',c.name),el('span',c.status,'check-status'),md(c.detail,true));$('evidence-check-list').append(li)}}if(inDesk)showDeskDialog(evidence,p,o.id);else evidence.showModal();$('evidence-scroll').scrollTop=0}

const stageNames={issue_draft:'Issue Draft / Gate 1',selected:'Issue Selected',planning:'Planning',implementation:'Implementation',qa:'QA',showcase:'Showcase Preparation',pm_testing:'PM Testing',independent_review:'Independent Review / CI',merge_ready:'Merge Review',merged:'Merged',release_ready:'Release Review',deployed:'Deployed',completed:'Delivered'};
let pmTarget=null;
const pmFeedback=$('pm-feedback-dialog');
function renderShowcase(p,g){
 const section=$('evidence-showcase');section.hidden=false;
 if(!g.showcase){section.append(el('p','Verified Showcase not attached. This candidate cannot be approved until Agent publishes its exact testing evidence.','error'));return}
 const v=g.showcase;section.append(el('p',v.delivery_version,'meta'));
 const links=el('div',undefined,'showcase-links');v.links.forEach(x=>links.append(link(x.kind==='artifact'?x.label+' (External Link Only)':x.label,x.url)));section.append(links);
 for(const [name,items] of [['Changes',v.changes],['What To Test',v.what_to_test]]){if(!items?.length&&name!=='Exclusions')continue;const ul=el('ul',undefined,'showcase-list');(items.length?items:['None reported']).forEach(x=>{const li=el('li');li.append(md(x));ul.append(li)});section.append(el('h3',name),ul)}

 if(v.attachments?.files?.length)renderGateFiles(section,g);const specifics=el('div',undefined,'showcase-specifics');$('evidence-decision-scope').append(specifics);for(const [name,items] of [['Verified Checks',v.checks],['Exclusions',v.exclusions]]){if(!items?.length)continue;const ul=el('ul',undefined,'showcase-list');items.forEach(x=>{const li=el('li');li.append(md(x));ul.append(li)});specifics.append(el('h3',name),ul)}
 for(const a of v.text_artifacts||[]){const display=el('details',undefined,'showcase-artifact');display.append(el('summary','Review '+a.name),el('p','SHA256 '+a.sha256,'meta'),/\.(?:md|markdown)$/i.test(a.name)?md(a.text,true):el('pre',a.text,'showcase-artifact-text'));section.append(display)}
 specifics.append(el('h3','Approval Scope'),md(v.approval_scope),md(v.boundaries));if(g.scope.merge_after_pm===true)specifics.append(el('p','PM approval authorizes normal verified merge of this exact PR head after required checks. Production or release still requires separate approval.','meta'));specifics.append(el('p','Verified '+dt(v.observed_at),'dialog-note'));
 const approve=$('pm-approve-button'),feedback=$('pm-feedback-button');if(g.candidate_changed){section.append(el('p','Candidate changed. Agent must publish a new exact Showcase before a decision.','error'));return}approve.hidden=false;feedback.hidden=false;
 approve.onclick=()=>{const inDesk=evidence.classList.contains('desk-review');evidence.close();requestApproval(p,inDesk)};
 feedback.onclick=()=>{pmTarget={p,g,inDesk:evidence.classList.contains('desk-review')};$('pm-feedback-context').textContent=p.name+' · '+g.id+' · '+v.delivery_version;$('pm-feedback-text').value='';$('pm-feedback-error').textContent='';evidence.close();pmFeedback.showModal()};
}
$('pm-feedback-cancel').onclick=()=>{pmFeedback.close();if(pmTarget){if(pmTarget.inDesk)openDeskReview(pmTarget.p,'gate',pmTarget.g);else openEvidence('gate',pmTarget.p)}};
pmFeedback.addEventListener('cancel',e=>{if(pmTarget?.draft){e.preventDefault();$('pm-feedback-cancel').click()}});
$('pm-feedback-form').onsubmit=async event=>{event.preventDefault();if(!pmTarget)return;const {p,g,draft}=pmTarget;try{await api(draft?'/api/issue-draft-feedback':'/api/pm-feedback',{project_id:p.id,decision_id:g.id,scope:g.scope,...(draft?(g.scope.issue_request_id?{request_id:g.scope.issue_request_id}:{}):{showcase_digest:g.showcase.digest}),feedback:$('pm-feedback-text').value});pmFeedback.close();pmTarget=null;await refresh();show(draft?'Draft Changes Requested. Awaiting Revised Draft.':'Feedback Recorded. Agent Will Review The Same Issue.')}catch(e){$('pm-feedback-error').textContent=e.message}};

function requestApproval(p,returnDesk=false){const g=p.gate;if(!g||g.candidate_changed||g.showcase_required&&!g.showcase)return;if(g.scope.kind==='issue_draft'){const current=gateById(data.projects.find(x=>x.id===p.id)||{},g.id);if(!current||current.candidate_changed||JSON.stringify(current.scope)!==JSON.stringify(g.scope)){show('Draft Changed. Reopen The Current Review.',null,true);return}}$('approval-project').textContent=p.name;bindCopy($('approval-decision-id'),g.id,$('approval-copy-status'));let b=$('approval-issue-link');b.textContent=(g.scope.issue_number?'#'+g.scope.issue_number+' · ':'')+g.scope.title+' · '+g.scope.gate;const scopeDetails=$('approval-scope-details');scopeDetails.replaceChildren();
 const boundary=g.scope.kind==='issue_draft'?(p.kind==='sites'?'Record Only This Exact Site Work Issue. No Publication.':'Create Only This Exact Issue. Attachments Stay Private.'):g.scope.merge_after_pm===true?'Approve Normal Verified Merge Of This Exact Head. No Release Or Deployment.':'Approve Only This Exact Candidate And Scope.';
 scopeDetails.append(el('p',boundary,'confirm-boundary'));const exact=el('details',undefined,'confirm-exact');exact.append(el('summary','Exact Evidence & Scope'),scopeValue('Candidate',g.scope.candidate));if(g.scope.draft_revision)exact.append(el('p','Draft Revision '+g.scope.draft_revision,'meta'));if(g.showcase)exact.append(md(g.showcase.approval_scope),md(g.showcase.boundaries));else exact.append(md(g.detail,true));if(g.attachments)exact.append(el('p',g.attachments.files.length+' Verified Private Review Attachment(s) · Exact Manifest Bound','meta'));scopeDetails.append(exact);
 b.onclick=()=>{approval.close('cancel');if(!returnDesk)setTimeout(()=>openEvidence('gate',p),0)};approval.returnValue='cancel';approval.showModal();approval.onclose=async()=>{if(approval.returnValue!=='confirm'){if(returnDesk)openDeskReview(data.projects.find(x=>x.id===p.id)||p,'gate',g);return;}try{await api('/api/approval',{project_id:p.id,decision_id:g.id,scope:g.scope,...(g.showcase?{showcase_digest:g.showcase.digest}:{}),confirmed:true});await refresh();show(g.scope.merge_after_pm===true?'PM Approval Recorded. Awaiting Verified Merge.':'Approval Recorded')}catch(e){show(e.message,null,true);await refresh()}}}
async function queue(p,kind,confirmed=false){try{let v=await api('/api/intent',{project_id:p.id,expected_revision:p.revision,kind,confirmed,idempotency_key:crypto.randomUUID()});await refresh();show(kind==='guide'?'Field Guide Requested.':kind==='shelve'?'Shelving '+p.name+'…':'Unshelving '+p.name+'…',v.request_id,kind!=='guide')}catch(e){show(e.message,null,true);await refresh()}}
function requestShelf(p){shelf.returnValue='cancel';shelf.showModal();shelf.onclose=()=>{if(shelf.returnValue==='confirm')queue(p,'shelve',true)}}
const attentionDialog=$('attention-dialog'),registrationDialog=$('registration-dialog'),attentionDrafts=new Map(),attentionChoiceDrafts=new Map(),visualDraftChoices=new Map(),visualLoaded=new Set();let visualUploadBusy=false;
function openVisualZoom(group){
 $('visual-zoom-title').textContent=group.title;
 const image=$('visual-zoom-image');image.src=group.image_url;image.alt=group.title+' Original Raster Board';
 $('visual-zoom-scroll').classList.remove('zoom-native');$('visual-zoom-toggle').textContent='Zoom In';
 $('visual-zoom').showModal();
}
$('visual-zoom-toggle').onclick=()=>{const large=$('visual-zoom-scroll').classList.toggle('zoom-native');$('visual-zoom-toggle').textContent=large?'Fit Board':'Zoom In'};
$('visual-zoom-close').onclick=()=>$('visual-zoom').close();
function updateVisualSelection(){
 const visual=attentionTarget?.visual,submit=$('attention-submit');if(!visual)return;
 const chosen=visualDraftChoices.get(attentionTarget.attention_id)||new Map(),total=visual.groups.length,ready=visualLoaded.size===total;
 $('visual-choice-progress').textContent=chosen.size+' of '+total+' Groups Selected'+(ready?'':' · Waiting For Images');
 submit.disabled=!(ready&&chosen.size===total);
}
function renderVisualChoice(a){
 const host=$('visual-choice-groups');host.replaceChildren();visualLoaded.clear();
 if(!a.visual){host.hidden=true;$('visual-choice-progress').hidden=true;return}
 host.hidden=false;$('visual-choice-progress').hidden=false;
 let chosen=visualDraftChoices.get(a.id);if(!chosen){chosen=new Map();visualDraftChoices.set(a.id,chosen)}
 for(const group of a.visual.groups){
 const field=el('fieldset',undefined,'visual-choice-group');const legend=el('legend',group.title);field.append(legend);
 const toolbar=el('div',undefined,'visual-choice-toolbar');toolbar.append(button('View Full Board',()=>openVisualZoom(group),'board-zoom'));field.append(toolbar);
 const grid=el('div',undefined,'visual-choice-grid'),loadStatus=el('p','Loading Private Board…','meta visual-load-status');field.append(grid,loadStatus);const cards=[];
 for(const opt of group.options){
 const label=el('label',undefined,'visual-option'),input=el('input');input.type='radio';input.name='visual-'+group.group_key;input.value=opt.id;input.disabled=true;input.checked=chosen.get(group.group_key)===opt.id;
 const canvas=el('canvas');canvas.setAttribute('aria-hidden','true');const title=el('strong',opt.label),id=el('span',opt.id,'visual-option-id');
 label.append(input,canvas,title,id);cards.push({opt,input,canvas});grid.append(label);
 input.onchange=()=>{if(input.checked){chosen.set(group.group_key,opt.id);updateVisualSelection()}};
 }
 function loadBoard(){
 loadStatus.replaceChildren(el('span','Loading Private Board…'));const img=new Image();img.onload=()=>{
 if(!field.isConnected||attentionTarget?.attention_id!==a.id)return;
 if(img.naturalWidth!==group.width||img.naturalHeight!==group.height){loadStatus.replaceChildren(el('span','Image Size Verification Failed. Contact Agent.'));return}
 for(const {opt,input,canvas} of cards){const [x,y,w,h]=opt.crop,scale=Math.min(1,1024/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));const ctx=canvas.getContext('2d');ctx.drawImage(img,x,y,w,h,0,0,canvas.width,canvas.height);input.disabled=false}
 loadStatus.hidden=true;visualLoaded.add(group.group_key);updateVisualSelection();
 };
 img.onerror=()=>{if(field.isConnected){loadStatus.replaceChildren(el('span','Board Could Not Load. '),button('Retry Image',loadBoard));updateVisualSelection()}};
 img.src=group.image_url;
 }
 host.append(field);loadBoard();
 }
 updateVisualSelection();
}
function updateAttentionSubmit(){
 const t=attentionTarget,submit=$('attention-submit');if(!t)return;if(t.visual){updateVisualSelection();return}
 const text=$('attention-response').value.trim();submit.disabled=t.prompt?.mode==='choice'?!attentionChoiceDrafts.has(t.key):!text;
}
function renderAttentionPrompt(a){
 const host=$('attention-choices'),context=$('attention-context');host.replaceChildren();context.replaceChildren();host.hidden=true;context.hidden=true;
 const p=a.prompt;if(!p)return;
 if(p.context){context.hidden=false;context.append(md(p.context))}
 if(p.mode!=='choice')return;host.hidden=false;
 const recommended=p.options.find(o=>o.id===p.recommended_option_id);
 if(recommended){const rec=el('p',undefined,'attention-recommendation');rec.append(el('strong','Recommendation: '),document.createTextNode(recommended.label));host.append(rec)}
 const group=el('fieldset',undefined,'attention-option-group'),legend=el('legend','Choose One');group.append(legend);
 for(const opt of p.options){const label=el('label',undefined,'attention-option'),input=el('input');input.type='radio';input.name='attention-option';input.value=opt.id;input.required=true;input.checked=attentionChoiceDrafts.get(attentionTarget.key)===opt.id;input.setAttribute('aria-label',opt.label);
  const text=el('div',undefined,'attention-option-text');text.append(el('strong',opt.label));if(opt.description)text.append(md(opt.description));label.append(input,text);
  input.onchange=()=>{if(input.checked){attentionChoiceDrafts.set(attentionTarget.key,opt.id);updateAttentionSubmit()}};group.append(label)}
 host.append(group);
}
function requestAttention(p,a,inDesk=false){
 if(!inDesk&&deskReviewDialog?.open)closeDeskReview();const prompt=a.prompt||null,key=a.id+':'+(prompt?.digest||'legacy');attentionTarget={project_id:p.id,attention_id:a.id,visual:a.visual||null,prompt,key};$('attention-title').textContent=prompt?.question||a.title;bindCopy($('attention-id'),a.id,$('attention-copy'));window.WorkbenchMarkdown.replace($('attention-detail'),a.detail,true);$('attention-source').textContent='Verified '+dt(a.observed_at)+' · '+a.source_ref;
 const aLink=$('attention-link');aLink.hidden=!a.source_url;if(a.source_url)aLink.href=a.source_url;
 const choice=prompt?.mode==='choice',notes=!!a.visual||choice&&prompt.allow_notes,response=$('attention-response'),submit=$('attention-submit');response.value=attentionDrafts.get(key)||'';response.required=!notes&&!choice;response.disabled=choice&&!prompt.allow_notes;$('attention-answer').hidden=response.disabled;
 $('attention-response-label').textContent=notes?'Optional Notes':a.kind==='feedback'&&!prompt?'Your Feedback':'Your Answer';
 response.placeholder=notes?'Optional additional context':'Enter your answer';response.maxLength=choice?3500:4000;submit.textContent=a.visual?'Send Choices':choice?'Submit Choice':a.kind==='feedback'&&!prompt?'Submit Feedback':'Submit Answer';submit.disabled=true;
 $('attention-original').open=false;$('attention-error').textContent='';renderAttentionPrompt(a);renderVisualChoice(a);updateAttentionSubmit();if(inDesk)showDeskDialog(attentionDialog,p,a.id);else attentionDialog.showModal();
}
$('attention-response').oninput=e=>{if(attentionTarget){attentionDrafts.set(attentionTarget.key,e.target.value);updateAttentionSubmit()}};
$('attention-cancel').onclick=()=>attentionDialog.close();
$('attention-form').onsubmit=async e=>{e.preventDefault();const target=attentionTarget,response=$('attention-response').value,submit=$('attention-submit');if(!target||submit.disabled)return;submit.disabled=true;try{
 if(target.visual){const choices=visualDraftChoices.get(target.attention_id);await api('/api/visual-response',{project_id:target.project_id,attention_id:target.attention_id,option_ids:[...choices.values()],notes:response});visualDraftChoices.delete(target.attention_id)}
 else {const base={project_id:target.project_id,attention_id:target.attention_id};if(target.prompt){base.prompt_digest=target.prompt.digest;if(target.prompt.mode==='choice'){base.option_id=attentionChoiceDrafts.get(target.key);if(target.prompt.allow_notes)base.notes=response}else base.response=response}else base.response=response;await api('/api/attention-response',base)}
 attentionDrafts.delete(target.key);attentionChoiceDrafts.delete(target.key);attentionDialog.close();await refresh();show(target.visual?'Choices Recorded. Agent Will Review Them.':target.prompt?.mode==='choice'?'Choice Recorded. Agent Will Review It.':'Response Recorded. Agent Will Review It.')
 }catch(err){$('attention-error').textContent=err.message;updateAttentionSubmit()}};
function renderVisualUploads(){
 if(visualUploadBusy)return;const host=$('visual-uploads'),wasOpen=host.querySelector('.visual-upload-list')?.open??false;host.replaceChildren();const drafts=data.visual_drafts||[];if(!drafts.length)return;
 const details=el('details',undefined,'registration-list visual-upload-list');details.open=wasOpen;details.append(el('summary','Staged Visual Boards · '+drafts.length));
 for(const draft of drafts){const section=el('section',undefined,'registration-row');section.append(el('strong',draft.title),button('Discard Draft',async()=>{if(!window.confirm('Discard this unpublished visual draft? Allocated option IDs will not be reused.'))return;try{await api('/api/visual-discard',{set_id:draft.set_id,confirmed:true});await refresh();show('Unpublished Visual Draft Discarded.')}catch(e){show(e.message,null,true)}}));
 for(const g of draft.groups){const line=el('div',undefined,'visual-upload-group');line.append(el('small',g.title+(g.uploaded?' · Verified':' · Awaiting Exact Raster')));
 if(!g.uploaded){let field=el('input');field.type='file';field.accept='image/png,image/jpeg';field.setAttribute('aria-label','Choose Raster For '+g.title);const message=el('small',g.width+' × '+g.height+' · '+g.bytes.toLocaleString()+' Bytes'),upload=button('Upload Board',async()=>{const file=field.files?.[0];if(!file)return;upload.disabled=true;visualUploadBusy=true;message.textContent='Verifying Private Raster…';try{
 const r=await fetch('/api/visual-upload',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Visual-Set':draft.set_id,'X-Visual-Group':g.group_key},body:file,signal:AbortSignal.timeout(30000)});const b=await r.json();if(!r.ok||!b.uploaded)throw Error(b.error||'Upload Not Verified.');message.textContent='Verified. Waiting For Agent To Publish.';field.disabled=true;await refresh();visualUploadBusy=false;renderVisualUploads();
 }catch(e){message.textContent=e.message;upload.disabled=false;visualUploadBusy=false}},'primary');upload.disabled=true;field.onchange=()=>{upload.disabled=!field.files?.length};line.append(field,message,upload)}
 section.append(line)}
 details.append(section)}
 host.append(details)
}
$('add-project').onclick=()=>{$('registration-error').textContent='';registrationDialog.showModal()};
$('registration-cancel').onclick=()=>registrationDialog.close();
$('registration-form').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;try{let r=await api('/api/registration',{source_url:$('registration-url').value,idempotency_key:crypto.randomUUID()});$('registration-url').value='';registrationDialog.close();await refresh();if(r.project_id){selected=r.project_id;mobileDetail=true;render()}show(r.state==='verified'?'Project is already registered.':'Verification requested. Agent will confirm the source.')}catch(err){$('registration-error').textContent=err.message}finally{submit.disabled=false}};
function registrationRows(){
 const host=$('registry-requests'),items=(data.registration||[]).filter(x=>['pending','claimed','failed','verified'].includes(x.state));host.replaceChildren();if(!items.length)return;
 const d=el('details');d.className='registration-list';const active=items.filter(x=>['pending','claimed'].includes(x.state));d.open=active.length>0||items[0]?.state==='failed';d.append(el('summary','Project Registration · '+active.length+' pending'));
 const history=el('details',undefined,'registration-history');history.append(el('summary','Completed Registrations'));for(const r of items){const n=el('div',undefined,'registration-row');let o=JSON.parse(r.outcome||'{}');n.append(el('strong',r.source_url),el('small',({pending:'Queued',claimed:'Source verification underway',failed:'Not verified',verified:'Registered'})[r.state]+' · '+dt(r.outcome_at||r.claimed_at||r.created_at)),...(o.detail?[el('small',o.detail)]:[]));
 if(r.state==='pending')n.append(button('Cancel',async()=>{try{await api('/api/registration-cancel',{request_id:r.id});await refresh();show('Registration request cancelled.')}catch(e){show(e.message,null,true)}}));
 if(r.state==='failed')n.append(button('Try Again',()=>{$('registration-url').value=r.source_url;$('add-project').click()}));
 if(r.state==='verified'&&r.project_id)n.append(button('Open Project',()=>{selected=r.project_id;mobileDetail=true;render()}));
 (r.state==='verified'?history:d).append(n)}
 if(history.childElementCount>1)d.append(history);host.append(d)
}
function requestStatus(r){
 if(!r)return '';
 return {pending:'Queued',claimed:'Claimed · waiting for verified work',acknowledged:'Completed',failed:'Failed',cancelled:'Cancelled'}[r.state]||r.state;
}
function appendRequestReceipt(section,r,p){
 let o=JSON.parse(r.outcome||'{}'),n=el('div',undefined,'receipt-row');const type={guide:'Field Guide',shelve:'Shelving',resume:'Resuming'}[r.kind]||r.kind;
 const worker=p.tasks?.find(t=>t.request_id===r.id);
 n.append(el('strong',type+' · '+(worker?(worker.verification==='verified'?'Verified worker active':'Worker verification pending'):requestStatus(r))),el('p',dt(r.outcome_at||r.claimed_at||r.created_at),'meta'));
 if(o.detail)n.append(md(o.detail,true));if(o.checkpoint)n.append(el('p','Checkpoint: '+o.checkpoint,'meta'));
 if(r.state==='pending'||r.state==='acknowledged'&&['shelve','resume'].includes(r.kind))n.append(button(r.state==='pending'?'Cancel Request':'Undo',async()=>{try{await api('/api/undo',{request_id:r.id});await refresh();show('Request recorded.')}catch(e){show(e.message,null,true)}}));
 section.append(n)
}
function renderDetail(){
 const p=data.projects.find(p=>p.id===selected);detail.replaceChildren();if(!p){detail.append(el('h2','No Project Selected'),el('p',data.projects.length?'Select a project.':'Add a project with its verified repository or Site URL.'));return}
 const back=button('',()=>{mobileDetail=false;mobileScreen='projects';render();window.scrollTo(0,0)},'detail-back','detail-back');back.setAttribute('aria-label','Back To Workspace');const im=el('img');im.src='back-arrow.png';im.alt='';back.append(im);detail.append(back);
 const h=el('div',undefined,'detail-header'),title=el('h2',p.name),[label,k]=status(p);h.append(title,el('span',p.desired==='shelved'&&p.status==='working'?'Working · Shelved':p.desired==='shelved'&&p.status==='needs_me'?'Shelved · Attention':label,'state-tag '+k));detail.append(h);
 let context=el('div',undefined,'project-context'),live=(p.tasks||[]).filter(t=>t.verification==='verified'),staleTasks=(p.tasks||[]).filter(t=>t.verification!=='verified');
 if(live.length){context.append(el('strong',taskSummary(p)))}
 else if(staleTasks.length){context.append(el('strong','Task activity awaiting verification'),el('p','Last task verified '+dt(staleTasks[0].observed_at),'meta'))}
 else{context.append(el('strong',p.status==='verification_pending'&&p.recorded_workflow==='working'?'Work activity awaiting verification':p.observation?.summary||'No verified work observation yet.'),...(p.stale?[el('p','Last Verified '+dt(p.observed_at),'meta')]:[]));}detail.append(context);
 if(p.pipeline_stage&&(p.pipeline?.issue_role==='selected'||p.evidence.issue?.number===p.pipeline_stage.issue_number&&p.pipeline?.issue_role!=='historical'&&p.pipeline?.issue_role!=='no_current_issue')){const st=p.pipeline_stage,stage=el('div',undefined,'pipeline-stage');stage.append(el('strong',stageNames[st.stage]||st.stage),el('p',st.verification==='verified'?st.next_action:'Verification Pending · '+(st.verification==='source_changed'?'Current issue or PR changed.':'Stage receipt is stale.'),'meta'));context.append(stage);}
  for(const exact of pendingGates(p)){const gateProject=withGate(p,exact);let panel=el('section',undefined,'decision-panel');panel.append(el('h3',gateProject.gate.showcase_required?'PM Testing':gateProject.gate.scope.gate),el('strong',gateProject.gate.title));if(gateProject.gate.showcase_required&&!gateProject.gate.showcase)panel.append(el('p','Showcase Not Yet Attached. Approval Unavailable.','meta'));let row=el('div',undefined,'review-row');row.append(button(gateProject.gate.showcase_required?'Review Showcase':'Review Exact Candidate',()=>gateProject.gate.scope.kind==='issue_draft'?openDraftReview(p,exact,'projects'):openEvidence('gate',gateProject)));panel.append(row);detail.append(panel)}
 for(const f of (data.issue_draft_feedback||[]).filter(x=>x.project_id===p.id&&!x.revised_gate_id)){const panel=item('Draft Changes Requested');panel.append(el('strong',f.source_draft.title),md(f.feedback,true),el('p',(f.state==='claimed'?'Revision Claim Recorded':'Awaiting Revised Draft')+' · Draft Revision '+f.revision+' · '+dt(f.observed_at),'meta'));detail.append(panel)}
 for(const f of (p.pm_feedback||[]).filter(f=>!f.handled_at)){const panel=item('PM Feedback');panel.append(el('strong','Changes Requested'),md(f.feedback,true),el('p',f.id+' · '+dt(f.created_at),'meta'));detail.append(panel)}
 for(const a of pendingAttention(p)){const panel=el('section',undefined,'decision-panel attention-panel');panel.append(el('h3',a.kind==='feedback'?'Feedback Requested':a.kind==='review'?'Review Requested':'Decision Requested'),el('strong',a.title),button(a.visual?'Review & Choose':'Review & Respond',()=>requestAttention(p,a)));detail.append(panel)}
 if(p.tasks?.length){let section=el('details',undefined,'detail-item task-detail');section.append(el('summary','Task Evidence'));section.open=staleTasks.length>0;for(const t of p.tasks){let task=el('div',undefined,'task-entry');task.append(el('strong',t.summary),el('p',t.verification==='verified'?'Verified '+dt(t.observed_at):'Verification Pending · Last Verified '+dt(t.observed_at),'meta'));if(t.worker_ref)task.append(el('p','Worker: '+t.worker_ref,'meta'));if(t.source_ref)task.append(el('p','Source: '+t.source_ref,'meta'));section.append(task)}detail.append(section)}
 let ev=item('Verified Work Evidence'),actions=el('div',undefined,'evidence-actions');const issueRole=p.pipeline&&!p.pipeline.stale?p.pipeline.issue_role:null,issueLabel=issueRole==='selected'?'Selected Issue':issueRole==='historical'||issueRole==='no_current_issue'?'Historical Issue':'Recorded Issue';
 for(const [k,v] of Object.entries(p.evidence)){if(!v)continue;const names={issue:'GitHub Issue #'+v.number,pr:'GitHub PR #'+v.number,checks:'GitHub Checks',site:'Site Evidence'};if(names[k])actions.append(button(names[k],()=>openEvidence(k,p),'evidence-source-action'))}
 actions.append(link(p.kind==='github'?'Source Repository':'Open Site',p.source));if(p.guide_url&&!(desktopDesk()&&p.source===location.origin&&p.kind==='sites'))actions.append(link('Development Field Guide',p.guide_url));
 if(p.kind==='sites'){const works=(data.site_work_issues||[]).filter(x=>x.project_id===p.id);const activeWork=works.find(x=>x.state==='selected');if(activeWork)context.append(el('p','Selected Site Work Issue · '+activeWork.title,'meta'));if(works.length){const sec=el('details',undefined,'pipeline-backlog');sec.append(el('summary','Site Work Issues · '+works.length));sec.open=false;for(const w of works){const item=el('div',undefined,'receipt-row');item.append(el('strong',w.title),el('p',w.state==='selected'?'Selected':w.state==='completed'?'Completed':'Queued','meta'),el('p',w.id,'meta'));if(w.completion_detail)item.append(md(w.completion_detail));sec.append(item)}ev.append(sec)}}
 if(p.kind==='github'){const line=p.evidence.issue?issueLabel+' #'+p.evidence.issue.number+(issueRole==='selected'?' · '+p.evidence.issue.title:issueRole==='historical'||issueRole==='no_current_issue'?' · not selected':' · selection not verified'):p.pipeline?.issue_role==='no_current_issue'?'No current issue verified':'No selected issue recorded';(issueRole==='selected'?context:ev).append(el('p',line,'meta'))}
 ev.append(actions);if(p.pipeline?.stale)ev.append(el('p','Last Verified '+dt(p.pipeline.observed_at),'meta'));
 if(p.status==='unverified'&&p.observation?.verification_attempts?.length){let l=el('ul');p.observation.verification_attempts.forEach(v=>l.append(el('li',v)));ev.append(l)}
 if(p.stale||p.status==='verification_pending')ev.append(el('p',p.stale?'Work observation is stale. Agent must verify the current source.':'Current evidence is awaiting verification. This does not mean work is complete.'));
 detail.append(ev);
 const iq=item();iq.append(button('Open Issue Library',()=>openIssueLibrary(p),'','issue-library-'+p.id));detail.append(iq);
 let d=item('Project Actions','detail-item project-actions'),s=p.desired==='shelved',t=p.transition,b=button(t?(t.kind==='shelve'?'Shelving Requested':'Unshelving Requested'):s?'Unshelve Project':'Shelve Project',()=>s?queue(p,'resume'):requestShelf(p),'shelf-red');b.disabled=!!t;b.setAttribute('aria-label',s?'Unshelve Project':'Shelve Project');
 let controls=el('div',undefined,'detail-actions');
 if(!p.guide_url){let a=button(p.guide_request?(p.tasks?.some(t=>t.request_id===p.guide_request.id)?(p.tasks.some(t=>t.request_id===p.guide_request.id&&t.verification==='verified')?'Creating Field Guide':'Field Guide Verification Pending'):'Field Guide Requested'):'Create Field Guide',()=>queue(p,'guide'));a.disabled=!!p.guide_request;controls.append(a)}
 controls.append(b);d.append(controls);detail.append(d);
 const currentReceipts=(p.requests||[]).filter(r=>['pending','claimed','failed'].includes(r.state)),pastReceipts=(p.requests||[]).filter(r=>!currentReceipts.includes(r)),createdIssues=(data.issue_requests||[]).filter(r=>r.project_id===p.id&&(r.state==='issue_created'||r.split_parent));
 const responseReceipts=(p.attention||[]).filter(a=>a.state!=='pending');if(currentReceipts.length||responseReceipts.some(a=>a.state==='responded')){let sec=item('Request Status');currentReceipts.forEach(r=>appendRequestReceipt(sec,r,p));responseReceipts.filter(a=>a.state==='responded').forEach(a=>{let n=el('div',undefined,'receipt-row');n.append(el('strong',a.title+' · Response recorded'),md(a.response,true),el('p','Awaiting Agent review · '+dt(a.responded_at),'meta'));sec.append(n)});detail.append(sec)}
 if(p.last_task||pastReceipts.length||createdIssues.length||(data.issue_draft_feedback||[]).some(f=>f.project_id===p.id&&f.revised_gate_id)||responseReceipts.some(a=>a.state!=='responded')||(p.gate_records||[p.latest_gate]).some(g=>g?.state==='accepted')||p.pm_feedback?.some(f=>f.handled_at)){
 let history=el('details',undefined,'receipt-history');history.append(el('summary','Recent Receipts'));for(const f of (data.issue_draft_feedback||[]).filter(x=>x.project_id===p.id&&x.revised_gate_id)){const n=el('div',undefined,'receipt-row');n.append(el('strong','Draft Revised · '+f.source_draft.title),md(f.feedback,true),el('p',f.gate_id+' → '+f.revised_gate_id+' · '+dt(f.revised_at),'meta'));history.append(n)}for(const f of (p.pm_feedback||[]).filter(f=>f.handled_at)){let n=el('div',undefined,'receipt-row');n.append(el('strong','PM Feedback '+f.id),md(f.feedback,true),el('p','Handled '+dt(f.handled_at),'meta'));history.append(n)}if(p.last_task){let n=el('div',undefined,'receipt-row');n.append(el('strong',p.last_task.summary),el('p','Task '+p.last_task.state+' · '+dt(p.last_task.finished_at),'meta'));if(p.last_task.checkpoint)n.append(el('p','Checkpoint: '+p.last_task.checkpoint,'meta'));history.append(n)}pastReceipts.forEach(r=>appendRequestReceipt(history,r,p));for(const r of createdIssues){const n=el('div',undefined,'receipt-row');n.append(el('strong',r.split_parent?'Issue Request Split Into '+r.split_children.length+' Drafts':'Issue Request Fulfilled'),md(r.request_text),el('p',r.id+' · '+dt(r.outcome_at),'meta'));if(r.split_parent)n.append(el('p',r.split_children.map(c=>c.child_key+' · '+c.child_id).join(' / '),'meta'));try{const o=JSON.parse(r.outcome);if(r.source_kind==='sites'){if(o.site_work_issue_id)n.append(el('p','Site Work Issue '+o.site_work_issue_id,'meta'))}else if(o.issue_number&&o.issue_url)n.append(link('GitHub Issue #'+o.issue_number,o.issue_url))}catch{}history.append(n)}responseReceipts.filter(a=>a.state!=='responded').forEach(a=>{let n=el('div',undefined,'receipt-row');n.append(el('strong',a.title+' · '+a.state),md(a.resolution_detail||'',true),...(a.visual_response?[el('p','Recorded Choices: '+a.visual_response.option_ids.join(' / '))]:[]),el('p',dt(a.resolved_at),'meta'));history.append(n)});for(const g of (p.gate_records||[p.latest_gate]).filter(g=>g?.state==='accepted')){let n=el('div',undefined,'receipt-row');n.append(el('strong','Approval '+g.id),el('p',(g.handled_at?'Handled':g.automatic_merge_authority?'Recorded · awaiting verified merge':g.candidate_changed?'Recorded · candidate changed; new review required':'Recorded · awaiting authorized handling')+' · '+dt(g.accepted_at),'meta'));history.append(n)}detail.append(history)
 }
}
function render(){renderList();registrationRows();renderIssueRequests();renderVisualUploads();renderDetail();renderReviewInbox();renderActivity();syncDeskScreen()}
function renderHealth(next){
 $('release').textContent=next.release;
 const sync=next.sync_health,label=$('sync-status');let stale=sync&&Date.now()-Date.parse(sync.observed_at)>600000;
 label.textContent=!sync?'Agent Sync Not Yet Recorded':sync.status==='failed'?'Agent Sync Failed · '+sync.summary:stale?'Agent Sync Verification Pending':'';
 if(sync&&(stale||sync.status==='failed'))label.textContent+=' · Last Verified '+dt(sync.last_success_at||sync.observed_at);
 label.classList.toggle('sync-warning',!sync||stale||sync.status==='failed');label.hidden=!!sync&&!stale&&sync.status!=='failed';$('refresh').hidden=label.hidden;$('updated').hidden=true;
 $('workspace-counts').textContent=next.projects.length+' project'+(next.projects.length===1?'':'s');
}
async function refresh(){
 if(refreshing)return refreshing;
 refreshing=(async()=>{try{
 let next=await api('/api/projects'),old=data;data=next;lastSuccessfulRead=new Date().toISOString();renderHealth(next);$('loading').hidden=true;
 let workbench=next.projects.find(p=>p.kind==='sites'&&p.source===location.origin&&p.guide_url),guide=$('workspace-guide-link');guide.hidden=!workbench;if(workbench)guide.href=workbench.guide_url;
 if(!selected&&next.projects.length)selected=next.projects.find(p=>p.status==='needs_me')?.id||next.projects.find(p=>p.status==='working')?.id||next.projects[0].id;
 let before=new Map(old.projects.map(p=>[p.id,p])),affected=new Set();
 for(const p of next.projects){let prior=before.get(p.id);if(JSON.stringify(prior)!==JSON.stringify(p)){affected.add(group(p));if(prior)affected.add(group(prior))}
 if(prior?.transition&&!p.transition&&prior.desired!==p.desired){show(p.name+(p.desired==='shelved'?' Shelved.':' Unshelved.'),prior.transition.id);if(p.desired==='shelved')shelfOpen=true}
 else if(prior?.transition&&!p.transition&&prior.desired===p.desired)show(p.last_request?.state==='failed'?'Checkpoint Request Failed. '+(JSON.parse(p.last_request.outcome||'{}').detail||'Inspect verified evidence.'):'Checkpoint request resolved. Check project evidence.',null,p.last_request?.state==='failed');
 if(prior?.guide_request&&!p.guide_request&&p.guide_url)show('Development Field Guide Ready.');
 }
 let focus=document.activeElement?.dataset.ref,scroll=scrollY;renderList(old.projects.length?affected:null);
 renderReviewInbox();renderActivity();syncDeskScreen();verifyDeskReview();if(JSON.stringify(old.registration)!==JSON.stringify(next.registration))registrationRows();if(libraryProject&&!libraryBusy&&JSON.stringify(before.get(libraryProject)?.issue_queue)!==JSON.stringify(data.projects.find(p=>p.id===libraryProject)?.issue_queue))void readIssueLibrary();if(JSON.stringify(old.site_work_issues)!==JSON.stringify(next.site_work_issues)||JSON.stringify(old.issue_requests)!==JSON.stringify(next.issue_requests)||JSON.stringify(old.issue_draft_feedback)!==JSON.stringify(next.issue_draft_feedback)||JSON.stringify(old.projects)!==JSON.stringify(next.projects))renderIssueRequests();if(JSON.stringify(old.visual_drafts)!==JSON.stringify(next.visual_drafts))renderVisualUploads();
 const selectedChanged=JSON.stringify(before.get(selected))!==JSON.stringify(data.projects.find(p=>p.id===selected))||JSON.stringify(old.site_work_issues)!==JSON.stringify(next.site_work_issues)||JSON.stringify(old.issue_requests)!==JSON.stringify(next.issue_requests)||JSON.stringify(old.issue_draft_feedback)!==JSON.stringify(next.issue_draft_feedback);
 if(!document.querySelector('dialog[open]')&&selectedChanged){let history=detail.querySelector('.receipt-history')?.open,backlog=detail.querySelector('.pipeline-backlog')?.open,taskOpen=detail.querySelector('.task-detail')?.open;renderDetail();if(history&&detail.querySelector('.receipt-history'))detail.querySelector('.receipt-history').open=true;if(backlog&&detail.querySelector('.pipeline-backlog'))detail.querySelector('.pipeline-backlog').open=true;if(taskOpen&&detail.querySelector('.task-detail'))detail.querySelector('.task-detail').open=true}
 if(!old.projects.length){render();if(desktopDesk()){const first=reviewEntries().find(e=>e.kind==='gate')||reviewEntries()[0];if(first)openDeskReview(first.p,first.kind,first.record)}}if(focus)document.querySelector('[data-ref="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});if(scrollY!==scroll)scrollTo(0,scroll);
 }catch(err){$('loading').hidden=!!lastSuccessfulRead;$('loading').textContent='No Verified Snapshot Loaded.';$('refresh').hidden=false;$('sync-status').hidden=false;$('sync-status').textContent='Dashboard Read Failed';$('updated').hidden=false;$('updated').textContent=lastSuccessfulRead?'Last Verified '+dt(lastSuccessfulRead):'No Verified Read';$('sync-status').classList.add('sync-warning');}finally{refreshing=null}})();
 return refreshing
}
$('search').oninput=e=>{query=e.target.value.trim().toLowerCase();renderList()};
for(const d of [evidence,shelf,approval,attentionDialog,registrationDialog])d.addEventListener('close',()=>renderDetail());
$('refresh').onclick=()=>refresh();

// Owner requests have a durable intake ledger distinct from the active issue.
const issueDialog=$('issue-dialog'),issueFileInput=$('issue-files'),issueProject=$('issue-project');
let issueAttempt=null,issueBusy=false,issueFiles=[],pasteSequence=0;
const issueTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',pdf:'application/pdf',txt:'text/plain',md:'text/markdown',markdown:'text/markdown',csv:'text/csv'};
const formatSize=n=>n>=1024*1024?(n/(1024*1024)).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB';
function renderGateFiles(section,g){section.append(el('h3','Review Attachments'));for(const a of (g.attachments||g.showcase?.attachments).files)section.append(attachmentCard(a,'/api/review-artifact/'+encodeURIComponent(g.id)+'/'+encodeURIComponent(a.id),true));}
function attachmentCard(f,url,inline){
 const p=el('div',undefined,'attachment-card');p.append(el('strong',f.name),el('span',formatSize(f.bytes),'meta'));
 if(inline&&f.mime.startsWith('image/')){const preview=button('',()=>{const viewer=$('artifact-viewer');$('artifact-title').textContent=f.name;$('artifact-image').alt=f.name;$('artifact-image').src=url;viewer.showModal()},'artifact-preview');preview.setAttribute('aria-label','Open '+f.name);const img=el('img');img.alt=f.name;img.src=url;img.loading='lazy';img.onerror=()=>{preview.disabled=true;preview.replaceChildren(el('span','Attachment unavailable'));};preview.append(img);p.append(preview)}
 const download=el('a','Download','quiet');download.href=url+(inline?'?download=1':'');download.download=f.name;p.append(download);return p;
}
$('artifact-close').onclick=()=>$('artifact-viewer').close();
$('artifact-viewer').onclose=()=>{$('artifact-image').removeAttribute('src')};
$('request-issue').onclick=()=>{
 if(issueBusy)return;if(!issueAttempt)lockIssueForm(false);const priorProject=issueProject.value;issueProject.replaceChildren();const empty=el('option','Select A Project');empty.value='';issueProject.append(empty);
 for(const p of data.projects){const o=el('option',p.name);o.value=p.id;issueProject.append(o)}
 issueProject.value=data.projects.some(p=>p.id===priorProject)?priorProject:data.projects.some(p=>p.id===selected)?selected:'';
 $('issue-error').textContent='';$('issue-progress').textContent='';issueDialog.showModal();
};
function lockIssueForm(locked){issueBusy=locked;for(const n of [issueProject,$('issue-text'),issueFileInput,$('issue-submit'),$('issue-cancel')])n.disabled=locked;for(const n of $('issue-file-list').querySelectorAll('button'))n.disabled=locked||!!issueAttempt;}
issueDialog.addEventListener('cancel',e=>{if(issueBusy||issueAttempt)e.preventDefault();});
$('issue-cancel').onclick=async()=>{if(issueBusy)return;try{if(issueAttempt?.set_id)await api('/api/issue-cancel',{request_id:issueAttempt.set_id});issueAttempt=null;lockIssueForm(false);$('issue-form').reset();clearIssueFiles();issueDialog.close();await refresh()}catch(e){$('issue-error').textContent=e.message}};
function renderIssueFiles(){
 const list=$('issue-file-list');list.replaceChildren();
 for(const entry of issueFiles){
  const f=entry.file,row=el('li',undefined,'issue-file-row');
  if(entry.preview){const img=el('img');img.src=entry.preview;img.alt='Preview of '+f.name;row.append(img);}
  const label=el('span',f.name+' · '+formatSize(f.size));row.append(label);
  const remove=button('Remove',()=>{if(issueBusy||issueAttempt)return;issueFiles=issueFiles.filter(e=>e!==entry);issueFileInput.value='';$('issue-error').textContent='';renderIssueFiles();},'quiet issue-remove');
  remove.type='button';remove.setAttribute('aria-label','Remove '+f.name);remove.disabled=issueBusy||!!issueAttempt;row.append(remove);list.append(row);
 }
}
function clearIssueFiles(){issueFiles=[];pasteSequence=0;renderIssueFiles();}
async function makeIssuePreview(entry){
 const f=entry.file,mime=issueTypes[f.name.split('.').at(-1).toLowerCase()];
 if(!mime?.startsWith('image/'))return;
 try{const b=await createImageBitmap(f);try{
  if(b.width*b.height>16000000)return;
  const ratio=Math.min(1,96/Math.max(b.width,b.height)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(b.width*ratio));c.height=Math.max(1,Math.round(b.height*ratio));
  c.getContext('2d').drawImage(b,0,0,c.width,c.height);entry.preview=c.toDataURL('image/png');
 }finally{b.close()}if(issueFiles.includes(entry))renderIssueFiles()}catch{/* exact validation and readable error on submission */}
}
function addIssueFiles(files){
 if(issueBusy||issueAttempt)return;
 const errors=[];
 for(const f of files){
  const mime=issueTypes[f.name.split('.').at(-1).toLowerCase()];
  if(!mime||f.size<1||f.size>5*1024*1024){errors.push('Unsupported file or size: '+f.name);continue;}
  if(issueFiles.length>=5||issueFiles.reduce((n,e)=>n+e.file.size,0)+f.size>20*1024*1024){errors.push('Maximum 5 Files / 20 MiB Total.');continue;}
  const entry={file:f,preview:null};issueFiles.push(entry);void makeIssuePreview(entry);
 }
 $('issue-error').textContent=[...new Set(errors)].join(' ');renderIssueFiles();
}
issueFileInput.onclick=()=>{if(!issueBusy&&!issueAttempt)issueFileInput.value='';};
issueFileInput.onchange=()=>{addIssueFiles(Array.from(issueFileInput.files));issueFileInput.value='';};
function pastedImage(f){
 const ext=f.type==='image/png'?'png':f.type==='image/jpeg'?'jpg':null;
 if(!ext)return new File([f],'Unsupported-Pasted-Image',{type:f.type,lastModified:f.lastModified}); // Shared rejection path.
 const name=f.name||'',named=issueTypes[name.split('.').at(-1).toLowerCase()]===f.type&&!/^(image|clipboard|screenshot)\.(png|jpe?g)$/i.test(name);
 if(named)return f;
 let next;do{next='Pasted-Image-'+(++pasteSequence)+'.'+ext}while(issueFiles.some(e=>e.file.name===next));
 return new File([f],next,{type:f.type,lastModified:f.lastModified});
}
issueDialog.addEventListener('paste',e=>{
 if(!issueDialog.open||issueBusy||issueAttempt||!e.clipboardData)return;
 const clipboard=e.clipboardData,items=Array.from(clipboard.items||[]).filter(i=>i.kind==='file'&&i.type.startsWith('image/'));
 // Items and files can describe the same data; choose one representation, never concatenate them.
 const images=items.map(i=>i.getAsFile()).filter(Boolean);
 if(!images.length)images.push(...Array.from(clipboard.files||[]).filter(f=>f.type.startsWith('image/')));
 if(!images.length)return;
 // Keep the browser's ordinary text/Markdown paste behavior, even for mixed content.
 if(!clipboard.getData('text/plain'))e.preventDefault();
 addIssueFiles(images.map(pastedImage));
});
async function manifestFile(f){
 const ext=f.name.split('.').at(-1).toLowerCase(),mime=issueTypes[ext];
 if(!mime||f.size<1||f.size>5*1024*1024)throw Error('Unsupported file or size: '+f.name);
 const bytes=await f.arrayBuffer(),sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const result={name:f.name,mime,bytes:f.size,sha256};
 if(mime.startsWith('image/')){const b=await createImageBitmap(f);result.width=b.width;result.height=b.height;b.close();if(result.width*result.height>16000000)throw Error('Image exceeds supported pixel count.')}
 return result;
}
$('issue-form').onsubmit=async e=>{
 e.preventDefault();if(issueBusy)return;$('issue-error').textContent='';lockIssueForm(true);
 try{
  if(!issueAttempt){const p=data.projects.find(p=>p.id===issueProject.value);if(!p)throw Error('Select an existing project.');
   const files=issueFiles.map(e=>e.file);if(files.length>5||files.reduce((n,f)=>n+f.size,0)>20*1024*1024)throw Error('Maximum 5 Files / 20 MiB Total.');
   $('issue-progress').textContent='Verifying Files…';
   const manifest=await Promise.all(files.map(manifestFile));
   issueAttempt={files,payload:{project_id:p.id,expected_revision:p.revision,request_text:$('issue-text').value,idempotency_key:crypto.randomUUID(),files:manifest}};
  }
  const a=issueAttempt;const staged=await api('/api/issue-prepare',a.payload);a.set_id=staged.set_id;
  for(let i=0;i<staged.files.length;i++){
   const f=staged.files[i];if(f.verified)continue;$('issue-progress').textContent='Uploading '+(i+1)+' Of '+staged.files.length+'…';
   const r=await fetch('/api/issue-upload',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Attachment-Set':staged.set_id,'X-Attachment-File':f.id},body:a.files[i],signal:AbortSignal.timeout(60000)});const v=await r.json();if(!r.ok||!v.verified)throw Error(v.error||'Upload was not verified.');
  }
  $('issue-progress').textContent='Submitting Request…';const receipt=await api('/api/issue-submit',{request_id:staged.set_id});
  issueAttempt=null;$('issue-form').reset();clearIssueFiles();issueDialog.close();await refresh();show('Issue Request Submitted · '+receipt.request_id);
 }catch(err){$('issue-error').textContent=err.message+(issueAttempt?' Retry the same request or cancel it.':'');$('issue-progress').textContent='Request Not Submitted.'}
 finally{lockIssueForm(false);if(issueAttempt){issueProject.disabled=true;$('issue-text').disabled=true;issueFileInput.disabled=true;renderIssueFiles();}}
};
function renderIssueRequests(){
 const host=$('issue-requests'),items=(data.issue_requests||[]).filter(r=>!r.split_parent&&['staged','pending','claimed','draft_ready','failed'].includes(r.state));host.replaceChildren();if(!items.length)return;
 const list=el('details',undefined,'issue-receipts');list.append(el('summary','Issue Requests · '+items.length));list.open=items.some(r=>['staged','pending','claimed','draft_ready'].includes(r.state));
 for(const r of items){const p=el('div',undefined,'issue-receipt');const names={staged:'Upload Incomplete',pending:'Request Submitted',claimed:'Draft Preparation',draft_ready:'Awaiting Issue Draft Approval',failed:'Request Failed'};
  const feedback=(data.issue_draft_feedback||[]).find(f=>f.gate_id===r.gate_id&&!f.revised_gate_id);const project=data.projects.find(x=>x.id===r.project_id),accepted=(project?.gate_records||[project?.latest_gate]).some(g=>g?.id===r.gate_id&&g.state==='accepted');p.append(el('strong',project?.name||'Registered Project'),el('p',feedback?'Changes Requested · Awaiting Revised Draft':r.state==='draft_ready'&&accepted?'Draft Approved · Awaiting Verified Issue':names[r.state]||r.state,'meta'),el('p',r.request_text.length>160?r.request_text.slice(0,160)+'…':r.request_text),el('p',r.id,'meta'));
  if(r.files?.length)p.append(el('p',r.files.length+' Private Attachment'+(r.files.length===1?'':'s'),'meta'));
  if(r.gate_id&&r.state==='draft_ready'&&!accepted&&!feedback)p.append(button('Review Issue Draft',()=>{const x=data.projects.find(z=>z.id===r.project_id);const g=x&&gateById(x,r.gate_id);if(g)openDraftReview(x,g,'requests');else show('This Draft Has Changed. Refresh The Inbox.',null,true)}));
  if(r.state==='pending'||r.state==='staged')p.append(button('Cancel Request',async()=>{try{await api('/api/issue-cancel',{request_id:r.id});await refresh();show('Issue Request Cancelled.')}catch(e){show(e.message,null,true)}}));
  list.append(p);
 }
 host.append(list);
}

// One private library/queue modal per actual registered project.
const libraryDialog=$('issue-library-dialog'),libraryContent=$('issue-library-content');
let libraryProject=null,libraryState=null,libraryTab='queue',libraryBusy=false,libraryMove=null,libraryDrag=null,libraryFailed=null;
const queueLabels={active:'Active Issue',queued:'Queued',open:'Open · Unqueued',closed:'Closed',completed:'Completed',historical:'Historical',draft:'Draft',draft_revision_requested:'Changes Requested · Awaiting Revised Draft',verification_pending:'Verification Pending'};
$('issue-library-close').onclick=()=>libraryDialog.close();
libraryDialog.addEventListener('close',()=>{libraryProject=null;libraryState=null;libraryFailed=null;libraryMove=null;});
async function openIssueLibrary(p){libraryProject=p.id;libraryState=null;libraryTab='queue';libraryMove=null;libraryFailed=null;$('issue-library-project').textContent=p.name;$('issue-library-error').textContent='';libraryContent.replaceChildren(el('p','Loading Verified Issues…'));libraryDialog.showModal();await readIssueLibrary();}
async function readIssueLibrary(){const id=libraryProject;if(!id)return;try{const v=await api('/api/issue-queue?project_id='+encodeURIComponent(id));if(libraryProject!==id)return;libraryState=v;renderIssueLibrary();}catch(e){$('issue-library-error').textContent=e.message;}}
async function mutateIssueLibrary(action,args,reason,retry=null){
 if(libraryBusy||!libraryState)return;const id=libraryProject,a=retry||{project_id:id,expected_revision:libraryState.revision,operation_id:crypto.randomUUID(),action,reason,...args};
 libraryBusy=true;libraryFailed=null;$('issue-library-error').textContent='';renderIssueLibrary();try{await api('/api/issue-queue',a);libraryMove=null;await readIssueLibrary();await refresh();}
 catch(e){libraryFailed=a;$('issue-library-error').textContent=e.message;await readIssueLibrary();if(libraryState?.receipts?.some(r=>r.operation_id===a.operation_id)){libraryFailed=null;$('issue-library-error').textContent='Queue Change Recorded.'}}
 finally{libraryBusy=false;if(libraryProject===id)renderIssueLibrary();}
}
function libraryAction(label,action,disabled=false){const b=button(label,action);b.disabled=disabled||libraryBusy;return b}
function issueDisplay(i){return i.kind==='github'?'#'+i.number+' · '+i.title:i.title}
function queueMoveTo(key,index){const order=libraryState.queue.filter(x=>x!==key);order.splice(index,0,key);void mutateIssueLibrary('reorder',{order},'PM reordered '+key+' to position '+(index+1));}
function renderIssueLibrary(){
 const q=libraryState;if(!q||!libraryDialog.open)return;const oldScroll=libraryContent.scrollTop;libraryContent.replaceChildren();
 const settings=el('div',undefined,'issue-queue-settings');
 for(const [key,label,description] of [['auto_implementation','Auto-Implementation','Start Eligible Issues'],['auto_order','Auto-Order','Let Agent Reorder']]){
  const wrap=el('label',undefined,'issue-queue-switch'),check=el('input');check.type='checkbox';check.setAttribute('role','switch');check.checked=q[key];check.disabled=libraryBusy;check.onchange=()=>mutateIssueLibrary('settings',{auto_implementation:key==='auto_implementation'?check.checked:q.auto_implementation,auto_order:key==='auto_order'?check.checked:q.auto_order},'PM updated '+label);const words=el('span');words.append(el('strong',label),el('small',description));wrap.append(words,check);settings.append(wrap);
 }libraryContent.append(settings);
 const tabs=el('div',undefined,'issue-library-tabs');for(const [key,label] of [['queue','Queue'],['library','Issue Library']]){const b=libraryAction(label,()=>{libraryTab=key;libraryMove=null;renderIssueLibrary()});b.setAttribute('aria-pressed',String(libraryTab===key));tabs.append(b)}libraryContent.append(tabs);
 const nativeItems=q.library||[],project=data.projects.find(p=>p.id===q.project_id),legacy=(project?.pipeline?.backlog||[]).filter(b=>!nativeItems.some(i=>i.kind==='github'&&i.number===b.number)).map(b=>({key:'GH-'+b.number,kind:'github',number:b.number,title:b.title,url:b.url,eligible:false,state:'verification_pending',legacy:true})),items=[...nativeItems,...legacy],lookup=k=>items.find(i=>i.key===k),active=q.active_key||q.actual_active,next=q.start_key?lookup(q.start_key):q.queue.map(lookup).find(i=>i?.eligible);
 if(libraryTab==='queue'){
  const summary=el('section',undefined,'issue-queue-summary');summary.append(el('h3','Active Issue'));const current=lookup(active);
  if(current){summary.append(el('strong',issueDisplay(current)),el('p',q.dispatch_state==='verification_pending'?'Dispatch Verification Pending':q.dispatch_state==='reserved'?'Selected · Awaiting Actual Worker Start':q.dispatch_state==='running'?'Active Worker':'Selected','meta'));}
  else if(active)summary.append(el('p',active+' · Verification Pending'));else summary.append(el('p','No Active Issue.'));
  summary.append(el('h3','Next Up'),el('strong',next?issueDisplay(next):'No Eligible Queued Issue'),el('p',q.blocked_reason||(q.start_key?'PM Start Requested':q.auto_implementation?(active?'Eligible When Active Issue Closes':'Automatic Start Enabled'):'Awaiting PM Start'),'meta'));libraryContent.append(summary);
  if(q.start_key){const request=el('div',undefined,'issue-queue-actions');request.append(libraryAction('Cancel Start',()=>mutateIssueLibrary('cancel_start',{},'PM cancelled pending start')));libraryContent.append(request)}
  const ordered=el('ol',undefined,'issue-queue-list');ordered.setAttribute('aria-label','Ordered Issue Queue');
  for(const [idx,key] of q.queue.entries()){
   const i=lookup(key),row=el('li',undefined,'issue-queue-row');row.dataset.issueKey=key;row.draggable=!libraryBusy;row.ondragstart=e=>{libraryDrag=key;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',key)};row.ondragover=e=>{if(libraryDrag&&libraryDrag!==key)e.preventDefault()};row.ondrop=e=>{e.preventDefault();const from=libraryDrag;libraryDrag=null;if(from&&from!==key&&q.queue.includes(from))queueMoveTo(from,idx)};
   const label=el('div',undefined,'issue-queue-label');label.append(el('strong',i?issueDisplay(i):key),el('small',i?.eligible?'Eligible':i?.source_state==='closed'?'Closed · Unqueue Or Review':'Verification Pending'));if(i?.url)label.append(link('GitHub Issue',i.url));row.append(label);
   const actions=el('div',undefined,'issue-queue-actions');actions.append(libraryAction('Move',()=>{libraryMove=libraryMove===key?null:key;renderIssueLibrary();if(libraryMove)libraryContent.querySelector('.issue-move-control select')?.focus()},q.queue.length<2),libraryAction('Unqueue',()=>mutateIssueLibrary('unqueue',{issue_key:key},'PM removed '+key+' from queue')));
   if(!q.auto_implementation&&!q.start_key&&i?.eligible)actions.append(libraryAction('Start',()=>mutateIssueLibrary('start',{issue_key:key},'PM explicitly requested start of '+key),!!q.blocked_reason));
   row.append(actions);
   if(libraryMove===key){const control=el('div',undefined,'issue-move-control'),label=el('label','Move To Position '),picker=el('select');picker.setAttribute('aria-label','Move '+(i?issueDisplay(i):key)+' to position');for(let pos=0;pos<q.queue.length;pos++){const o=el('option',String(pos+1));o.value=String(pos);picker.append(o)}picker.value=String(idx);label.append(picker);control.append(label,libraryAction('Apply',()=>queueMoveTo(key,Number(picker.value))));row.append(control);}
   ordered.append(row);
  }
  if(!q.queue.length)libraryContent.append(el('p','No Queued Issues.','empty'));else libraryContent.append(ordered);
  if(q.recommendation){const d=el('details',undefined,'issue-queue-receipts');d.append(el('summary','Agent Recommendation'),el('p',q.recommendation.reason),el('p',q.recommendation.order.map(k=>lookup(k)?issueDisplay(lookup(k)):k).join(' → '),'meta'));libraryContent.append(d)}
 }else{
  const list=el('div',undefined,'issue-library-list');for(const i of items){const row=el('article',undefined,'issue-queue-row'),label=el('div',undefined,'issue-queue-label');label.append(el('strong',issueDisplay(i)),el('small',i.legacy?'Previously Recorded · Verification Pending':queueLabels[i.state]||'Verification Pending'));if(i.url)label.append(link('GitHub Issue',i.url));row.append(label);
   if(i.kind==='draft'&&i.gate_state==='pending'){row.append(libraryAction('Review Draft',()=>{const p=data.projects.find(x=>x.id===q.project_id),g=p&&gateById(p,i.decision_id);if(g){libraryDialog.close();openDraftReview(p,g,'library')}else show('Refresh To Review Draft.',null,true)}));}
   else if(i.eligible&&!q.queue.includes(i.key))row.append(libraryAction('Queue',()=>mutateIssueLibrary('enqueue',{issue_key:i.key},'PM queued '+i.key)));
   list.append(row);
  }libraryContent.append(items.length?list:el('p','No Verified Issues.','empty'));
 }
 if(q.receipts?.length){const audit=el('details',undefined,'issue-queue-receipts');audit.append(el('summary','Queue Change Receipts'));for(const r of q.receipts){const row=el('div',undefined,'receipt-row');row.append(el('strong',(r.actor==='owner'?'PM':'Agent')+' · '+r.action.replaceAll('_',' ')),el('p',r.reason),el('small',dt(r.observed_at)+' · Revision '+r.revision));audit.append(row)}libraryContent.append(audit)}
 if(libraryFailed)libraryContent.append(libraryAction('Retry Same Change',()=>mutateIssueLibrary(libraryFailed.action,{},libraryFailed.reason,libraryFailed)));
 libraryContent.scrollTop=oldScroll;
}

// Review Desk: a second, actionable view of the exact durable records, never a separate workflow.
const deskCanvas=$('review-canvas'),deskBody=$('review-canvas-body'),inboxHost=$('review-list');
const desktopDesk=()=>matchMedia('(min-width:1100px)').matches;
function reviewEntries(){return data.projects.flatMap(p=>[...pendingGates(p).map(record=>({p,kind:'gate',record})),...pendingAttention(p).map(record=>({p,kind:'attention',record}))])}
function projectBadge(p){const name=p.name.trim().split(/\s+/).filter(Boolean);return el('span',name.length>1?name.slice(0,2).map(x=>x[0]).join('').toUpperCase():name[0]?.slice(0,2).toUpperCase()||'?','project-badge')}
function syncDeskScreen(){
 const body=document.body;body.classList.toggle('mobile-detail',mobileDetail);body.classList.toggle('mobile-list',!mobileDetail);
 for(const v of ['projects','reviews','activity']){body.classList.toggle('mobile-'+v,mobileScreen===v);$('nav-'+v).setAttribute('aria-current',mobileScreen===v?'page':'false')}
 body.classList.toggle('desk-review-open',!!deskReviewDialog?.open);
 $('activity-screen').hidden=mobileScreen!=='activity'||desktopDesk();
 const counts=reviewEntries().length;$('nav-review-count').textContent=counts?String(counts):'';const guide=$('workspace-guide-link'),guideHost=desktopDesk()?document.querySelector('.masthead nav'):$('project-guide-holder');if(guide.parentElement!==guideHost)guideHost.append(guide);if(desktopDesk()){const main=$('main'),top=main.getBoundingClientRect().top+window.scrollY;main.style.setProperty('--desk-height',Math.max(280,innerHeight-top-16)+'px');}
}
function selectDeskProject(id){closeDeskReview();selected=id;mobileDetail=true;mobileScreen='projects';render();if(!desktopDesk())window.scrollTo(0,0);}
function navigateDesk(screen){
 if(screen==='request'){$('request-issue').click();return}
 closeDeskReview();mobileScreen=screen;mobileDetail=false;syncDeskScreen();renderReviewInbox();renderActivity();window.scrollTo(0,0);
}
for(const name of ['projects','reviews','activity','request'])$('nav-'+name).onclick=()=>navigateDesk(name);
function resetDeskDialog(d){
 if(!d)return;d.classList.remove('desk-review');if(d.parentElement===deskBody)document.body.append(d);if(deskReviewDialog===d){deskReviewDialog=null;deskReview=null;deskReviewKey=null;deskCanvas.hidden=true;detail.hidden=false;mobileDetail=false;syncDeskScreen();renderReviewInbox();}
}
function closeDeskReview(){const d=deskReviewDialog;if(!d)return;if(d.open)d.close();resetDeskDialog(d)}
function showDeskDialog(d,p,id){
 if(deskReviewDialog&&deskReviewDialog!==d)closeDeskReview();
 deskReviewDialog=d;deskReviewKey=id;deskReview={projectId:p.id,id};deskCanvas.hidden=false;detail.hidden=true;deskBody.append(d);d.classList.add('desk-review');
 if(!d.open)d.show();mobileScreen='reviews';mobileDetail=true;syncDeskScreen();renderReviewInbox();
 if(!desktopDesk())window.scrollTo(0,0);if(d===attentionDialog){d.scrollTop=0;d.querySelector('.attention-scroll').scrollTop=0;}
}
function openDraftReview(project,record,origin='reviews'){draftReturn={projectId:project.id,decisionId:record.id,origin};openDeskReview(project,'gate',record);}
function openDeskReview(project,kind,record){
 const p=data.projects.find(x=>x.id===project.id);if(!p)return;
 const actual=kind==='gate'?gateById(p,record.id):pendingAttention(p).find(a=>a.id===record.id);
 if(!actual||actual.id!==record.id){show('This Review Has Changed. Refresh The Inbox.',null,true);return}
 if(kind==='gate'&&actual.scope.kind==='issue_draft'){if(!draftReturn||draftReturn.decisionId!==actual.id)draftReturn={projectId:p.id,decisionId:actual.id,origin:'reviews'}}else draftReturn=null;
 closeDeskReview();selected=p.id;mobileScreen='reviews';mobileDetail=true;renderList();renderDetail();
 if(kind==='gate')openEvidence('gate',withGate(p,actual),true);else requestAttention(p,actual,true);
}
function verifyDeskReview(){
 if(!deskReviewDialog?.open||!deskReview)return;
 const p=data.projects.find(x=>x.id===deskReview.projectId),present=p&&(gateById(p,deskReview.id)||pendingAttention(p).some(a=>a.id===deskReview.id));
 if(!present){closeDeskReview();show('Review Status Has Changed. Check The Inbox.',null,true);return}
 const latest=pendingAttention(p).find(a=>a.id===deskReview.id);if(latest&&attentionTarget?.attention_id===latest.id&&(latest.prompt?.digest||null)!==(attentionTarget.prompt?.digest||null)){closeDeskReview();show('Question Updated. Reopen The Decision Before Responding.',null,true);return}
 if(gateById(p,deskReview.id)?.candidate_changed){$('pm-approve-button').disabled=true;$('pm-feedback-button').disabled=true;show('Exact Candidate Changed. A New Review Is Required.',null,true);}
}
$('desk-back').onclick=async()=>{const id=deskReviewKey,origin=draftReturn?.decisionId===id?draftReturn:null;draftReturn=null;closeDeskReview();if(origin&&origin.origin!=='reviews'){selected=origin.projectId;mobileScreen='projects';mobileDetail=origin.origin!=='requests';render();window.scrollTo(0,0);if(origin.origin==='library'){const p=data.projects.find(x=>x.id===origin.projectId);if(p){await openIssueLibrary(p);libraryTab='library';renderIssueLibrary()}}else if(origin.origin==='requests')$('issue-requests').querySelector('button')?.focus();else detail.querySelector('.decision-panel button')?.focus();return}mobileScreen='reviews';mobileDetail=false;syncDeskScreen();renderReviewInbox();window.scrollTo(0,0);if(desktopDesk())Array.from(inboxHost.querySelectorAll('[data-review-id]')).find(n=>n.dataset.reviewId===id)?.querySelector('button')?.focus();else $('nav-reviews').focus()};
for(const d of [evidence,attentionDialog])d.addEventListener('close',()=>{if(!d.open&&d.classList.contains('desk-review'))resetDeskDialog(d);else if(d===evidence&&!d.open&&returnDeskEvidence){const r=returnDeskEvidence;returnDeskEvidence=null;const p=data.projects.find(x=>x.id===r.projectId);const g=p&&gateById(p,r.decisionId);if(g)openDeskReview(p,'gate',g)}$('pm-approve-button').disabled=false;$('pm-feedback-button').disabled=false;});
function reviewCard({p,kind,record}){
 const card=el('article',undefined,'inbox-card'+(deskReviewKey===record.id?' selected-review':''));card.dataset.reviewId=record.id;
 const top=el('div',undefined,'inbox-card-top'),names=el('div',undefined,'inbox-card-names');names.append(el('strong',p.name),el('p',record.title,'inbox-record-title'));
 const gate=kind==='gate'?(record.showcase_required?'PM Testing':record.scope.gate):record.kind==='feedback'?'Feedback Requested':record.visual?'Visual Decision':'Decision Requested';
 names.append(el('small',gate+(kind==='gate'&&record.scope.issue_number?' · Issue #'+record.scope.issue_number:''),'meta'));top.append(projectBadge(p),names);card.append(top);
 if(kind==='attention'&&record.visual){const groups=record.visual.groups;names.append(el('small',groups.reduce((n,g)=>n+g.options.length,0)+' Options'+(groups.length>1?' · '+groups.length+' Groups':''),'meta'));}
 const bottom=el('div',undefined,'inbox-card-bottom');
 const action=button(kind==='gate'?'Open Review':record.visual?'Choose Direction':record.prompt?.mode==='choice'?'Choose Option':'Open Feedback',()=>kind==='gate'&&record.scope.kind==='issue_draft'?openDraftReview(p,record,'reviews'):openDeskReview(p,kind,record),kind==='gate'?'primary':'');
 action.setAttribute('aria-label',(kind==='gate'?'Open Review: ':record.visual?'Choose Direction: ':record.prompt?.mode==='choice'?'Choose Option: ':'Open Feedback: ')+record.title);if(deskReviewKey===record.id)action.setAttribute('aria-current','true');bottom.append(action);card.append(bottom);return card;
}
function taskCards(host,includeHistory=false){
 const active=[],stale=[],ended=[];
 for(const p of data.projects){for(const t of p.tasks||[])(t.verification==='verified'?active:stale).push({p,t});if(includeHistory&&p.last_task)ended.push({p,t:p.last_task});}
 const group=(title,list,mode)=>{const section=el('section',undefined,'activity-group');const h=el('div',undefined,'inbox-group-heading');h.append(el('h3',title));if(mode==='stale')h.append(el('span',String(list.length),'count'));section.append(h);
 for(const {p,t} of list){const card=el('article',undefined,'activity-card '+mode);const a=el('div',undefined,'activity-card-heading');a.append(projectBadge(p),el('strong',p.name),...(mode==='ended'?[el('span',t.state==='completed'?'Completed':t.state==='failed'?'Failed':'Paused','state-tag completed')]:[]));card.append(a,el('strong',t.summary));const provenance=el('details',undefined,'activity-provenance');provenance.append(el('summary','Task Evidence'),el('p',mode==='verified'?'Task Verified '+dt(t.observed_at):mode==='stale'?'Last Verified '+dt(t.observed_at):'Finished '+dt(t.finished_at),'meta'));if(t.worker_ref)provenance.append(el('p','Worker: '+t.worker_ref,'meta'));if(t.source_ref)provenance.append(el('p','Source: '+t.source_ref,'meta'));card.append(provenance);if(includeHistory)card.append(button('Open Project',()=>selectDeskProject(p.id)));section.append(card)}
 return section;};
 host.replaceChildren(...(active.length?[group('Actively Working',active,'verified')]:[]),...(stale.length?[group('Verification Pending',stale,'stale')]:[]),...(includeHistory&&ended.length?[group('Recent Task Receipts',ended,'ended')]:[]));if(includeHistory&&!host.childElementCount)host.append(el('p','No Verified Activity.','empty'));
}
function renderReviewInbox(){
 const entries=reviewEntries(),key=JSON.stringify([entries.map(e=>[e.p.id,e.kind,e.record]),deskReviewKey]);
 $('review-count').textContent=entries.length+' Decision'+(entries.length===1?'':'s')+' Awaiting You';
 if(key!==lastInboxKey){lastInboxKey=key;inboxHost.replaceChildren(...entries.map(reviewCard));if(!entries.length)inboxHost.append(el('p','Nothing Needs Your Attention.','empty')); }
 $('inbox-metrics').hidden=true;
}
function renderActivity(){const key=JSON.stringify(data.projects.map(p=>[p.id,p.tasks,p.last_task]));if(key===lastActivityKey)return;lastActivityKey=key;taskCards($('inbox-activity'));taskCards($('activity-list'),true)}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&deskReviewDialog?.open&&!document.querySelector('dialog:modal')){e.preventDefault();if(draftReturn?.decisionId===deskReviewKey){$('desk-back').click();return}closeDeskReview();mobileScreen='reviews';syncDeskScreen();}});window.addEventListener('resize',()=>{syncDeskScreen()});new ResizeObserver(()=>{if(desktopDesk())syncDeskScreen()}).observe(document.querySelector('.environment'));
refresh();setInterval(()=>{if(!document.hidden)refresh()},5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});window.addEventListener('focus',()=>{if(!document.hidden)refresh()});
