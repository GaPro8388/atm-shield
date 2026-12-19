"""Field UI acceptance: actual static app, local IndexedDB, fictional data only."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.qa' / 'field'
OUT.mkdir(parents=True, exist_ok=True)
SYNTHETIC_AMOUNTS = [123456789,234567891,345678912,456789123,567891234,678912345]
SYNTHETIC_SETUP = {'version':1,'options':[[100000],[50000],[200000],[20000,10000]]}

class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/atm-shield/field.html?test_catalog=1':
            # Synthetic values only: exercise the private-catalog UI without
            # reading ignored local files or publishing operational amounts.
            html = (ROOT/'field.html').read_text(encoding='utf-8')
            catalog = json.dumps({'amounts': SYNTHETIC_AMOUNTS, 'cassetteSetup':SYNTHETIC_SETUP})
            html = html.replace('</head>', f'<script type="application/json" id="field-local-presets">{catalog}</script></head>')
            body = html.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if not self.path.startswith('/atm-shield/'):
            self.send_error(404)
            return
        self.path = self.path[len('/atm-shield'):]
        super().do_GET()

    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{server.server_port}/atm-shield/'
errors, external, flows = [], [], []

def role(page, name):
    page.locator(f'[data-field-role="{name}"]').click()
    page.wait_for_function('(role) => document.querySelector(`[data-field-role="${role}"]`).classList.contains("active")', arg=name)

def open_point(page, name):
    page.locator('[data-field-nav="points"]').click()
    page.locator('[data-point]').filter(has=page.get_by_role('heading', name=name, exact=True)).locator('[data-field-action="open-point"]').click()

def open_atm(page, point_name, code):
    open_point(page, point_name)
    page.locator(f'[data-field-atm="{code}"] [data-field-action="open-atm"]').click()
    page.wait_for_selector('.field-atm-context')
    assert code in page.locator('.field-atm-context').inner_text()
    assert point_name in page.locator('.field-atm-context').inner_text()

def ksv(page, counts):
    role(page, 'ksv')
    for index, count in enumerate(counts):
        page.locator(f'#field-count-{index}').fill(str(count))
    page.locator('#field-b-agree').check()
    page.locator('[data-field-form="ksv"] button[type="submit"]').click()
    page.wait_for_selector('.field-confirmed')

def cbgn(page, sack):
    role(page, 'cbgn')
    page.locator(f'[name="field-sack"][value="{sack}"]').check()
    page.locator('#field-c-agree').check()
    page.locator('[data-field-form="cbgn"] button[type="submit"]').click()
    page.wait_for_selector('.field-confirmed')

def complete(page):
    role(page, 'cbgn')
    page.locator('#field-post-agree').check()
    page.locator('[data-field-form="post-load"] button[type="submit"]').click()
    page.wait_for_selector('[data-field-result="completed"]')

def recheck(page):
    page.locator('[data-field-action="recheck"]').click()
    page.locator('#field-recheck-reason').fill('Đối chiếu lại dữ liệu minh họa của máy này')
    page.get_by_role('button', name='Mở lần kiểm tra mới', exact=True).click()
    page.wait_for_function('!document.querySelector("#field-dialog").open')

def no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})')

def screenshot(page, name):
    page.screenshot(path=str(OUT / name), full_page=True)

READ_RECORD = """key => new Promise((resolve,reject) => {
    const request=indexedDB.open('atm-shield-demo-v1',1);
    request.onsuccess=()=>{const db=request.result;const tx=db.transaction('workspace','readonly');const get=tx.objectStore('workspace').get(key);get.onsuccess=()=>{resolve(get.result);db.close();};get.onerror=()=>reject(get.error);};
    request.onerror=()=>reject(request.error);
})"""

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={'width':390,'height':844}, service_workers='allow', is_mobile=True, has_touch=True)
        page = context.new_page()
        # Lose one real worker reply during first-page startup. Offline status
        # must recover by rechecking the actual cached assets, without reload.
        page.add_init_script("""(() => {
          const original = ServiceWorker.prototype.postMessage;
          ServiceWorker.prototype.postMessage = function(message,...rest) {
            if(message==='GET_CACHE_VERSION' && !sessionStorage.getItem('qa-dropped-offline-reply')) {
              sessionStorage.setItem('qa-dropped-offline-reply','1');return;
            }
            return original.call(this,message,...rest);
          };
        })();""")
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
        page.on('request', lambda request: external.append(request.url) if request.url.startswith(('http://','https://')) and not request.url.startswith(BASE) else None)
        # Seed the unchanged V1 app, then verify its record remains byte-for-byte.
        page.goto(BASE)
        page.wait_for_selector('.feature-grid')
        legacy = page.evaluate(READ_RECORD, 'main')
        page.goto(BASE + 'field.html')
        page.wait_for_selector('.field-home-cards')
        assert page.locator('[data-field-role="ksv"] .ksv-subtitle').inner_text() == 'Lam Hồng - Hông Làm :))'
        assert page.locator('.field-b1-project-label strong').inner_text() == 'đề tài cấp quốc gia :))'
        try:
            page.wait_for_function("document.querySelector('#field-network').textContent==='Offline sẵn sàng'")
        except Exception:
            print(page.evaluate("""async () => ({
              badge:document.querySelector('#field-network')?.textContent,
              controller:navigator.serviceWorker.controller?.scriptURL,
              caches:await Promise.all((await caches.keys()).map(async key => ({
                key,assets:(await (await caches.open(key)).keys()).map(r=>r.url)
              })))
            })"""), flush=True)
            raise
        assert page.evaluate("sessionStorage.getItem('qa-dropped-offline-reply')") == '1'
        saved = page.evaluate(READ_RECORD, 'v2-field')
        assert saved['workspace']['sessions'] == [], 'No sessions are autogenerated'
        screenshot(page, 'home-390.png')

        page.get_by_role('button', name='Tạo phiên tiếp quỹ', exact=True).click()
        page.locator('#field-manual-auth summary').click()
        assert page.locator('[data-auth-amount]').count() == 1
        assert page.locator('[data-auth-amount]').input_value() == ''
        assert page.locator('[data-auth-profile]').count() == 0, 'Source A is a free amount, not the three demo prices'
        page.get_by_role('button', name='Nạp dữ liệu minh họa', exact=True).click()
        page.locator('#field-a-agree').check()
        page.get_by_role('button', name='Xác nhận & tạo phiên', exact=True).click()
        page.wait_for_selector('#field-session')
        assert '3 máy chưa phân bổ' in page.locator('main').inner_text()
        assert page.get_by_role('button', name='Kết thúc phiên', exact=True).is_disabled()
        flows.append('explicit-session-creation-no-automatic-work')

        page.locator('[data-field-action="new-point"]').first.click()
        assert page.locator('[name="point-atm"]').count() == 3
        page.get_by_role('button', name='Tạo điểm và phân bổ máy', exact=True).click()
        assert 'ít nhất một máy' in page.locator('#field-dialog-error').inner_text()
        page.locator('[name="point-atm"]').nth(0).check()
        page.get_by_role('button', name='Tạo điểm và phân bổ máy', exact=True).click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        page.locator('[data-field-action="new-point"]').first.click()
        assert page.locator('[name="point-atm"]').count() == 2, 'Allocated machine is no longer offered'
        page.locator('[name="point-atm"]').nth(0).check()
        page.locator('[name="point-atm"]').nth(1).check()
        screenshot(page, 'allocate-multiple-390.png')
        page.get_by_role('button', name='Tạo điểm và phân bổ máy', exact=True).click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        assert page.locator('[data-point]').count() == 2
        screenshot(page, 'points-390.png')
        flows.extend(['point-minimum-one-machine','one-machine-point-and-multiple-machine-point','allocated-machines-not-offered-twice'])

        open_atm(page, 'Điểm 02', 'DEMO-ATM-002')
        role(page, 'ksv')
        assert all(page.locator(f'#field-count-{index}').input_value() == '' for index in range(4))
        page.locator('#field-count-0').fill('100')
        page.locator('#field-count-1').fill('120')
        page.wait_for_function("document.querySelector('#field-save-status').textContent==='Đã lưu trên thiết bị'")
        page.reload()
        page.wait_for_selector('.field-home-cards')
        open_atm(page, 'Điểm 02', 'DEMO-ATM-002')
        assert page.locator('#field-count-0').input_value() == '100'
        assert page.locator('#field-count-1').input_value() == '120'
        assert page.locator('#field-count-2').input_value() == ''
        flows.append('reload-keeps-point-scope-and-unconfirmed-draft')

        for width in [320,390,768,1024,1366]:
            page.set_viewport_size({'width':width,'height':900 if width > 600 else 844})
            for theme in ['light','dark']:
                if page.locator('html').get_attribute('data-theme') != theme:
                    page.locator('#field-theme').click()
                    page.wait_for_function('(theme)=>document.documentElement.dataset.theme===theme', arg=theme)
                no_overflow(page)
                screenshot(page, f'ksv-{width}-{theme}.png')
        page.set_viewport_size({'width':390,'height':844})
        if page.locator('html').get_attribute('data-theme') != 'light':
            page.locator('#field-theme').click()
            page.wait_for_function("document.documentElement.dataset.theme==='light'")
        ksv(page, [100,120,100,80])
        assert page.locator('[data-field-result="pending"]').count() == 1
        role(page, 'cbgn')
        assert page.locator('.field-sack-option').count() == 3
        assert page.locator('[name="field-sack"]').count() == 4, 'Three fictional sacks plus unknown, not four bags'
        assert '₫' not in page.locator('main').inner_text(), 'CBGN must not see money mapped to sack choices'
        for width in [320,390,768,1366]:
            page.set_viewport_size({'width':width,'height':844})
            for theme in ['light','dark']:
                if page.locator('html').get_attribute('data-theme') != theme:
                    page.locator('#field-theme').click()
                    page.wait_for_function('(theme)=>document.documentElement.dataset.theme===theme', arg=theme)
                no_overflow(page)
                screenshot(page, f'cbgn-{width}-{theme}.png')
        page.set_viewport_size({'width':390,'height':844})
        if page.locator('html').get_attribute('data-theme') != 'light':
            page.locator('#field-theme').click()
            page.wait_for_function("document.documentElement.dataset.theme==='light'")
        page.locator('[name="field-sack"][value="SIM-A"]').check()
        page.locator('[name="field-sack"][value="SIM-B"]').check()
        assert page.locator('[name="field-sack"]:checked').count() == 1
        assert not page.locator('[data-field-form="cbgn"]').evaluate('form=>form.checkValidity()')
        cbgn(page, 'SIM-B')
        assert page.locator('[data-field-result="matched"]').count() == 1
        assert not page.locator('[data-field-form="post-load"]').evaluate('form=>form.checkValidity()')
        complete(page)
        flows.extend(['responsive-two-roles-light-dark-320-to-1366','one-outer-sack-radio-no-money-hints','independent-confirmation-and-post-load-per-atm'])

        page.locator('[data-field-action="step-atm"][data-step="1"]').click()
        assert 'DEMO-ATM-003' in page.locator('.field-atm-context').inner_text()
        assert page.locator('[name="field-sack"]:checked').count() == 0
        cbgn(page, 'SIM-A')
        assert page.locator('[data-field-result="pending"]').count() == 1
        ksv(page, [80,140,120,100])
        assert page.locator('[data-field-result="mismatch"]').count() == 1
        screenshot(page, 'wrong-sack-390.png')
        recheck(page)
        assert all(page.locator(f'#field-count-{index}').input_value() == '' for index in range(4))
        assert 'Sai lệch · dừng nạp' in page.locator('.timeline').inner_text()
        ksv(page, [80,140,120,100])
        cbgn(page, 'SIM-C')
        complete(page)
        flows.extend(['next-machine-never-auto-confirms','wrong-outer-sack-stops-completion','recheck-retains-history-and-clears-both-roles'])

        open_atm(page, 'Điểm 01', 'DEMO-ATM-001')
        role(page, 'ksv')
        for index, count in enumerate([120,100,80,60]):
            page.locator(f'#field-count-{index}').fill(str(count))
        page.locator('#field-count-0').fill('10001')
        assert not page.locator('[data-field-form="ksv"]').evaluate('form=>form.checkValidity()')
        role(page, 'cbgn')
        role(page, 'ksv')
        assert page.locator('#field-count-0').input_value() == '', 'Invalid edit must not revert to earlier valid count'
        ksv(page, [118,105,80,60])
        cbgn(page, 'SIM-A')
        assert page.locator('[data-field-result="mismatch"]').count() == 1
        assert '1, 2' in page.locator('.diff').inner_text()
        recheck(page)
        ksv(page, [120,100,80,60])
        cbgn(page, 'SIM-A')
        complete(page)
        flows.extend(['invalid-count-cannot-confirm-stale-value-after-role-switch','wrong-cassette-even-with-equal-totals'])
        page.locator('[data-field-nav="points"]').click()
        assert page.locator('[data-field-action="edit-point"]').count() == 0
        page.get_by_role('button', name='Kết thúc phiên', exact=True).click()
        page.get_by_role('button', name='Xác nhận kết thúc phiên', exact=True).click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        assert 'Phiên đã kết thúc' in page.locator('main').inner_text()
        flows.append('all-points-complete-before-session-closure')

        assert page.evaluate(READ_RECORD, 'main') == legacy, 'Legacy V1 data must stay unchanged'
        context.set_offline(True)
        page.reload()
        page.wait_for_selector('.field-home-cards')
        assert 'Điểm nạp V2' in page.title()
        page.locator('[data-field-nav="points"]').click()
        assert page.locator('[data-point]').count() == 2
        assert 'Phiên đã kết thúc' in page.locator('main').inner_text()
        screenshot(page, 'offline-points-390.png')
        assert page.evaluate(READ_RECORD, 'main') == legacy
        flows.extend(['offline-v2-entry-keeps-correct-page-and-records','v1-history-preserved-under-separate-key'])

        # A manually entered authorization is exact, independent of the demo
        # catalog, and must not inherit invented cassette/sack configuration.
        page.locator('[data-field-nav="home"]').click()
        page.get_by_role('button', name='Tạo phiên tiếp quỹ', exact=True).click()
        page.locator('[name="group"]').select_option('G2')
        page.locator('#field-manual-auth summary').click()
        page.locator('[data-auth-code]').fill('990001')
        page.locator('[data-auth-amount]').fill('123.456.789')
        page.get_by_role('button', name='+ Thêm máy', exact=True).click()
        page.locator('[data-auth-code]').nth(1).fill('990002')
        page.locator('[data-auth-amount]').nth(1).fill('234.567.891')
        assert '358.024.680' in page.locator('#field-auth-total').inner_text()
        page.get_by_role('button', name='Nạp dữ liệu minh họa', exact=True).click()
        assert page.locator('[data-auth-amount]').first.input_value() == '123.456.789', 'Demo samples never overwrite entered authorization data'
        page.locator('#field-scan-auth').click()
        assert 'đang có dữ liệu' in page.locator('#field-dialog-error').inner_text()
        assert page.locator('[data-auth-amount]').first.input_value() == '123.456.789'
        screenshot(page, 'manual-source-a-390.png')
        page.locator('#field-a-agree').check()
        page.get_by_role('button', name='Xác nhận & tạo phiên', exact=True).click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        record = page.evaluate(READ_RECORD, 'v2-field')['workspace']
        current = next(s for s in record['sessions'] if s['id'] == record['activeSessionId'])
        assert [a['amount'] for a in current['atms']] == [123456789,234567891]
        assert all(a['plan'] is None for a in current['atms'])
        page.locator('[data-field-action="new-point"]').first.click()
        page.locator('[name="point-atm"]').first.check()
        page.get_by_role('button', name='Tạo điểm và phân bổ máy', exact=True).click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        open_atm(page, 'Điểm 01', '990001')
        role(page, 'ksv')
        assert page.locator('[data-field-count]').count() == 0
        assert page.locator('[data-field-result="pending"]').count() == 1
        role(page, 'cbgn')
        assert page.locator('[name="field-sack"]').count() == 0
        assert page.locator('[data-field-form="post-load"]').count() == 0
        page.reload();page.wait_for_selector('.field-home-cards')
        stored = page.evaluate(READ_RECORD, 'v2-field')['workspace']
        assert next(s for s in stored['sessions'] if s['id'] == current['id'])['atms'][0]['amount'] == 123456789
        assert page.evaluate(READ_RECORD, 'main') == legacy
        flows.extend(['source-a-free-entry-exact-grouped-amounts','demo-button-does-not-overwrite-authorization','missing-approved-config-never-uses-demo-cassette-or-sack','manual-source-a-offline-reload'])
        # A separate browser workspace receives a six-entry synthetic catalog.
        catalog_context = browser.new_context(viewport={'width':390,'height':844}, service_workers='allow', is_mobile=True, has_touch=True)
        catalog_page = catalog_context.new_page()
        catalog_page.on('pageerror', lambda error: errors.append(str(error)))
        catalog_page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
        catalog_page.on('request', lambda request: external.append(request.url) if request.url.startswith(('http://','https://')) and not request.url.startswith(BASE) else None)
        catalog_page.goto(BASE+'field.html?test_catalog=1')
        catalog_page.wait_for_function("document.querySelector('#field-network').textContent==='Offline sẵn sàng'")
        # Refresh after worker installation so the catalog entry is cached for navigation.
        catalog_page.reload();catalog_page.wait_for_selector('.field-home-cards')
        catalog_page.get_by_role('button', name='Tạo phiên tiếp quỹ', exact=True).click()
        catalog_page.locator('#field-manual-auth summary').click()
        assert catalog_page.locator('[data-auth-structure]').input_value() == ''
        assert catalog_page.locator('[data-auth-amount]').input_value() == ''
        options = catalog_page.locator('[data-auth-structure] option').evaluate_all('nodes=>nodes.map(n=>n.value).filter(v=>v && v!=="custom")')
        assert options == list(map(str,SYNTHETIC_AMOUNTS))
        for index, amount in enumerate(SYNTHETIC_AMOUNTS):
            if index:
                catalog_page.get_by_role('button', name='+ Thêm máy', exact=True).click()
            catalog_page.locator('[data-auth-code]').nth(index).fill(str(990010+index))
            catalog_page.locator('[data-auth-structure]').nth(index).select_option(str(amount))
        assert str(sum(SYNTHETIC_AMOUNTS)) == ''.join(c for c in catalog_page.locator('#field-auth-total').inner_text().split(':')[-1] if c.isdigit())
        for width in [320,390,768,1366]:
            catalog_page.set_viewport_size({'width':width,'height':844})
            no_overflow(catalog_page)
            assert catalog_page.locator('#field-dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+2')
        catalog_page.set_viewport_size({'width':390,'height':844})
        screenshot(catalog_page, 'synthetic-six-structures-390.png')
        catalog_page.locator('#field-a-agree').check()
        catalog_page.locator('[data-auth-structure]').first.select_option('custom')
        assert not catalog_page.locator('#field-a-agree').is_checked()
        assert catalog_page.locator('[data-auth-amount]').first.input_value() == ''
        catalog_page.locator('[data-auth-amount]').first.fill('111.222.333')
        assert catalog_page.locator('[data-auth-structure]').first.input_value() == 'custom'
        catalog_page.locator('[data-auth-structure]').first.select_option(str(SYNTHETIC_AMOUNTS[0]))
        catalog_page.locator('#field-a-agree').check()
        catalog_page.get_by_role('button', name='Xác nhận & tạo phiên', exact=True).click()
        catalog_page.wait_for_function('!document.querySelector("#field-dialog").open')
        catalog_context.set_offline(True)
        catalog_page.reload();catalog_page.wait_for_selector('.field-home-cards')
        catalog_record = catalog_page.evaluate(READ_RECORD, 'v2-field')['workspace']
        assert [a['amount'] for a in catalog_record['sessions'][0]['atms']] == SYNTHETIC_AMOUNTS
        assert all(a['plan'] is None for a in catalog_record['sessions'][0]['atms'])
        catalog_page.get_by_role('button', name='Tạo phiên tiếp quỹ', exact=True).click()
        assert catalog_page.locator('[data-auth-structure] option').count() == 8
        assert catalog_page.locator('[data-auth-amount]').input_value() == ''
        flows.extend(['six-configured-structures-responsive-no-preselection','structure-selection-custom-entry-and-reconfirmation','configured-structures-persist-offline-without-invented-plans'])
        catalog_page.get_by_role('button',name='Đóng',exact=True).click()
        catalog_page.locator('[data-field-nav="points"]').click()
        catalog_page.locator('[data-field-action="new-point"]').first.click()
        for box in catalog_page.locator('[name="point-atm"]').all():
            box.check()
        catalog_page.get_by_role('button',name='Tạo điểm và phân bổ máy',exact=True).click()
        catalog_page.wait_for_function('!document.querySelector("#field-dialog").open')
        open_atm(catalog_page,'Điểm 01','990010');role(catalog_page,'ksv')
        assert catalog_page.locator('[data-field-count]').count() == 4
        assert catalog_page.locator('[data-field-denomination]').input_value() == ''
        for i,n in enumerate([11,22,33,44]):
            catalog_page.locator(f'#field-count-{i}').fill(str(n))
        catalog_page.locator('#field-b-agree').check()
        assert not catalog_page.locator('[data-field-form="ksv"]').evaluate('f=>f.checkValidity()')
        assert catalog_page.locator('#field-line-3').inner_text() == '—'
        catalog_page.locator('[data-field-denomination]').select_option('20000')
        assert not catalog_page.locator('#field-b-agree').is_checked()
        assert '9.680.000' in catalog_page.locator('#field-b-total').inner_text()
        catalog_page.locator('[data-field-denomination]').select_option('10000')
        assert '9.240.000' in catalog_page.locator('#field-b-total').inner_text()
        for width in [320,390,768,1366]:
            catalog_page.set_viewport_size({'width':width,'height':844});no_overflow(catalog_page)
            assert catalog_page.locator('.cassette-table').evaluate('t=>t.scrollWidth<=t.clientWidth+2')
        catalog_page.set_viewport_size({'width':390,'height':844})
        screenshot(catalog_page,'synthetic-variable-denomination-390.png')
        catalog_page.reload();catalog_page.wait_for_selector('.field-home-cards')
        open_atm(catalog_page,'Điểm 01','990010')
        assert catalog_page.locator('[data-field-denomination]').input_value() == '10000'
        assert catalog_page.locator('#field-count-3').input_value() == '44'
        catalog_page.locator('#field-b-agree').check()
        catalog_page.locator('[data-field-form="ksv"] button[type="submit"]').click()
        catalog_page.wait_for_selector('.field-confirmed')
        assert catalog_page.locator('[data-field-denomination]').is_disabled()
        assert catalog_page.locator('[data-field-result="pending"]').count() == 1
        role(catalog_page,'cbgn')
        assert catalog_page.locator('[data-field-form="post-load"]').count() == 0
        role(catalog_page,'ksv');recheck(catalog_page)
        assert catalog_page.locator('[data-field-denomination]').input_value() == ''
        assert all(catalog_page.locator(f'#field-count-{i}').input_value() == '' for i in range(4))
        saved_catalog=catalog_page.evaluate(READ_RECORD,'v2-field')['workspace']
        confirmed=next(e for e in saved_catalog['events'] if e['type']=='ksv_confirmed')
        assert confirmed['changes']['ksv']['denominations'] == [100000,50000,200000,10000]
        catalog_page.locator('[data-field-action="step-atm"][data-step="1"]').click()
        assert catalog_page.locator('[data-field-denomination]').input_value() == ''
        flows.extend(['local-denominations-calculate-each-box-with-required-choice','variable-denomination-reload-offline-and-per-atm-isolation','ksv-confirmation-lock-and-recheck-retain-denomination-audit-without-green'])
        catalog_context.close()
        assert not errors, errors
        assert not external, external
        browser.close()
    result = {'passed':True, 'flows':flows, 'consoleErrors':errors, 'externalRequests':external, 'screenshots':len(list(OUT.glob('*.png')))}
    (OUT/'report.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))
finally:
    server.shutdown()
