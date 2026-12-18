from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from tempfile import TemporaryDirectory
from PIL import Image, ImageFont, ImageDraw
from playwright.sync_api import sync_playwright

server=ThreadingHTTPServer(('127.0.0.1',0),SimpleHTTPRequestHandler)
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
try:
    with TemporaryDirectory() as d, sync_playwright() as pw:
        image=Image.new('L',(256,80),255)
        ImageDraw.Draw(image).text((10,10),'00733',font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',25),fill=0)
        path=Path(d)/'synthetic.png';image.save(path)
        for kind in (pw.chromium,pw.webkit):
            browser=kind.launch()
            page=browser.new_page(viewport={'width':390,'height':844})
            external=[];writes=[]
            page.on('request',lambda r: external.append(r.url) if not r.url.startswith((base,'blob:','data:')) else None)
            page.on('request',lambda r:writes.append(r.url) if r.method not in ('GET','HEAD') else None)
            page.goto(base+'/neurovision-preview.html')
            page.locator('#nv-file').set_input_files(path)
            page.wait_for_function('document.querySelector("#nv-photo").naturalWidth > 0')
            p=page.locator('#nv-photo');b=p.bounding_box()
            page.mouse.click(b['x']+2,b['y']+2)
            page.mouse.click(b['x']+b['width']-2,b['y']+b['height']-2)
            page.locator('#nv-run').click()
            page.wait_for_function('!document.querySelector("#nv-run").disabled',timeout=120000)
            assert page.locator('#nv-result').inner_text()=='00733',page.locator('#nv-status').inner_text()+' '+page.locator('#nv-result').inner_text()
            assert not external and not writes,(external,writes)
            page.locator('#nv-clear').click()
            assert page.locator('#nv-result').inner_text()=='—'
            assert page.locator('#nv-run').is_disabled()
            print('PASS actual NeuroVision WASM single numeric crop in '+kind.name)
            browser.close()
finally:
    server.shutdown()
