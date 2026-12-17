"""Scan a synthetic authorization image into a V2 session, without retyping rows."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.qa' / 'field'
OUT.mkdir(parents=True, exist_ok=True)


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith('/atm-shield/'):
            self.send_error(404)
            return
        self.path = self.path[len('/atm-shield'):]
        super().do_GET()

    def log_message(self, *args):
        pass


READ_RECORD = """key => new Promise((resolve,reject) => {
    const request=indexedDB.open('atm-shield-demo-v1',1);
    request.onsuccess=()=>{const db=request.result;const tx=db.transaction('workspace','readonly');const get=tx.objectStore('workspace').get(key);get.onsuccess=()=>{resolve(get.result);db.close();};get.onerror=()=>reject(get.error);};
    request.onerror=()=>reject(request.error);
})"""

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{server.server_port}/atm-shield/'
errors, external, writes = [], [], []

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width':390,'height':844}, service_workers='allow')
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: external.append(request.url)
                if request.url.startswith(('http://','https://')) and not request.url.startswith(BASE) else None)
        page.on('request', lambda request: writes.append(request.url)
                if request.method not in ['GET','HEAD','OPTIONS'] else None)
        page.goto(BASE)
        page.wait_for_selector('.feature-grid')
        legacy = page.evaluate(READ_RECORD, 'main')
        page.goto(BASE+'field.html')
        page.wait_for_selector('.field-home-cards')
        page.wait_for_function("document.querySelector('#field-network').textContent==='Offline sẵn sàng'")

        def start_scan():
            page.locator('[data-field-nav="home"]').click()
            scan = page.get_by_role('button', name='Quét giấy ủy quyền', exact=True)
            assert scan.is_visible()
            assert scan.bounding_box()['y'] < 500, 'Scan must be visible near the top of mobile home'
            scan.click()
            assert not page.locator('#field-manual-auth').evaluate('d=>d.open')
            assert not page.locator('[data-auth-code]').is_visible()
            page.locator('[name="name"]').fill('Phiên quét đầu ngày')
            page.locator('[name="group"]').select_option('G4')
            page.locator('[name="day"]').fill('2026-12-14')
            page.locator('[name="shift"]').select_option('pm')
            page.locator('#field-scan-auth').click()
            assert page.locator('#ocr-name').input_value() == 'Phiên quét đầu ngày'
            assert page.locator('#ocr-import').inner_text() == 'Xác nhận & tạo phiên'
            assert page.locator('#ocr-camera').get_attribute('capture') == 'environment'

        # Closing the camera/review cannot leave an empty or partial session.
        start_scan()
        page.get_by_role('button', name='Đóng', exact=True).click()
        assert page.evaluate(READ_RECORD, 'v2-field')['workspace']['sessions'] == []
        page.locator('[data-field-role="ksv"]').click()
        page.wait_for_function("document.querySelector('[data-field-role=ksv]').classList.contains('active')")
        start_scan()
        assert page.evaluate(READ_RECORD, 'v2-field')['workspace']['role'] == 'cbgn'
        page.locator('#ocr-demo').click()
        page.locator('#ocr-advanced summary').click()
        text = page.locator('#ocr-text').input_value()
        page.locator('#ocr-text').fill(text.replace('270.000.000', '271.000.000'))
        page.locator('#ocr-check').click()
        assert page.locator('#ocr-import').is_disabled()
        assert page.evaluate(READ_RECORD, 'v2-field')['workspace']['sessions'] == []

        # Run the real bundled OCR engine on a synthetic image, not a text stub.
        page.locator('#ocr-sample').click()
        page.wait_for_function("!document.querySelector('#ocr-run').disabled")
        page.locator('#ocr-run').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden", timeout=240000)
        assert page.locator('#ocr-result .ocr-good').count() == 1, page.locator('#ocr-status').inner_text()
        assert page.locator('#ocr-result tbody tr').count() == 3
        assert '270.000.000' in page.locator('#ocr-result tfoot').inner_text()
        assert page.locator('#ocr-import').is_disabled()
        for width in [320,390,768,1366]:
            page.set_viewport_size({'width':width,'height':844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            assert page.locator('#field-dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+2')
            assert page.locator('.ocr-box .actions .button').evaluate_all('buttons=>buttons.every(b=>b.getBoundingClientRect().height<100)')
        page.set_viewport_size({'width':390,'height':844})
        page.screenshot(path=str(OUT/'ocr-review-390.png'), full_page=True)
        assert page.locator('#ocr-agree').is_disabled()
        for i,code in enumerate(['901','902','903']):
            page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code)
        page.locator('#ocr-agree').check()
        page.locator('#ocr-import').dblclick()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        workspace = page.evaluate(READ_RECORD, 'v2-field')['workspace']
        assert len(workspace['sessions']) == 1
        session = workspace['sessions'][0]
        assert (session['groupId'],session['day'],session['shift'],session['name']) == ('G4','2026-12-14','pm','Phiên quét đầu ngày')
        expected = [('DEMO-901',91000000),('DEMO-902',91000000),('DEMO-903',88000000)]
        assert [(a['code'],a['amount']) for a in session['atms']] == expected
        assert [(a['code'],a['amount']) for a in session['authorization']] == expected
        assert all(a['plan'] is None and a['profileId'] is None and a['b']['counts'] == [None]*4 for a in session['atms'])
        assert '270.000.000' in page.locator('#field-authorization-list tfoot').inner_text()
        assert page.locator('#field-authorization-list tbody tr').count() == 3
        page.screenshot(path=str(OUT/'ocr-session-list-390.png'), full_page=True)
        assert page.evaluate(READ_RECORD, 'main') == legacy
        # Only reviewed rows persist, never the image or raw recognized text.
        assert 'GIẤY ỦY QUYỀN VẬN CHUYỂN TIỀN' not in json.dumps(workspace, ensure_ascii=False)
        assert 'data:image' not in json.dumps(workspace)

        # Duplicate scope stays on the review screen and does not add a session.
        start_scan()
        page.locator('#ocr-demo').click()
        page.locator('#ocr-agree').check()
        page.locator('#ocr-import').click()
        page.wait_for_function("document.querySelector('#ocr-status').textContent.includes('đã có phiên')")
        assert page.locator('#field-dialog').evaluate('d=>d.open')
        assert len(page.evaluate(READ_RECORD, 'v2-field')['workspace']['sessions']) == 1
        page.get_by_role('button', name='Đóng', exact=True).click()
        page.reload()
        page.wait_for_selector('.field-home-cards')
        assert page.evaluate(READ_RECORD, 'v2-field')['workspace'] == workspace
        assert page.evaluate(READ_RECORD, 'main') == legacy
        # Reset is explicit, V2-only, persisted, and permits the same scope again.
        saved_before = page.evaluate(READ_RECORD, 'v2-field')
        page.locator('#field-reset-test').click()
        assert page.locator('#field-reset-confirm').is_disabled()
        page.get_by_role('button',name='Hủy',exact=True).click()
        assert page.evaluate(READ_RECORD, 'v2-field') == saved_before
        page.locator('#field-reset-test').click()
        page.locator('#field-reset-ack').check()
        page.locator('#field-reset-confirm').click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        empty = page.evaluate(READ_RECORD,'v2-field')
        assert empty['revision'] > saved_before['revision']
        assert empty['workspace']['sessions'] == [] and empty['workspace']['events'] == []
        assert empty['workspace']['activeSessionId'] is None
        assert empty['workspace']['theme'] == saved_before['workspace']['theme']
        assert page.evaluate(READ_RECORD,'main') == legacy
        page.reload()
        page.wait_for_selector('.field-home-cards')
        assert page.locator('#field-reset-test').is_disabled()
        assert page.evaluate(READ_RECORD,'v2-field') == empty
        start_scan()
        page.locator('#ocr-demo').click()
        page.locator('#ocr-agree').check()
        page.locator('#ocr-import').click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        repeated = page.evaluate(READ_RECORD,'v2-field')['workspace']
        assert len(repeated['sessions']) == 1
        assert repeated['sessions'][0]['groupId'] == 'G4'
        assert repeated['sessions'][0]['day'] == '2026-12-14'
        assert repeated['sessions'][0]['shift'] == 'pm'
        assert page.evaluate(READ_RECORD,'main') == legacy
        print('PASS V2 reset: cancel, confirm, persist, repeat same scope, preserve V1')
        assert not errors, errors
        assert not external, external
        assert not writes, writes
        (OUT/'ocr-report.json').write_text(json.dumps({'passed':True,'actualImageOCR':True,'rows':3,'total':270000000,'consoleErrors':errors,'externalRequests':external,'uploadRequests':writes}), encoding='utf-8')
        print('V2 actual-image OCR, totals, confirmation, metadata, duplicate guard, persistence and V1 preservation: PASS')
        browser.close()
finally:
    server.shutdown()
