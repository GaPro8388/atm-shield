"""Acceptance: real image -> local PaddleOCR HTTP API -> V2 session.
All document contents are invented. No model mock or parser shortcut.
"""
import io
import threading
from http.server import ThreadingHTTPServer
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
from . import server

def fixture():
    groups=[(31_000_000,['0071','0072','0073']), (47_000_000,[]),
            (59_000_000,['0081','0082','0083','0084']), (73_000_000,[]),
            (83_000_000,['0091','0092','0093']), (97_000_000,[])]
    expected=[('DEMO-'+code,amount) for amount,codes in groups for code in codes]
    total=sum(a for _,a in expected)
    img=Image.new('RGB',(1800,2450),'#f5f5f2')
    d=ImageDraw.Draw(img)
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',32)
    bold=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',34)
    def write(x,y,text,f=font):
        d.text((x,y),text,font=f,fill='#111111')
    write(100,80,'PHIEU UY QUYEN DEMO - GIA LAP',bold)
    for i,(amount,codes) in enumerate(groups):
        y=290+285*i
        write(100,y,f'Loai may {amount//1000000} trieu dong:',bold)
        write(130,y+55,'Tong so:')
        write(525,y+55,'may.')
        write(820,y+55,'Thanh tien:')
        write(1580,y+55,'dong.')
        write(130,y+110,'Bang chu: phieu gia lap.')
        write(130,y+170,'Tiep quy cac may ATM:')
        if codes:
            write(410,y+55,str(len(codes)),bold)
            write(1100,y+55,f'{amount*len(codes):,}',bold)
            for j,code in enumerate(codes):
                write(600+j*130,y+170,code,bold)
        d.line((100,y+230,1700,y+230),fill='#b9b9b9',width=1)
    write(100,2080,'Tong cac loai may ATM can tiep quy la:',bold)
    write(1050,2080,'10 May.',bold)
    write(100,2150,'Tong tien di tiep quy cac may ATM la:',bold)
    write(1050,2150,f'{total:,} dong.',bold)
    buf=io.BytesIO();img.save(buf,format='PNG')
    return buf.getvalue(),expected,total

def main():
    payload,expected,total=fixture()
    http=ThreadingHTTPServer(('127.0.0.1',server.PORT),server.Handler)
    threading.Thread(target=http.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True)
            page=browser.new_page(viewport={'width':390,'height':844})
            external=[]; posts=[]; errors=[]
            page.on('request',lambda r:external.append(r.url) if r.url.startswith(('http://','https://')) and not r.url.startswith(server.ORIGIN+'/') else None)
            page.on('request',lambda r:posts.append(r.url) if r.method=='POST' else None)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(server.ORIGIN+'/field.html')
            page.wait_for_selector('.field-home-cards')
            page.locator('#field-home-scan').click()
            page.locator('[name="group"]').select_option('G3')
            page.locator('#field-scan-auth').click()
            assert page.locator('#ocr-run').inner_text()=='Nhận diện bằng Vision Agent'
            page.locator('#ocr-gallery').set_input_files({'name':'synthetic-vision.png','mimeType':'image/png','buffer':payload})
            page.locator('#ocr-run').click()
            page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=260000)
            assert page.locator('#ocr-result .ocr-good').count()==1,(page.locator('#ocr-status').inner_text(),page.locator('#ocr-result').inner_text())
            actual=page.locator('#ocr-result tbody tr').evaluate_all("rows=>rows.map(r=>[r.cells[0].textContent,Number(r.cells[1].textContent.replace(/[^0-9]/g,''))])")
            assert actual==[[c.removeprefix('DEMO-'),a] for c,a in expected],actual
            assert page.locator('#ocr-import').is_disabled()
            for i,(code,_) in enumerate(expected):
                page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code.removeprefix('DEMO-'))
            first=page.get_by_label('Soát mã máy 1',exact=True)
            first.fill('71')
            assert page.locator('#ocr-agree').is_disabled()
            first.fill('0071')
            page.locator('#ocr-agree').check()
            page.locator('#ocr-import').click()
            page.wait_for_function('!document.querySelector("#field-dialog").open')
            workspace=page.evaluate("""()=>new Promise((resolve,reject)=>{
                const r=indexedDB.open('atm-shield-demo-v1',1);
                r.onerror=()=>reject(r.error);r.onsuccess=()=>{
                    const db=r.result,g=db.transaction('workspace','readonly').objectStore('workspace').get('v2-field');
                    g.onsuccess=()=>{resolve(g.result.workspace);db.close()};g.onerror=()=>reject(g.error);
                };
            })""")
            assert len(workspace['sessions'])==1
            assert [(r['code'],r['amount']) for r in workspace['sessions'][0]['atms']]==expected
            assert sum(r['amount'] for r in workspace['sessions'][0]['atms'])==total
            assert posts==[server.ORIGIN+'/api/vision/scan'],posts
            assert not external,external
            assert not errors,errors
            print('PASS real Vision Agent browser flow: 10 exact machines, six groups, printed totals, human review, saved V2 session.')
            browser.close()
    finally:
        http.shutdown();http.server_close()

if __name__=='__main__':
    main()
