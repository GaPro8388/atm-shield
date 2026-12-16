import test from 'node:test';
import assert from 'node:assert/strict';
import {reflowVisionItems,evaluateBrowserVision} from '../browser-vision.js';
import {SAMPLE} from '../ocr-parser.js';
test('OCR polygons reconstruct separated columns and retain leading zeros',()=>{
 const item=(text,x,y)=>({text,poly:[[x,y],[x+40,y],[x+40,y+14],[x,y+14]]});
 assert.equal(reflowVisionItems([item('0012',100,10),item('ATM:',0,10),item('903',200,11),item('Tổng',0,50)]),'ATM: 0012 903\nTổng');
});
test('two consistent passes are reviewable, one incomplete pass is only a draft',()=>{
 assert.equal(evaluateBrowserVision([SAMPLE,SAMPLE]).ok,true);
 const r=evaluateBrowserVision([SAMPLE,'']);assert.equal(r.ok,false);assert.equal(r.rows.length,3);assert.equal(r.declaredTotal,null);
});
test('same total with substituted identity is blocked',()=>assert.equal(evaluateBrowserVision([SAMPLE,SAMPLE.replace('901 902','991 902')]).ok,false));

test('observed damaged labels retain digits and independent printed totals',()=>{
 const raw=SAMPLE.replaceAll('Loại máy','Loi máy').replaceAll('triệu đồng','triu đồng').replaceAll('Tổng số:','Tng s:').replaceAll('Thành tiền:','Thành tin:').replaceAll('Tiếp quỹ','Tip qu').replace('Tổng các loại máy ATM cần tiếp quỹ là','Tng các loi máy ATM cn tip qu là').replace('Tổng tiền đi tiếp quỹ các máy ATM là','Tng tin đi tip qu các máy ATM là');
 assert.equal(evaluateBrowserVision([raw,raw]).ok,true);
 assert.equal(evaluateBrowserVision([raw,raw.replace('270.000.000','271.000.000')]).ok,false);
});


import {readCodeLine} from '../browser-vision.js';
test('targeted OCR returns literal codes without guessing or fixed lengths',()=>{
 assert.deepEqual(readCodeLine('Tiếp quỹ các máy ATM: 0071 00832'),['0071','00832']);
 assert.deepEqual(readCodeLine('0071 00832',{numericOnly:true}),['0071','00832']);
 assert.equal(readCodeLine('Tiếp quỹ các máy ATM: 00I2'),null);
 assert.equal(readCodeLine('Thành tiền: 0071'),null);
 assert.equal(readCodeLine(''),null);
});
