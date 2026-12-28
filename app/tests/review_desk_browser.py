"""Owner-selected Review Desk: actual isolated interactions across all five responsive profiles.

No live Site calls, real request/issue creation, or project mutations. Fixtures are synthetic.
"""
import base64,hashlib,json,os,socket,subprocess,time,urllib.request
from datetime import datetime,timezone
from io import BytesIO
from pathlib import Path
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
BIN=os.environ['CHROMIUM_BIN']
OUT=Path(os.environ.get('WB_DESK_QA_OUTPUT','/tmp/workbench-150-desk'));OUT.mkdir(parents=True,exist_ok=True)
def stamp():return datetime.now(timezone.utc).isoformat()
def call(origin,name,args={}):
    req=urllib.request.Request(origin+'/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}).encode(),headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=5) as r:v=json.load(r)['result']
    assert not v.get('isError'),v
    return v['structuredContent']
def png_bytes():
    img=Image.new('RGB',(1000,360),(24,26,39));d=ImageDraw.Draw(img)
    for i,c in enumerate([(75,95,140),(105,70,130),(45,95,95),(130,105,60),(115,65,85)]):
        d.rounded_rectangle((i*200+10,20,i*200+190,340),radius=15,fill=c)
        d.text((i*200+30,50),f'SYNTHETIC OPTION {i+1}',fill='white')
    buf=BytesIO();img.save(buf,'PNG');return buf.getvalue()
def transfer(origin,tool,set_id,file_id,b):
    for i,start in enumerate(range(0,len(b),49152)):call(origin,tool,{'set_id':set_id,'file_id':file_id,'index':i,'base64':base64.b64encode(b[start:start+49152]).decode()})
def run(browser,w,h):
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    origin=f'http://127.0.0.1:{port}';env=dict(os.environ)
    for k in ['WB_SHOWCASE_FIXTURE','WB_VISUAL_FIXTURE','WB_MARKDOWN_FIXTURE']:env.pop(k,None)
    server=subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    ctx=None
    try:
        for _ in range(100):
            try:call(origin,'get_workspace');break
            except (OSError,KeyError):time.sleep(.1)
        else:raise RuntimeError('Fixture startup failed')
        pid='github:9501';src='https://github.com/synthetic/desk-fixture';issue={'number':3,'title':'Review Desk Native Test','description':'Synthetic only.','url':src+'/issues/3','observed_at':stamp()}
        call(origin,'register_project',{'kind':'github','source_id':'9501','name':'Review Desk Fixture','source_url':src,'observed_at':stamp()})
        call(origin,'observe_project',{'project_id':pid,'expected_revision':0,'workflow':'waiting','source_kind':'github','source_ref':'Isolated Verification','summary':'Ready for exact synthetic review','observed_at':stamp(),'evidence':{'issue':issue}})
        mobile=w<1100
        ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=mobile,is_mobile=mobile,accept_downloads=True)
        external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
        # Existing header or direct mobile navigation opens the real request picker.
        (page.locator('#nav-request') if mobile else page.locator('#request-issue')).click()
        expect(page.locator('#issue-dialog')).to_be_visible();page.locator('#issue-project').select_option(pid)
        page.locator('#issue-text').fill('Synthetic private request with exact screenshot.')
        sample=png_bytes();page.locator('#issue-files').set_input_files([{'name':'synthetic-board.png','mimeType':'image/png','buffer':sample}]);expect(page.locator('#issue-file-list')).to_contain_text('synthetic-board.png')
        screenshot=page.screenshot(path=str(OUT/f'request-{w}x{h}.png'));sw,sh=Image.open(BytesIO(screenshot)).size
        page.locator('#issue-cancel').click();expect(page.locator('#issue-dialog')).to_be_hidden();assert call(origin,'list_requests')['issue_requests']==[]
        # Publish synthetic native attachment into isolated PM Showcase.
        candidate='a'*40;scope={'kind':'local_showcase','candidate':candidate,'gate':'PM Testing','title':'Review Desk Native Test','issue_number':3,'issue_url':issue['url']}
        f={'name':'native-request-screenshot.png','mime':'image/png','bytes':len(screenshot),'sha256':hashlib.sha256(screenshot).hexdigest(),'width':sw,'height':sh,'source_ref':'Actual Synthetic UI Screenshot'}
        st=call(origin,'prepare_review_attachments',{'project_id':pid,'scope':scope,'idempotency_key':'native-review','files':[f]})
        transfer(origin,'upload_review_attachment_chunk',st['set_id'],st['files'][0]['id'],screenshot);call(origin,'finish_review_attachment',{'set_id':st['set_id'],'file_id':st['files'][0]['id']})
        scope['attachment_manifest_digest']=st['manifest_digest']
        lines=['### Detailed Test Item '+str(i)+'\n\nThis is synthetic, evidence-backed content only. **Keep exact approval actions visible while reading.**\n\n| Check | Status |\n| --- | --- |\n| Scoped | Verified |\n' for i in range(1,11)]
        result=call(origin,'publish_review_gate',{'project_id':pid,'expected_revision':1,'scope':scope,'title':'Review Desk Native Test','detail':'Synthetic exact review','source_ref':'Fixture','observed_at':stamp(),'showcase':{'candidate':candidate,'attachment_set_id':st['set_id'],'delivery_version':'1.5.1 QA Only','changes':lines[:3],'what_to_test':lines[3:7],'checks':lines[7:],'exclusions':['No real mutation.'],'approval_scope':'Approve exact synthetic candidate only.','boundaries':'No merge or deployment.','links':[{'kind':'artifact','label':'External Fixture Receipt','url':src+'/actions/runs/1','source_ref':'Synthetic Only'}]}})
        # Independent actual native visual review, one group and five globally allocated IDs.
        vid='sites:appgprj_syntheticdesk';call(origin,'register_project',{'kind':'sites','source_id':'appgprj_syntheticdesk','name':'Direction Fixture','source_url':'https://synthetic-direction.chatgpt.site','observed_at':stamp()})
        visual=call(origin,'prepare_visual_attention',{'project_id':vid,'scope_key':'synthetic-design','kind':'decision','title':'Choose A Synthetic Direction','detail':'Choose one native raster direction.','source_ref':'Fixture','observed_at':stamp(),'groups':[{'group_key':'options','title':'Five Directions','source_ref':'Synthetic Raster','image':{'sha256':hashlib.sha256(sample).hexdigest(),'bytes':len(sample),'mime':'image/png','width':1000,'height':360},'options':[{'label':f'Option {i+1}','crop':[i*200,0,200,360]} for i in range(5)]}]})
        for i,start in enumerate(range(0,len(sample),49152)):call(origin,'upload_visual_asset_chunk',{'set_id':visual['set_id'],'group_key':'options','index':i,'base64':base64.b64encode(sample[start:start+49152]).decode()})
        call(origin,'finish_visual_asset',{'set_id':visual['set_id'],'group_key':'options'});published=call(origin,'publish_visual_attention',{'set_id':visual['set_id']})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
        if mobile:page.locator('#nav-reviews').click()
        expect(page.locator('#review-inbox')).to_be_visible()
        card=page.locator('[data-review-id="'+result['decision_id']+'"]');expect(card).to_be_visible()
        if not mobile:assert page.locator('.queue').is_visible()
        page.screenshot(path=str(OUT/f'inbox-{w}x{h}.png'))
        card.get_by_role('button',name='Open Review:',exact=False).click()
        view=page.locator('#review-canvas #evidence-dialog');expect(view).to_be_visible();expect(view.locator('#evidence-title')).to_have_text('Review Desk Native Test')
        expect(view.locator('#evidence-decision-id')).to_have_text(result['decision_id'])
        expect(view.locator('#evidence-decision-scope')).to_contain_text('PM Testing')
        expect(view.locator('.artifact-preview img')).to_be_visible();page.wait_for_function("()=>{const i=document.querySelector('.artifact-preview img');return i?.complete&&i.naturalWidth>0}")
        # Desktop retains persistent grouped navigation and independent review inbox.
        if not mobile:expect(page.locator('.queue')).to_be_visible();expect(page.locator('#review-inbox')).to_be_visible()
        def pinned():
            for sel in ['#pm-feedback-button','#pm-approve-button']:
                e=page.locator(sel);expect(e).to_be_visible();r=e.bounding_box()
                assert r['y']>=0 and r['y']+r['height']<=h+1 and r['height']>=44,(w,h,sel,r)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            assert view.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
        pinned();page.screenshot(path=str(OUT/f'review-{w}x{h}.png'))
        view.get_by_role('button',name='Open native-request-screenshot.png').click();expect(page.locator('#artifact-viewer')).to_be_visible()
        page.wait_for_function("()=>{const i=document.querySelector('#artifact-image');return i.complete&&i.naturalWidth>0}")
        page.screenshot(path=str(OUT/f'attachment-{w}x{h}.png'));page.locator('#artifact-close').click()
        # Long Markdown scroll never hides exact approval actions.
        view.locator('#evidence-scroll').evaluate('(el)=>el.scrollTop=el.scrollHeight')
        pinned();page.screenshot(path=str(OUT/f'long-review-{w}x{h}.png'))
        page.locator('#pm-feedback-button').click();expect(page.locator('#pm-feedback-dialog')).to_be_visible()
        page.locator('#pm-feedback-text').fill('Synthetic revision request.');page.locator('#pm-feedback-cancel').click();expect(view).to_be_visible();pinned()
        page.locator('#pm-approve-button').click();expect(page.locator('#approval-dialog')).to_be_visible();page.locator('#approval-dialog button[value=cancel]').click();expect(view).to_be_visible()
        wp=next(p for p in call(origin,'get_workspace')['projects'] if p['id']==pid);assert wp['gate']['id']==result['decision_id'] and wp['gate']['state']=='pending'
        page.locator('#desk-back').click();expect(page.locator('#review-inbox')).to_be_visible()
        # Global visual IDs load and persist through Back without duplicate selections.
        actual=next(p for p in call(origin,'get_workspace')['projects'] if p['id']==vid)['attention'][0];vcard=page.locator('[data-review-id="'+actual['id']+'"]')
        vcard.get_by_role('button',name='Choose Direction:',exact=False).click();visual_dialog=page.locator('#review-canvas #attention-dialog');expect(visual_dialog).to_be_visible()
        expect(visual_dialog.locator('#visual-choice-progress')).to_have_text('0 of 1 Groups Selected',timeout=10000)
        ids=visual_dialog.locator('.visual-option-id').all_text_contents();assert len(ids)==5 and len(set(ids))==5
        visual_dialog.locator('.visual-option').nth(2).click();expect(visual_dialog.locator('#visual-choice-progress')).to_have_text('1 of 1 Groups Selected')
        page.screenshot(path=str(OUT/f'visual-review-{w}x{h}.png'))
        page.locator('#desk-back').click();vcard.get_by_role('button',name='Choose Direction:',exact=False).click();expect(visual_dialog.locator('#visual-choice-progress')).to_have_text('1 of 1 Groups Selected',timeout=10000)
        expect(visual_dialog.locator('.visual-option').nth(2).locator('input')).to_be_checked()
        # Submit only the explicitly isolated fixture response and check the stable five-second feedback slot.
        notice=page.locator('#notice');before=notice.evaluate('(e)=>e.getBoundingClientRect().height')
        visual_dialog.locator('#attention-submit').click();expect(visual_dialog).to_be_hidden()
        expect(notice).to_contain_text('Choices Recorded')
        current=call(origin,'list_requests')['attention_responses'];receipt=next(a for a in current if a['id']==actual['id'])
        assert receipt.get('visual_response',{}).get('option_ids')==[ids[2]],receipt
        import re
        expect(notice).to_have_class(re.compile('notice-idle'),timeout=7500)
        after=notice.evaluate('(e)=>e.getBoundingClientRect().height');assert abs(before-after)<1,(before,after)
        # Direct Activity navigation and verified non-attention tasks.
        if mobile:page.locator('#nav-activity').click();expect(page.locator('#activity-screen')).to_be_visible();assert page.locator('#activity-list .activity-card').count()>0
        else:assert page.locator('#inbox-activity .activity-card').count()>0
        page.screenshot(path=str(OUT/f'activity-{w}x{h}.png'))
        assert not errors,errors;assert not external,external
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        print(f'PASS {w}x{h}: native review canvas, direct navigation, exact gate cancel, long Markdown pinned actions, native private screenshot, visual choices and request picker')
    finally:
        if ctx:ctx.close()
        server.terminate()
        try:server.wait(timeout=5)
        except subprocess.TimeoutExpired:server.kill();server.wait()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=BIN,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
    for w,h in [(1440,1000),(1180,820),(820,1180),(400,880),(880,400)]:run(browser,w,h)
    browser.close()
