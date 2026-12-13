import test from 'node:test';import assert from 'node:assert/strict';import {parseAuthorization as parse,SAMPLE} from '../ocr-parser.js';
test('group extraction and exact totals',()=>{const r=parse(SAMPLE);assert.deepEqual(r.warnings,[]);assert.equal(r.rows.length,3);assert.equal(r.computedTotal,270000000);assert.equal(r.rows[0].code,'DEMO-901');});
test('missing DEMO marker',()=>assert.equal(parse(SAMPLE.replace('DEMO GIẢ LẬP','')).ok,false));
test('wrong count',()=>assert.equal(parse(SAMPLE.replace('2 máy','3 máy')).ok,false));
test('wrong group amount',()=>assert.equal(parse(SAMPLE.replace('182.000.000','183.000.000')).ok,false));
test('wrong overall amount',()=>assert.equal(parse(SAMPLE.replace('270.000.000','271.000.000')).ok,false));
test('duplicate code',()=>assert.equal(parse(SAMPLE.replace('902','901')).ok,false));
test('OCR ambiguous digits',()=>assert.equal(parse(SAMPLE.replace('901','9O1')).ok,false));
test('missing totals',()=>assert.equal(parse(SAMPLE.split('Tổng tiền đi')[0]).ok,false));
test('billions and millions',()=>{const r=parse(SAMPLE.replace('91 triệu','1 tỷ 91 triệu').replace('182.000.000','2.182.000.000').replace('270.000.000','2.270.000.000'));assert.equal(r.ok,true);});
test('no rows',()=>assert.equal(parse('DEMO').ok,false));
test('line wrap',()=>assert.equal(parse(SAMPLE.replace('901 902','901\n902')).ok,true));
test('empty group allowed',()=>assert.equal(parse(SAMPLE.replace('Tổng các loại','Loại máy 12 triệu đồng:\nTổng số: máy. Thành tiền: đồng.\nTiếp quỹ các máy ATM:\nTổng các loại')).ok,true));

test('headings missing colons and wrapped ids',()=>{const r=parse(SAMPLE.replace('Loại máy 91 triệu đồng:','* Loại máy 91 triệu đồng').replace('Tiếp quỹ các máy ATM: 901 902','Tiếp quỹ các máy ATM\n901\n902'));assert.equal(r.ok,true);assert.equal(r.rows.length,3);});
test('unrelated header and footer ignored',()=>{const r=parse('Đơn vị giả lập\n'+SAMPLE+'\nKý tên mẫu\n12345');assert.equal(r.ok,true);assert.equal(r.rows.length,3);});
