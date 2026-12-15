"""Ambiguous synthetic photo must recover exact rows or block partial creation."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith('/atm-shield/'):
            self.send_error(404);return
        self.path=self.path[len('/atm-shield'):];super().do_GET()
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
BASE=f'http://127.0.0.1:{server.server_port}/atm-shield/'
EXPECTED=[('1047',37000000),('2086',37000000),('3079',61000000),('4068',61000000),('5097',61000000),('6084',131000000)]
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True);page=browser.new_page(viewport={'width':390,'height':844})
        errors=[];external=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('request',lambda request:external.append(request.url) if request.url.startswith(('http://','https://')) and not request.url.startswith(BASE) else None)
        page.goto(BASE+'field.html');page.wait_for_selector('.field-home-cards')
        fixture=page.evaluate("""async()=>{
            const c=document.createElement('canvas');c.width=1750;c.height=2100;const x=c.getContext('2d');
            const light=x.createLinearGradient(0,0,c.width,c.height);light.addColorStop(0,'#d8e5ef');light.addColorStop(1,'#f3f6f8');x.fillStyle=light;x.fillRect(0,0,c.width,c.height);
            x.transform(1,-.012,.006,1,0,18);x.fillStyle='#16191f';x.font='bold 38px Arial';x.fillText('GIAY UY QUYEN - TEST IMAGE',300,160);
            x.font='28px Arial';x.fillText('Cac loai may sau:',130,250);
            const amounts=[37,61,83,109,131,151],ids=[['1047','2086'],['3079','4068','5097'],[],[],['6084'],[]];
            for(let i=0;i<6;i++){
                const y=330+i*215;x.fillStyle='#16191f';x.font='bold 30px Arial';x.fillText('* Loai may '+amounts[i]+' trieu dong:',130,y);
                x.font='28px Arial';x.fillText('Tong so:',210,y+48);x.fillText('may.',590,y+48);x.fillText('Thanh tien:',850,y+48);x.fillText('dong.',1530,y+48);
                x.font='bold 30px Arial';if(ids[i].length){x.fillText(String(ids[i].length),490,y+48);x.fillText(new Intl.NumberFormat('en-US').format(amounts[i]*1e6*ids[i].length),1180,y+48);}
                x.font='27px Arial';x.fillText('Bang chu: theo giay goc.',150,y+92);x.fillText('Tiep quy cac may ATM:',145,y+140);
                x.font='bold 32px Arial';ids[i].forEach((id,j)=>x.fillText(id,620+j*150,y+140));
                x.strokeStyle='#627ba6';x.lineWidth=1.5;
                ids[i].forEach((id,j)=>{const left=620+j*150;if(i===1&&(j===0||j===2)){x.beginPath();x.ellipse(left+34,y+127,44,34,-.25,0,Math.PI*2);x.stroke();}else{x.beginPath();x.moveTo(left+3,y+146);x.lineTo(left+85,y+136);x.stroke();}});
                x.strokeStyle='#c7d5e0';x.lineWidth=1;x.beginPath();x.moveTo(120,y+176);x.lineTo(1640,y+176);x.stroke();
            }
            x.fillStyle='#16191f';x.font='italic 28px Arial';x.fillText('Tong cac loai may ATM can tiep quy la:',125,1720);x.fillText('May.',1110,1720);x.fillText('Tong tien di tiep quy cac may ATM la:',125,1770);x.fillText('dong.',1530,1770);
            x.font='bold 32px Arial';x.fillText('6',1000,1720);x.fillText('388,000,000',1260,1770);
            return c.toDataURL('image/jpeg',.9).split(',')[1];
        }""")
        # Exercise the same dynamic-region engine on actual OCR word boxes.
        region=page.evaluate("""async image=>{
            await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='./vendor/ocr/tesseract.min.js';s.onload=resolve;s.onerror=reject;document.head.append(s);});
            const img=new Image();img.src='data:image/jpeg;base64,'+image;await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);
            const worker=await Tesseract.createWorker('vie+eng',1,{workerPath:new URL('./vendor/ocr/worker.min.js',location.href).href,corePath:new URL('./vendor/ocr/core/',location.href).href,langPath:new URL('./vendor/ocr/lang',location.href).href,workerBlobURL:false});
            try{
                await worker.setParameters({tessedit_pageseg_mode:'3'});const {data}=await worker.recognize(c,{}, {blocks:true});
                const {readAuthorizationLayout}=await import('./authorization-layout.js');
                return await readAuthorizationLayout(c,data,async(image,mode,parameters)=>{await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:'',...parameters});return (await worker.recognize(image,{}, {blocks:true})).data;});
            }finally{await worker.terminate();}
        }""",fixture)
        assert region is not None,'No dynamic layout detected in synthetic photo'
        if region['ok']:
            assert [(row['code'],row['amount']) for row in region['rows']]==EXPECTED
            assert region['declaredCount']==6 and region['declaredTotal']==388000000
        else:
            assert region['warnings'],'Ambiguous regions must retain review warnings'
        # The file input and session import use that same image and real UI.
        page.locator('#field-home-scan').click();page.locator('#field-scan-auth').click()
        page.locator('#ocr-gallery').set_input_files({'name':'synthetic-tilted-form.jpg','mimeType':'image/jpeg','buffer':base64.b64decode(fixture)})
        page.locator('#ocr-run').click();page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=300000)
        if page.locator('#ocr-result .ocr-good').count():
            rows=page.locator('#ocr-result tbody tr').evaluate_all('rows=>rows.map(row=>[row.cells[0].textContent,Number(row.cells[1].textContent.replace(/[^0-9]/g,""))])')
            assert [tuple(row) for row in rows]==EXPECTED,'Complete-looking OCR must still have the exact identities'
            for i,(code,_) in enumerate(EXPECTED):
                page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code)
            page.locator('#ocr-agree').check();page.locator('#ocr-import').click();page.wait_for_function('!document.querySelector("#field-dialog").open')
            assert page.locator('#field-authorization-list tbody tr').count()==6
            assert '388.000.000' in page.locator('#field-authorization-list tfoot').inner_text()
        else:
            assert page.locator('#ocr-import').is_disabled(),'Missing or ambiguous rows must never create a partial session'
            assert page.locator('#ocr-edit-table').is_visible()
        assert not errors,errors
        assert not external,external
        print('PASS synthetic tilted marked form: exact complete identities or blocked partial OCR with review, no silent partial session')
        browser.close()
finally:server.shutdown()
