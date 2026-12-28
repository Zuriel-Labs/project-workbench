"""Run all native browser tests with fresh isolated output directories."""
import os, subprocess, sys, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
assert os.getenv("CHROMIUM_BIN") and Path(os.environ["CHROMIUM_BIN"]).is_file(), "Set CHROMIUM_BIN to an installed Chromium executable."
with tempfile.TemporaryDirectory(prefix="workbench-browser-tests-") as d:
    env=os.environ.copy()
    for key in ("ATTACHMENT","ATTENTION","CLIPBOARD","DRAFT","QUEUE","JPEG","MARKDOWN","DESK_QA","SHOWCASE","SITE_WORK","VISUAL_QA"):
        env["WB_"+key+"_OUTPUT"]=str(Path(d)/key)
    env.pop("WB_JPEG_OLD_ROOT",None)
    failures=[]
    for test in sorted(ROOT.glob("tests/*_browser.py")):
        print("=== "+test.name+" ===",flush=True)
        result=subprocess.run([sys.executable,str(test)],cwd=ROOT,env=env)
        if result.returncode:failures.append(test.name)
    if failures:raise SystemExit("FAILED: "+", ".join(failures))
