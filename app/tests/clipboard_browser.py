"""Actual trusted Chromium clipboard delivery on desktop; synthetic ClipboardEvent for mobile handlers.
No production traffic, clipboard access exists solely in this test browser context."""
import base64,hashlib,json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ['WB_CLIPBOARD_OUTPUT']);OUT.mkdir(parents=True,exist_ok=True)
JPEG=(ROOT/'tests/fixtures/mobile-baseline.jpg').read_bytes()
def b64(b):return base64.b64encode(b).decode()
def sha(b):return hashlib.sha256(b).hexdigest()
def call(origin,name,args={}):
 r=urllib.request.Request(origin+'/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(r,timeout=15) as f:v=json.load(f)['result']
 assert not v.get('isError'),v
 return v['structuredContent']
def stamp():return datetime.now(timezone.utc).isoformat()
def paste(page,data,mime='image/png',name='image.png',text=None,target='#issue-text',size=None):
 return page.locator(target).evaluate("""(el,a)=>{const b=a.size?new Uint8Array(a.size):Uint8Array.from(atob(a.b64),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([b],a.name,{type:a.mime}));if(a.text!==null)dt.setData('text/plain',a.text);const e=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});el.dispatchEvent(e);return {prevented:e.defaultPrevented,items:dt.items.length,files:dt.files.length}}""",{'b64':b64(data),'mime':mime,'name':name,'text':text,'size':size})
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
  pid='github:9611';source='https://github.com/fixture/clipboard-qa'
  call(origin,'register_project',{'kind':'github','source_id':'9611','source_url':source,'name':'Clipboard Fixture','observed_at':stamp()})
  mobile=w<1100;ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,accept_downloads=True)
  external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
  screenshot=page.screenshot(path=str(OUT/f'Copied-Synthetic-Screenshot-{w}x{h}.png'))
  # Clipboard event outside the modal must not be intercepted.
  assert not paste(page,screenshot,target='#search')['prevented']
  (page.locator('#nav-request') if mobile else page.locator('#request-issue')).click();page.locator('#issue-project').select_option(pid)
  text=page.locator('#issue-text');text.fill('Synthetic clipboard request.\n');text.focus()
  filelist=page.locator('#issue-file-list');expect(filelist.locator('li')).to_have_count(0)
  if not mobile:
   # Browser clipboard permission belongs only to the disposable test harness, not the application.
   ctx.grant_permissions(['clipboard-read','clipboard-write'],origin=origin)
   page.evaluate("navigator.clipboard.writeText('**Plain Markdown Paste**')")
   text.press('Control+End');page.keyboard.press('Control+v');expect(text).to_have_value('Synthetic clipboard request.\n**Plain Markdown Paste**')
   page.evaluate("""()=>{window.observedPaste=[];document.getElementById('issue-text').addEventListener('paste',e=>{for(const i of e.clipboardData.items){if(i.kind==='file'&&i.type.startsWith('image/')){const f=i.getAsFile();window.observedPaste.push({trusted:e.isTrusted,bytes:f.size});f.arrayBuffer().then(b=>crypto.subtle.digest('SHA-256',b)).then(d=>{window.observedPaste.at(-1).hash=Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('')})}}})}""")
   page.evaluate("""async s=>{const b=Uint8Array.from(atob(s),c=>c.charCodeAt(0));await navigator.clipboard.write([new ClipboardItem({'image/png':new Blob([b],{type:'image/png'})})])}""",b64(screenshot))
   text.focus();page.keyboard.press('Control+v');expect(filelist.locator('li')).to_have_count(1)
   page.wait_for_function("window.observedPaste.length===1&&!!window.observedPaste[0].hash")
   observed=page.evaluate("window.observedPaste.map(({trusted,bytes,hash})=>({trusted,bytes,hash}))")[0];assert observed['trusted'],observed
   # Chromium can re-encode clipboard PNG. The received event bytes, not source screenshot bytes, are authoritative.
   pasted_hash=observed['hash'];pasted_size=observed['bytes']
   print('TRUSTED desktop clipboard PNG event',json.dumps(observed),flush=True)
  else:
   result=paste(page,screenshot,name='');assert result=={'prevented':True,'items':1,'files':1},result
   pasted_hash=sha(screenshot);pasted_size=len(screenshot)
   expect(filelist.locator('li')).to_have_count(1)
  expect(filelist).to_contain_text('Pasted-Image-1.png');expect(filelist.locator('img')).to_have_count(1)
  # The item and file views of the same event must not create duplicate attachments.
  mixed=paste(page,JPEG,'image/jpeg','image.jpg','**Mixed Text Remains Native**')
  assert mixed=={'prevented':False,'items':2,'files':1},mixed
  expect(filelist.locator('li')).to_have_count(2);expect(filelist).to_contain_text('Pasted-Image-2.jpg')
  # Synthetic dispatch has no browser default text insertion; actual plain text paste was verified above.
  notes=b'Private selected file bytes.'
  page.locator('#issue-files').set_input_files([{'name':'notes.txt','mimeType':'text/plain','buffer':notes}]);expect(filelist.locator('li')).to_have_count(3)
  page.locator('#issue-files').set_input_files([{'name':'temporary.txt','mimeType':'text/plain','buffer':b'temporary'}]);expect(filelist.locator('li')).to_have_count(4)
  filelist.get_by_role('button',name='Remove temporary.txt').click();expect(filelist.locator('li')).to_have_count(3)
  # Reject unsupported and too-large pasted files while retaining draft, other selections, and no durable request.
  paste(page,b'<svg/>','image/svg+xml','image.svg');expect(page.locator('#issue-error')).to_contain_text('Unsupported file')
  paste(page,b'',size=5*1024*1024+1);expect(page.locator('#issue-error')).to_contain_text('Unsupported file')
  expect(filelist.locator('li')).to_have_count(3);assert call(origin,'list_requests')['issue_requests']==[]
  # Count and total limits use shared collection. Remove temporary picker additions before the byte round trip.
  page.locator('#issue-files').set_input_files([{'name':f'cap{i}.txt','mimeType':'text/plain','buffer':b'cap'} for i in range(3)])
  expect(filelist.locator('li')).to_have_count(5);expect(page.locator('#issue-error')).to_contain_text('Maximum 5 Files')
  for i in range(2):filelist.get_by_role('button',name=f'Remove cap{i}.txt').click()
  expect(filelist.locator('li')).to_have_count(3)
  # Separate oversized-total case with exactly 5 files can be exercised without upload.
  text_before=text.input_value();assert text_before.startswith('Synthetic clipboard request.')
  expect(filelist.locator('img')).to_have_count(2)
  assert page.locator('#issue-dialog').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  page.screenshot(path=str(OUT/f'Paste-And-Picker-{w}x{h}.png'))
  # Simulate an interrupted upload. Existing native retry retains the exact staged id and file bytes.
  interrupted=[False]
  def transient(route):
   if not interrupted[0]:
    interrupted[0]=True;route.abort('failed')
   else:route.continue_()
  page.route('**/api/issue-upload',transient)
  page.locator('#issue-submit').click();expect(page.locator('#issue-progress')).to_have_text('Request Not Submitted.',timeout=20000)
  expect(page.locator('#issue-error')).to_contain_text('Retry the same request')
  expect(text).to_have_value(text_before);assert text.is_disabled()
  assert filelist.get_by_role('button',name='Remove Pasted-Image-1.png').is_disabled()
  staged=call(origin,'get_workspace')['issue_requests'];assert len(staged)==1 and staged[0]['state']=='staged'
  paste(page,screenshot);expect(filelist.locator('li')).to_have_count(3)
  page.screenshot(path=str(OUT/f'Interrupted-Retry-{w}x{h}.png'))
  with page.expect_response(lambda r:r.url.endswith('/api/issue-submit') and r.request.method=='POST',timeout=60000) as response:page.locator('#issue-submit').click()
  assert response.value.status==200,response.value.text()
  expect(page.locator('#issue-dialog')).not_to_be_visible(timeout=60000);expect(page.locator('#issue-requests')).to_contain_text('Request Submitted')
  records=call(origin,'list_requests')['issue_requests'];assert len(records)==1
  req=records[0];assert req['id']==staged[0]['id'] and req['request_text']==text_before.strip()==staged[0]['request_text'] and len(req['files'])==3
  expected=[(pasted_size,pasted_hash),(len(JPEG),sha(JPEG)),(len(notes),sha(notes))]
  assert [(f['bytes'],f['sha256']) for f in req['files']]==expected
  claim={'request_id':req['id'],'claim_token':'clipboard-fixture'};call(origin,'claim_issue_request',claim)
  for f,(n,hsh) in zip(req['files'],expected):
   recovered=b''.join(base64.b64decode(call(origin,'read_issue_request_file_chunk',{**claim,'file_id':f['id'],'index':i})['base64']) for i in range((n+49151)//49152))
   assert len(recovered)==n and sha(recovered)==hsh and f['verified']
  page.screenshot(path=str(OUT/f'Private-Receipt-{w}x{h}.png'))
  # Explicit cancel resets all locally selected files; no new durable request.
  (page.locator('#nav-request') if mobile else page.locator('#request-issue')).click()
  expect(filelist.locator('li')).to_have_count(0);expect(text).to_have_value('')
  text.fill('Total-cap fixture; never submit.')
  page.locator('#issue-files').set_input_files([{'name':f'total{i}.txt','mimeType':'text/plain','buffer':b'x'*(5*1024*1024)} for i in range(4)])
  expect(filelist.locator('li')).to_have_count(4)
  paste(page,JPEG,'image/jpeg','image.jpg');expect(page.locator('#issue-error')).to_contain_text('20 MiB Total');expect(filelist.locator('li')).to_have_count(4)
  page.locator('#issue-cancel').click();expect(page.locator('#issue-dialog')).to_be_hidden()
  assert len(call(origin,'get_workspace')['issue_requests'])==1
  assert not external,external;assert not errors,errors
  print(f'PASS {w}x{h}: '+('trusted Chromium browser clipboard and native Markdown' if not mobile else 'scripted touch-profile ClipboardEvent (not Android OS)')+', shared picker/list/remove/preview, mixed text noninterception, all limits, private SHA exact, interrupted same-id retry',flush=True)
 finally:
  if ctx:ctx.close()
  server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
 for w,h in [(1440,1000),(820,1180),(400,880)]:run(b,w,h)
 b.close()
