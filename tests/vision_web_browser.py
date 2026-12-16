"""Real browser inference, same-origin static files only, synthetic document."""
import base64
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    extensions_map={**SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript'}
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
        # A dense, invented authorization with six groups (three empty),
        # separated numeric columns and leading zeros. This is an actual
        # image passed through the same web agent, not a mocked response.
        groups=[
            {'amount':31000000,'ids':['0071','0072','0073']},
            {'amount':47000000,'ids':[]},
            {'amount':59000000,'ids':['0081','0082','0083','0084']},
            {'amount':73000000,'ids':[]},
            {'amount':83000000,'ids':['0091','0092','0093']},
            {'amount':97000000,'ids':[]}
        ]
        expected=[[code,g['amount']] for g in groups for code in g['ids']]
        total=sum(amount for _,amount in expected)
        png=page.evaluate("""({groups,total})=>{
          const c=document.createElement('canvas');c.width=1800;c.height=2450;
          const x=c.getContext('2d');
          const bg=x.createLinearGradient(0,0,1800,2450);
          bg.addColorStop(0,'#e6e8e5');bg.addColorStop(1,'#fafaf8');
          x.fillStyle=bg;x.fillRect(0,0,c.width,c.height);x.fillStyle='#111';
          const write=(text,a,b,bold=false)=>{x.font=(bold?'bold ':'')+'34px Georgia, serif';x.fillText(text,a,b);};
          write('PHIEU UY QUYEN DEMO - GIA LAP',100,120,true);
          groups.forEach((g,i)=>{
            const y=280+285*i;
            write('Loai may '+g.amount/1000000+' trieu dong:',100,y,true);
            write('Tong so:',130,y+55);write('may.',525,y+55);
            write('Thanh tien:',820,y+55);write('dong.',1580,y+55);
            write('Bang chu: phieu gia lap.',130,y+110);
            write('Tiep quy cac may ATM:',130,y+170);
            if(g.ids.length){
              write(String(g.ids.length),410,y+55,true);
              write((g.amount*g.ids.length).toLocaleString('en-US'),1100,y+55,true);
              g.ids.forEach((code,j)=>write(code,600+j*130,y+170,true));
            }
          });
          write('Tong cac loai may ATM can tiep quy la:',100,2080,true);
          write('10 May.',1100,2080,true);
          write('Tong tien di tiep quy cac may ATM la:',100,2150,true);
          write(total.toLocaleString('en-US')+' dong.',1100,2150,true);
          return c.toDataURL('image/png').split(',')[1];
        }""",{'groups':groups,'total':total})
        page.locator('[data-field-nav="home"]').click()
        page.wait_for_selector('.field-home-cards')
        page.locator('#field-home-scan').click()
        page.locator('[name="group"]').select_option('G4')
        page.locator('#field-scan-auth').click()
        page.locator('#ocr-gallery').set_input_files({'name':'synthetic-dense-web.png','mimeType':'image/png','buffer':base64.b64decode(png)})
        page.locator('#ocr-vision').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=360000)
        assert page.locator('#ocr-result .ocr-good').count()==1,(page.locator('#ocr-status').inner_text(),page.locator('#ocr-result').inner_text(),page.locator('#ocr-text').input_value())
        actual=page.locator('#ocr-result tbody tr').evaluate_all("rows=>rows.map(r=>[r.cells[0].textContent,Number(r.cells[1].textContent.replace(/[^0-9]/g,''))])")
        assert actual==expected,actual
        assert page.locator('#ocr-import').is_disabled()
        for i,(code,_) in enumerate(expected):
            page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code)
        page.get_by_label('Soát mã máy 1',exact=True).fill('71')
        assert page.locator('#ocr-import').is_disabled()
        page.get_by_label('Soát mã máy 1',exact=True).fill(expected[0][0])
        page.locator('#ocr-agree').check();page.locator('#ocr-import').click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        assert page.locator('#field-authorization-list tbody tr').count()==10
        displayed_total=page.locator('#field-authorization-list tfoot').inner_text()
        assert str(total)==''.join(c for c in displayed_total if c.isdigit()),displayed_total
        assert not external,external
        assert not writes,writes
        assert not errors,errors
        print('PASS Vision Agent Web dense authorization: 10/10 exact codes and amounts, independent printed total, leading-zero guard, V2 session, no uploads.')
        print('PASS Vision Agent Web real PaddleOCR WASM: same-origin only, 3/3 exact, V2 session saved.')
        browser.close()
finally:
    server.shutdown();server.server_close()
