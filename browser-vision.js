import {parseAuthorization,reconcilePhotoReadings} from './ocr-parser.js?v=vision-web-1';
import {lightingCanvas} from './document-engine.js?v=vision-web-1';

export function reflowVisionItems(items){
 const tokens=(items||[]).flatMap(item=>{
  if(typeof item?.text!=='string'||!item.text.trim()||!Array.isArray(item.poly)||item.poly.length<4)return [];
  const x=item.poly.map(p=>p[0]),y=item.poly.map(p=>p[1]);
  if([...x,...y].some(v=>!Number.isFinite(v)))return [];
  const top=Math.min(...y),bottom=Math.max(...y);
  return bottom>top?[{text:item.text.trim(),x:Math.min(...x),y:(top+bottom)/2,h:bottom-top}]:[];
 });
 if(!tokens.length)return '';
 const heights=tokens.map(t=>t.h).sort((a,b)=>a-b),typical=heights[Math.floor(heights.length/2)];
 const rows=[];
 for(const t of tokens.sort((a,b)=>a.y-b.y)){
  const match=rows.slice(-6).filter(r=>Math.abs(r.y-t.y)<=typical*.55).sort((a,b)=>Math.abs(a.y-t.y)-Math.abs(b.y-t.y))[0];
  if(match){match.items.push(t);match.y=match.items.reduce((n,w)=>n+w.y,0)/match.items.length;}
  else rows.push({y:t.y,items:[t]});
 }
 return rows.sort((a,b)=>a.y-b.y).map(r=>r.items.sort((a,b)=>a.x-b.x).map(t=>t.text).join(' ')).join('\n');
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
let running=false;
export async function scanBrowserVision(input,onProgress=()=>{}){
 if(running)throw Error('Agent đang đọc ảnh khác.');
 running=true;let engine;
 try{
  onProgress('Đang tải bộ não PaddleOCR Web từ ứng dụng…');
  const {createVisionEngine}=await import('./vendor/vision/engine.js');
  engine=await createVisionEngine();
  const texts=[],metrics=[];
  for(const [i,canvas] of [input.rotation,lightingCanvas(input.rotation)].entries()){
   onProgress('Vision Agent đang đọc ảnh '+(i+1)+'/2…');
   const [page]=await engine.predict(canvas,{textDetLimitType:'max',textDetLimitSideLen:1920,textDetMaxSideLimit:3200,textRecScoreThresh:0.5});
   // A second detection at native resolution can separate adjacent printed codes.
   // Never split a recognized digit string by assumed code length.
   const native = document.createElement('canvas');
   native.width=canvas.width*2;native.height=canvas.height*2;
   native.getContext('2d').drawImage(canvas,0,0,native.width,native.height);
   const [detail]=await engine.predict(native,{textDetLimitType:'max',textDetLimitSideLen:3200,textDetMaxSideLimit:4800,textDetUnclipRatio:1.2,textDetThresh:0.4,textRecScoreThresh:0.5});
   texts.push(reflowVisionItems(detail.items));
   metrics.push({detected:detail.metrics?.detectedBoxes,recognized:detail.items?.length,joined: texts.at(-1).length});
  }
  return {...evaluateBrowserVision(texts),rawText:texts[0],visionMetrics:metrics};
 }finally{try{if(engine)await engine.dispose();}finally{running=false;}}
}
