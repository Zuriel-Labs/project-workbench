"""Private attachment UI: synthetic raster and text only, no external destinations."""
import base64, hashlib, json, os, socket, subprocess, time, urllib.request
from pathlib import Path
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright, expect
from PIL import Image
from io import BytesIO
ROOT=Path(__file__).resolve().parents[1]
BIN=os.environ['CHROMIUM_BIN']; OUT=Path(os.environ.get('WB_ATTACHMENT_OUTPUT','/tmp/wb-attachment-qa'));OUT.mkdir(parents=True,exist_ok=True)
data=BytesIO();Image.new('RGB',(120,80),(30,126,170)).save(data,'PNG');PNG=data.getvalue()
TXT=b'Private synthetic screenshot test notes.'
def call(origin,name,args={}):
    r=urllib.request.Request(origin+'/mcp',data=json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':name,'arguments':args}}).encode(),headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(r,timeout=5) as f:result=json.load(f)['result']
    assert not result.get('isError'),result
    return result['structuredContent']
def stamp():return datetime.now(timezone.utc).isoformat()
def run(browser,w,h):
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    origin=f'http://127.0.0.1:{port}';env=dict(os.environ);env.pop('WB_VISUAL_FIXTURE',None);env.pop('WB_SHOWCASE_FIXTURE',None);env.pop('WB_MARKDOWN_FIXTURE',None)
    server=subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    ctx=None
    try:
        for _ in range(100):
            try:call(origin,'get_workspace');break
            except (OSError,KeyError):time.sleep(.1)
        else:raise RuntimeError('Fixture startup failed')
        src='https://github.com/fixture/private-attachment-qa';pid='github:9001'
        call(origin,'register_project',{'kind':'github','source_id':'9001','source_url':src,'name':'Attachment Fixture','observed_at':stamp()})
        small=w<=840;ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=small,is_mobile=small,accept_downloads=True)
        external=[];ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else (external.append(r.request.url),r.abort()))
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(origin);expect(page.locator('#release')).to_have_text('1.7.0')
        (page.locator('#nav-request') if small else page.locator('#request-issue')).click();form=page.locator('#issue-dialog');expect(form).to_be_visible()
        page.locator('#issue-project').select_option(pid);page.locator('#issue-text').fill('Add a reversible control with clear focus.')
        page.locator('#issue-files').set_input_files([{'name':'proof.png','mimeType':'image/png','buffer':PNG},{'name':'notes.txt','mimeType':'text/plain','buffer':TXT}])
        expect(page.locator('#issue-file-list')).to_contain_text('proof.png')
        review_png=page.screenshot(path=str(OUT/f'issue-form-{w}x{h}.png'));rw,rh=Image.open(BytesIO(review_png)).size
        page.get_by_role('button',name='Submit Request',exact=True).click();expect(form).not_to_be_visible(timeout=20000)
        expect(page.locator('#issue-requests')).to_contain_text('Request Submitted')
        q=call(origin,'list_requests')['issue_requests'];assert len(q)==1 and q[0]['project_id']==pid and len(q[0]['files'])==2
        r=q[0];token='browser-fixture-claim';call(origin,'claim_issue_request',{'request_id':r['id'],'claim_token':token})
        chunk=call(origin,'read_issue_request_file_chunk',{'request_id':r['id'],'claim_token':token,'file_id':r['files'][0]['id'],'index':0});assert base64.b64decode(chunk['base64'])==PNG
        draft=call(origin,'publish_issue_request_draft',{'request_id':r['id'],'claim_token':token,'title':'Clear focus controls','body':'Add a reversible control.','source_ref':'Synthetic fixture'})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator('#issue-requests')).to_contain_text('Awaiting Issue Draft Approval')
        page.get_by_role('button',name='Review Issue Draft').click();expect(page.locator('#evidence-dialog')).to_be_visible();expect(page.locator('#evidence-showcase')).to_contain_text('Private Request Attachments')
        with page.expect_download() as d:page.locator('#evidence-showcase').get_by_role('link',name='Download').first.click()
        assert Path(d.value.path()).read_bytes()==PNG
        page.locator('#desk-back').click()
        # A separate project with a real raster review attachment.
        pid2='github:9002';src2=src+'-review';issue={'number':1,'title':'Root','description':'Synthetic','url':src2+'/issues/1','observed_at':stamp()}
        call(origin,'register_project',{'kind':'github','source_id':'9002','source_url':src2,'name':'Review Artifact Fixture','observed_at':stamp()})
        call(origin,'observe_project',{'project_id':pid2,'expected_revision':0,'workflow':'waiting','source_kind':'github','source_ref':'Synthetic','summary':'Review candidate','observed_at':stamp(),'evidence':{'issue':issue}})
        candidate='a'*40;scope={'kind':'local_showcase','candidate':candidate,'gate':'PM Testing','title':'Root','issue_number':1,'issue_url':issue['url']}
        files=[{'name':'proof.png','mime':'image/png','bytes':len(review_png),'sha256':hashlib.sha256(review_png).hexdigest(),'width':rw,'height':rh,'source_ref':'Actual synthetic Workbench screenshot'},{'name':'notes.txt','mime':'text/plain','bytes':len(TXT),'sha256':hashlib.sha256(TXT).hexdigest(),'source_ref':'Synthetic text'}]
        s=call(origin,'prepare_review_attachments',{'project_id':pid2,'scope':scope,'idempotency_key':'synthetic-review','files':files})
        for f,b in zip(s['files'],[review_png,TXT]):
            for index,start in enumerate(range(0,len(b),49152)):call(origin,'upload_review_attachment_chunk',{'set_id':s['set_id'],'file_id':f['id'],'index':index,'base64':base64.b64encode(b[start:start+49152]).decode()})
            call(origin,'finish_review_attachment',{'set_id':s['set_id'],'file_id':f['id']})
        scope['attachment_manifest_digest']=s['manifest_digest']
        call(origin,'publish_review_gate',{'project_id':pid2,'expected_revision':1,'scope':scope,'title':'Review Artifact','detail':'Synthetic verified proof','source_ref':'Synthetic fixture','observed_at':stamp(),'showcase':{'candidate':candidate,'attachment_set_id':s['set_id'],'delivery_version':'qa-only','changes':['Native attachments.'],'what_to_test':['Open image.'],'checks':['Verified bytes.'],'exclusions':[],'approval_scope':'Review exact fixture only.','boundaries':'No merge or deploy.','links':[{'kind':'artifact','label':'External Example Link','url':src2+'/actions/runs/1','source_ref':'Synthetic only'}]}})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);row=page.get_by_role('button',name='Review Artifact Fixture',exact=False);expect(row).to_be_visible();row.click();page.get_by_role('button',name='Review Showcase').click()
        view=page.locator('#evidence-dialog');expect(view).to_be_visible();expect(view.get_by_text('External Example Link (External Link Only)')).to_be_visible()
        img=view.locator('.artifact-preview img');expect(img).to_be_visible();assert img.evaluate('(i,w)=>i.complete && i.naturalWidth===w',rw)
        page.screenshot(path=str(OUT/f'review-attachments-{w}x{h}.png'))
        view.get_by_role('button',name='Open proof.png').click();expect(page.locator('#artifact-viewer')).to_be_visible();expect(page.locator('#artifact-image')).to_be_visible()
        assert page.locator('#artifact-image').evaluate('(i,w)=>i.complete && i.naturalWidth===w',rw)
        page.screenshot(path=str(OUT/f'review-full-image-{w}x{h}.png'))
        page.locator('#artifact-close').click()
        with page.expect_download() as d:view.get_by_role('link',name='Download').last.click()
        assert Path(d.value.path()).read_bytes()==TXT
        view.get_by_role('button',name='Close').click()
        # Ordinary site review (not PM Showcase) must also expose an actual screenshot.
        pid3='sites:appgprj_privateartifactqa';call(origin,'register_project',{'kind':'sites','source_id':'appgprj_privateartifactqa','source_url':'https://fixture-review.chatgpt.site','name':'Ordinary Site Review Fixture','observed_at':stamp()})
        scope3={'kind':'site_review','candidate':'exact-site-fixture','gate':'Site Review','title':'Ordinary Site'}
        st=call(origin,'prepare_review_attachments',{'project_id':pid3,'scope':scope3,'idempotency_key':'site-review','files':[files[0]]})
        f=st['files'][0]
        for index,start in enumerate(range(0,len(review_png),49152)):call(origin,'upload_review_attachment_chunk',{'set_id':st['set_id'],'file_id':f['id'],'index':index,'base64':base64.b64encode(review_png[start:start+49152]).decode()})
        call(origin,'finish_review_attachment',{'set_id':st['set_id'],'file_id':f['id']})
        scope3['attachment_manifest_digest']=st['manifest_digest']
        call(origin,'publish_review_gate',{'project_id':pid3,'expected_revision':0,'scope':scope3,'attachment_set_id':st['set_id'],'title':'Ordinary Site Review','detail':'Review exact screenshot','source_ref':'Synthetic site fixture','observed_at':stamp()})
        if small:page.locator('[data-ref="detail-back"]').click()
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);row3=page.get_by_role('button',name='Ordinary Site Review Fixture',exact=False);expect(row3).to_be_visible();row3.click()
        page.get_by_role('button',name='Review Exact Candidate').click()
        expect(view.locator('.artifact-preview img')).to_be_visible();assert view.locator('.artifact-preview img').evaluate('(i,w)=>i.complete && i.naturalWidth===w',rw)
        page.screenshot(path=str(OUT/f'ordinary-site-attachment-{w}x{h}.png'))
        assert not external,external;assert not errors,errors
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        print(f'PASS {w}x{h}: private request file picker/upload, durable receipt, exact draft view/download; outbound native raster thumbnail/full view and text download')
    finally:
        if ctx:ctx.close()
        server.terminate();server.wait(timeout=10)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=BIN,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
    for w,h in [(1366,950),(820,1180),(400,880)]:run(browser,w,h)
    browser.close()
