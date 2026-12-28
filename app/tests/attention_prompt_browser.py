"""Actual isolated structured attention questions; no live reads or writes."""
import json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1];OUT=Path(os.environ['WB_ATTENTION_OUTPUT']);OUT.mkdir(parents=True,exist_ok=True)
def stamp():return datetime.now(timezone.utc).isoformat()
def call(origin,name,args={}):
 r=urllib.request.Request(origin+'/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(r,timeout=10) as f:v=json.load(f)['result']
 assert not v.get('isError'),v
 return v['structuredContent']
def run(browser,w,h):
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 origin=f'http://127.0.0.1:{port}';env=dict(os.environ)
 for k in ['WB_SHOWCASE_FIXTURE','WB_VISUAL_FIXTURE','WB_MARKDOWN_FIXTURE']:env.pop(k,None)
 server=subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True);ctx=None
 try:
  for _ in range(150):
   try:call(origin,'get_workspace');break
   except (OSError,KeyError):time.sleep(.1)
  else:raise RuntimeError('Fixture startup failed')
  pid='github:9876';source='https://github.com/fixture/example-workflow'
  call(origin,'register_project',{'kind':'github','source_id':'9876','name':'Example App (Synthetic)','source_url':source,'observed_at':stamp()})
  title='Choose Example App Merge Workflow Handling'
  detail='Synthetic example of the existing plain-text decision shape. The Canary is verified and the illustrative PR changes only party/. An existing workflow builds unrelated images on every main push. Recommendation: narrow the trigger before merge. Alternative: keep the existing workflow and explicitly authorize its normal build effects in a future exact merge. **No merge or Production promotion is authorized by this response.**\n\n'+'\n\n'.join(f'Additional original verification paragraph {i}: evidence remains independently readable.' for i in range(40))
  att=call(origin,'publish_attention',{'project_id':pid,'scope_key':'fixture-workflow','kind':'decision','title':title,'detail':detail,'source_ref':'Isolated example of original immutable evidence','source_url':source+'/pull/3','observed_at':stamp()})
  def row():return next(x for x in call(origin,'get_workspace')['projects'] if x['id']==pid)['attention'][0]
  a=row();prompt={'mode':'choice','question':'How should Example App handle the merge workflow?','options':[{'id':'fix-trigger','label':'Fix Workflow Trigger','description':'Limit builds to relevant changes, then reverify the same PR.'},{'id':'keep-builds','label':'Keep Workflow And Allow Its Builds','description':'Keep the existing trigger. Its normal build effects would need separate exact merge authorization.'}],'recommended_option_id':'fix-trigger','allow_notes':False,'context':'**Why:** The Party-only changes do not need unrelated container builds.'}
  call(origin,'attach_attention_prompt',{'project_id':pid,'attention_id':att['attention_id'],'expected_base_digest':a['attention_base_digest'],'prompt':prompt,'source_ref':'Synthetic verified choice labels from request'})
  mobile=w<1100;ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile);external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
  assert page.get_by_text('Private Workspace',exact=True).count()==0
  if mobile:
   page.locator('#nav-projects').click();page.screenshot(path=str(OUT/f'Grouped-Projects-{w}x{h}.png'));page.locator('#nav-reviews').click()
  page.get_by_role('button',name='Choose Option: '+title).click()
  d=page.locator('#attention-dialog');expect(d).to_be_visible();expect(page.locator('#attention-title')).to_have_text(prompt['question'])
  one=page.get_by_role('radio',name='Fix Workflow Trigger');two=page.get_by_role('radio',name='Keep Workflow And Allow Its Builds')
  expect(one).to_be_visible();expect(two).to_be_visible();expect(one).not_to_be_checked();expect(two).not_to_be_checked()
  expect(page.locator('.attention-recommendation')).to_have_text('Recommendation: Fix Workflow Trigger')
  expect(page.locator('#attention-answer')).to_be_hidden();expect(page.locator('#attention-submit')).to_have_text('Submit Choice');expect(page.locator('#attention-submit')).to_be_disabled()
  assert not page.locator('#attention-original').evaluate('(e)=>e.open')
  assert 'Synthetic example' in page.locator('#attention-detail').text_content()
  page.screenshot(path=str(OUT/f'Actionable-Choice-{w}x{h}.png'))
  two.check();expect(two).to_be_checked();expect(one).not_to_be_checked();expect(page.locator('#attention-submit')).to_be_enabled()
  # Switching choice or returning to the inbox doesn't submit anything.
  one.check();expect(two).not_to_be_checked()
  assert row()['state']=='pending'
  page.locator('#desk-back').click();page.get_by_role('button',name='Choose Option: '+title).click();expect(one).to_be_checked()
  page.locator('#attention-original summary').click();expect(page.locator('#attention-detail')).to_contain_text('Additional original verification paragraph 39')
  assert not page.evaluate('document.documentElement.scrollWidth>innerWidth+1')
  # Original can scroll while decision action stays visible; collapse then capture selected state.
  page.locator('#attention-original summary').click();page.locator('.attention-scroll').evaluate('(e)=>e.scrollTop=0')
  page.screenshot(path=str(OUT/f'Actionable-Choice-Selected-{w}x{h}.png'))
  page.locator('#attention-submit').click();expect(d).not_to_be_visible()
  for _ in range(80):
   rr=row()
   if rr['state']=='responded':break
   time.sleep(.1)
  assert rr['state']=='responded' and rr['prompt_response']['option_id']=='fix-trigger';assert rr['detail']==detail
  q=call(origin,'list_requests');assert not q['accepted_decisions']
  # Legacy feedback displays answer above details; no manufactured choices.
  if mobile:page.locator('#nav-reviews').click()
  page.get_by_role('button',name='Open Feedback: Choose design treatment').click()
  expect(page.locator('#attention-title')).to_have_text('Choose design treatment')
  expect(page.locator('#attention-choices')).to_be_hidden();expect(page.locator('#attention-response')).to_be_visible();expect(page.locator('#attention-submit')).to_have_text('Submit Feedback')
  expect(page.locator('#attention-submit')).to_be_disabled();assert not page.locator('#attention-original').evaluate('(e)=>e.open')
  assert not external,external;assert not errors,errors
  print(f'PASS {w}x{h}: clear question/choices/recommendation, explicit radio required, durable typed choice, preserved full evidence, legacy response, no redundant private tag',flush=True)
 finally:
  if ctx:ctx.close()
  server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
 for w,h in [(1440,1000),(820,1180),(400,880)]:run(b,w,h)
 b.close()

