import base64,hashlib,json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from io import BytesIO
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['WB_SITE_WORK_OUTPUT']);OUT.mkdir(parents=True,exist_ok=True)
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
  for sid,name in [('appgprj_syntheticworkbench','Project Workbench (Synthetic)'),('appgprj_syntheticwidget','Example Widget (Synthetic)')]:
   call(origin,'register_project',{'kind':'sites','source_id':sid,'source_url':'https://'+sid.replace('_','-')+'.chatgpt.site','name':name,'observed_at':stamp()})
  pid='sites:appgprj_syntheticworkbench'
  mobile=w<1100
  ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,accept_downloads=True)
  external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
  (page.locator('#nav-request') if mobile else page.locator('#request-issue')).click()
  expect(page.locator('#issue-dialog')).to_be_visible()
  picker=page.locator('#issue-project');assert set(['Project Workbench (Synthetic)','Example Widget (Synthetic)','QA Fixture']).issubset(set(picker.locator('option').all_text_contents()))
  picker.select_option('sites:appgprj_syntheticwidget');assert picker.input_value()=='sites:appgprj_syntheticwidget'
  picker.select_option(pid)
  page.locator('#issue-text').fill('Synthetic: Improve the Site request picker.')
  img=Image.new('RGB',(300,160),(44,48,78));ImageDraw.Draw(img).text((12,12),'SYNTHETIC SCREENSHOT',fill='white');b=BytesIO();img.save(b,'PNG');png=b.getvalue()
  page.locator('#issue-files').set_input_files([{'name':'synthetic-site.png','mimeType':'image/png','buffer':png}])
  expect(page.locator('#issue-file-list')).to_contain_text('synthetic-site.png')
  page.screenshot(path=str(OUT/f'Site-Request-Picker-{w}x{h}.png'))
  page.locator('#issue-submit').click();expect(page.locator('#issue-dialog')).not_to_be_visible()
  q=call(origin,'list_requests')['issue_requests'];assert len(q)==1 and q[0]['source_kind']=='sites' and q[0]['project_id']==pid
  req=q[0];claim={'request_id':req['id'],'claim_token':'synthetic-claim'}
  call(origin,'claim_issue_request',claim)
  draft=call(origin,'publish_issue_request_draft',{**claim,'title':'Improve Site Request Picker','body':'Synthetic exact local Site work; test selected project and attachment.','source_ref':'Synthetic fixture'})
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);page.get_by_role('button',name='Review Issue Draft').click()
  expect(page.locator('#evidence-dialog')).to_be_visible();expect(page.locator('#evidence-showcase')).to_contain_text('Private Request Attachments')
  with page.expect_download() as dl:page.locator('#evidence-showcase').get_by_role('link',name='Download').click()
  assert Path(dl.value.path()).read_bytes()==png
  page.locator('#desk-back').click()
  if mobile:page.locator('#nav-reviews').click()
  # Inbox is the authoritative path to the exact review; scope labels are local Site, not external GitHub.
  page.locator('#review-list').get_by_role('button',name='Open Review: Improve Site Request Picker').click()
  expect(page.locator('#evidence-dialog')).to_be_visible()
  expect(page.locator('#evidence-description')).to_contain_text('not publishing the Site or creating a GitHub issue')
  page.screenshot(path=str(OUT/f'Site-Exact-Draft-{w}x{h}.png'))
  page.locator('#pm-approve-button').click();expect(page.locator('#approval-dialog')).to_be_visible()
  expect(page.locator('#approval-scope-details')).to_contain_text('No Publication')
  with page.expect_response(lambda r:r.url.endswith('/api/approval') and r.request.method=='POST') as reply:
   page.locator('#approval-confirm').click()
  response=reply.value;body=response.json();assert response.status==200 and body['state']=='accepted'
  expect(page.locator('#approval-dialog')).not_to_be_visible()
  for _ in range(80):
   gate=next(p for p in call(origin,'get_workspace')['projects'] if p['id']==pid)['latest_gate']
   if gate['state']=='accepted':break
   time.sleep(.1)
  assert gate['state']=='accepted',gate
  work=call(origin,'record_site_work_issue',{'request_id':req['id'],'decision_id':draft['decision_id'],'candidate':gate['scope']['candidate'],'source_ref':'Synthetic exact local issue receipt'})
  assert work['state']=='queued' and work['id'].startswith('SWI-')
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
  if mobile:page.locator('#nav-projects').click()
  expect(page.locator('#issue-requests')).to_be_empty()
  page.get_by_role('button',name='Project Workbench (Synthetic)',exact=False).click()
  worklist=page.locator('#detail .pipeline-backlog');expect(worklist).to_contain_text('Site Work Issues')
  if not worklist.evaluate('(e)=>e.open'):worklist.locator('summary').click()
  expect(worklist).to_contain_text('Queued')
  page.screenshot(path=str(OUT/f'Site-Queued-Receipt-{w}x{h}.png'))
  sel={'site_work_issue_id':work['id'],'candidate':work['candidate'],'worker_ref':'synthetic-selected','source_ref':'Synthetic selection'}
  queue=call(origin,'get_issue_queue',{'project_id':pid})
  reservation=call(origin,'select_next_issue',{'project_id':pid,'expected_revision':queue['revision'],'operation_id':'synthetic-site-select','issue_key':work['id'],'worker_ref':sel['worker_ref'],'source_ref':sel['source_ref'],'reason':'Synthetic exact next approved issue'})['receipt']['after']['reservation']
  assert reservation['issue_key']==work['id'] and reservation['worker_ref']==sel['worker_ref']
  got=call(origin,'read_site_work_file_chunk',{**sel,'file_id':req['files'][0]['id'],'index':0});assert base64.b64decode(got['base64'])==png
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(worklist).to_contain_text('Selected');expect(page.locator('#issue-requests')).to_be_empty()
  assert next(x for x in call(origin,'get_workspace')['issue_requests'] if x['id']==req['id'])['state']=='issue_created'
  assert not external,external;assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  print(f'PASS {w}x{h}: both Sites and GitHub picker, private actual file upload/download, exact owner draft approval and local queued/selected Site receipt',flush=True)
 finally:
  if ctx:ctx.close()
  server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
 for w,h in [(1440,1000),(820,1180),(400,880)]:run(browser,w,h)
 browser.close()

