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

test('complete independently verified regions recover omitted rows but never override conflicting codes',()=>{
 const full=read(),partial=read(SAMPLE.replace('901 902','902'));
 const region={...full,recognitionMode:'word-regions',verifiedFields:true};
 assert.equal(reconcilePhotoReadings([partial,partial,region]).ok,true);
 assert.equal(reconcilePhotoReadings([partial,read(SAMPLE.replace('901 902','991 902')),region]).ok,false);
 assert.equal(reconcilePhotoReadings([partial,partial,{...region,verifiedFields:false}]).ok,false);
});

import {reviewCandidates} from '../ocr-parser.js';
test('incomplete or blank OCR pass leaves isolated human review candidates, never auto-approved',()=>{
 const a=read(),b=read('unreadable');
 const result=reconcilePhotoReadings([a,b]);
 assert.equal(result.ok,false);assert.equal(result.rows.length,0);
 const options=reviewCandidates([a,b,a]);assert.equal(options.length,1);assert.equal(options[0].rows.length,3);assert.equal(options[0].ok,false);
});

import {choosePassLayout} from '../ocr-parser.js';
test('a partial raw layout can recover separated columns without counting the same pass twice',()=>{
 const full=read(),partial=read(SAMPLE.replace('901 902','902'));
 assert.deepEqual(choosePassLayout(partial,full).rows,full.rows);
 assert.equal(reconcilePhotoReadings([choosePassLayout(partial,full)]).ok,false);
 assert.equal(reconcilePhotoReadings([choosePassLayout(partial,full),choosePassLayout(partial,full)]).ok,true);
 const conflicting=read(SAMPLE.replace('901 902','991 902'));
 assert.deepEqual(choosePassLayout(conflicting,full).rows,conflicting.rows);
});

import {repeatedReview,resolveMissingFooter} from '../ocr-parser.js';
test('two complete repeated lists survive an incomplete pass as an unverified draft',()=>{
 const a=read(SAMPLE.replace(/Tổng tiền đi[^\n]*/,'')),b=read(SAMPLE.replace('901 902','902'));
 const draft=repeatedReview([a,a,b]);assert.equal(draft.ok,false);assert.deepEqual(draft.rows,a.rows);
 assert.equal(repeatedReview([a,a,read(SAMPLE.replace('901 902','991 902'))]),null);
});
test('independent printed total resolves missing footer only with repeated compatible lists',()=>{
 const a=read(SAMPLE.replace(/Tổng tiền đi[^\n]*/,''));
 assert.equal(resolveMissingFooter([a,a],270000000).ok,true);
 assert.equal(resolveMissingFooter([a],270000000),null);
 assert.equal(resolveMissingFooter([a,a],271000000),null);
 assert.equal(resolveMissingFooter([a,a,read(SAMPLE.replace('270.000.000','271.000.000'))],270000000),null);
});

test('footer recovery does not waive group validation',()=>{
 const a=read(SAMPLE.replace(/Tổng tiền đi[^\n]*/, '').replace('182.000.000','183.000.000'));
 assert.equal(resolveMissingFooter([a,a],270000000),null);
});
