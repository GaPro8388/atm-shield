"""Actual detector + V4 WASM: choose/capture a page and scan without crop clicks."""
import base64
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.qa' / 'neurovision-auto'
OUT.mkdir(parents=True, exist_ok=True)

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript'}
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'

def fixture(page, values, labels=False):
    png = page.evaluate("""({values,labels}) => {
      const c = document.createElement('canvas');
      c.width = labels ? 900 : 256; c.height = labels ? 600 : 80;
      const x = c.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0,0,c.width,c.height);
      x.fillStyle = '#111'; x.font = '25px Arial';
      if (labels) {
        x.fillText('PHIEU THU NGHIEM',30,50);
        values.forEach((value,i) => {
          x.fillText(i===2?'So tien':'Ma ATM',30,150+i*150);
          x.fillText(value,410,150+i*150);
        });
      } else if (values.length) x.fillText(values[0],10,35);
      return c.toDataURL('image/png').split(',')[1];
    }""", {'values': values, 'labels': labels})
    return {'name': 'synthetic.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(png)}

def scan(page, selector, image):
    page.locator(selector).set_input_files(image)
    page.wait_for_function('!document.querySelector("#nv-run").disabled')
    assert not page.locator('#nv-manual').is_checked()
    assert not page.locator('#nv-advanced').evaluate('(el) => el.open')
    page.locator('#nv-run').click()
    page.wait_for_function('document.querySelector("#nv-progress").hidden', timeout=180000)
    return page.locator('[data-nv-number]').all_text_contents()

try:
    with sync_playwright() as pw:
        # Playwright WebKit is available on Linux CI, not supported on Windows.
        kinds = (pw.chromium,) if sys.platform == 'win32' else (pw.chromium, pw.webkit)
        for kind in kinds:
            browser = kind.launch()
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            external, writes, errors = [], [], []
            page.on('request', lambda r: external.append(r.url) if r.url.startswith(('http:','https:')) and not r.url.startswith(base) else None)
            page.on('request', lambda r: writes.append(r.url) if r.method not in ('GET','HEAD') else None)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(base + 'neurovision-preview.html')
            assert page.locator('#nv-run').is_disabled()
            assert page.locator('#nv-camera').get_attribute('capture') == 'environment'
            expected = ['00733', '01984', '120000000']
            actual = scan(page, '#nv-file', fixture(page, expected, labels=True))
            page.screenshot(path=str(OUT / (kind.name + '-automatic.png')), full_page=True)
            assert len(actual) == len(expected), (actual, page.locator('#nv-status').inner_text(), errors)
            assert actual[0] == '00733', (actual, errors)
            # This independent Arial fixture exposed V4 reading 1 as 4.
            # Keep every ground-truth value: a disagreement must be withheld,
            # never replaced with the detector's answer or presented as exact.
            for i, truth in enumerate(expected):
                row = page.locator('#nv-rows tr').nth(i)
                if actual[i] != truth:
                    assert actual[i] == 'Cần soát', (i, truth, actual)
                    assert row.get_attribute('data-nv-state') == 'conflict'
                    raw = row.locator('[data-nv-raw]').inner_text().removeprefix('V4 đọc: ')
                    assert raw != truth
                    assert 'Hai lượt đọc khác nhau' in row.inner_text()
            assert page.locator('#nv-boxes span').count() == 3
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            # Camera input, another scan and V4/detector resource reuse.
            actual = scan(page, '#nv-camera', fixture(page, ['00733']))
            assert actual == ['00733'], (actual, page.locator('#nv-status').inner_text(), errors)
            # Optional manual correction remains available inside details.
            page.locator('#nv-advanced summary').click()
            page.locator('#nv-manual').check()
            b = page.locator('#nv-photo').bounding_box()
            page.mouse.click(b['x']+2,b['y']+2)
            page.mouse.click(b['x']+b['width']-2,b['y']+b['height']-2)
            page.locator('#nv-read-region').click()
            page.wait_for_function('document.querySelector("#nv-progress").hidden', timeout=120000)
            assert page.locator('#nv-result').inner_text() == '00733'
            # A blank replacement must erase every previous result.
            assert scan(page, '#nv-file', fixture(page, [])) == []
            assert page.locator('#nv-results').is_hidden()
            assert 'Chưa tìm thấy vùng số' in page.locator('#nv-status').inner_text()
            page.locator('#nv-clear').click()
            assert page.locator('#nv-run').is_disabled()
            assert page.locator('#nv-result').inner_text() == '—'
            assert not external and not writes and not errors, (external,writes,errors)
            print('PASS '+kind.name+': automatic three-field detection, exact 00733, mismatches withheld, camera input, repeated inference, optional correction, blank reset, no uploads. Not a full-document accuracy acceptance.')
            browser.close()
finally:
    server.shutdown()
    server.server_close()
