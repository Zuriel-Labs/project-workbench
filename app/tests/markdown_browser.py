"""Isolated native Markdown review and actual task-overlay QA at desktop/tablet/phone.
No private production records are loaded, and every external network request is blocked.
"""
import json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
BIN=os.environ.get("CHROMIUM_BIN")
if not BIN or not Path(BIN).is_file():raise SystemExit("Existing approved Chromium required")
OUT=Path(os.environ.get("WB_MARKDOWN_OUTPUT","/tmp/workbench-md-qa"));OUT.mkdir(parents=True,exist_ok=True)
def stamp():return datetime.now(timezone.utc).isoformat()
def req(origin,name,a=None):
    q=urllib.request.Request(origin+"/mcp",data=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":a or {}}}).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(q,timeout=5) as r:v=json.load(r)["result"]
    assert not v.get("isError"),v
    return v["structuredContent"]
def run(browser,w,h):
    with socket.socket() as s:s.bind(("127.0.0.1",0));port=s.getsockname()[1]
    origin=f"http://127.0.0.1:{port}"
    env={**os.environ,"WB_MARKDOWN_FIXTURE":"1"};env.pop("WB_VISUAL_FIXTURE",None);env.pop("WB_SHOWCASE_FIXTURE",None)
    server=subprocess.Popen(["node","scripts/dev.mjs","--port",str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    ctx=None
    try:
        for _ in range(100):
            try:req(origin,"get_workspace");break
            except (OSError,KeyError):time.sleep(.1)
        else:raise RuntimeError("Fixture startup failed")
        small=w<=840;ctx=browser.new_context(viewport={"width":w,"height":h},has_touch=small,is_mobile=small,permissions=["clipboard-read","clipboard-write"])
        external=[]
        def route(r):
            if r.request.url.startswith(origin+"/"):r.continue_()
            else:external.append(r.request.url);r.abort()
        ctx.route("**/*",route);page=ctx.new_page();errors=[];page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(origin);expect(page.locator("#release")).to_have_text("1.7.0")
        def pick(name):
            if small and page.get_by_role("button",name="Back To Workspace").is_visible():page.get_by_role("button",name="Back To Workspace").tap()
            loc=page.get_by_role("button",name=name,exact=False);(loc.tap if small else loc.click)()
            expect(page.locator(".detail-header h2")).to_have_text(name)
        def no_overflow():
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            d=page.locator("#evidence-dialog")
            if d.is_visible():
                assert d.evaluate("(d)=>d.scrollWidth<=d.clientWidth+1")
                assert d.locator(".evidence-scroll").evaluate("(d)=>d.scrollWidth<=d.clientWidth+1")
        def verify_safe(host):
            assert not host.locator("script,img,svg,iframe,object").count()
            assert host.locator('a[href^="javascript:"],a[href^="data:"],a[href^="//"]').count()==0
            expect(host.get_by_role("link",name="safe example")).to_have_attribute("href","https://example.org/review")
            assert page.evaluate("typeof window.__wbInjected")=="undefined"
        pick("QA Markdown Draft")
        expect(page.locator(".detail-header .state-tag")).to_have_text("Attention")
        expect(page.locator(".project-context")).to_contain_text("Actually formatting the review")
        expect(page.locator(".project-context")).not_to_contain_text("Old completion")
        page.get_by_role("button",name="Review Exact Candidate").click()
        dialog=page.locator("#evidence-dialog");expect(dialog).to_be_visible()
        body=page.locator("#evidence-description .markdown-body")
        expect(body.get_by_role("heading",name="Example Interface Concepts")).to_be_visible()
        expect(body.get_by_role("heading",name="Suggested names")).to_be_visible()
        assert body.locator("ol strong").count()==50,body.locator("ol strong").count()
        assert body.locator("ul ul li").count()>=2
        expect(body.locator("em")).to_contain_text("fifty")
        assert body.locator("s").count()==1
        assert body.locator('input[type=checkbox][disabled]').count()==2
        assert body.locator('input[type=checkbox]:checked').count()==1
        assert body.locator('table th').count()==3
        expect(body.locator(".md-code-scroll code")).to_contain_text("<literal code>")
        verify_safe(body);no_overflow()
        if w<=400:assert body.locator(".md-table-scroll").evaluate("(d)=>d.scrollWidth>d.clientWidth||d.querySelector('table').getBoundingClientRect().width<=d.clientWidth+1")
        p=next(p for p in req(origin,"get_workspace")["projects"] if p["id"]=="github:140")
        assert not p["gate"]["scope"].get("issue_number")
        assert p["gate"]["scope"]["candidate"] not in page.locator("#evidence-decision-scope").inner_text()
        page.locator("#evidence-scope > summary").click();page.get_by_role("button",name="Copy Candidate",exact=True).click()
        assert page.evaluate("navigator.clipboard.readText()")==p["gate"]["scope"]["candidate"]
        page.locator("#evidence-description").get_by_role("button",name="Copy Markdown").click()
        assert page.evaluate("navigator.clipboard.readText()")==p["gate"]["detail"]
        page.locator("#evidence-scroll").evaluate("(d)=>d.scrollHeight>d.clientHeight")
        page.locator("#evidence-title").scroll_into_view_if_needed()
        page.screenshot(path=str(OUT/f"draft-{w}x{h}.png"))
        page.locator("#desk-back").click()
        assert req(origin,"get_workspace")["projects"][next(i for i,z in enumerate(req(origin,"get_workspace")["projects"]) if z["id"]=="github:140")]["gate"]["detail"]==p["gate"]["detail"]
        pick("QA Markdown Evidence")
        for name,content in [("GitHub Issue #11","Description"),("GitHub PR #12","Description"),("GitHub Checks","Description")]:
            page.get_by_role("button",name=name,exact=True).click();expect(dialog).to_be_visible()
            if name=="GitHub Checks":target=dialog.locator("#evidence-check-list .markdown-body")
            else:
                target=dialog.locator("#evidence-description .markdown-body")
                expect(dialog.locator("#evidence-comment-list .markdown-body").get_by_role("heading",name="Description")).to_be_visible()
            expect(target.get_by_role("heading",name=content)).to_be_visible();verify_safe(target);no_overflow()
            page.get_by_role("button",name="Close",exact=True).click()
        page.get_by_role("button",name="Review Showcase").click()
        expect(dialog.locator(".showcase-list strong")).to_contain_text("Bold change")
        expect(dialog.locator(".showcase-list code")).to_have_text("inline code")
        expect(dialog.locator(".showcase-list input[disabled]")).to_have_count(1)
        page.locator("#pm-feedback-button").click()
        raw="## Requested Revision\n\n**Keep the issue.**\n\n- [ ] Improve readability\n- Retest mobile."
        page.locator("#pm-feedback-text").fill(raw)
        with page.expect_response(lambda r:r.url==origin+"/api/projects",timeout=8000):pass
        expect(page.locator("#pm-feedback-text")).to_have_value(raw)
        page.get_by_role("button",name="Send Feedback").click()
        expect(page.locator("#detail .markdown-body").get_by_role("heading",name="Requested Revision")).to_be_visible()
        expect(page.locator("#detail .markdown-body strong")).to_contain_text("Keep the issue.")
        assert req(origin,"list_requests")["pm_feedback"][0]["feedback"]==raw
        pick("QA Live Task Context")
        expect(page.locator(".detail-header .state-tag")).to_have_text("Actively Working")
        expect(page.locator(".project-context")).to_contain_text("Actual native rendering task")
        expect(page.locator(".project-context")).not_to_contain_text("Prior Completed Summary")
        req(origin,"start_task",{"project_id":"sites:appgprj_mdwork","task_id":"fixture-md-second","worker_ref":"fixture-worker:secondary","source_ref":"Verified second fixture task","summary":"Secondary verified task","observed_at":stamp()})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
        expect(page.locator(".project-context")).to_contain_text("+1 more")
        expect(page.locator(".task-detail")).to_contain_text("Actual native rendering task")
        expect(page.locator(".task-detail")).to_contain_text("Secondary verified task")
        req(origin,"finish_task",{"project_id":"sites:appgprj_mdwork","task_id":"fixture-md-second","worker_ref":"fixture-worker:secondary","state":"completed","source_ref":"Exact second fixture completion","summary":"Secondary finished","observed_at":stamp()})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator(".project-context")).to_contain_text("Actual native rendering task")
        expect(page.locator(".project-context")).not_to_contain_text("+1 more")
        t=next(t for t in req(origin,"list_requests")["tasks"] if t["id"]=="fixture-md-live")
        req(origin,"finish_task",{"project_id":t["project_id"],"task_id":t["id"],"worker_ref":t["worker_ref"],"state":"completed","source_ref":"Exact fixture complete","summary":"Actual task finished","observed_at":stamp()})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator(".detail-header .state-tag")).to_have_text("Completed")
        expect(page.locator(".project-context")).to_contain_text("Prior Completed Summary")
        pick("QA Stale Worker")
        expect(page.locator(".detail-header .state-tag")).to_have_text("Verification Pending")
        expect(page.locator(".project-context")).to_contain_text("Task activity awaiting verification")
        no_overflow();assert not errors,errors;assert not external,external
        print(f"PASS {w}x{h}: 50 names semantic GFM, raw exact copy, zero external requests, safe comments/checks/Showcase/feedback, single/multiple/ended/stale task states")
    finally:
        if ctx:ctx.close()
        server.terminate();server.wait(timeout=5)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=BIN,headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
    try:
        for w,h in [(1366,950),(820,1180),(400,880)]:run(b,w,h)
    finally:b.close()
