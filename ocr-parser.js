// Public demonstration only. No operational data or bag conventions.
const normalize=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase();
const integer=s=>{const t=String(s).trim();if(!/^(?:\d+|\d{1,3}(?:[.,]\d{3})+)$/.test(t))return null;const n=Number(t.replace(/[.,]/g,''));return Number.isSafeInteger(n)&&n>=0&&n<=1e12?n:null;};
function amount(s){const t=normalize(s).trim().replace(/\s+(?:dong|vnd)\s*[:.]?$/,'').replace(/\s*:\s*$/,'').trim();const m=t.match(/^(?:(\d+)\s*ty\s*)?(?:(\d+)\s*trieu)?$/);if(m&&(m[1]||m[2]))return integer(String(Number(m[1]||0)*1e9+Number(m[2]||0)*1e6));return integer(t);}
const moneyToken='([0-9][0-9.,]*)';
export const SAMPLE=['GIẤY ỦY QUYỀN VẬN CHUYỂN TIỀN - DEMO GIẢ LẬP','Loại máy 91 triệu đồng:','Tổng số: 2 máy. Thành tiền: 182.000.000 đồng.','Tiếp quỹ các máy ATM: 901 902','Loại máy 88 triệu đồng:','Tổng số: 1 máy. Thành tiền: 88.000.000 đồng.','Tiếp quỹ các máy ATM: 903','Tổng các loại máy ATM cần tiếp quỹ là: 3 Máy.','Tổng tiền đi tiếp quỹ các máy ATM là: 270.000.000 đồng.'].join('\n');
export function parseAuthorization(raw){
 const t=normalize(raw).replace(/\r/g,'').replace(/[–—]/g,'-');const warnings=[],rows=[],seen=new Set();
 if(!/\bdemo\b/.test(t))warnings.push('Chỉ nhận tài liệu giả lập có chữ DEMO. Không dùng giấy ủy quyền thật trên bản công khai.');
 const countMatch=t.match(/tong\s+cac\s+loai\s+may\s+atm\s+can\s+tiep\s+quy\s+la\s*:\s*(\d+)\s*may/);
 const totalMatch=t.match(new RegExp('tong\\s+tien\\s+di\\s+tiep\\s+quy\\s+cac\\s+may\\s+atm\\s+la\\s*:\\s*'+moneyToken+'\\s*(?:dong|vnd)'));
 const declaredCount=countMatch?integer(countMatch[1]):null,declaredTotal=totalMatch?integer(totalMatch[1]):null;
 const body=t.split(/tong\s+cac\s+loai\s+may\s+atm\s+can\s+tiep\s+quy/)[0];
 const groups=[...body.matchAll(/^[ \t]*[*•\-]?[ \t]*loai[ \t]+may[ \t]+([^:\n]+?)[ \t]*:?[ \t]*$/gm)];if(!groups.length)warnings.push('Không tìm thấy nhóm cơ cấu.');
 for(let i=0;i<groups.length;i++){
  const h=groups[i],v=amount(h[1]),block=body.slice(h.index+h[0].length,groups[i+1]?.index??body.length);
  const c=block.match(/tong\s+so\s*:\s*(\d+)\s*may/),sum=block.match(new RegExp('thanh\\s+tien\\s*:\\s*'+moneyToken+'\\s*(?:dong|vnd)'));
  const list=block.match(/tiep\s+quy\s+cac\s+may\s+atm[ \t]*:?[ \t]*([^\n]*(?:\n[ \t]*[0-9][0-9 \t,;]*)*)/);
  const ids=(list?.[1]||'').trim();
  if(!c&&!sum&&!ids)continue;
  const label='Nhóm '+(i+1);const count=c?integer(c[1]):null,subtotal=sum?integer(sum[1]):null;
  if(!v){warnings.push(label+': số tiền mỗi máy không đọc được.');continue;}
  if(!ids||!/^\d{1,12}(?:[\s,;]+\d{1,12})*$/.test(ids))warnings.push(label+': danh sách mã máy thiếu hoặc có ký tự không chắc chắn.');
  const codes=ids.split(/[\s,;]+/).filter(x=>/^\d{1,12}$/.test(x));if(count!==codes.length)warnings.push(label+': số máy không khớp danh sách.');if(subtotal!==v*codes.length)warnings.push(label+': thành tiền nhóm không khớp.');
  for(const id of codes){const code='DEMO-'+id;if(seen.has(code))warnings.push('Mã máy trùng: '+code);seen.add(code);rows.push({code,amount:v});}
 }
 const computedTotal=rows.reduce((s,r)=>s+r.amount,0);if(!rows.length||rows.length>500)warnings.push('Danh sách phải có 1–500 máy.');
 if(declaredCount!==rows.length)warnings.push('Tổng số máy không khớp hoặc chưa đọc được.');if(declaredTotal!==computedTotal)warnings.push('Tổng tiền không khớp hoặc chưa đọc được.');
 return {rows,declaredCount,declaredTotal,computedTotal,warnings,demo:/\bdemo\b/.test(t),ok:warnings.length===0};
}

export function validateReview(rows,declaredCount,declaredTotal,demo){
 const warnings=[],seen=new Set(),clean=[];
 if(!demo)warnings.push('Chỉ sử dụng tài liệu giả lập có chữ DEMO.');
 for(const r of rows){const code=String(r.code).trim().replace(/^DEMO-/,'');const value=integer(r.amount);if(!/^\d{1,12}$/.test(code)||!value){warnings.push('Có dòng thiếu mã ATM hoặc cơ cấu hợp lệ.');continue;}if(seen.has(code))warnings.push('Mã máy trùng.');seen.add(code);clean.push({code:'DEMO-'+code,amount:value});}
 const total=clean.reduce((a,r)=>a+r.amount,0);
 if(!clean.length||clean.length>500)warnings.push('Cần 1–500 máy.');
 if(integer(declaredCount)!==clean.length)warnings.push('Tổng số máy chưa khớp giấy mẫu.');
 if(integer(declaredTotal)!==total)warnings.push('Tổng tiền chưa khớp giấy mẫu.');
 return {rows:clean,computedTotal:total,warnings,ok:warnings.length===0};
}
