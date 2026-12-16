"""Real Paddle inference on a wholly invented image; no real bank data."""
import io
import json
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from .agent import VisionAgent

def main():
    image=Image.new('RGB',(1800,1600),'white')
    draw=ImageDraw.Draw(image)
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',36)
    lines=[
        'PHIEU UY QUYEN DEMO',
        'Loai may 31 trieu dong:',
        'Tong so: 2 may. Thanh tien: 62.000.000 dong.',
        'Tiep quy cac may ATM: 0071 0072',
        'Loai may 47 trieu dong:',
        'Tong so: 1 may. Thanh tien: 47.000.000 dong.',
        'Tiep quy cac may ATM: 0073',
        'Tong so may: 3',
        'Tong tien: 109.000.000 dong.'
    ]
    for i,line in enumerate(lines):
        draw.text((65,65+130*i),line,font=font,fill='black')
    data=io.BytesIO()
    image.save(data,format='PNG')
    payload=VisionAgent().scan(data.getvalue())
    root=Path(__file__).resolve().parents[1]
    script="""import {evaluateVisionScan} from './vision-review.js';
let input='';for await(const c of process.stdin)input+=c;
const result=evaluateVisionScan(JSON.parse(input));
const expected=[['DEMO-0071',31000000],['DEMO-0072',31000000],['DEMO-0073',47000000]];
if(!result.ok||JSON.stringify(result.rows.map(r=>[r.code,r.amount]))!==JSON.stringify(expected)||result.declaredTotal!==109000000){
 console.error('FAIL real model on invented fixture',result.warnings,result.rows.length);
 process.exit(1);
}
console.log('PASS real PaddleOCR: 3/3 exact invented ATM codes, amounts and printed totals; human review still required.');"""
    subprocess.run(['node','--input-type=module','-e',script],cwd=root,input=json.dumps(payload),text=True,check=True)

if __name__=='__main__':
    main()
