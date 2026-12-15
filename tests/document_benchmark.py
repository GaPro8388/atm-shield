"""Compare page OCR and ROI OCR on independent fictional fixtures.
Never use operational photos. A wrong accepted result fails the gate.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading,json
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
        page=browser.new_page()
        page.goto(base)
        page.add_script_tag(url=base+'vendor/ocr/tesseract.min.js')
        assert page.evaluate("""async()=>{
            const {rectifyPage}=await import('./document-engine.js');
            const source=document.createElement('canvas');source.width=600;source.height=500;
            const ctx=source.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,600,500);
            const points=[[.15,.12],[.87,.2],[.8,.9],[.08,.8]],colors=['#ff0000','#00ff00','#0000ff','#ff8800'];
            for(let i=0;i<4;i++){ctx.fillStyle=colors[i];ctx.fillRect(points[i][0]*599-5,points[i][1]*499-5,11,11);}
            const out=rectifyPage(source,points),c=out.getContext('2d');
            const px=(x,y)=>Array.from(c.getImageData(x,y,1,1).data).slice(0,3).join(',');
            return px(0,0)==='255,0,0'&&px(out.width-1,0)==='0,255,0'&&px(out.width-1,out.height-1)==='0,0,255'&&px(0,out.height-1)==='255,136,0';
        }"""), 'Perspective warp must preserve source corner pixels'
        report=page.evaluate("""async()=>{
          const {fixtureCanvas,fixtureFields,readTemplate,parseRegions}=await import('./document-engine.js');
          const worker=await Tesseract.createWorker('eng',1,{workerPath:new URL('vendor/ocr/worker.min.js',location.href).href,corePath:new URL('vendor/ocr/core/',location.href).href,langPath:new URL('vendor/ocr/lang/',location.href).href,workerBlobURL:false});
          const read=async(c,mode)=>{await worker.setParameters({tessedit_pageseg_mode:mode});return (await worker.recognize(c)).data;};
          const truth=fixtureFields(),out=[];
          const exact=r=>r.declaredCount===truth.rows.length&&r.declaredTotal===truth.total&&JSON.stringify(r.rows)===JSON.stringify(truth.rows);
          try{
            for(const variant of ['clean','dim','blur','tilt']){
              const c=fixtureCanvas(variant);
              const raw=await read(c,'6');
              // Same fixture and same validator for page OCR versus cropped OCR.
              const t=raw.text.trim().toUpperCase(), marker=t.split('\\n').find(l=>l.includes('SHIELD ROI DEMO'))||'';
              const heads=[...t.matchAll(/^CO CAU\\s*:\\s*([^\\n]+)/gm)];
              const groups=heads.map((m,i)=>{
                const body=t.slice(m.index,heads[i+1]?.index??t.length);
                return {header:m[0],count:body.match(/^SO MAY\\s*:\\s*\\d+/m)?.[0]||'',subtotal:body.match(/THANH TIEN\\s*:\\s*[0-9.,]+/)?.[0]||'',ids:body.match(/^MA ATM\\s*:\\s*[^\\n]+/m)?.[0]||''};
              });
              const totals=t.split('\\n').filter(l=>/^TONG (SO MAY|TIEN)\\s*:/.test(l)).join('\\n');
              const old=parseRegions({marker,groups,totals});
              const next=await readTemplate(c,read);
              out.push({variant,legacy:{accepted:old.ok,exact:exact(old)},roi:{accepted:next.ok,exact:exact(next),count:next.rows.length,warnings:next.warnings}});
            }
          }finally{await worker.terminate();}
          return out;
        }""")
        print(json.dumps(report,ensure_ascii=False),flush=True)
        assert all(not r['roi']['accepted'] or r['roi']['exact'] for r in report),report
        assert report[0]['roi']['accepted'] and report[0]['roi']['exact'],report
        assert report[-1]['roi']['accepted'] and report[-1]['roi']['exact'],report
        # End-to-end use of the experimental UI, not just the isolated engine.
        page.locator('[data-action="scan-authorization"]').click()
        page.locator('#ocr-template').click()
        page.wait_for_function("!document.querySelector('#ocr-run').disabled")
        page.locator('#ocr-run').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=240000)
        assert page.locator('#ocr-result .ocr-good').count()==1, page.locator('#ocr-result').inner_text()
        assert page.locator('#ocr-result tbody tr').count()==8
        assert page.locator('#ocr-result tfoot th').inner_text()=='TỔNG CỘNG'
        assert page.locator('#ocr-result tfoot [data-ocr-total]').inner_text()=='516.000.000'
        assert page.locator('#ocr-import').is_disabled()
        assert page.locator('#ocr-agree').is_disabled()
        for i,code in enumerate(['701','702','703','704','705','706','707','708']):
            page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(code)
        page.locator('#ocr-agree').check()
        page.locator('#ocr-import').click()
        page.wait_for_selector('[data-atm="DEMO-701"]')
        assert page.locator('[data-atm]').count()==8
        print('V3 ROI synthetic fixture import: PASS',flush=True)
        browser.close()
finally:
    server.shutdown()
