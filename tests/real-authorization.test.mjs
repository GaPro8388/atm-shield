// Invented document data, deliberately without a DEMO marker in its contents.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAuthorization as parse,validateReview,SAMPLE} from '../ocr-parser.js';
import {createFieldWorkspace,createFieldSession} from '../field-model.js';
const document=SAMPLE.replace(' - DEMO GIẢ LẬP','').replaceAll('901','000901').replaceAll('902','000902').replaceAll('903','000903');
test('unmarked grouped authorization creates exact V2 source A, preserving leading zeros',()=>{
  const r=parse(document);assert.equal(r.ok,true,JSON.stringify(r.warnings));
  const s=createFieldSession(createFieldWorkspace(),{groupId:'G1',day:'2026-12-14',shift:'am',authorization:r.rows});
  assert.deepEqual(s.authorization.map(row=>[row.code,row.amount]),[['000901',91000000],['000902',91000000],['000903',88000000]]);
  assert.ok(s.atms.every(atm=>atm.profileId===null&&atm.plan===null&&atm.b.counts.every(n=>n===null)));
});
test('six groups with wrapped ATM IDs retain every machine and individual amount',()=>{
  const amounts=[31000000,47000000,59000000,73000000,83000000,97000000];
  const rows=amounts.flatMap((amount,i)=>[1,2].map(n=>({code:`008${i+1}0${n}`,amount})));
  const text=['GIAY UY QUYEN',...amounts.flatMap((n,i)=>[`Loai may ${n} dong:`,`Tong so: 2 may. Thanh tien: ${2*n} dong.`,`Tiep quy cac may ATM: ${rows[2*i].code}\n${rows[2*i+1].code}`]),'Tong so may: 12','Tong tien: 780000000'].join('\n');
  const r=parse(text);assert.equal(r.ok,true,JSON.stringify(r.warnings));assert.deepEqual(r.rows,rows);
});
const table=['GIẤY ỦY QUYỀN','STT | Mã ATM | Số tiền (VND)','1 | 000901 | 91.000.000','2 | 000902 | 91.000.000','3 | 000903 | 88.000.000','Tổng số máy: 3','Tổng tiền: 270.000.000'].join('\n');
test('per-ATM table accepts indexed rows and independent totals',()=>{
  const r=parse(table);assert.equal(r.ok,true,JSON.stringify(r.warnings));assert.equal(r.rows[0].code,'000901');assert.deepEqual(r.rows.map(row=>row.amount),[91000000,91000000,88000000]);
});
test('two-column table preserves space-separated amounts without consuming ATM IDs as row indices',()=>{
  const text='Mã ATM Số tiền\n000901 91 000 000\n000902 88 000 000\nTổng số máy: 2\nTổng tiền: 179 000 000';
  assert.deepEqual(parse(text).rows,[{code:'000901',amount:91000000},{code:'000902',amount:88000000}]);assert.equal(parse(text).ok,true);
});
test('a malformed or ambiguous row cannot vanish from a table unnoticed',()=>{
  for(const value of ['9O1','000902'])assert.equal(parse(table.replace('000901',value)).ok,false);
  assert.equal(parse(table.replace('91.000.000','1.234,567')).ok,false);
});
test('missing and conflicting footer totals block real-document import',()=>{
  assert.equal(parse(document.replace(/Tổng tiền đi[^\n]*/, '')).ok,false);
  assert.equal(parse(document+'\nTổng tiền: 270.000.000').ok,false);
  assert.equal(parse(table.replace('270.000.000','271.000.000')).ok,false);
});
test('unrecognized layouts can be reviewed without a DEMO gate, preserving codes and requiring totals',()=>{
  const rows=[{code:'000901',amount:'91.000.000'},{code:'000902',amount:'88.000.000'}];
  const r=validateReview(rows,'2','179.000.000',false);assert.equal(r.ok,true);assert.equal(r.rows[0].code,'000901');assert.equal(r.demo,false);
  assert.equal(validateReview(rows,'3','179.000.000',false).ok,false);
  assert.equal(validateReview(rows,'2','',false).ok,false);
});
test('account and phone numbers outside a recognized layout are never used as ATM rows',()=>{
  assert.equal(parse('GIẤY ỦY QUYỀN\nTài khoản: 123456789\nĐiện thoại: 0901234567\nTổng số máy: 2\nTổng tiền: 179000000').ok,false);
});
