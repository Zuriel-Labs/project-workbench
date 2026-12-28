#!/usr/bin/env python3
"""Exercise the actual renderer with the complete synthetic example, locally."""
import os,sys,json,hashlib,gzip,base64
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];dist=root/'dist'
index=json.loads((root/'data/guide-index.json').read_text());catalog=json.loads((root/'data/reference-catalog.json').read_text())
for stem in ('guide-index','reference-catalog'):
    m=json.loads((dist/(stem+'.gzip.json')).read_text());enc=(dist/m['file']).read_bytes();decoded=gzip.decompress(base64.b64decode(enc))
    assert len(enc)==m['encodedBytes'] and hashlib.sha256(enc).hexdigest()==m['encodedSha256']
    assert len(decoded)==m['bytes'] and hashlib.sha256(decoded).hexdigest()==m['sha256'] and decoded==(root/'data'/f'{stem}.json').read_bytes()
for release in index['sets']:
    assert set(release['captures'])==set(catalog['screens'])
    for profiles in release['profileOrientationViews'].values():
        for orientation in profiles.values(): assert set(orientation)==set(catalog['screens'])
for cid,c in index['captures'].items():
    assert hashlib.sha256((dist/c['asset']['file']).read_bytes()).hexdigest()==c['asset']['sha256']
    assert all(r in catalog['screens'][c['screen']]['references'] for r in c['placements'])
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(dist)));Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN') or None,args=['--no-sandbox','--disable-dev-shm-usage'])
 for w,h in [(1366,900),(1180,820),(820,1180),(880,400),(400,880)]:
    errors=[];ctx=b.new_context(viewport={'width':w,'height':h},permissions=['clipboard-read','clipboard-write'])
    page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin)
    page.locator('#screen-EX000').wait_for()
    assert page.locator('#guideBadge').inner_text()=='Guide 1.0.0'
    assert page.locator('#build').input_value()=='example-current'
    first=page.locator('#screen-EX000');ref=first.locator('[data-term="EX005"]')
    ref.focus();ref.press('Enter');assert ref.get_attribute('aria-pressed')=='true'
    first.locator('.add-feedback').click();assert page.evaluate('document.activeElement.tagName')!='TEXTAREA'
    happened=first.get_by_role('textbox',name='What Happened: Project Overview');expected=first.get_by_role('textbox',name='Expected Behavior: Project Overview')
    happened.click();page.keyboard.type('Sample observed');expected.click();page.keyboard.type('Sample expected')
    first.locator('.copy-feedback').click();page.wait_for_function("document.querySelector('#screen-EX000 .feedback-status').textContent==='Copied.'")
    clip=page.evaluate('navigator.clipboard.readText()')
    assert 'EX005' in clip and 'CAP-current-overview-full' in clip and 'Sample observed' in clip and 'Sample expected' in clip,clip
    # Native reverse selection: click measured point on the rendered screenshot.
    img=first.locator('[data-reference-frame] img');img.scroll_into_view_if_needed();img.evaluate('e=>e.decode()')
    box=img.bounding_box();rect=index['captures']['CAP-current-overview-full']['placements']['EX005']['bounds']
    page.mouse.click(box['x']+box['width']*(rect[0]+rect[2]/2)/100,box['y']+box['height']*(rect[1]+rect[3]/2)/100)
    assert ref.get_attribute('aria-pressed')=='false'
    page.get_by_role('button',name='Tablet',exact=True).click();first=page.locator('#screen-EX000');first.locator('img').first.evaluate('e=>e.decode()')
    assert first.locator('img').first.evaluate('e=>e.naturalWidth')==1180
    page.get_by_role('button',name='Portrait',exact=True).click();assert first.locator('img').first.evaluate('async e=>{await e.decode();return e.naturalWidth}')==820
    page.get_by_role('button',name='Mobile',exact=True).click();first=page.locator('#screen-EX000');first.locator('img').first.evaluate('e=>e.decode()')
    assert first.locator('img').first.evaluate('e=>e.naturalWidth')==880
    page.get_by_role('button',name='Portrait',exact=True).click();assert first.locator('img').first.evaluate('async e=>{await e.decode();return e.naturalWidth}')==400
    assert first.get_by_role('textbox',name='What Happened: Project Overview').input_value()=='Sample observed'
    first.get_by_role('button',name='Enlarge').click();assert page.locator('#zoom').is_visible();page.locator('#closeZoom').click()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    if os.environ.get('GUIDE_QA_SCREEN') and w==400 and h==880: page.screenshot(path=os.environ['GUIDE_QA_SCREEN'])
    page.locator('#search').fill('EX015');page.locator('[data-term="EX015"]').wait_for()
    page.locator('#clearSearch').click();page.locator('#release-provenance summary').click();page.locator('#openReleaseNotes').click();assert page.locator('#releaseNotes').is_visible();page.locator('#closeReleaseNotes').click()
    page.locator('#legacy').select_option('example-legacy');page.locator('#screen-EX000').wait_for();assert page.locator('#buildBadge').inner_text().find('1.0.0')>=0
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(w,h,page.evaluate('document.documentElement.scrollWidth'))
    assert not errors,errors
    ctx.close();print(f'PASS {w}x{h}: current, legend, exact clipboard, reverse, profiles, search, release notes, legacy, viewport')
 b.close()
server.shutdown()
