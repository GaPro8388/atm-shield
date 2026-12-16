import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAuthorization,reconcilePhotoReadings,SAMPLE} from '../ocr-parser.js';
import {strictCodeConsensus} from '../authorization-layout.js';
const read=(s=SAMPLE)=>parseAuthorization(s);
test('equal totals and number of machines cannot approve a substituted ATM code',()=>{
 const a=read(),b=read(SAMPLE.replace('901 902','991 902'));
 assert.equal(a.ok,true);assert.equal(b.ok,true);
 const result=reconcilePhotoReadings([a,b]);
 assert.equal(result.ok,false);
 assert.deepEqual(result.rows.map(r=>r.code),['DEMO-902','DEMO-903']);
});
test('one valid pass is insufficient',()=>assert.equal(reconcilePhotoReadings([read()]).ok,false));
test('exact second pass agrees, leading zeros stay literal',()=>{
 const p=read(SAMPLE.replace('901 902','00901 902'));
 assert.equal(reconcilePhotoReadings([p,p]).ok,true);
 assert.equal(reconcilePhotoReadings([p,read()]).ok,false);
});
test('an incomplete pass cannot promote a code via arithmetic',()=>{
 const b=read(SAMPLE.replace('901 902','902'));
 assert.equal(reconcilePhotoReadings([read(),b]).ok,false);
});
test('third conflicting pass blocks otherwise matching complete passes',()=>{
 assert.equal(reconcilePhotoReadings([read(),read(),read(SAMPLE.replace('901 902','991 902'))]).ok,false);
});
test('no majority substitution or forced letter-to-digit mapping',()=>{
 const r=(...text)=>text.map(text=>({text}));
 assert.equal(strictCodeConsensus(r('0142','0142','142')).ok,false);
 assert.equal(strictCodeConsensus(r('I42','142','142')).ok,false);
 assert.equal(strictCodeConsensus(r('142','')).ok,false);
 assert.deepEqual(strictCodeConsensus(r('00142','00142','')),{ok:true,value:'00142'});
});

import {matchesReviewedCodes} from '../ocr-parser.js';
test('independent human code gate blocks wrong identity even when two OCR passes agree',()=>{
 const wrong=read(SAMPLE.replace('901 902','991 902'));
 const agreed=reconcilePhotoReadings([wrong,wrong]);assert.equal(agreed.ok,true);
 assert.equal(matchesReviewedCodes(agreed.rows,['901','902','903']),false);
 assert.equal(matchesReviewedCodes(read().rows,['901','902','903']),true);
 assert.equal(matchesReviewedCodes(read().rows,['0901','902','903']),false);
 assert.equal(matchesReviewedCodes(read().rows,['901','902']),false);
});

test('a conflicting printed total in an incomplete pass blocks automatic acceptance',()=>{
 const a=read(),b=read(SAMPLE.replace('270.000.000','271.000.000'));
 assert.equal(b.ok,false);
 assert.equal(reconcilePhotoReadings([a,a,b]).ok,false);
});
test('an extra digit cannot be silently truncated during independent review',()=>{
 const a=read(SAMPLE.replace('901 902','123456789012 902'));
 assert.equal(matchesReviewedCodes(a.rows,['1234567890123','902','903']),false);
});


import {preserveUnverifiedDraft} from '../ocr-parser.js';
test('one unreadable pass does not erase the displayed draft or unlock session',()=>{
 const a=read(),b=read('unreadable');
 const checked=reconcilePhotoReadings([a,b]);
 const draft=preserveUnverifiedDraft([a,b],checked);
 assert.equal(checked.rows.length,0);assert.equal(draft.ok,false);
 assert.deepEqual(draft.rows,a.rows);
 assert.equal(draft.declaredTotal,null);
});
