"""Browser acceptance of local OCR and import with fictional sample only."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={'width':390,'height':844})
        page=context.new_page()
        external=[]; writes=[]; errors=[]
        def inspect(req):
            if req.url.startswith(('http://','https://')) and not req.url.startswith(base): external.append(req.url)
            if req.method not in ['GET','HEAD','OPTIONS']: writes.append(req.method+' '+req.url)
        page.on('request',inspect)
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(base);page.wait_for_selector('.feature-grid')
        page.locator('[data-action="scan-authorization"]').click()
        assert page.locator('#ocr-camera').get_attribute('capture')=='environment'
        page.locator('#ocr-demo').click()
        assert page.locator('#ocr-result .ocr-good').count()==1
        assert page.locator('#ocr-import').is_disabled()
        assert not page.locator('#ocr-advanced').get_attribute('open')
        page.locator('#ocr-advanced summary').click()
        text=page.locator('#ocr-text').input_value()
        page.locator('#ocr-text').fill(text.replace('270.000.000','271.000.000'))
        page.locator('#ocr-check').click()
        assert page.locator('#ocr-result .ocr-warn').count()>=1
        assert page.locator('#ocr-result tfoot.ocr-partial th').inner_text()=='TỔNG TẠM · CHƯA XÁC MINH'
        assert '129' in page.locator('#ocr-build').inner_text()
        assert page.locator('#ocr-import').is_disabled()
        page.locator('#ocr-edit-table').click()
        page.get_by_label('Tổng số máy trên giấy gốc',exact=True).fill('3')
        page.get_by_label('Tổng tiền trên giấy gốc',exact=True).fill('271000000')
        page.locator('#ocr-verify-table').click()
        assert page.locator('#ocr-import').is_disabled()
        page.get_by_label('Tổng tiền trên giấy gốc',exact=True).fill('270000000')
        page.locator('#ocr-verify-table').click()
        assert page.locator('#ocr-result .ocr-good').count()==1
        assert page.locator('#ocr-import').is_disabled()
        page.locator('#ocr-agree').check()
        assert not page.locator('#ocr-import').is_disabled()
        page.locator('#ocr-sample').click()
        page.wait_for_function("document.querySelector('#ocr-preview').complete && document.querySelector('#ocr-preview').naturalWidth>0")
        # Exercise real touch/click path, invalidation, four-corner rectification.
        page.locator('#ocr-corner-start').click()
        assert page.locator('#ocr-run').is_disabled()
        photo=page.locator('.ocr-photo')
        photo.evaluate("el=>el.scrollIntoView({block:'center',inline:'nearest'})")
        box=photo.bounding_box()
        for x,y in [(0.01,0.01),(0.99,0.01),(0.99,0.99),(0.01,0.99)]:
            photo.click(position={'x':box['width']*x,'y':box['height']*y})
        assert page.locator('#ocr-corner-markers span').count()==4
        assert 'Đã chọn bốn góc' in page.locator('#ocr-corner-status').inner_text()
        assert page.locator('#ocr-top').is_disabled()
        page.locator('#ocr-run').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=240000)
        assert page.locator('#ocr-result .ocr-good').count()==1, (page.locator('#ocr-status').inner_text(),page.locator('#ocr-text').input_value())
        assert page.locator('#ocr-result tbody tr').count()==3
        assert page.locator('#ocr-result thead th').all_text_contents()==['Mã ATM','Số tiền (đ)']
        assert page.locator('#ocr-result tbody tr').first.locator('td').first.inner_text()=='901'
        assert page.locator('#ocr-result tfoot th').inner_text()=='TỔNG CỘNG'
        assert page.locator('#ocr-result tfoot [data-ocr-total]').inner_text()=='270.000.000'
        assert not page.locator('#ocr-advanced').get_attribute('open')
        assert page.locator('#ocr-top').is_visible()
        assert '270.000.000' in page.locator('#ocr-result').inner_text()
        assert page.locator('#ocr-import').is_disabled()
        assert page.locator('#ocr-agree').is_disabled()
        assert page.locator('#ocr-result .ocr-unverified').count()==1
        for i,code in enumerate(['901','902','903']):
            page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code)
        assert page.locator('#ocr-result .ocr-unverified').count()==0
        page.locator('#ocr-agree').check()
        page.locator('#ocr-import').click()
        page.wait_for_selector('[data-atm="DEMO-901"]')
        assert page.locator('[data-atm]').count()==3
        page.reload();page.wait_for_selector('.feature-grid')
        assert page.locator('[data-stat="total"]').inner_text()=='03'
        assert not external,external
        assert not writes,writes
        assert not errors,errors
        print('OCR image, validation, confirmation, import, reload and same-origin requests: PASS')
        browser.close()
finally:
    server.shutdown()
