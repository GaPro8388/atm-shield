import {parseAuthorization,reconcilePhotoReadings} from './ocr-parser.js?v=vision-web-3';
import {lightingCanvas} from './document-engine.js?v=vision-web-3';

export function visionRows(items){
 const tokens=(items||[]).flatMap(item=>{
  if(typeof item?.text!=='string'||!item.text.trim()||!Array.isArray(item.poly)||item.poly.length<4)return [];
  const x=item.poly.map(p=>p[0]),y=item.poly.map(p=>p[1]);
  if([...x,...y].some(v=>!Number.isFinite(v)))return [];
  const top=Math.min(...y),bottom=Math.max(...y);
  return bottom>top?[{text:item.text.trim(),score:item.score,x:Math.min(...x),right:Math.max(...x),top,bottom,y:(top+bottom)/2,h:bottom-top}]:[];
 });
 if(!tokens.length)return [];
 const heights=tokens.map(t=>t.h).sort((a,b)=>a-b),typical=heights[Math.floor(heights.length/2)];
 // A heading is a separate logical line even when perspective puts a
 // right-hand subtotal at the same height. Do not swallow it into the title.
 const rows=tokens.filter(t=>isHeading(t.text)).map(t=>({y:t.y,items:[t],heading:true}));
 for(const t of tokens.filter(t=>!isHeading(t.text)).sort((a,b)=>a.y-b.y)){
  const match=rows.filter(r=>!r.heading&&Math.abs(r.y-t.y)<=typical*.55).sort((a,b)=>Math.abs(a.y-t.y)-Math.abs(b.y-t.y))[0];
  if(match){match.items.push(t);match.y=match.items.reduce((n,w)=>n+w.y,0)/match.items.length;}
  else rows.push({y:t.y,items:[t]});
 }
 return rows.sort((a,b)=>a.y-b.y).map(r=>({...r,items:r.items.sort((a,b)=>a.x-b.x)}));
}
export function reflowVisionItems(items){return visionRows(items).map(r=>r.items.map(t=>t.text).join(' ')).join('\n');
}
// Normalize only known printed labels; never alter numeric tokens.
export function normalizeVisionLabels(text){
 return text.split('\n').map(line=>fold(line)
  .replace(/^[^a-z0-9]*(?:loi|loai)\s+may\b/,'loai may')
  .replace(/\b(?:tng|tong)\s+s(?:o)?(?=\s*[:=])/g,'tong so')
  .replace(/\bthanh\s+tin(?=\s*[:=])/g,'thanh tien')
  .replace(/^tip\s*qu(?:y)?\b/,'tiep quy')
  .replace(/\ba\s+tm\b/g,'atm')
  .replace(/^(?:tng|tong) cac (?:loi|loai) may atm (?:cn|can) (?:tip|tiep) qu(?:y)? la(?=\s*:)/,'tong so may')
  .replace(/^(?:tng|tong) (?:tin|tien) (?:di )?(?:tip|tiep) qu(?:y)? cac may atm la(?=\s*:)/,'tong tien')
  .replace(/\btriu\b/g,'trieu')
  .replace(/\b(?:dng|dong)\b(?=[.:]?\s*$)/,'dong')
 ).join('\n');
}
export function evaluateBrowserVision(texts){
 if(!Array.isArray(texts)||texts.length!==2||texts.some(t=>typeof t!=='string'))throw Error('Agent chưa trả đủ hai lượt đọc.');
 const passes=texts.map(t=>parseAuthorization(normalizeVisionLabels(t))),checked=reconcilePhotoReadings(passes);
 if(checked.ok)return {...checked,notices:[...(checked.notices||[]),'Vision Agent Web · PaddleOCR hai lượt. Soát từng mã và số tiền từ giấy gốc.']};
 // A code seen in only one pass must not reappear as a numeric table row.
 return {...checked,notices:['Vision Agent Web · chỉ giữ các mã thống nhất; chưa tự tạo phiên.']};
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
const isHeading=text=>/^[^a-z0-9]*(?:loai|loi)\s+may\b/.test(fold(text))&&/\d/.test(text);

// Ignore exterior punctuation only. Never turn letters into digits, trim a
// zero, split a long code, or choose an identity using monetary arithmetic.
export function literalCodeMatch(primary,secondary){
 const clean=s=>String(s??'').trim().replace(/^[\s().,:;“”„'"~\-]+|[\s().,:;“”„'"~\-]+$/g,'');
 const a=clean(primary),b=clean(secondary);
 return /^\d{1,12}(?:[ ,;]+\d{1,12})*$/.test(a)&&a===b?a.split(/[ ,;]+/):null;
}
function cropToken(canvas,t){
 const pad=t.h*.12,x=Math.max(0,t.x-pad),y=Math.max(0,t.top-pad);
 const w=Math.min(canvas.width-x,t.right+pad-x),h=Math.min(canvas.height-y,t.bottom+pad-y);
 const out=document.createElement('canvas');out.width=Math.ceil(w)+32;out.height=Math.ceil(h)+32;
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);
 ctx.drawImage(canvas,x,y,w,h,16,16,w,h);return out;
}
// Detection supplies each source crop. An unrestricted second engine checks
// its literal identity; it cannot replace a conflicting code with a new one.
export async function readDocumentRows(canvas,items,recognize){
 const lines=[],issues=[];
 for(const row of visionRows(items)){
  const original=row.items.map(t=>t.text).join(' ');
  if(row.heading){
   const answer=recognize?await recognize(cropToken(canvas,row.items[0]),'7',{tessedit_char_whitelist:''}):null;
   const title=normalizeVisionLabels(answer?.text||'');
   // Amounts and units are read from this heading's own pixels, not derived
   // from the subtotal or a preset list of cash denominations.
   const digits=s=>String(s).match(/\d+/g)?.join('|');
   if(isHeading(title)&&digits(title)===digits(original))lines.push(title);
   else {lines.push(original);issues.push('Chưa đọc rõ cơ cấu tiền từ vùng tiêu đề.');}
   continue;
  }
  const anchor=row.items.findIndex(t=>atmLabel.test(fold(normalizeVisionLabels(t.text))));
  if(anchor<0){lines.push(original);continue;}
  const label=row.items[anchor],tail=readCodeLine(label.text);
  const candidates=row.items.slice(anchor+1);
  const codes=[];
  // Some detectors return the label and its numeric tail in a single box.
  if(tail){
   const answer=recognize?await recognize(cropToken(canvas,label),'7',{tessedit_char_whitelist:''}):null;
   const second=answer?readCodeLine(answer.text):null;
   if(second&&JSON.stringify(tail)===JSON.stringify(second))codes.push(...tail);
   else {codes.push('?');issues.push('Có vùng mã ATM chưa thống nhất giữa hai bộ đọc.');}
  }else if(fold(normalizeVisionLabels(label.text)).replace(atmLabel,'').trim()){
   codes.push('?');issues.push('Có vùng mã ATM chưa đọc rõ.');
  }
  for(const token of candidates){
   const answer=recognize?await recognize(cropToken(canvas,token),'7',{tessedit_char_whitelist:''}):null;
   const agreed=literalCodeMatch(token.text,answer?.text);
   if(agreed)codes.push(...agreed);
   else {codes.push('?');issues.push('Có mã ATM không thống nhất; đã bỏ khỏi danh sách máy.');}
  }
  lines.push('Tiếp quỹ các máy ATM: '+codes.join(' '));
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
   native.width=canvas.width*2;native.height=canvas.height*2;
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
