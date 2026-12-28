"""Native responsive issue queue acceptance on isolated synthetic data only."""
import json,os,socket,subprocess,time,urllib.request
from datetime import datetime,timezone
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1];OUT=Path(os.environ['WB_QUEUE_OUTPUT']);OUT.mkdir(parents=True,exist_ok=True)
def stamp():return datetime.now(timezone.utc).isoformat()
def call(origin,name,args={}):
 r=urllib.request.Request(origin+'/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(r,timeout=10) as f:v=json.load(f)['result']
 assert not v.get('isError'),v
 return v['structuredContent']
def owner(origin,args):
 r=urllib.request.Request(origin+'/api/issue-queue',data=json.dumps(args).encode(),headers={'Content-Type':'application/json','Origin':origin})
 with urllib.request.urlopen(r,timeout=10) as f:return json.load(f)
def run(browser,w,h):
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 origin=f'http://127.0.0.1:{port}';p='github:902';source='https://github.com/fixture/queue-browser';env=dict(os.environ)
 for k in ['WB_SHOWCASE_FIXTURE','WB_VISUAL_FIXTURE','WB_MARKDOWN_FIXTURE']:env.pop(k,None)
 server=subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 ctx=None
 try:
  for _ in range(150):
   try:call(origin,'get_workspace');break
   except (OSError,KeyError):time.sleep(.1)
  else:raise RuntimeError('Fixture startup failed')
  call(origin,'register_project',{'kind':'github','source_id':'902','name':'QA Issue Queue','source_url':source,'observed_at':stamp()})
  call(origin,'observe_project',{'project_id':p,'expected_revision':0,'workflow':'waiting','source_kind':'github','source_ref':'Synthetic fixture','summary':'Awaiting queued work','observed_at':stamp()})
  q=call(origin,'observe_issue_library',{'project_id':p,'source_id':'902','source_ref':'Synthetic verification','observed_at':stamp(),'issues':[{'number':n,'title':'Synthetic Issue '+str(n),'description':'Exact fixture','url':source+'/issues/'+str(n),'state':'open','owner_authorized':True,'authority_ref':'Synthetic owner approval'} for n in [21,22]]})
  for n in [21,22]:
   q=owner(origin,{'project_id':p,'expected_revision':q['revision'],'operation_id':'seed-'+str(n),'action':'enqueue','issue_key':'GH-'+str(n),'reason':'Synthetic queue seed'})['receipt']['after']
  mobile=w<1100;ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile)
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
  if mobile:page.locator('#nav-projects').click()
  page.get_by_role('button',name='QA Issue Queue',exact=False).click();page.get_by_role('button',name='Open Issue Library',exact=True).click()
  dlg=page.locator('#issue-library-dialog');expect(dlg).to_be_visible();expect(dlg.locator('.issue-queue-list')).to_contain_text('#21')
  switches=dlg.get_by_role('switch')
  def toggle(i,checked):
   switch=switches.nth(i);expect(switch).to_be_enabled();switch.click();expect(switch).to_be_checked(checked=checked);expect(switch).to_be_enabled()
  toggle(1,True);toggle(0,False);toggle(1,False)
  row=dlg.locator('[data-issue-key="GH-22"]');move=row.get_by_role('button',name='Move',exact=True)
  if mobile:move.tap();dlg.locator('.issue-move-control select').select_option('0');dlg.get_by_role('button',name='Apply',exact=True).tap()
  else:move.focus();move.press('Enter');picker=dlg.locator('.issue-move-control select');expect(picker).to_be_focused();picker.press('Home');picker.press('Tab');dlg.get_by_role('button',name='Apply',exact=True).press('Enter')
  expect(dlg.locator('.issue-queue-row').first).to_contain_text('#22')
  page.screenshot(path=str(OUT/f'Issue-Queue-{w}x{h}.png'))
  start=dlg.locator('[data-issue-key="GH-21"]').get_by_role('button',name='Start',exact=True);expect(start).to_be_enabled();start.click()
  expect(dlg.locator('.issue-queue-summary')).to_contain_text('#21 · Synthetic Issue 21');expect(dlg.locator('.issue-queue-summary')).to_contain_text('PM Start Requested')
  q=call(origin,'get_issue_queue',{'project_id':p});assert q['start_key']=='GH-21' and q['queue']==['GH-22','GH-21'] and q['reservation'] is None
  page.screenshot(path=str(OUT/f'Issue-Manual-Start-{w}x{h}.png'))
  dlg.get_by_role('button',name='Cancel Start').click();expect(dlg.get_by_role('button',name='Cancel Start')).not_to_be_visible()
  assert call(origin,'get_issue_queue',{'project_id':p})['start_key'] is None
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1');assert dlg.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1');dlg.locator('#issue-library-content').evaluate('(e)=>e.scrollTop=e.scrollHeight');r=page.locator('#issue-library-close').bounding_box();assert r['y']>=0 and r['y']+r['height']<=h and r['height']>=44
  page.reload()
  if mobile:page.locator('#nav-projects').click()
  page.get_by_role('button',name='QA Issue Queue',exact=False).click();page.get_by_role('button',name='Open Issue Library',exact=True).click();expect(dlg.locator('.issue-queue-row').first).to_contain_text('#22')
  assert not errors,errors
  print(f'PASS {w}x{h} actual Move, toggle, manual intent/cancel, reload, no overflow or page errors',flush=True)
 finally:
  if ctx:ctx.close()
  server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BIN'],headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
 for w,h in [(1440,1000),(1180,820),(820,1180),(400,880),(880,400)]:run(b,w,h)
 b.close()
