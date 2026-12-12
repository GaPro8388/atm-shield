import {CONFIG,BAGS,emptyFeatures,uid} from './data.js';
export const money = value => new Intl.NumberFormat('vi-VN').format(value)+' ₫';
export const validCount = n => Number.isSafeInteger(n)&&n>=0&&n<=10000;
export const validAmount = n => Number.isSafeInteger(n)&&n>0&&n<=1000000000000;
export const findBag = f => f&&BAGS.find(b=>b.color===f.color&&b.shape===f.shape&&b.pattern===f.pattern);
export const bothConfirmed = atm => Boolean(atm.b.confirmedAt&&atm.c.confirmedAt);
export function compute(atm){
  const reasons=[];
  if(atm.configId!==CONFIG.id)reasons.push('Chưa xác định cơ cấu giả lập.');
  if(!validAmount(atm.amount))reasons.push('Nguồn A chưa có số tiền hợp lệ.');
  if(!/^DEMO-[A-Z0-9-]{1,24}$/.test(atm.code))reasons.push('Nguồn A chưa có mã ATM DEMO hợp lệ.');
  if(!atm.b.confirmedAt)reasons.push('Chờ KSV xác nhận riêng.');
  if(!atm.c.confirmedAt)reasons.push('Chờ CBGN xác nhận riêng.');
  if(atm.b.counts.length!==4||!atm.b.counts.every(validCount))reasons.push('KSV chưa nhập đủ số tờ hợp lệ của 4 cassette.');
  const bags=atm.c.features.map(findBag);
  if(bags.length!==4||bags.some(b=>!b))reasons.push('Chưa nhận diện đủ 4 bao trong bộ dữ liệu giả lập.');
  // No monetary cross-source result is returned while either role is unconfirmed.
  if(reasons.length)return {status:'pending',reasons};
  const bLines=atm.b.counts.map((n,i)=>n*CONFIG.denominations[i]);
  const cLines=bags.map(b=>b.count*b.denomination);
  const b=bLines.reduce((x,y)=>x+y,0),c=cLines.reduce((x,y)=>x+y,0);
  const cassetteErrors=[];
  bags.forEach((bag,i)=>{if(bag.denomination!==CONFIG.denominations[i]||bag.count!==atm.b.counts[i])cassetteErrors.push(i+1);});
  const duplicateBags=new Set(bags.map(bag=>bag.id)).size!==4;
  const matched=atm.amount===b&&b===c&&cassetteErrors.length===0&&!duplicateBags;
  return {status:matched?'matched':'mismatch',a:atm.amount,b,c,bLines,cLines,bagIds:bags.map(bag=>bag.id),
    differences:{bMinusA:b-atm.amount,cMinusA:c-atm.amount,bMinusC:b-c},cassetteErrors,duplicateBags,
    reasons:matched?[]:['DỪNG NẠP · Kết quả giả lập chưa khớp.',...(cassetteErrors.length?[`Sai cơ cấu hoặc bao ở cassette ${cassetteErrors.join(', ')}.`]:[]),...(duplicateBags?['Đặc điểm cùng một bao được chọn nhiều lần.']:[])]};
}
export function statusOf(atm){const result=compute(atm);return result.status==='matched'&&atm.postLoad?'completed':result.status;}
export function confirmB(atm,at=new Date().toISOString()){
  if(atm.postLoad||atm.b.confirmedAt)throw Error('Mở kiểm tra lại trước khi sửa xác nhận.');
  if(atm.b.counts.length!==4||!atm.b.counts.every(validCount))throw Error('Nhập riêng số tờ hợp lệ cho đủ 4 cassette; không để trống.');
  atm.b.confirmedAt=at;
}
export function confirmC(atm,at=new Date().toISOString()){
  if(atm.postLoad||atm.c.confirmedAt)throw Error('Mở kiểm tra lại trước khi sửa xác nhận.');
  if(atm.c.features.length!==4||atm.c.features.some(f=>!f.color||!f.shape||!f.pattern))throw Error('Chọn đủ đặc điểm của 4 bao trước khi xác nhận.');
  atm.c.confirmedAt=at;
}
export function completeATM(atm,at=new Date().toISOString()){
  if(compute(atm).status!=='matched')throw Error('Chỉ xác nhận sau nạp khi A/B/C đã khớp.');
  if(atm.postLoad)throw Error('Máy đã được xác nhận sau nạp.');
  atm.postLoad=at;
}
export function recheck(atm){atm.b={counts:[null,null,null,null],confirmedAt:null};atm.c={features:emptyFeatures(),confirmedAt:null};atm.postLoad=null;atm.revision++;}
export function metrics(atms){return atms.reduce((m,a)=>{const status=statusOf(a);m.total++;if(status==='completed')m.completed++;else if(status==='mismatch')m.mismatch++;else m.waiting++;return m;},{total:0,completed:0,waiting:0,mismatch:0});}
export function record(workspace,session,atm,type,detail=''){
  const result=compute(atm);
  workspace.events.push({id:uid(),at:new Date().toISOString(),sessionId:session.id,sessionName:session.name,atmId:atm.id,code:atm.code,revision:atm.revision,type,detail,
    result:structuredClone(result),evidence:bothConfirmed(atm)?{counts:[...atm.b.counts],features:structuredClone(atm.c.features),bAt:atm.b.confirmedAt,cAt:atm.c.confirmedAt}:null});
}
export function report(workspace){return {product:'ATM SHIELD V1 DEMO',scope:'Dữ liệu giả lập cục bộ; chưa đồng bộ nhiều thiết bị. Không xác minh tiền thực tế trong bao.',exportedAt:new Date().toISOString(),
  sessions:workspace.sessions.map(s=>({id:s.id,name:s.name,createdAt:s.createdAt,atms:s.atms.map(a=>({code:a.code,authorizedAmount:a.amount,status:statusOf(a),revision:a.revision,
    bConfirmed:Boolean(a.b.confirmedAt),cConfirmed:Boolean(a.c.confirmedAt),result:compute(a),postLoad:a.postLoad}))})),history:structuredClone(workspace.events)};}
export function csvCell(value){const s=String(value??'');return '"'+(/^[\s]*[=+@\-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';}
export function reportCSV(workspace){const rows=[['ATM SHIELD V1 DEMO — Chỉ dữ liệu giả lập'],['Phiên','Mã ATM','Trạng thái','Nguồn A','Nguồn B','Nguồn C','B trừ A','C trừ A','Sau nạp']];for(const s of workspace.sessions)for(const a of s.atms){const r=compute(a);rows.push([s.name,a.code,statusOf(a),a.amount,r.b??'Chưa mở',r.c??'Chưa mở',r.differences?.bMinusA??'',r.differences?.cMinusA??'',a.postLoad??'']);}return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');}
