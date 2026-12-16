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
