"""Native isolated PM Testing Showcase and exact feedback flow across phone, tablet and desktop.
Requires existing Chromium and Python Playwright. No external destinations are opened.
"""
import json,os,socket,subprocess,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
BIN=os.environ.get("CHROMIUM_BIN")
if not BIN or not Path(BIN).is_file():raise SystemExit("Existing approved Chromium required")
OUT=Path(os.environ.get("WB_SHOWCASE_OUTPUT","/tmp/workbench-showcase-qa"));OUT.mkdir(parents=True,exist_ok=True)
def req(origin,name,a=None):
    q=urllib.request.Request(origin+"/mcp",data=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":a or {}}}).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(q,timeout=5) as r:v=json.load(r)["result"]
    assert not v.get("isError"),v
    return v["structuredContent"]
def stamp():
    from datetime import datetime,timezone
    return datetime.now(timezone.utc).isoformat()
def run(browser,w,h):
    with socket.socket() as s:s.bind(("127.0.0.1",0));port=s.getsockname()[1]
    origin=f"http://127.0.0.1:{port}"
    env={**os.environ,"WB_SHOWCASE_FIXTURE":"1"};env.pop("WB_VISUAL_FIXTURE",None)
    server=subprocess.Popen(["node","scripts/dev.mjs","--port",str(port)],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    ctx=None
    try:
        for _ in range(80):
            try:req(origin,"get_workspace");break
            except (OSError,KeyError):time.sleep(.1)
        else:raise RuntimeError("Fixture startup failed")
        small=w<=840
        ctx=browser.new_context(viewport={"width":w,"height":h},has_touch=small,is_mobile=small,permissions=["clipboard-read","clipboard-write"])
        ctx.route("**/*",lambda route:route.continue_() if route.request.url.startswith(origin+"/") else route.abort())
        page=ctx.new_page();errors=[];page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(origin);expect(page.locator("#release")).to_have_text("1.7.0")
        row=page.get_by_role("button",name="QA Example Showcase",exact=False);(row.tap if small else row.click)()
        expect(page.locator(".pipeline-stage")).to_contain_text("PM Testing")
        expect(page.locator("#detail").get_by_role("button",name="Approve Exact Candidate")).to_have_count(0)
        page.get_by_role("button",name="Review Showcase").click()
        dialog=page.locator("#evidence-dialog");expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("1.0.0-preview (Fixture)")
        expect(dialog).to_contain_text("What To Test")
        expect(dialog).to_contain_text("Physical controller not tested.")
        expect(dialog.get_by_role("link",name="Open Canary")).to_have_attribute("href","https://preview.example.org")
        expect(dialog.get_by_role("link",name="GitHub PR #6")).to_have_attribute("href","https://github.com/fixture/example-review/pull/6")
        expect(dialog.get_by_role("link",name="Development Field Guide")).to_have_attribute("href","https://qa-example-guide.chatgpt.site")
        gate=next(p["gate"] for p in req(origin,"get_workspace")["projects"] if p["id"]=="github:130")
        page.locator("#evidence-scope > summary").click();page.locator("#evidence-decision-id").click();expect(page.locator("#decision-copy-status")).to_have_text("Copied.")
        assert page.evaluate("navigator.clipboard.readText()")==gate["id"]
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        assert dialog.evaluate("(d)=>d.scrollWidth<=d.clientWidth+1")
        assert page.locator("#pm-feedback-button").bounding_box()["height"]>=44
        page.screenshot(path=str(OUT/f"showcase-{w}x{h}.png"))
        page.locator("#pm-approve-button").click();expect(page.locator("#approval-dialog")).to_be_visible()
        expect(page.locator("#approval-scope")).to_contain_text("Exact PM Testing acceptance")
        expect(page.locator("#approval-scope")).to_contain_text("No Release Or Deployment")
        page.locator("#approval-dialog button[value=cancel]").click()
        page.get_by_role("button",name="Review Showcase").click()
        page.locator("#pm-feedback-button").click();expect(page.locator("#pm-feedback-dialog")).to_be_visible()
        page.locator("#pm-feedback-text").fill("Please refine the status highlight, keeping current PR.")
        with page.expect_response(lambda r:r.url==origin+"/api/projects",timeout=8000):pass
        expect(page.locator("#pm-feedback-text")).to_have_value("Please refine the status highlight, keeping current PR.")
        page.screenshot(path=str(OUT/f"feedback-{w}x{h}.png"))
        page.get_by_role("button",name="Send Feedback").click();expect(page.locator("#pm-feedback-dialog")).to_be_hidden()
        expect(page.locator(".pipeline-stage")).to_contain_text("Planning")
        expect(page.locator("#detail")).to_contain_text("Please refine the status highlight")
        q=req(origin,"list_requests");assert len(q["pm_feedback"])==1 and not q["accepted_decisions"]
        assert q["pm_feedback"][0]["gate_id"]==gate["id"]
        p=next(p for p in req(origin,"get_workspace")["projects"] if p["id"]=="github:130")
        assert p["pipeline_stage"]["pr_number"]==6 and p["pipeline_stage"]["issue_number"]==5
        # Revised content keeps PR and gets new immutable candidate.
        scope={**gate["scope"],"candidate":"fixture-1.0.0-preview-revision"}
        sc={k:v for k,v in gate["showcase"].items() if k not in ("digest","observed_at","source_ref")}
        sc["candidate"]=scope["candidate"];sc["changes"]=["Refined status highlight."]
        g=req(origin,"publish_review_gate",{"project_id":p["id"],"expected_revision":p["revision"],"scope":scope,"title":"Revised Showcase","detail":"Exact revised isolated candidate","source_ref":"Fixture revised showcase","observed_at":stamp(),"showcase":sc})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);page.get_by_role("button",name="Review Showcase").click()
        expect(page.locator("#evidence-showcase")).to_contain_text("Refined status highlight.")
        page.locator("#pm-approve-button").click();page.locator("#approval-confirm").click()
        expect(page.locator("#approval-dialog")).to_be_hidden()
        expect(page.locator("#detail")).not_to_contain_text("Revised Showcase")
        q=req(origin,"list_requests");assert q["accepted_decisions"][0]["id"]==g["decision_id"];assert q["accepted_decisions"][0]["showcase"]["candidate"]==scope["candidate"]
        if small:page.get_by_role("button",name="Back To Workspace").tap()
        row=page.get_by_role("button",name="QA Local Docs Showcase",exact=False);(row.tap if small else row.click)()
        page.get_by_role("button",name="Review Showcase").click();expect(dialog).to_be_visible()
        expect(dialog.get_by_role("link",name="GitHub Issue #2")).to_have_attribute("href","https://github.com/fixture/docs-review/issues/2")
        assert dialog.get_by_role("link",name="GitHub PR #6").count()==0
        expect(dialog.get_by_role("link",name="Private Attachment Receipt")).to_be_visible()
        dialog.get_by_text("Review runbook.diff",exact=True).click()
        expect(dialog.locator(".showcase-artifact-text")).to_contain_text("<script>window.fixtureUnsafe=1</script>")
        assert page.evaluate("typeof window.fixtureUnsafe")== "undefined"
        assert dialog.evaluate("(d)=>d.scrollWidth<=d.clientWidth+1")
        page.screenshot(path=str(OUT/f"local-showcase-{w}x{h}.png"))
        page.locator("#pm-approve-button").click();expect(page.locator("#approval-scope")).to_contain_text("Review local docs only.")
        page.locator("#approval-confirm").click();expect(page.locator("#approval-dialog")).to_be_hidden();expect(page.locator("#detail")).not_to_contain_text("Local Review")
        q=req(origin,"list_requests");assert any(x["scope"]["kind"]=="local_showcase" and "pr_number" not in x["scope"] for x in q["accepted_decisions"])
        assert not errors,errors
        print(f"{w}x{h}: Showcase links, copy, approval confirmation, feedback poll persistence and exact revised approval PASS")
    finally:
        if ctx:ctx.close()
        server.terminate();server.wait(timeout=5)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=BIN,headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
    try:
        for w,h in [(1366,950),(820,1180),(400,880)]:run(browser,w,h)
    finally:browser.close()
