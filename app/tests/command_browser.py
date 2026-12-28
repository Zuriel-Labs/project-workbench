"""Opt-in native Chromium browser QA. Local synthetic Worker/SQLite fixture only.
Run after npm run build: CHROMIUM_BIN=/absolute/chromium python tests/command_browser.py
Requires existing Python Playwright and approved Chromium executable; no downloads.
"""
from datetime import datetime, timezone
from pathlib import Path
import os, socket, subprocess, time, urllib.request, json
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
BINARY=os.environ.get("CHROMIUM_BIN")
if not BINARY or not Path(BINARY).is_file():
    raise SystemExit("Provide a locally available CHROMIUM_BIN; no browser installation attempted.")
def iso(): return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")
def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0));return sock.getsockname()[1]
def call(origin,name,args=None):
    request=urllib.request.Request(origin+"/mcp",data=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args or {}}}).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(request,timeout=5) as response: result=json.load(response)["result"]
    assert not result.get("isError"),result
    return result["structuredContent"]
def native_test(browser,width,height):
    port=free_port();origin=f"http://127.0.0.1:{port}"
    server=subprocess.Popen(["node","scripts/dev.mjs","--host","127.0.0.1","--port",str(port)],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    context=None
    try:
        for _ in range(50):
            try: call(origin,"get_workspace");break
            except (OSError,KeyError): time.sleep(.1)
        else: raise RuntimeError("Isolated fixture did not start.")
        small=width<=840
        context=browser.new_context(viewport={"width":width,"height":height},has_touch=small,is_mobile=small)
        # The entire UI test is isolated on loopback, no external network.
        context.route("**/*",lambda route:route.continue_() if route.request.url.startswith(origin+"/") else route.abort())
        page=context.new_page();errors=[];page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(origin);expect(page.locator("#release")).to_have_text("1.7.0")
        expect(page.locator('[data-ref="group-needs"] .row')).to_have_count(2)
        expect(page.locator('[data-ref="group-working"] .row')).to_have_count(1)
        expect(page.locator("#sync-status")).to_be_hidden();expect(page.locator("#refresh")).to_be_hidden()
        expect(page.locator("#updated")).to_be_hidden()
        def no_overflow():
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (width,height,page.evaluate("[innerWidth,document.documentElement.scrollWidth]"))
        def pick(name):
            if small and page.locator(".detail-back").is_visible():page.locator(".detail-back").tap()
            loc=page.get_by_role("button",name=name,exact=False)
            if small: loc.tap()
            else: loc.click()
            expect(page.locator(".detail-header h2")).to_have_text(name)
            no_overflow()
        no_overflow()
        # Search stays usable and selects a mobile detail; back retains its input.
        search=page.locator("#search");search.fill("QA Feedback")
        expect(page.locator(".row")).to_have_count(1)
        pick("QA Feedback Required")
        if small:
            assert page.locator(".detail-back").bounding_box()["height"]>=44
            page.locator(".detail-back").tap();expect(search).to_have_value("QA Feedback")
            pick("QA Feedback Required")
        assert page.get_by_role("button",name="Approve Exact Candidate").count()==0
        page.get_by_role("button",name="Review & Respond").click()
        expect(page.locator("#attention-dialog")).to_be_visible()
        page.locator("#attention-response").fill("Option B from native fixture")
        # Wait for actual 5-second browser poll: typing and current modal/selection survive.
        with page.expect_response(lambda r:r.url==origin+"/api/projects",timeout=8000): pass
        expect(page.locator("#attention-dialog")).to_be_visible();expect(page.locator("#attention-response")).to_have_value("Option B from native fixture")
        no_overflow()
        page.get_by_role("button",name="Submit Feedback").click();expect(page.locator("#attention-dialog")).to_be_hidden()
        expect(page.locator("#detail")).to_contain_text("Response recorded")
        q=call(origin,"list_requests");assert q["attention_responses"][0]["response"]=="Option B from native fixture";assert not q["accepted_decisions"]
        a=q["attention_responses"][0]
        call(origin,"resolve_attention",{"project_id":a["project_id"],"attention_id":a["id"],"state":"resolved","source_ref":"actual fixture response","detail":"Verified response handled","observed_at":iso()})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator("#detail")).not_to_contain_text("Awaiting Agent review")
        if small:page.locator(".detail-back").tap()
        search.fill("")
        pick("QA Fixture");expect(page.locator("#detail")).to_contain_text("Selected Issue #1")
        page.get_by_role("button",name="Open Issue Library").click();page.locator("#issue-library-dialog").get_by_role("button",name="Issue Library",exact=True).click();expect(page.locator("#issue-library-content")).to_contain_text("Queued fixture issue");expect(page.locator("#issue-library-content")).to_contain_text("Previously Recorded · Verification Pending");page.locator("#issue-library-close").click()
        page.get_by_role("button",name="Review Exact Candidate").click();expect(page.locator("#evidence-dialog")).to_be_visible();expect(page.locator("#evidence-decision-scope")).to_contain_text("fixture-only-v1")
        page.get_by_role("button",name="Close",exact=True).click()
        # Existing approval confirmation is gated, cancel leaves it intact.
        page.get_by_role("button",name="Review Exact Candidate").click();page.locator("#pm-approve-button").click();expect(page.locator("#approval-dialog")).to_be_visible();page.locator("#approval-dialog button[value=cancel]").click()
        expect(page.get_by_role("button",name="Review Exact Candidate")).to_be_visible()
        # Current task finish changes real lane without replacing selection.
        pick("QA Guide Request")
        expect(page.locator("#detail")).to_contain_text("Creating and validating development field guide")
        t=next(x for x in call(origin,"list_requests")["tasks"] if x["id"]=="fixture-task:appgprj_qaguide")
        call(origin,"finish_task",{"project_id":t["project_id"],"task_id":t["id"],"worker_ref":t["worker_ref"],"state":"completed","source_ref":"fixture verified guide","summary":"Actual fixture completion","observed_at":iso(),"guide_url":"https://qa-guide-complete.chatgpt.site"})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator(".detail-header h2")).to_have_text("QA Guide Request");expect(page.get_by_role("link",name="Development Field Guide")).to_have_attribute("href","https://qa-guide-complete.chatgpt.site")
        page.get_by_text("Recent Receipts").click();expect(page.locator(".receipt-history")).to_contain_text("Actual fixture completion")
        # Queue and cancel shelf intent without changing desired state.
        page.get_by_role("button",name="Shelve Project",exact=True).click();page.locator("#confirm-shelf").click()
        expect(page.locator("#detail")).to_contain_text("Shelving Requested")
        page.locator("#detail").get_by_role("button",name="Cancel Request").click();expect(page.locator("#detail")).not_to_contain_text("Shelving Requested")
        # Add project through real browser intent and actual native fixture verification.
        if small and not page.locator("#add-project").is_visible():page.locator("#nav-projects").click()
        page.locator("#add-project").click();page.locator("#registration-url").fill("https://github.com/fixture/added")
        page.get_by_role("button",name="Request Verification").click();expect(page.locator("#registration-dialog")).to_be_hidden()
        r=call(origin,"list_requests")["registration_requests"][0];assert r["source_url"]=="https://github.com/fixture/added"
        call(origin,"claim_registration",{"request_id":r["id"]})
        reg=call(origin,"register_project",{"kind":"github","source_id":"2","name":"QA Added Project","source_url":r["source_url"],"observed_at":iso()})
        call(origin,"finish_registration",{"request_id":r["id"],"state":"verified","project_id":reg["id"],"source_ref":"verified fixture registry","detail":"Exact fixture registered","observed_at":iso()})
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250)
        if small and page.locator(".detail-back").is_visible():page.locator(".detail-back").tap()
        expect(page.locator("#workspace-counts")).to_contain_text("6 projects")
        expect(page.locator("#registry-requests")).to_contain_text("Project Registration")
        # Read failure preserves the real last snapshot and a successful retry clears the warning.
        page.route("**/api/projects",lambda route:route.fulfill(status=503,content_type="application/json",body='{"error":"isolated test"}'))
        page.evaluate("window.dispatchEvent(new Event('focus'))");page.wait_for_timeout(250);expect(page.locator("#sync-status")).to_have_text("Dashboard Read Failed");expect(page.locator("#updated")).to_contain_text("Last Verified");expect(page.locator("#refresh")).to_be_visible();expect(page.locator("#workspace-counts")).to_contain_text("6 projects")
        page.unroute("**/api/projects");page.locator("#refresh").click();expect(page.locator("#refresh")).to_be_hidden()
        # Native root sync receipt age advances independently of browser reads.
        page.clock.install();page.clock.fast_forward(660000)
        expect(page.locator("#sync-status")).to_contain_text("Agent Sync Verification Pending",timeout=10000);expect(page.locator("#updated")).to_be_hidden()
        no_overflow();assert not errors,errors
        print(f"PASS {width}×{height}: actual Chromium, responsive search/back, attention draft across polling, exact approval review/cancel, task completion, shelf cancellation, registration, failed read/retry, stale sync")
    finally:
        if context:context.close()
        server.terminate()
        try:server.wait(timeout=5)
        except subprocess.TimeoutExpired:server.kill();server.wait()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=BINARY,headless=True,args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--disable-background-networking"])
    try:
        for width,height in [(1366,950),(820,1180),(400,880)]:native_test(browser,width,height)
    finally:browser.close()
