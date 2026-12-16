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
async function rereadNumericRegions(canvas,items,engine){
 const output=[];
 for(const item of items){
  if(!/^\d{5,}$/.test(item.text.trim())){output.push(item);continue;}
  const xs=item.poly.map(p=>p[0]),ys=item.poly.map(p=>p[1]);
  const x=Math.max(0,Math.floor(Math.min(...xs))),y=Math.max(0,Math.floor(Math.min(...ys)));
  const w=Math.min(canvas.width-x,Math.ceil(Math.max(...xs))-x),h=Math.min(canvas.height-y,Math.ceil(Math.max(...ys))-y);
  if(w<2||h<2){output.push(item);continue;}
  const pixels=canvas.getContext('2d').getImageData(x,y,w,h).data;
  const columns=Array(w).fill(0);
  for(let a=0;a<w;a++)for(let b=0;b<h;b++){const k=(b*w+a)*4;if(Math.min(pixels[k],pixels[k+1],pixels[k+2])<145)columns[a]++;}
  const runs=inkRuns(columns,h);
  if(runs.length<2||runs.length>20){output.push(item);continue;}
  const parts=[];
  for(const [left,right] of runs){
   const c=document.createElement('canvas');c.width=(right-left+16)*2;c.height=(h+16)*2;
   const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
   ctx.drawImage(canvas,x+left,y,right-left,h,16,16,(right-left)*2,h*2);
   const [result]=await engine.predict(c,{textDetLimitType:'min',textDetLimitSideLen:96,textRecScoreThresh:.5});
   if(result.items.length!==1||!/^\d+$/.test(result.items[0].text.trim())){parts.length=0;break;}
   parts.push({...result.items[0],poly:[[x+left,y],[x+right,y],[x+right,y+h],[x+left,y+h]]});
  }
  // If pixels or recognition are ambiguous, preserve the original draft.
  output.push(...(parts.length===runs.length?parts:[item]));
 }
 return output;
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
   texts.push(reflowVisionItems(await rereadNumericRegions(native,detail.items,engine)));
   metrics.push({detected:detail.metrics?.detectedBoxes,recognized:detail.items?.length,joined: texts.at(-1).length});
  }
  return {...evaluateBrowserVision(texts),rawText:texts[0],visionMetrics:metrics};
 }finally{try{if(engine)await engine.dispose();}finally{running=false;}}
}
