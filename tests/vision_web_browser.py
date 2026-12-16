"""Real browser inference, same-origin static files only, synthetic document."""
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
BASE=f'http://127.0.0.1:{server.server_port}/'
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        page=browser.new_page(viewport={'width':390,'height':844})
        external=[];errors=[];writes=[]
        page.on('request',lambda r:external.append(r.url) if r.url.startswith(('http://','https://')) and not r.url.startswith(BASE) else None)
        page.on('request',lambda r:writes.append(r.url) if r.method not in ('GET','HEAD','OPTIONS') else None)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(BASE+'field.html')
        page.wait_for_selector('.field-home-cards')
        page.locator('#field-home-scan').click()
        page.locator('[name="group"]').select_option('G3')
        page.locator('#field-scan-auth').click()
        page.locator('#ocr-sample').click()
        page.wait_for_function("!document.querySelector('#ocr-vision').disabled")
        page.locator('#ocr-vision').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=360000)
        assert page.locator('#ocr-result .ocr-good').count()==1,(page.locator('#ocr-status').inner_text(),page.locator('#ocr-result').inner_text(),page.locator('#ocr-text').input_value())
        expected=[['901',91000000],['902',91000000],['903',88000000]]
        actual=page.locator('#ocr-result tbody tr').evaluate_all("rows=>rows.map(r=>[r.cells[0].textContent,Number(r.cells[1].textContent.replace(/[^0-9]/g,''))])")
        assert actual==expected,actual
        assert page.locator('#ocr-import').is_disabled()
        for i,(code,_) in enumerate(expected):
            page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code)
        page.locator('#ocr-agree').check();page.locator('#ocr-import').click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        assert page.locator('#field-authorization-list tbody tr').count()==3
        assert '270.000.000' in page.locator('#field-authorization-list tfoot').inner_text()
        assert not external,external
        assert not writes,writes
        assert not errors,errors
        print('PASS Vision Agent Web real PaddleOCR WASM: same-origin only, 3/3 exact, V2 session saved.')
        browser.close()
finally:
    server.shutdown();server.server_close()
