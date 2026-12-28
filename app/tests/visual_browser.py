"""Native isolated visual board acceptance, no external browser traffic.
Original synthetic PNGs are generated automatically.
CHROMIUM_BIN points at already-installed approved Chromium. npm run build first.
"""
from pathlib import Path
import os, socket, subprocess, time, urllib.request, json, tempfile
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
BINARY=os.environ.get("CHROMIUM_BIN")
if not BINARY or not Path(BINARY).is_file():raise SystemExit("Existing Chromium required.")
def free_port():
    with socket.socket() as sock:sock.bind(("127.0.0.1",0));return sock.getsockname()[1]
def native(origin,name,args=None):
    req=urllib.request.Request(origin+"/mcp",data=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args or {}}}).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=5) as res:r=json.load(res)["result"]
    assert not r.get("isError"),r;return r["structuredContent"]
def run(browser,width,height,out):
    port=free_port();origin=f"http://127.0.0.1:{port}"
    server=subprocess.Popen(["node","scripts/dev.mjs","--host","127.0.0.1","--port",str(port)],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    context=None
    try:
        for _ in range(120):
            try:native(origin,"get_workspace");break
            except (OSError,KeyError):time.sleep(.1)
        else:raise RuntimeError("Isolated visual fixture did not start")
        small=width<=840;context=browser.new_context(viewport={"width":width,"height":height},has_touch=small,is_mobile=small)
        context.route("https://**/*",lambda route:route.abort())
        page=context.new_page();errors=[];page.on("pageerror",lambda err:errors.append(str(err)))
        page.goto(origin);expect(page.locator("#release")).to_have_text("1.7.0")
        row=page.get_by_role("button",name="QA Visual Choices",exact=False)
        (row.tap if small else row.click)()
        dialog=page.locator("#attention-dialog")
        page.get_by_role("button",name="Review & Choose").click();expect(dialog).to_be_visible()
        expect(page.locator(".visual-choice-group")).to_have_count(4);expect(page.locator(".visual-option")).to_have_count(20)
        expect(page.locator("#visual-choice-progress")).to_have_text("0 of 4 Groups Selected",timeout=10000)
        assert page.locator(".visual-option input:disabled").count()==0
        assert page.locator(".visual-option canvas").evaluate_all("(xs)=>xs.every(c=>c.width>0&&c.height>0&&c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data[3]>0)")
        ids=page.locator(".visual-option-id").all_text_contents();assert ids==[f"V-{i:04d}" for i in range(1,21)]
        assert dialog.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"),(width,height,dialog.evaluate("(e)=>[e.scrollWidth,e.clientWidth]"))
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        assert page.locator("#attention-submit").is_disabled()
        # Actual board full view, native resolution zoom and return without changing selections.
        group=page.locator(".visual-choice-group").first
        group.get_by_role("button",name="View Full Board").click()
        zoom=page.locator("#visual-zoom");expect(zoom).to_be_visible()
        assert page.locator('#visual-zoom-image').get_attribute('src').startswith('/api/visual-board/')
        page.wait_for_function("()=>{const e=document.getElementById('visual-zoom-image');return e.complete&&e.naturalWidth===2172&&e.naturalHeight===724}")
        page.locator("#visual-zoom-toggle").click();expect(page.locator("#visual-zoom-toggle")).to_have_text("Fit Board")
        assert page.locator("#visual-zoom-scroll").evaluate("(e)=>e.scrollWidth>e.clientWidth")
        page.locator("#visual-zoom-toggle").click();expect(page.locator("#visual-zoom-toggle")).to_have_text("Zoom In")
        page.locator("#visual-zoom-close").click();expect(dialog).to_be_visible()
        # Synthetic selections use global fixture IDs V-0002/0010/0015/0017.
        order=["V-0017","V-0002","V-0015","V-0010"]
        for i,ref in enumerate(order,1):
            label=page.locator(".visual-option").filter(has_text=ref)
            if small:label.tap()
            elif i==1:label.locator("input").focus();page.keyboard.press("Space")
            else:label.click()
            expect(label.locator("input")).to_be_checked()
            expect(page.locator("#visual-choice-progress")).to_have_text(f"{i} of 4 Groups Selected")
            assert page.locator("#attention-submit").is_disabled()==(i<4)
        # Replace a choice within same group, never increase count.
        page.locator(".visual-option").filter(has_text="V-0001").click();expect(page.locator(".visual-option").filter(has_text="V-0002").locator("input")).not_to_be_checked()
        page.locator(".visual-option").filter(has_text="V-0002").click()
        expect(page.locator("#visual-choice-progress")).to_have_text("4 of 4 Groups Selected")
        page.locator("#attention-response").fill("Isolated Native Fixture Notes")
        with page.expect_response(lambda r:r.url==origin+"/api/projects",timeout=8500):pass
        expect(dialog).to_be_visible();expect(page.locator("#attention-response")).to_have_value("Isolated Native Fixture Notes")
        for ref in order:expect(page.locator(".visual-option").filter(has_text=ref).locator("input")).to_be_checked()
        # Close and reopen; drafts and exact choices survive.
        page.locator("#attention-cancel").click();page.get_by_role("button",name="Review & Choose").click()
        expect(page.locator("#visual-choice-progress")).to_have_text("4 of 4 Groups Selected")
        expect(page.locator("#attention-response")).to_have_value("Isolated Native Fixture Notes")
        page.locator(".visual-choice-group").first.scroll_into_view_if_needed()
        page.screenshot(path=str(out/f"visual-{width}x{height}.png"))
        page.locator("#attention-submit").click();expect(dialog).to_be_hidden()
        expect(page.locator("#detail")).to_contain_text("Response recorded")
        q=native(origin,"list_requests");receipt=next(a for a in q["attention_responses"] if a.get("visual_response"))
        assert receipt["visual_response"]["option_ids"]==["V-0002","V-0010","V-0015","V-0017"],receipt
        assert receipt["visual_response"]["notes"]=="Isolated Native Fixture Notes"
        assert q["accepted_decisions"]==[]
        # Staged private upload fallback via actual local PNG input, no publication or external URL.
        if small:page.locator(".detail-back").tap()
        page.get_by_text("Staged Visual Boards",exact=False).click()
        page.locator('.visual-upload-group input[type="file"]').set_input_files(str(FIX/"01-Layout.png"))
        page.get_by_role("button",name="Upload Board").click()
        for _ in range(350):
            drafts=native(origin,"get_workspace")["visual_drafts"]
            if drafts[0]["groups"][0]["uploaded"]:break
            time.sleep(.1)
        else:raise AssertionError("Actual private browser upload did not commit: "+page.locator("#visual-uploads").inner_text()+"; errors "+repr(errors))
        expect(page.locator(".visual-upload-list .visual-upload-group")).to_contain_text("Verified")
        assert page.locator(".visual-upload-list").evaluate("(e)=>e.open"),"Staged visual draft disclosure collapsed during upload receipt refresh"
        page.once("dialog",lambda d:d.accept());page.get_by_role("button",name="Discard Draft").click()
        expect(page.locator("#visual-uploads")).not_to_contain_text("QA Staged Upload")
        assert native(origin,"get_workspace")["visual_drafts"]==[]
        assert not errors,errors
        print(f"PASS {width}×{height}: 20 raster cards, global IDs, zoom, unordered radio choice, replacement, draft across poll/close, immutable exact receipt, private file upload/discard")
    finally:
        if context:context.close()
        server.terminate()
        try:server.wait(timeout=5)
        except subprocess.TimeoutExpired:server.kill();server.wait()
with tempfile.TemporaryDirectory(prefix="workbench-visual-qa-") as tmp,sync_playwright() as pw:
    FIX=Path(tmp)/"boards";subprocess.run(["node","tests/visual-fixture.mjs","--output",str(FIX)],cwd=ROOT,check=True);os.environ["WB_VISUAL_FIXTURE"]="1"
    out=Path(os.environ.get("WB_VISUAL_QA_OUTPUT",tmp));out.mkdir(parents=True,exist_ok=True);browser=pw.chromium.launch(executable_path=BINARY,headless=True,args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--disable-background-networking"])
    try:
        for width,height in [(1366,950),(820,1180),(400,880)]:run(browser,width,height,out)
    finally:browser.close()
