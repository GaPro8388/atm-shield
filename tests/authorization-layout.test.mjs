import test from 'node:test';
import assert from 'node:assert/strict';
import {numericConsensus,detectAuthorizationLayout,resolveGroupCount} from '../authorization-layout.js';
import {parseAuthorization,SAMPLE} from '../ocr-parser.js';
const readings=(...text)=>text.map(text=>({text}));
test('pixel preparations must agree, including leading zero identity',()=>{
  assert.deepEqual(numericConsensus(readings('00142','00142','142')),{ok:true,value:'00142'});
  assert.equal(numericConsensus(readings('00142','142')).ok,false);
});
test('confidence or agreement of totals cannot choose between conflicting code readings',()=>{
  assert.equal(numericConsensus([{text:'142',confidence:99},{text:'147',confidence:30}]).ok,false);
  assert.equal(numericConsensus(readings('142','147','149')).ok,false);
});
test('a third color preparation can establish agreement without substituting OCR letters',()=>{
  assert.deepEqual(numericConsensus(readings('7142','142','142')),{ok:true,value:'142'});
  assert.equal(numericConsensus(readings('I42','I42','142')).ok,false);
});
test('amount consensus compares exact printed values across separators',()=>{
  assert.deepEqual(numericConsensus(readings('1,007,003,000','1007003000'),{money:true}),{ok:true,value:'1007003000'});
  assert.equal(numericConsensus(readings('1,007.003,000','1,007.003,000'),{money:true}).ok,false);
});
test('blank cells and explicit zero remain distinct',()=>{
  assert.deepEqual(numericConsensus(readings('','')),{ok:true,value:''});
  assert.equal(numericConsensus(readings('','0')).ok,false);
  assert.deepEqual(numericConsensus(readings('0','0')),{ok:true,value:'0'});
  assert.equal(numericConsensus(readings('5','','')).ok,false);
});
const line=(text,y)=>({text,bbox:{x0:20,y0:y,x1:600,y1:y+20},words:[]});
const source=()=>({blocks:[{paragraphs:[{lines:[
  line('loại máy sau:',20),line('* Loại máy 37 triệu đồng:',60),
  line('Tổng số: 2 máy. Thành tiền: 74000000 đồng.',90),line('Tiếp quỹ các máy ATM: 0142 0147',125),
  line('* Loại máy 61 triệu đồng:',180),line('Tổng số: máy. Thành tiền: đồng.',210),line('Tiếp quỹ các máy ATM:',245),
  line('Tổng các loại máy ATM cần tiếp quỹ là: 2 Máy.',310),line('Tổng tiền đi tiếp quỹ các máy ATM là: 74000000 đồng.',350)
]}]}]});
test('layout anchors exclude introductory prose and keep printed empty groups',()=>{
  const layout=detectAuthorizationLayout(source());assert.equal(layout.groups.length,2);
  assert.match(layout.groups[0].ids.text,/0142 0147/);
  assert.equal(layout.groups[1].ids.text,'Tiếp quỹ các máy ATM:');
});
test('a group cannot borrow a missing field from the next group',()=>{
  const data=source();data.blocks[0].paragraphs[0].lines.splice(3,1);
  assert.equal(detectAuthorizationLayout(data),null);
});
test('independent printed totals are required to enable region recognition',()=>{
  const data=source();data.blocks[0].paragraphs[0].lines.pop();
  assert.equal(detectAuthorizationLayout(data),null);
});
test('marks after a group heading colon do not contaminate the amount',()=>{
  const text=SAMPLE.replace('Loại máy 91 triệu đồng:','Loại máy 91 triệu đồng: \\ -');
  assert.equal(parseAuthorization(text).ok,true);
});
test('an unreadable group count may be counted only from distinct codes and independently read money',()=>{
  const fields={amount:37000000,subtotal:{ok:true,value:'74000000'},ids:['0142','0147']};
  assert.deepEqual(resolveGroupCount({ok:false,value:null,candidates:[]},fields),{ok:true,value:'2',derived:true});
  assert.equal(resolveGroupCount({ok:false,value:null,candidates:['3']},fields).ok,false);
  assert.equal(resolveGroupCount({ok:true,value:'3'},fields).value,'3');
  assert.equal(resolveGroupCount({ok:false,value:null},{...fields,subtotal:{ok:false,value:null}}).ok,false);
  assert.equal(resolveGroupCount({ok:false,value:null},{...fields,ids:['0142','0142']}).ok,false);
  assert.equal(resolveGroupCount({ok:false,value:null},{...fields,subtotal:{ok:true,value:'74000001'}}).ok,false);
});

