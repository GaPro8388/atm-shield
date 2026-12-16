"""Invented unmarked document image: read all six groups into a V2 session."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'.qa'/'field';OUT.mkdir(parents=True,exist_ok=True)
AMOUNTS=[31000000,47000000,59000000,73000000,83000000,97000000]
ROWS=[{'code':f'008{i+1}0{j}','amount':amount} for i,amount in enumerate(AMOUNTS) for j in [1,2]]
LINES=['GIAY UY QUYEN VAN CHUYEN TIEN']
for i,amount in enumerate(AMOUNTS):
    LINES += [f'Loai may {amount} dong:',f'Tong so: 2 may. Thanh tien: {amount*2} dong.',f'Tiep quy cac may ATM: {ROWS[2*i]["code"]} {ROWS[2*i+1]["code"]}']
LINES += ['Tong so may: 12','Tong tien: 780000000 dong']

class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith('/atm-shield/'):
            self.send_error(404);return
        self.path=self.path[len('/atm-shield'):]
        super().do_GET()
    def log_message(self,*args):pass

READ_RECORD="""key=>new Promise((resolve,reject)=>{
    const r=indexedDB.open('atm-shield-demo-v1',1);r.onerror=()=>reject(r.error);
    r.onsuccess=()=>{const db=r.result;const g=db.transaction('workspace','readonly').objectStore('workspace').get(key);g.onsuccess=()=>{resolve(g.result);db.close();};g.onerror=()=>reject(g.error);};
})"""
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
BASE=f'http://127.0.0.1:{server.server_port}/atm-shield/'
errors,external,writes=[],[],[]
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={'width':390,'height':844})
        page=context.new_page()
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('request',lambda request:external.append(request.url) if request.url.startswith(('http://','https://')) and not request.url.startswith(BASE) else None)
        page.on('request',lambda request:writes.append(request.url) if request.method not in ['GET','HEAD','OPTIONS'] else None)
        # The V1 landing-page link starts the V2 creation flow directly.
        page.goto(BASE)
        page.get_by_role('link',name='QUÉT GIẤY ỦY QUYỀN · TẠO PHIÊN',exact=True).click()
        page.wait_for_selector('#field-session-form')
        assert 'scan=' not in page.url
        page.locator('[name="group"]').select_option('G3')
        page.locator('[name="day"]').fill('2026-12-14')
        page.locator('#field-scan-auth').click()
        assert 'Chỉ dùng giấy giả lập' not in page.locator('.ocr-box').inner_text()
        # Generate a test-only document without a DEMO word. Submit it through
        # the actual image input, not through the parser's sample shortcut.
        data=page.evaluate("""lines=>{
            const c=document.createElement('canvas');c.width=1800;c.height=1550;
            const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
            x.fillStyle='#111';x.font='36px Arial';lines.forEach((line,i)=>x.fillText(line,45,70+i*66));
            return c.toDataURL('image/png').split(',')[1];
        }""",LINES)
        page.locator('#ocr-gallery').set_input_files({'name':'synthetic-unmarked-authorization.png','mimeType':'image/png','buffer':base64.b64decode(data)})
        page.locator('#ocr-run').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=240000)
        assert page.locator('#ocr-result .ocr-good').count()==1,(page.locator('#ocr-status').inner_text(),page.locator('#ocr-text').input_value())
        assert page.locator('#ocr-result tbody tr').count()==12
        assert page.locator('#ocr-result tbody td').first.inner_text()=='008101'
        assert '780.000.000' in page.locator('#ocr-result tfoot').inner_text()
        assert page.locator('#ocr-import').is_disabled()
        page.screenshot(path=str(OUT/'synthetic-unmarked-review-390.png'),full_page=True)
        assert page.locator('#ocr-agree').is_disabled()
        for i,row in enumerate(ROWS):
            page.get_by_label('Soát mã máy '+str(i+1),exact=True).fill(row['code'])
        first=page.get_by_label('Soát mã máy 1',exact=True)
        first.fill('8101') # missing leading zeros, totals unchanged
        assert page.locator('#ocr-agree').is_disabled() and page.locator('#ocr-import').is_disabled()
        first.fill(ROWS[0]['code'])
        page.locator('#ocr-agree').check()
        first.fill('008199') # invalidates already-attested result
        assert page.locator('#ocr-import').is_disabled()
        first.fill(ROWS[0]['code'])
        page.locator('#ocr-agree').check();page.locator('#ocr-import').click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        workspace=page.evaluate(READ_RECORD,'v2-field')['workspace']
        session=workspace['sessions'][0]
        assert session['groupId']=='G3'
        assert [(a['code'],a['amount']) for a in session['atms']]==[(r['code'],r['amount']) for r in ROWS]
        assert all(a['plan'] is None and a['profileId'] is None for a in session['atms'])
        assert page.locator('#field-authorization-list tbody tr').count()==12
        assert '780.000.000' in page.locator('#field-authorization-list tfoot').inner_text()
        page.screenshot(path=str(OUT/'synthetic-unmarked-session-390.png'),full_page=True)
        page.locator('[data-field-action="new-point"]').first.click()
        assert page.locator('[name="point-atm"]').count()==12
        page.get_by_role('button',name='Đóng',exact=True).click()
        page.reload();page.wait_for_selector('.field-home-cards')
        assert page.evaluate(READ_RECORD,'v2-field')['workspace']==workspace
        assert 'GIAY UY QUYEN VAN CHUYEN TIEN' not in json.dumps(workspace)
        # Partial unmarked OCR still exposes the review editor. Totals must
        # come from the original paper; corrections invalidate confirmation.
        page.locator('#field-home-scan').click()
        page.locator('[name="group"]').select_option('G4')
        page.locator('#field-scan-auth').click()
        page.locator('#ocr-advanced summary').click()
        page.locator('#ocr-text').fill('\n'.join(LINES[:-1]))
        page.locator('#ocr-check').click()
        assert page.locator('#ocr-import').is_disabled()
        page.locator('#ocr-edit-table').click()
        assert page.get_by_label('Tổng số máy trên giấy gốc',exact=True).input_value()=='12'
        page.get_by_label('Tổng tiền trên giấy gốc',exact=True).fill('780000000')
        page.locator('#ocr-verify-table').click();page.locator('#ocr-agree').check()
        page.get_by_label('Mã ATM',exact=True).first.fill('008102')
        assert page.locator('#ocr-import').is_disabled()
        page.locator('#ocr-verify-table').click()
        assert page.locator('#ocr-import').is_disabled(),'Duplicate machine must block confirmation'
        page.get_by_label('Mã ATM',exact=True).first.fill('008101')
        page.locator('#ocr-verify-table').click();page.locator('#ocr-agree').check();page.locator('#ocr-import').click()
        page.wait_for_function('!document.querySelector("#field-dialog").open')
        final=page.evaluate(READ_RECORD,'v2-field')['workspace']
        assert len(final['sessions'])==2
        assert [(a['code'],a['amount']) for a in final['sessions'][1]['atms']]==[(r['code'],r['amount']) for r in ROWS]
        # A second, wholly fictional form exercises dense serif typography,
        # six printed groups including empty groups, distant aligned fields,
        # mixed billion/million headings and an independently printed footer.
        # No actual authorization data, image, signatures or identifiers.
        groups=[
            {'heading':'1 ty 037 trieu dong','amount':1037000000,'ids':['7101','7202','7303']},
            {'heading':'67 trieu dong','amount':67000000,'ids':[]},
            {'heading':'2 ty 013 trieu dong','amount':2013000000,'ids':['7404','7505','7606','7707']},
            {'heading':'83 trieu dong','amount':83000000,'ids':[]},
            {'heading':'1 ty 025 trieu dong','amount':1025000000,'ids':['7808','7909','7010']},
            {'heading':'99 trieu dong','amount':99000000,'ids':[]}
        ]
        expected=[(code,g['amount']) for g in groups for code in g['ids']]
        total=sum(amount for _,amount in expected)
        synthetic=page.evaluate("""({groups,total})=>{
            const c=document.createElement('canvas');c.width=1750;c.height=2450;
            const x=c.getContext('2d'),bg=x.createLinearGradient(0,0,1750,2450);
            bg.addColorStop(0,'#dce1df');bg.addColorStop(1,'#f8f9f7');
            x.fillStyle=bg;x.fillRect(0,0,1750,2450);x.fillStyle='#111';
            x.font='bold 42px Times New Roman';x.fillText('PHIEU UY QUYEN GIA LAP - TEST',250,240);
            x.font='30px Times New Roman';x.fillText('Chi dung de kiem thu, khong co gia tri nghiep vu.',140,350);
            groups.forEach((g,i)=>{
              const y=500+i*245;
              x.font='bold 35px Times New Roman';x.fillText('* Loai may '+g.heading+':',130,y);
              x.font='32px Times New Roman';x.fillText('Tong so:',155,y+43);x.fillText('may.',530,y+43);
              x.fillText('Thanh tien:',815,y+43);x.fillText('dong.',1490,y+43);
              x.fillText('Bang chu: theo phieu gia lap.',150,y+84);
              x.fillText('Tiep quy cac may ATM:',150,y+130);
              if(g.ids.length){
                x.font='bold 35px Times New Roman';x.fillText(String(g.ids.length),440,y+43);
                x.fillText(new Intl.NumberFormat('en-US').format(g.amount*g.ids.length),1200,y+43);
                g.ids.forEach((code,j)=>x.fillText(code,580+j*115,y+130));
              }
              x.strokeStyle='#c2c7c7';x.lineWidth=1;x.beginPath();x.moveTo(120,y+170);x.lineTo(1620,y+170);x.stroke();
            });
            x.fillStyle='#111';x.font='bold 32px Times New Roman';
            x.fillText('Tong cac loai may ATM can tiep quy la:',120,2000);x.fillText('10 May.',950,2000);
            x.fillText('Tong tien di tiep quy cac may ATM la:',120,2050);
            x.fillText(new Intl.NumberFormat('en-US').format(total)+' dong.',1050,2050);
            return c.toDataURL('image/jpeg',.91).split(',')[1];
        }""",{'groups':groups,'total':total})
        page.locator('[data-field-nav="home"]').click()
        page.wait_for_selector('.field-home-cards')
        page.locator('#field-home-scan').click()
        page.locator('[name="group"]').select_option('G5')
        page.locator('#field-scan-auth').click()
        page.locator('#ocr-gallery').set_input_files({'name':'synthetic-dense-six-groups.jpg','mimeType':'image/jpeg','buffer':base64.b64decode(synthetic)})
        page.locator('#ocr-run').click()
        page.wait_for_function("document.querySelector('#ocr-progress').hidden",timeout=300000)
        actual=page.locator('#ocr-primary-table tbody tr').evaluate_all('rows=>rows.map(r=>[r.cells[0].textContent,Number(r.cells[1].textContent.replace(/[^0-9]/g,""))])')
        assert [tuple(r) for r in actual]==expected,(actual,page.locator('#ocr-status').inner_text(),page.locator('#ocr-result').inner_text())
        assert page.locator('#ocr-result .ocr-good').count()==1,(page.locator('#ocr-status').inner_text(),page.locator('#ocr-result').inner_text(),page.locator('#ocr-text').input_value())
        assert page.locator('#ocr-import').is_disabled()
        print('PASS dense serif synthetic authorization: 10 exact codes and amounts, six groups including blanks, independent totals')
        assert not errors,errors
        assert not external,external
        assert not writes,writes
        print('PASS: unmarked image OCR -> 12 exact ATM/amount pairs across 6 groups -> persisted V2 session; partial review and duplicate guards; no uploads')
        browser.close()
finally:server.shutdown()
