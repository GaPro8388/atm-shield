import {readInkStrip} from './code-strip.js?v=strip-2';
import {parseAuthorization,reconcilePhotoReadings} from './ocr-parser.js?v=vision-web-4';
import {lightingCanvas} from './document-engine.js?v=vision-web-4';

export function visionRows(items){
 const tokens=(items||[]).flatMap(item=>{
  if(typeof item?.text!=='string'||!item.text.trim()||!Array.isArray(item.poly)||item.poly.length<4)return [];
  const x=item.poly.map(p=>p[0]),y=item.poly.map(p=>p[1]);
  if([...x,...y].some(v=>!Number.isFinite(v)))return [];
  const top=Math.min(...y),bottom=Math.max(...y);
  return bottom>top?[{text:item.text.trim(),x:Math.min(...x),right:Math.max(...x),top,bottom,y:(top+bottom)/2,h:bottom-top}]:[];
 });
 if(!tokens.length)return [];
 const heights=tokens.map(t=>t.h).sort((a,b)=>a-b),typical=heights[Math.floor(heights.length/2)];
 const rows=[];
 for(const t of tokens.sort((a,b)=>a.y-b.y)){
  const match=rows.slice(-6).filter(r=>Math.abs(r.y-t.y)<=typical*.55).sort((a,b)=>Math.abs(a.y-t.y)-Math.abs(b.y-t.y))[0];
  if(match){match.items.push(t);match.y=match.items.reduce((n,w)=>n+w.y,0)/match.items.length;}
  else rows.push({y:t.y,items:[t]});
 }
 return rows.sort((a,b)=>a.y-b.y).map(r=>({...r,items:r.items.sort((a,b)=>a.x-b.x)}));
}
export function reflowVisionItems(items){return visionRows(items).map(r=>r.items.map(t=>t.text).join(' ')).join('\n');
}
// Normalize only known printed labels; never alter numeric tokens.
export function normalizeVisionLabels(text){
 return text.split('\n').map(line=>line
  .replace(/^(\s*)Loi\s+m[aá]y\b/iu,'$1Loại máy')
  .replace(/\bTng\s+s(?=\s*[:=])/giu,'Tổng số')
  .replace(/\bThành\s+tin(?=\s*[:=])/giu,'Thành tiền')
  .replace(/^(\s*)Tip\s+qu\b/iu,'$1Tiếp quỹ')
  .replace(/^(\s*)Tng\s+tin(?=\s*[:=])/iu,'$1Tổng tiền')
  .replace(/^(\s*Loại máy\s+\d+(?:[.,]\d+)?)\s+triu\s+đ[ồô]ng(?=\s*:)/iu,'$1 triệu đồng')
  .replace(/^\s*Tng các loi máy ATM cn tip qu là(?=\s*:)/iu,'Tổng số máy')
  .replace(/^\s*Tng tin đi tip qu các máy ATM là(?=\s*:)/iu,'Tổng tiền')
 ).join('\n');
}
export function evaluateBrowserVision(texts){
 if(!Array.isArray(texts)||texts.length!==2||texts.some(t=>typeof t!=='string'))throw Error('Agent chưa trả đủ hai lượt đọc.');
 const passes=texts.map(t=>parseAuthorization(normalizeVisionLabels(t))),checked=reconcilePhotoReadings(passes);
 if(checked.ok)return {...checked,notices:[...(checked.notices||[]),'Vision Agent Web · PaddleOCR hai lượt. Soát từng mã và số tiền từ giấy gốc.']};
 // Keep the best individual candidate, not a synthetic merged list. Never
 // authorize it based on row count. Human must enter printed totals again.
 const draft=[...passes].sort((a,b)=>b.rows.length-a.rows.length)[0];
 return {...draft,ok:false,declaredCount:null,declaredTotal:null,warnings:[...new Set([...draft.warnings,...checked.warnings,'Bảng tạm chưa được xác minh. Soát giấy gốc và nhập lại hai tổng.'])],notices:['Vision Agent Web · giữ kết quả tạm, không tự tạo phiên.']};
}
// Separate numeric clusters by actual blank pixel columns, never by digit count.
export function inkRuns(columns,height){
 const runs=[];let start=-1;
 for(let x=0;x<=columns.length;x++){
  if(x<columns.length&&columns[x]>0){if(start<0)start=x;}
  else if(start>=0){runs.push([start,x]);start=-1;}
 }
 const merged=[];
 for(const run of runs){
  const prev=merged.at(-1);
  if(prev&&run[0]-prev[1]<Math.max(3,height*.24))prev[1]=run[1];
  else merged.push(run);
 }
 return merged;
}
const fold=t=>String(t).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().trim();
const atmLabel=/^(?:tiep\s+quy\s+(?:cac\s+)?may\s+atm|(?:danh\s+sach\s+)?ma\s+(?:may\s+)?atm)\s*[:=]?\s*/;
export function readCodeLine(text,{numericOnly=false}={}){
 const line=fold(normalizeVisionLabels(String(text))).replace(/\s+/g,' ').trim();
 const match=atmLabel.exec(line);
 if(!numericOnly&&!match)return null;
 const value=(match?line.slice(match[0].length):line).trim();
 // Preserve literal numeric groups. No fixed code lengths, digit repair or
 // arithmetic-based selection. Blank is not a successful numeric read.
 return /^\d{1,12}(?:[\s,;]+\d{1,12})*$/.test(value)?value.split(/[\s,;]+/):null;
}
function cropLine(canvas,row,fieldOnly){
 const tokens=row.items,first=tokens[0],h=Math.max(...tokens.map(t=>t.h));
 const label=fieldOnly?tokens.find(t=>{const v=fold(normalizeVisionLabels(t.text));const m=atmLabel.exec(v);return m&&v.slice(m[0].length).trim()==='';}):null;
 if(fieldOnly&&!label)return null;
 const left=Math.max(0,Math.floor(label?label.right+1:first.x-h*.4));
 const right=Math.min(canvas.width,Math.ceil(Math.max(...tokens.map(t=>t.right))+h*.8));
 const top=Math.max(0,Math.floor(Math.min(...tokens.map(t=>t.top))-h*.23));
 const bottom=Math.min(canvas.height,Math.ceil(Math.max(...tokens.map(t=>t.bottom))+h*.23));
 if(right-left<3||bottom-top<3)return null;
 const w=right-left,hh=bottom-top;
 // Trim outer whitespace by actual ink, not expected ATM count or length.
 const local=document.createElement('canvas');local.width=w;local.height=hh;
 const ctx=local.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,left,top,w,hh,0,0,w,hh);
 const data=ctx.getImageData(0,0,w,hh).data;
 let x0=w,y0=hh,x1=-1,y1=-1;
 for(let y=0;y<hh;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4;if(Math.min(data[i],data[i+1],data[i+2])<130){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
 }
 if(x1<x0||y1<y0)return null;
 const cw=x1-x0+1,ch=y1-y0+1,scale=Math.min(3,Math.max(1,56/ch),2600/cw);
 const out=document.createElement('canvas');out.width=Math.ceil(cw*scale)+32;out.height=Math.ceil(ch*scale)+32;
 const ox=out.getContext('2d');ox.fillStyle='#fff';ox.fillRect(0,0,out.width,out.height);ox.drawImage(local,x0,y0,cw,ch,16,16,out.width-32,out.height-32);
 return out;
}
// The page model locates the actual field; a separate OCR engine reads its
// pixels directly. A targeted read from two distinct image preparations
// must agree later in the same document validator. No digit edits by rules.
async function readDocumentRows(canvas,items,recognize){
 const lines=[],issues=[];
 for(const row of visionRows(items)){
  const original=row.items.map(t=>t.text).join(' ');
  const normalized=fold(normalizeVisionLabels(original));
  const anchor=atmLabel.exec(normalized);
  if(!anchor){
   lines.push(original);continue;
  }
  let codeList=null;
  if(recognize){
   const label=row.items.find(t=>{const v=fold(normalizeVisionLabels(t.text));const m=atmLabel.exec(v);return m&&v.slice(m[0].length).trim()==='';});
   if(label)codeList=await readInkStrip(canvas,{x:label.right+1,y:label.top-label.h*.35,width:canvas.width-label.right-1,height:label.h*1.85},recognize);
   const field=codeList?null:cropLine(canvas,row,true);
   if(field){
    const answer=await recognize(field,'7',{tessedit_char_whitelist:'0123456789 ,;',preserve_interword_spaces:'1'});
    codeList=readCodeLine(answer.text,{numericOnly:true});
   }
   if(!codeList){
    const whole=cropLine(canvas,row,false);
    if(whole){
     const answer=await recognize(whole,'7',{preserve_interword_spaces:'1'});
     codeList=readCodeLine(answer.text);
    }
   }
  }
  if(codeList){lines.push('Tiếp quỹ các máy ATM: '+codeList.join(' '));}
  else {lines.push(original);if(normalized.slice(anchor[0].length).trim())issues.push('Có vùng mã ATM chưa đọc được độc lập.');}
 }
 return {text:lines.join('\n'),issues};
}
let running=false;
export async function scanBrowserVision(input,onProgress=()=>{},recognize=null){
 if(running)throw Error('Agent đang đọc ảnh khác.');
 running=true;let engine;
 try{
  onProgress('Đang tải bộ não PaddleOCR Web từ ứng dụng…');
  const {createVisionEngine}=await import('./vendor/vision/engine.js');
  engine=await createVisionEngine();
  const texts=[],metrics=[],issues=[];
  for(const [i,canvas] of [input.rotation,lightingCanvas(input.rotation)].entries()){
   onProgress('Vision Agent đang đọc ảnh '+(i+1)+'/2…');
   // A second detection at native resolution can separate adjacent printed codes.
   // Never split a recognized digit string by assumed code length.
   const native = document.createElement('canvas');
   const scale=Math.min(2,4000/Math.max(canvas.width,canvas.height),Math.sqrt(8e6/(canvas.width*canvas.height)));
   native.width=Math.round(canvas.width*scale);native.height=Math.round(canvas.height*scale);
   native.getContext('2d').drawImage(canvas,0,0,native.width,native.height);
   const [detail]=await engine.predict(native,{textDetLimitType:'max',textDetLimitSideLen:3200,textDetMaxSideLimit:4800,textDetUnclipRatio:1.2,textDetThresh:0.4,textRecScoreThresh:0.5});
   const read=await readDocumentRows(native,detail.items,recognize);
   texts.push(read.text);issues.push(...read.issues);
   metrics.push({detected:detail.metrics?.detectedBoxes,recognized:detail.items?.length,joined: texts.at(-1).length});
  }
  const result=evaluateBrowserVision(texts);
  if(issues.length){result.ok=false;result.warnings=[...new Set([...result.warnings,...issues])];}
  return {...result,rawText:texts[0],visionMetrics:metrics};
 }finally{try{if(engine)await engine.dispose();}finally{running=false;}}
}
