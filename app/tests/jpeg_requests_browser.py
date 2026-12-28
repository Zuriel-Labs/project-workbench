"""Synthetic Native JPEG and fulfilled-request browser regression (no real owner state)."""
import base64,hashlib,json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from io import BytesIO
from PIL import Image,ImageDraw,ImageCms
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1];OUT=Path(os.environ['WB_JPEG_OUTPUT']);OUT.mkdir(parents=True,exist_ok=True)
def stamp():return datetime.now(timezone.utc).isoformat()
def call(origin,name,args={}):
 r=urllib.request.Request(origin+'/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(r,timeout=15) as f:v=json.load(f)['result']
 assert not v.get('isError'),v
 return v['structuredContent']
def fixture():
 im=Image.effect_noise((1440,3120),12).convert('RGB');d=ImageDraw.Draw(im)
 for i in range(13):
  y=140+i*210;d.rounded_rectangle((40,y,1400,y+100),radius=20,fill=(35+3*i,45+2*i,68+4*i));d.text((90,y+30),'SYNTHETIC Mobile Workbench Panel '+str(i+1),fill=(220,225,240))
 ex=Image.Exif();ex[271]='Synthetic Android-like';ex[274]=1;icc=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes();b=BytesIO();im.save(b,'JPEG',quality=85,exif=ex,icc_profile=icc)
 raw=b.getvalue();padded=raw+bytes(8192)+bytes([255])*32;decoded=Image.open(BytesIO(padded));decoded.load();assert decoded.size==(1440,3120);assert 100000<len(padded)<5*1024*1024
 (OUT/'Synthetic_Android_Firefox.jpg').write_bytes(padded)
 print('FIXTURE',len(padded),hashlib.sha256(padded).hexdigest(),'Pillow decoded',decoded.size,'EOI offset',len(raw)-2,flush=True)
 return padded
JPEG=fixture()
def run(browser,w,h,old=False):
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 origin=f'http://127.0.0.1:{port}';env=dict(os.environ)
 for k in ['WB_SHOWCASE_FIXTURE','WB_VISUAL_FIXTURE','WB_MARKDOWN_FIXTURE']:env.pop(k,None)
 server=subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)],cwd=Path(os.environ['WB_JPEG_OLD_ROOT']) if old else ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True);ctx=None
 try:
  for _ in range(150):
   try:call(origin,'get_workspace');break
   except (OSError,KeyError):time.sleep(.1)
  else:raise RuntimeError('Fixture startup failed')
  pid='github:9520';source='https://github.com/fixture/requests-qa'
  call(origin,'register_project',{'kind':'github','source_id':'9520','source_url':source,'name':'Example Portal (Synthetic)','observed_at':stamp()})
  mobile=w<1100;ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,accept_downloads=True);external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin);expect(page.locator('#release')).to_have_text('1.5.1' if old else '1.7.0')
  (page.locator('#nav-request') if mobile else page.locator('#request-issue')).click();page.locator('#issue-project').select_option(pid);page.locator('#issue-text').fill('Synthetic: attach a real padded mobile JPEG.')
  page.locator('#issue-files').set_input_files([{'name':'Synthetic_Android_Firefox.jpg','mimeType':'image/jpeg','buffer':JPEG}]);expect(page.locator('#issue-file-list')).to_contain_text('Synthetic_Android_Firefox.jpg')
  preview=page.locator('#issue-file-list img');expect(preview).to_be_visible();page.wait_for_function("()=>{const i=document.querySelector('#issue-file-list img');return i?.complete&&i.naturalHeight===96&&i.naturalWidth>0}")
  if not old:page.screenshot(path=str(OUT/f'JPEG-Picker-{w}x{h}.png'))
  with page.expect_response(lambda r:r.url.endswith('/api/issue-upload') and r.request.method=='POST',timeout=60000) as uploaded:page.locator('#issue-submit').click()
  res=uploaded.value;out=res.json()
  if old:
   assert res.status==400 and out['error']=='Invalid JPEG raster.',out;expect(page.locator('#issue-error')).to_contain_text('Invalid JPEG raster');page.screenshot(path=str(OUT/'Old-Exact-JPEG-Rejection.png'))
   rr=call(origin,'get_workspace')['issue_requests'];assert len(rr)==1 and rr[0]['state']=='staged' and not rr[0]['files'][0]['verified']
   print('OLD EXACT 1.5.1 REPRODUCED: browser decoded 1440×3120, HTTP400 Invalid JPEG raster, staged unsubmitted',flush=True);return
  assert res.status==200 and out['verified'],out;expect(page.locator('#issue-dialog')).not_to_be_visible(timeout=60000);expect(page.locator('#issue-requests')).to_contain_text('Request Submitted');page.screenshot(path=str(OUT/f'JPEG-Submitted-{w}x{h}.png'))
  req=call(origin,'list_requests')['issue_requests'][0];f=req['files'][0];assert (f['bytes'],f['sha256'],f['width'],f['height'])==(len(JPEG),hashlib.sha256(JPEG).hexdigest(),1440,3120) and f['verified']
  claim={'request_id':req['id'],'claim_token':'jpeg-proof-claim'};call(origin,'claim_issue_request',claim)
  recovered=b''.join(base64.b64decode(call(origin,'read_issue_request_file_chunk',{**claim,'file_id':f['id'],'index':i})['base64']) for i in range((len(JPEG)+49151)//49152));assert recovered==JPEG
  gate=call(origin,'publish_issue_request_draft',{**claim,'title':'Synthetic JPEG Issue','body':'Isolated exact request draft; no external transfer.','source_ref':'Synthetic verification'})
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
  if mobile:page.locator('#nav-reviews').click()
  page.get_by_role('button',name='Open Review: Synthetic JPEG Issue').click()
  with page.expect_download() as dl:page.locator('#evidence-showcase').get_by_role('link',name='Download').click()
  assert Path(dl.value.path()).read_bytes()==JPEG
  page.locator('#pm-approve-button').click()
  with page.expect_response(lambda r:r.url.endswith('/api/approval') and r.request.method=='POST') as reply:page.locator('#approval-confirm').click()
  assert reply.value.status==200 and reply.value.json()['state']=='accepted'
  call(origin,'record_issue_request_created',{'request_id':req['id'],'decision_id':gate['decision_id'],'issue_number':3,'issue_url':source+'/issues/3','source_ref':'Synthetic verified issue creation'})
  call(origin,'observe_project',{'project_id':pid,'expected_revision':0,'workflow':'waiting','source_kind':'github','source_ref':'Synthetic actual open issue','summary':'Open issue #3','observed_at':stamp(),'evidence':{'issue':{'number':3,'url':source+'/issues/3','title':'Synthetic JPEG Issue','description':'Isolated issue receipt','observed_at':stamp()}}})
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
  if mobile:page.locator('#nav-projects').click()
  expect(page.locator('#issue-requests')).to_be_empty();page.get_by_role('button',name='Example Portal (Synthetic)',exact=False).click()
  hist=page.locator('#detail .receipt-history');expect(hist).to_be_visible();hist.locator('summary').click();expect(hist).to_contain_text('Issue Request Fulfilled');expect(hist).to_contain_text('GitHub Issue #3');page.screenshot(path=str(OUT/f'Fulfilled-Intake-History-{w}x{h}.png'))
  call(origin,'observe_project',{'project_id':pid,'expected_revision':1,'workflow':'completed','source_kind':'github','source_ref':'Synthetic verified closure','summary':'Issue #3 closed','observed_at':stamp()})
  call(origin,'observe_pipeline',{'project_id':pid,'issue_role':'historical','recorded_issue_number':3,'backlog':[],'source_ref':'Synthetic closed historical','observed_at':stamp()})
  page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator('#issue-requests')).to_be_empty()
  rr=next(x for x in call(origin,'get_workspace')['issue_requests'] if x['id']==req['id']);assert rr['state']=='issue_created' and json.loads(rr['outcome'])['issue_number']==3
  assert not external,external;assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  print(f'PASS {w}x{h}: actual browser decode, exact padded JPEG upload/retrieval, approval HTTP200, fulfilled GitHub intake hidden open and closed, history retained',flush=True)
 finally:
  if ctx:ctx.close()
  server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
 if os.environ.get('WB_JPEG_OLD_ROOT'):run(b,1440,1000,True)
 for w,h in [(1440,1000),(820,1180),(400,880)]:run(b,w,h)
 b.close()
