"""Real static app + IndexedDB + service worker acceptance, synthetic data only."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.qa';OUT.mkdir(exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith('/atm-shield/'):
            self.send_error(404);return
        self.path=self.path[len('/atm-shield'):]
        super().do_GET()
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
BASE=f'http://127.0.0.1:{server.server_port}/atm-shield/'
errors=[];flows=[]
def role(page,name):
    page.locator(f'[data-role="{name}"]').click()
    page.wait_for_function('(role)=>document.querySelector(`[data-role="${role}"]`).classList.contains("active")',arg=name)
def open_atm(page,code):
    page.locator('[data-nav="monitor"]').click()
    page.locator(f'[data-atm="{code}"] [data-action="open"]').click()
def ksv(page,counts):
    role(page,'ksv')
    for i,n in enumerate(counts):page.locator(f'#count-{i}').fill(str(n))
    page.locator('#b-agree').check()
    page.get_by_role('button',name='Xác nhận KSV · ATM này',exact=True).click()
    page.wait_for_selector('.role-chip:has-text("ĐÃ XÁC NHẬN")')
def cbgn(page,color,pattern,swap=False):
    role(page,'cbgn')
    shapes=['Trăng khuyết','Ngôi sao','Lục giác','Đám mây']
    if swap:shapes[0],shapes[1]=shapes[1],shapes[0]
    for i,shape in enumerate(shapes):
        for key,value in [('color',color),('shape',shape),('pattern',pattern)]:
            page.locator(f'[data-bag="{i}"][data-key="{key}"]').select_option(value)
    page.locator('#c-agree').check()
    page.get_by_role('button',name='Xác nhận CBGN · ATM này',exact=True).click()
    page.wait_for_selector('.role-chip:has-text("ĐÃ XÁC NHẬN")')
def no_overflow(page):
    result=page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})')
    assert result['scroll']<=result['width'],result
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={'width':390,'height':844},service_workers='allow',accept_downloads=True)
        page=context.new_page()
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('console',lambda message:errors.append(message.text) if message.type=='error' else None)
        page.goto(BASE);page.wait_for_selector('.feature-grid')
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        assert page.locator('.feature').count()==6
        for width in [320,390,768,1024,1366]:
            page.set_viewport_size({'width':width,'height':900 if width>600 else 844})
            for theme in ['light','dark']:
                if page.locator('html').get_attribute('data-theme')!=theme:page.locator('#theme').click()
                no_overflow(page)
                page.screenshot(path=str(OUT/f'home-{width}-{theme}.png'),full_page=True)
                cols=page.locator('.feature-grid').evaluate('e=>({display:getComputedStyle(e).display,columns:getComputedStyle(e).gridTemplateColumns})')
                assert len(cols['columns'].split(' '))==2,cols
        flows.append('responsive-320-390-768-1024-1366-light-dark')
        page.set_viewport_size({'width':390,'height':844})
        if page.locator('html').get_attribute('data-theme')!='light':page.locator('#theme').click()
        open_atm(page,'DEMO-ATM-001');role(page,'ksv')
        assert all(page.locator(f'#count-{i}').input_value()=='' for i in range(4))
        assert not page.locator('form[data-form="ksv"]').evaluate('f=>f.checkValidity()')
        page.screenshot(path=str(OUT/'ksv-empty-390.png'),full_page=True)
        ksv(page,[120,100,80,60])
        assert page.locator('[data-result="pending"]').count()==1
        role(page,'vault')
        assert '91.000.000' not in page.locator('[data-result="pending"]').inner_text()
        role(page,'cbgn')
        assert '₫' not in page.locator('main').inner_text(),'CBGN should not see money mapped to bags'
        assert '120' not in page.locator('form[data-form="cbgn"]').inner_text()
        page.screenshot(path=str(OUT/'cbgn-blind-390.png'),full_page=True)
        cbgn(page,'Tím oải hương','Kẻ chéo')
        assert page.locator('[data-result="matched"]').count()==1
        role(page,'vault')
        assert not page.locator('form[data-form="complete"]').evaluate('f=>f.checkValidity()')
        page.locator('#post-agree').check();page.get_by_role('button',name='Xác nhận sau nạp · ATM này',exact=True).click()
        page.wait_for_selector('[data-result="completed"]')
        page.screenshot(path=str(OUT/'matched-completed-390.png'),full_page=True)
        flows.extend(['empty-counts-and-individual-confirmation','blind-role-results','correct-structure-and-post-load'])
        page.reload();page.wait_for_selector('[data-stat="completed"]')
        assert page.locator('[data-stat="completed"]').inner_text()=='01'
        flows.append('reload-indexeddb-persistence')
        open_atm(page,'DEMO-ATM-002');ksv(page,[101,120,100,80]);cbgn(page,'Xanh bạc hà','Chấm bi')
        assert page.locator('[data-result="mismatch"]').count()==1
        role(page,'vault');assert '500.000' in page.locator('.diff').inner_text()
        page.screenshot(path=str(OUT/'mismatch-390.png'),full_page=True)
        flows.append('wrong-note-count-stop-loading')
        page.locator('[data-action="recheck"]').click();page.locator('#recheck-reason').fill('Đếm lại cassette 1 trong DEMO')
        page.get_by_role('button',name='Mở lần kiểm tra mới',exact=True).click()
        role(page,'ksv');assert all(page.locator(f'#count-{i}').input_value()=='' for i in range(4))
        assert 'Phát hiện sai lệch' in page.locator('.timeline').inner_text()
        ksv(page,[100,120,100,80]);cbgn(page,'Xanh bạc hà','Chấm bi');assert page.locator('[data-result="matched"]').count()==1
        flows.append('recheck-clears-inputs-retains-mismatch-history')
        open_atm(page,'DEMO-ATM-003');ksv(page,[80,140,120,100]);cbgn(page,'Cam đào','Ô vuông',swap=True)
        assert page.locator('[data-result="mismatch"]').count()==1
        role(page,'vault');assert '1, 2' in page.locator('.diff').inner_text()
        assert 'Tổng tiền bằng nhau' in page.locator('.diff').inner_text()
        flows.append('wrong-cassette-even-with-equal-totals')
        page.locator('[data-nav="home"]').click();page.locator('[data-action="ksv"]').click()
        page.locator('[data-action="add-atm"]').click()
        page.locator('[name="code"]').fill('DEMO-WRONG-BAG');page.locator('[name="amount"]').fill('91000000')
        page.get_by_role('button',name='Thêm vào phiên',exact=True).click()
        page.locator('[data-atm="DEMO-WRONG-BAG"] [data-action="open"]').click()
        ksv(page,[120,100,80,60]);cbgn(page,'Xanh bạc hà','Chấm bi');assert page.locator('[data-result="mismatch"]').count()==1
        flows.append('wrong-bag-known-fictitious-profile')
        page.locator('[data-nav="home"]').click();page.locator('[data-action="export"]').click()
        with page.expect_download() as download_info:page.get_by_role('button',name='JSON + lịch sử',exact=True).click()
        exported=json.loads(Path(download_info.value.path()).read_text(encoding='utf-8'))
        assert exported['product']=='ATM SHIELD V1 DEMO';assert any(e['type']=='mismatch' for e in exported['history'])
        page.locator('[data-action="close-dialog"]').click();flows.append('report-export-with-mismatch-history')
        context.set_offline(True);page.reload();page.wait_for_selector('.feature-grid')
        assert page.locator('#network').inner_text()=='Đang offline'
        assert page.locator('[data-stat="total"]').inner_text()=='04'
        assert page.locator('[data-stat="completed"]').inner_text()=='01'
        page.locator('[data-action="new-session"]').click();page.locator('[name="name"]').fill('Phiên tạo khi offline')
        page.locator('[name="demo"]').uncheck();page.get_by_role('button',name='Tạo phiên DEMO',exact=True).click()
        page.wait_for_function("document.querySelector('#session-picker option:checked')?.textContent === 'Phiên tạo khi offline'");assert page.locator('#session-picker option:checked').inner_text()=='Phiên tạo khi offline'
        page.reload();page.wait_for_selector('.feature-grid');assert page.locator('#session-picker option:checked').inner_text()=='Phiên tạo khi offline'
        page.screenshot(path=str(OUT/'offline-390.png'),full_page=True)
        flows.extend(['offline-reload-cached-app','offline-create-session-and-persist'])
        assert not errors,errors
        context.close();browser.close()
    result={'passed':True,'flows':flows,'consoleErrors':errors,'screenshots':len(list(OUT.glob('*.png')))}
    (OUT/'browser-report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False))
finally:server.shutdown()
