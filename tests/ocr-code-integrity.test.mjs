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
