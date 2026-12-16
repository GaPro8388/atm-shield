import {parseAuthorization,reconcilePhotoReadings,validateReview} from './ocr-parser.js?v=vision-agent-2';

// The optional language model is advisory only: it cannot add or replace rows.
export function evaluateVisionScan(payload){
 if(payload?.engine!=='paddleocr'||!Array.isArray(payload.readings)||payload.readings.length!==2||payload.readings.some(t=>typeof t!=='string'))throw Error('Phản hồi Vision Agent không hợp lệ.');
 const passes=payload.readings.map(parseAuthorization);
 let result=reconcilePhotoReadings(passes);
 const notices=[...(result.notices||[]),'Vision Agent · hai lượt PaddleOCR cục bộ.'];
 if(!result.ok){
  // Expose the most complete SINGLE candidate as an explicitly unverified
  // draft, rather than deleting all rows when a pass is incomplete.
  const best=[...passes].sort((a,b)=>b.rows.length-a.rows.length)[0];
  result={...best,ok:false,warnings:[...new Set([...best.warnings,...result.warnings,'Bảng OCR tạm chưa đủ căn cứ. Soát từng dòng và nhập lại hai tổng từ giấy giả lập.'])]};
  // Printed values require a fresh entry during manual correction.
  result.declaredCount=null;result.declaredTotal=null;
 }
 if(payload.visionStatus==='advisory'){
  const v=payload.vision;
  const proposal=v&&Array.isArray(v.rows)&&v.rows.length<=500&&v.rows.every(r=>r&&typeof r.code==='string'&&Number.isSafeInteger(r.amount))?validateReview(v.rows,v.declaredCount,v.declaredTotal,result.demo):null;
  const key=r=>JSON.stringify(r.rows.map(x=>[x.code,x.amount]));
  const agrees=proposal?.ok&&key(proposal)===key(result)&&proposal.declaredCount===result.declaredCount&&proposal.declaredTotal===result.declaredTotal;
  notices.push(agrees?'Qwen đối chiếu trùng danh sách; vẫn cần cán bộ xác nhận.':'Qwen không xác minh được danh sách; không nhập dữ liệu từ AI.');
  if(!agrees&&result.ok){result={...result,ok:false,declaredCount:null,declaredTotal:null,warnings:['Ý kiến AI và OCR chưa thống nhất. Cần soát lại giấy gốc.']};}
 }else if(payload.visionStatus==='unavailable')notices.push('Qwen cục bộ chưa sẵn sàng; chỉ sử dụng PaddleOCR.');
 return {...result,notices};
}
export async function scanWithLocalAgent(canvas){
 if(location.origin!=='http://127.0.0.1:8765'||!document.querySelector('meta[name="shield-vision-local"][content="1"]'))throw Error('Vision Agent chỉ chạy trên máy thử nghiệm cục bộ.');
 const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Không tạo được ảnh PNG.')),'image/png'));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),240000);
 try{
  const r=await fetch('/api/vision/scan',{method:'POST',headers:{'Content-Type':'image/png','X-Shield-Vision':'local-demo'},body:blob,signal:controller.signal,cache:'no-store',redirect:'error'});
  const value=await r.json();
  if(!r.ok)throw Error(value.error||'Agent chưa sẵn sàng.');
  return evaluateVisionScan(value);
 }finally{clearTimeout(timer);}
}
