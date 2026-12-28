"""Five native viewport acceptance profiles using isolated synthetic Site drafts only."""
import base64,json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from io import BytesIO
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1];OUT=Path(os.environ['WB_DRAFT_OUTPUT']);OUT.mkdir(parents=True,exist_ok=True)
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
 server=subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 ctx=None
 try:
  for _ in range(150):
   try:call(origin,'get_workspace');break
   except (OSError,KeyError):time.sleep(.1)
  else:raise RuntimeError('Fixture startup failed')
  sid='appgprj_syntheticdrafts';pid='sites:'+sid;url='https://syntheticdrafts.chatgpt.site'
  call(origin,'register_project',{'kind':'sites','source_id':sid,'source_url':url,'name':'Synthetic Drafts','observed_at':stamp()})
  scope={'kind':'site_review','candidate':'synthetic-pm-exact','gate':'PM Testing','title':'Existing PM'}
  pm=call(origin,'publish_review_gate',{'project_id':pid,'expected_revision':0,'scope':scope,'title':'Existing PM','detail':'Existing independent PM candidate','source_ref':'Synthetic fixture','observed_at':stamp(),'showcase':{'candidate':scope['candidate'],'delivery_version':'Fixture PM','changes':['Existing independent work'],'what_to_test':['Verify the isolated synthetic fixture'],'checks':['Fixture evidence'],'exclusions':['No production action'],'approval_scope':'Exact PM fixture only','boundaries':'No publication','links':[{'kind':'app','label':'Synthetic Site','url':url,'source_ref':'Fixture only'}]}})
  mobile=w<1100;ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,accept_downloads=True,permissions=['clipboard-read','clipboard-write'])
  external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
  img=Image.new('RGB',(300,160),(44,48,78));ImageDraw.Draw(img).text((12,12),'SYNTHETIC PRIVATE SCREENSHOT',fill='white');b=BytesIO();img.save(b,'PNG');png=b.getvalue()
  drafts={}
  for key in ('A','B'):
   (page.locator('#nav-request') if mobile else page.locator('#request-issue')).click()
   page.locator('#issue-project').select_option(pid);page.locator('#issue-text').fill('Original intake '+key)
   if key=='A':page.locator('#issue-files').set_input_files([{'name':'synthetic-draft.png','mimeType':'image/png','buffer':png}])
   page.locator('#issue-submit').click();expect(page.locator('#issue-dialog')).not_to_be_visible()
   req=next(x for x in call(origin,'list_requests')['issue_requests'] if x['request_text']=='Original intake '+key)
   claim={'request_id':req['id'],'claim_token':'synthetic-claim-'+key};call(origin,'claim_issue_request',claim)
   gate=call(origin,'publish_issue_request_draft',{**claim,'title':'Draft '+key,'body':'Exact original body '+key,'source_ref':'Synthetic draft '+key});drafts[key]=(req,gate)
  a,g=drafts['A'];other=drafts['B'][1]['decision_id'];old=g['decision_id']
  def review_state(tab,title,decision):
   expect(tab.locator('#evidence-dialog')).to_be_visible();expect(tab.locator('#evidence-dialog')).to_contain_text(title)
   expect(tab.locator('#evidence-scope')).not_to_have_attribute('open','');tab.locator('#evidence-scope > summary').click();expect(tab.locator('#evidence-decision-id')).to_have_text(decision);tab.locator('#evidence-scope > summary').click()
   expect(tab.locator('#pm-feedback-button')).to_be_visible();expect(tab.locator('#pm-approve-button')).to_be_visible()
   assert tab.locator('#evidence-dialog').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  def inbox(tab,title):
   tab.evaluate("window.dispatchEvent(new Event('focus'))");tab.wait_for_timeout(250)
   if mobile:tab.locator('#nav-reviews').click()
   tab.locator('#review-list').get_by_role('button',name='Open Review: '+title,exact=True).click()
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
  if mobile:page.locator('#nav-projects').click()
  page.get_by_role('button',name='Synthetic Drafts',exact=False).click()
  page.locator('#detail .decision-panel').filter(has=page.get_by_text('Draft A',exact=True)).get_by_role('button',name='Review Exact Candidate').click();review_state(page,'Draft A',old)
  page.locator('#desk-back').click();expect(page.locator('#detail')).to_be_visible()
  page.get_by_role('button',name='Open Issue Library',exact=True).click()
  dlg=page.locator('#issue-library-dialog');dlg.get_by_role('button',name='Issue Library',exact=True).click()
  dlg.locator('.issue-queue-row').filter(has_text='Draft A').get_by_role('button',name='Review Draft').click();review_state(page,'Draft A',old)
  page.locator('#desk-back').click();expect(dlg).to_be_visible();page.locator('#issue-library-close').click()
  if mobile:page.locator('#nav-projects').click()
  page.locator('#issue-requests').locator('article, section, div').filter(has_text='Original intake A').filter(has=page.get_by_role('button',name='Review Issue Draft')).last.get_by_role('button',name='Review Issue Draft').click()
  review_state(page,'Draft A',old);page.locator('#desk-back').click()
  inbox(page,'Draft A');review_state(page,'Draft A',old);raw=next(g for p in call(origin,'get_workspace')['projects'] if p['id']==pid for g in p['gates'] if g['id']==old)['detail'];assert 'workbench-request:' in raw;assert 'workbench-request:' not in page.locator('#evidence-description .markdown-body').inner_text();page.locator('#evidence-description').get_by_role('button',name='Copy Markdown').click();assert page.evaluate('navigator.clipboard.readText()')==raw;page.screenshot(path=str(OUT/f'Draft-Actions-{w}x{h}.png'))
  stale=ctx.new_page();stale.goto(origin);inbox(stale,'Draft A');review_state(stale,'Draft A',old);stale.locator('#pm-approve-button').click();expect(stale.locator('#approval-dialog')).to_be_visible()
  page.locator('#pm-feedback-button').click();expect(page.locator('#pm-feedback-dialog')).to_be_visible();page.locator('#pm-feedback-cancel').click();review_state(page,'Draft A',old)
  page.locator('#pm-feedback-button').click();page.locator('#pm-feedback-text').fill('Please revise only Draft A.');page.screenshot(path=str(OUT/f'Draft-Feedback-{w}x{h}.png'))
  with page.expect_response(lambda r:r.url.endswith('/api/issue-draft-feedback') and r.request.method=='POST') as reply:page.locator('#pm-feedback-form button[type=submit]').click()
  assert reply.value.status==200,reply.value.text();expect(page.locator('#pm-feedback-dialog')).not_to_be_visible()
  with stale.expect_response(lambda r:r.url.endswith('/api/approval') and r.request.method=='POST') as reply:stale.locator('#approval-confirm').click()
  assert reply.value.status==409,reply.value.text()
  f=call(origin,'list_requests')['issue_draft_feedback'][0];assert f['gate_id']==old and f['request_id']==a['id']
  claim={'feedback_id':f['id'],'claim_token':'fixture-revision'};saved=call(origin,'claim_issue_draft_feedback',claim);assert saved['request']['id']==a['id']
  blob=call(origin,'read_issue_draft_feedback_file_chunk',{**claim,'file_id':a['files'][0]['id'],'index':0});assert base64.b64decode(blob['base64'])==png
  rev=call(origin,'publish_revised_issue_draft',{**claim,'title':'Draft A Revised','body':'Exact updated scope A only.','source_ref':'Synthetic revised draft'});assert rev['revision']==2
  inbox(page,'Draft A Revised');review_state(page,'Draft A Revised',rev['decision_id']);expect(page.locator('#evidence-showcase')).to_contain_text('Draft Revision 2')
  page.get_by_text('Previous Draft And Feedback',exact=True).click();expect(page.locator('#evidence-showcase')).to_contain_text('Please revise only Draft A.')
  with page.expect_download() as dl:page.locator('#evidence-showcase').get_by_role('link',name='Download').click()
  assert Path(dl.value.path()).read_bytes()==png;page.screenshot(path=str(OUT/f'Draft-Revision-{w}x{h}.png'))
  page.locator('#pm-approve-button').click();expect(page.locator('#approval-scope-details')).to_contain_text('Draft Revision 2')
  page.locator('#approval-dialog').get_by_role('button',name='Cancel',exact=True).click();review_state(page,'Draft A Revised',rev['decision_id'])
  page.locator('#pm-approve-button').click()
  with page.expect_response(lambda r:r.url.endswith('/api/approval') and r.request.method=='POST') as reply:page.locator('#approval-confirm').click()
  assert reply.value.status==200 and reply.value.json()['state']=='accepted'
  state=call(origin,'get_workspace');p=next(x for x in state['projects'] if x['id']==pid);assert {x['id'] for x in p['gates']}=={other,pm['decision_id']}
  assert state['issue_draft_feedback'][0]['revised_gate_id']==rev['decision_id'];assert not external,external;assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  print(f'PASS {w}x{h}: exact routes, cancel/back, two-tab stale denial, private preserved source/attachment, exact revision 2 accepted, B/PM unchanged',flush=True)
 finally:
  if ctx:ctx.close()
  server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
 for w,h in [(1440,1000),(1180,820),(820,1180),(400,880),(880,400)]:run(b,w,h)
 b.close()