import {strictListConsensus} from '../authorization-layout.js';
test('whole numeric strip recovers independently repeated complete list with leading zeros',()=>{
 assert.deepEqual(strictListConsensus(readings('0012   903  1001','0012 903 1001','0012 903 1001')),{ok:true,ids:['0012','903','1001']});
 assert.equal(strictListConsensus(readings('0012 903','0012 903 1001')).ok,false);
 assert.equal(strictListConsensus(readings('0012 903','0012 903','0012 9O3')).ok,false);
 assert.equal(strictListConsensus(readings('0012 0012','0012 0012')).ok,false);
});

import {readVisualText} from '../authorization-layout.js';
test('reflow physically aligned numeric columns without changing tokens',()=>{
 const w=(text,x,y)=>({text,bbox:{x0:x,y0:y,x1:x+25,y1:y+12}});
 const data={blocks:[{paragraphs:[{lines:[{words:[w('MA',0,40),w('ATM:',30,40)]},{words:[w('0012',200,41),w('903',300,42)]},{words:[w('TONG',0,60),w('TIEN',30,60)]}]}]}]};
 assert.equal(readVisualText(data),'MA ATM: 0012 903\nTONG TIEN');
});

import {numberRectangle} from '../authorization-layout.js';
test('footer crop survives missing unit and colon without inventing digits',()=>{
 const w=(text,x)=>({text,bbox:{x0:x,y0:20,x1:x+30,y1:40}});
 const line={words:[w('Tong',0),w('tien',40),w('la',80),w('001',200),w('234',240)]};
 const rect=numberRectangle(line,{total:true,money:true});
 assert.ok(rect.x<200&&rect.x+rect.width>270);
 assert.equal(numberRectangle({words:line.words.slice(0,3)},{total:true,money:true}),null);
});

import {footerMoneyReading,footerLineRectangle} from '../authorization-layout.js';
test('footer line reads only a labeled printed total, never the calculated row sum',()=>{
 assert.equal(footerMoneyReading('Tong tien di tiep quy cac may ATM la: 12,345,000 dong.'),'12,345,000');
 assert.equal(footerMoneyReading('12,345,000'),'');
 assert.equal(footerMoneyReading('Tong tien: 123 456 789 dong.'),'123 456 789');
 assert.equal(footerMoneyReading('Tong tien: 123 456 789 dong. 42'),'');
 const rect=footerLineRectangle({words:[{text:'Tong',bbox:{x0:20,y0:40,x1:60,y1:60}}]},{width:800});
 assert.ok(rect.x+rect.width===800&&rect.y<40);
});

import {footerValueStrip} from '../authorization-layout.js';
test('footer value strip reads the missing right column using only observed label geometry',()=>{
 const w=(text,x)=>({text,bbox:{x0:x,y0:40,x1:x+30,y1:60}});
 const rect=footerValueStrip({words:[w('Tong',0),w('tien',40),w('la:',80)]},{width:800});
 assert.ok(rect.x>110&&rect.x+rect.width===800&&rect.y<40&&rect.y+rect.height>60);
 assert.equal(footerValueStrip({words:[w('Tong',0),w('tien',40)]},{width:800}),null);
});

import {inkBounds} from '../authorization-layout.js';
test('wide footer crop retains isolated leading zero and punctuation pixels',()=>{
 const w=100,h=20,d=new Uint8ClampedArray(w*h*4).fill(255);
 for(const [x,y] of [[61,4],[70,15],[95,5]]){const i=(y*w+x)*4;d[i]=d[i+1]=d[i+2]=0;}
 assert.deepEqual(inkBounds(d,w,h),{x:61,y:4,width:35,height:12});
 assert.equal(inkBounds(new Uint8ClampedArray(w*h*4).fill(255),w,h),null);
});

test('footer label rejects multiple numeric fields and accepts separated thousands',()=>{
 assert.equal(footerMoneyReading('Tong tien: 001 234 567 dong.'),'001 234 567');
 assert.equal(footerMoneyReading('Tong tien: 12 dong 345 dong'),'');
});
