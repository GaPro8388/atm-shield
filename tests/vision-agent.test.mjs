import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateVisionScan} from '../vision-review.js';
import {SAMPLE,matchesReviewedCodes} from '../ocr-parser.js';
const good={engine:'paddleocr',readings:[SAMPLE,SAMPLE],visionStatus:'disabled'};
test('two matching OCR passes give reviewable result, independent human gate remains',()=>{
 const r=evaluateVisionScan(good);
 assert.equal(r.ok,true);assert.equal(r.rows.length,3);
 assert.equal(matchesReviewedCodes(r.rows,['901','902','903']),true);
 assert.equal(matchesReviewedCodes(r.rows,['991','902','903']),false);
});
test('blank pass retains candidate only as a draft, requires printed totals again',()=>{
 const r=evaluateVisionScan({...good,readings:[SAMPLE,'']});
 assert.equal(r.ok,false);assert.equal(r.rows.length,3);
 assert.equal(r.declaredTotal,null);assert.equal(r.declaredCount,null);
});
test('Qwen cannot replace or invent an ATM identifier',()=>{
 const r=evaluateVisionScan({...good,visionStatus:'advisory',vision:{rows:[{code:'991',amount:91000000},{code:'902',amount:91000000},{code:'903',amount:88000000}],declaredCount:3,declaredTotal:270000000}});
 assert.equal(r.ok,false);assert.equal(r.rows[0].code,'DEMO-901');
});
test('invalid payload rejected',()=>assert.throws(()=>evaluateVisionScan({engine:'unknown',readings:[SAMPLE]})));
