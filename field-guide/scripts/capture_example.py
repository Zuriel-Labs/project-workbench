#!/usr/bin/env python3
"""Generate genuine native browser raster captures from a fictional fixture."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
import os,datetime,hashlib,json
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]; out=root/'dist/captures';out.mkdir(exist_ok=True)
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
base='http://127.0.0.1:'+str(server.server_port)
profiles={'Full':(1366,900),'Tablet-landscape':(1180,820),'Tablet-portrait':(820,1180),'Mobile-landscape':(880,400),'Mobile-portrait':(400,880)}
screens={'EX000':('overview','Project Overview'),'EX010':('review','Review Item')}
titles=['Application Header','Build Label','Content Panel','Example Status','Primary Action']
catalog={'schemaVersion':1,'categories':{'EX':{'name':'Example','next':16}},'chapters':[{'id':'example','name':'Example Screens','subtitle':'Fictional interface states','screens':list(screens)}],'screens':{},'references':{}}
for sid,(slug,name) in screens.items():
 refs=[sid]+[f'EX{int(sid[2:])+i:03}' for i in range(1,6)]
 catalog['screens'][sid]={'id':sid,'category':'EX','chapter':'example','name':name,'variant':'','indexLabel':name,'references':refs}
 for i,rid in enumerate(refs): catalog['references'][rid]={'id':rid,'screen':sid,'kind':'screen' if i==0 else 'element','title':'Whole Screen' if i==0 else titles[i-1],'desc':'','aliases':[]}
index={'schemaVersion':2,'guideVersion':'1.0.0','project':'Example Project','audience':'private','audienceAuthorized':False,'defaultSet':'example-current','currentSets':['example-current'],'sets':[],'captures':{},'assetSizes':{},'viewOrder':['Full','Tablet','Mobile'],'defaultView':'Full','viewportProfiles':{'Full':{'description':'Native full capture'},'Tablet':{'landscape':[1180,820],'portrait':[820,1180]},'Mobile':{'landscape':[880,400],'portrait':[400,880]}},'guideRevisionBySet':{'example-current':'1.0.0','example-legacy':'1.0.0'}}
with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN') or None,args=['--no-sandbox','--disable-dev-shm-usage'])
  for rel,version in [('legacy','1.0.0'),('current','1.1.0')]:
    release={'id':f'example-{rel}','environment':'Synthetic Example','version':version,'label':f'Example {version}','detail':'Fictional fixture; not a deployed application. Native browser captures generated from fixtures/example.html.','note':'All example screens are captured across five CSS viewport profiles.','releaseNotes':['Synthetic example only.','Full, Tablet and Mobile captures use the same fictional UI.'],'status':'verified','sections':['example'],'captures':{},'captureViews':{},'fullViews':{},'profileOrientationViews':{'Tablet':{'landscape':{},'portrait':{}},'Mobile':{'landscape':{},'portrait':{}}}}
    for sid,(slug,name) in screens.items():
      for profile,(w,h) in profiles.items():
        ctx=b.new_context(viewport={'width':w,'height':h},device_scale_factor=1);page=ctx.new_page()
        page.goto(f'{base}/fixtures/example.html?release={rel}&screen={slug}');page.locator('#action').wait_for();page.evaluate('document.fonts.ready')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight'),(profile,slug)
        rects=page.locator('[data-ref]').evaluate_all('(els)=>els.map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})')
        png=page.screenshot();ctx.close()
        key=f'{rel}-{slug}-{profile.lower()}'; namefile=f'captures/{key}.png';(root/'dist'/namefile).write_bytes(png)
        cid='CAP-'+key;places={}
        for i,(x,y,width,height) in enumerate(rects,1):
          rid=f'EX{int(sid[2:])+i:03}'; assert x>=0 and y>=0 and x+width<=w+1 and y+height<=h+1
          places[rid]={'bounds':[round(x/w*100,6),round(y/h*100,6),round(width/w*100,6),round(height/h*100,6)],'verified':True,'geometryEvidence':'Measured actual fixture DOM rectangle in native browser viewport.'}
        index['captures'][cid]={'screen':sid,'asset':{'file':namefile,'alt':f'{name} {profile} synthetic fixture','caption':f'{name} · {profile} · {w} × {h} native browser pixels. Synthetic fixture only.','sha256':hashlib.sha256(png).hexdigest(),'privacyReview':'passed','viewport':{'width':w,'height':h,'input':'CSS viewport; physical device not tested'},'kind':'synthetic-fixture','provenance':'Original fictional fixture HTML, captured in isolated Chromium; no actual project or person.','captureTime':datetime.datetime.now(datetime.timezone.utc).isoformat()},'placements':places,'order':list(places)}
        index['assetSizes'][namefile]=[w,h];rec={'id':cid,'label':profile}
        if profile=='Full':release['captures'][sid]=cid;release['fullViews'][sid]=[rec]
        else:
          mode,orientation=profile.split('-');release['profileOrientationViews'][mode][orientation][sid]=rec
    index['sets'].append(release)
  b.close()
server.shutdown()
for filename,d in [('guide-index',index),('reference-catalog',catalog)]: (root/'data'/f'{filename}.json').write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
print(f"Captured {len(index['captures'])} native fictional frames; {len(catalog['references'])} stable references.")
