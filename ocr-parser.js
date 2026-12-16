// Authorization parsing is local. Fixtures contain invented data only.
const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').replace(/\u00a0/g,' ').replace(/[–—]/g,'-').toLowerCase();
const moneyToken='(?:[0-9]{1,3}(?:[., ][0-9]{3})+|[0-9]+)';
const MAX_TOTAL=500e12;
function integer(value,limit=1e12) {
  const text=String(value??'').trim();
  if(!/^(?:\d+|\d{1,3}([., ])\d{3}(?:\1\d{3})*)$/.test(text))return null;
  const number=Number(text.replace(/[., ]/g,''));
  return Number.isSafeInteger(number)&&number>=0&&number<=limit?number:null;
}
export function parseAuthorizationAmount(value) {
  const text=normalize(value).trim().replace(/\s*(?:dong|vnd|d)\s*[:.]?$/,'').replace(/\s*:\s*$/,'').trim();
  const units=text.match(/^(?:(\d+)\s*ty\s*)?(?:(\d+)\s*trieu)?$/);
  if(units&&(units[1]||units[2]))return integer(String(Number(units[1]||0)*1e9+Number(units[2]||0)*1e6));
  return integer(text);
}
export const SAMPLE=['GIẤY ỦY QUYỀN VẬN CHUYỂN TIỀN - DEMO GIẢ LẬP','Loại máy 91 triệu đồng:','Tổng số: 2 máy. Thành tiền: 182.000.000 đồng.','Tiếp quỹ các máy ATM: 901 902','Loại máy 88 triệu đồng:','Tổng số: 1 máy. Thành tiền: 88.000.000 đồng.','Tiếp quỹ các máy ATM: 903','Tổng các loại máy ATM cần tiếp quỹ là: 3 Máy.','Tổng tiền đi tiếp quỹ các máy ATM là: 270.000.000 đồng.'].join('\n');

// Totals are read independently from the paper, never filled from the rows.
function printedTotals(text,warnings) {
  const counts=[],totals=[];
  let footer=text.length;
  const countLabel='(?:tong\\s+cac\\s+loai\\s+may\\s+atm\\s+can\\s+tiep\\s+quy(?:\\s+la)?|tong\\s+so\\s+may(?:\\s+atm)?)';
  const totalLabel='(?:tong\\s+tien(?:\\s+(?:di\\s+)?tiep\\s+quy(?:\\s+cac\\s+may\\s+atm)?)?(?:\\s+la)?|tong\\s+cong(?:\\s+tien)?)';
  const countPattern=new RegExp('^(?:'+countLabel+'\\s*[:=]?\\s*(\\d+)\\s*(?:may|atm)?|tong\\s+cong\\s*[:=]?\\s*(\\d+)\\s*(?:may|atm))\\s*[.;]?\\s*$');
  const totalPattern=new RegExp('^'+totalLabel+'\\s*[:=]?\\s*('+moneyToken+')(?:\\s*(?:dong|vnd|d))?\\s*[.;]?\\s*$');
  const countAnchor=new RegExp('^'+countLabel+'\\b'),totalAnchor=new RegExp('^'+totalLabel+'\\b');
  const lines=[...text.matchAll(/^.*$/gm)].filter(m=>m[0].trim());
  for(let i=0;i<lines.length;i++){
    const line=lines[i][0].trim();
    if(!countAnchor.test(line)&&!totalAnchor.test(line))continue;
    // Footer is a boundary even if its value could not be recognized.
    footer=Math.min(footer,lines[i].index);
    let joined=line,c=null,t=null,used=0;
    // OCR may return the printed label and value on separate lines. Join at
    // most two adjacent lines; never join another label or arbitrary prose.
    for(let k=0;k<=2;k++){
      c=joined.match(countPattern);t=joined.match(totalPattern);
      if(c||t){used=k;break;}
      const next=lines[i+k+1]?.[0].trim();
      if(!next||!(/^(?:\d[\d., ]*(?:\s*(?:may|atm|dong|vnd|d))?[.;]?|(?:may|atm|dong|vnd|d)[.;]?)$/.test(next)))break;
      // Never concatenate separated digits as a single code or guess a value.
      joined+=' '+next;
    }
    if(c)counts.push(integer(c[1]??c[2],500));
    if(t)totals.push(integer(t[1],MAX_TOTAL));
    if(c||t)i+=used;
  }
  if(counts.length>1)warnings.push('Có nhiều dòng tổng số máy; cần soát lại theo giấy gốc.');
  if(totals.length>1)warnings.push('Có nhiều dòng tổng tiền; cần soát lại theo giấy gốc.');
  return {declaredCount:counts.length===1?counts[0]:null,declaredTotal:totals.length===1?totals[0]:null,footer};
}

export function parseAuthorization(raw) {
  const text=normalize(raw).replace(/\r/g,''),warnings=[],rows=[],seen=new Set();
  const demo=/\bdemo\b/.test(text);
  const {declaredCount,declaredTotal,footer}=printedTotals(text,warnings);
  const body=text.slice(0,footer);
  const add=(id,value)=>{
    const code=(demo?'DEMO-':'')+id;
    if(seen.has(code))warnings.push('Mã máy trùng: '+code);
    seen.add(code);rows.push({code,amount:value});
  };
  const groups=[...body.matchAll(/^[ \t]*[*•\-]?[ \t]*(?:loai[ \t]+may|co[ \t]+cau)[ \t]*:?[ \t]*([^\n]+?)[ \t]*:?[ \t]*$/gm)];
  if(groups.length) {
    for(const [index,heading] of groups.entries()) {
      const value=parseAuthorizationAmount(heading[1].split(':')[0]),block=body.slice(heading.index+heading[0].length,groups[index+1]?.index??body.length);
      const count=block.match(/(?:tong\s+so|so\s+luong|so\s+may)\s*[:=]?\s*(\d+)\s*(?:may|atm)?\b/);
      const subtotal=block.match(new RegExp('thanh\\s+tien\\s*[:=]?\\s*('+moneyToken+')(?:\\s*(?:dong|vnd|d))?\\s*[.;]?[ \\t]*(?:\\n|$)'));
      const list=block.match(/(?:tiep\s+quy\s+(?:cac\s+)?may\s+atm|(?:danh\s+sach\s+)?ma\s+(?:may\s+)?atm)[ \t]*[:=]?[ \t]*([^\n]*(?:\n[ \t]*[0-9][0-9 \t,;]*)*)/);
      const ids=(list?.[1]||'').trim(),label='Nhóm '+(index+1);
      if(!count&&!subtotal&&!ids)continue;
      if(!value){warnings.push(label+': chưa đọc rõ số tiền mỗi máy.');continue;}
      const number=count?integer(count[1],500):null,sum=subtotal?integer(subtotal[1],MAX_TOTAL):null;
      if(number===0&&sum===0&&!ids)continue;
      if(!ids||!/^\d{1,12}(?:[\s,;]+\d{1,12})*$/.test(ids))warnings.push(label+': danh sách mã máy thiếu hoặc có ký tự chưa rõ.');
      const codes=ids.split(/[\s,;]+/).filter(id=>/^\d{1,12}$/.test(id));
      if(number!==codes.length)warnings.push(label+': số máy không khớp danh sách.');
      if(sum!==value*codes.length)warnings.push(label+': thành tiền nhóm không khớp.');
      for(const id of codes)add(id,value);
    }
  } else {
    // A row table is accepted only after its ATM-code and amount header.
    const lines=body.split('\n');
    const header=lines.findIndex(line=>/(?:ma|so)\s+(?:may\s+)?atm/.test(line)&&/(?:so\s+tien|thanh\s+tien)/.test(line));
    if(header<0)warnings.push('Chưa nhận ra nhóm cơ cấu hoặc bảng mã ATM / số tiền. Soát bảng kết quả theo giấy gốc.');
    else for(const line of lines.slice(header+1)) {
      const clean=line.replace(/\|/g,' ').trim();
      if(!clean||/^[\s\-+]+$/.test(clean))continue;
      const indexed=/\bstt\b/.test(lines[header]);
      const match=clean.match(new RegExp('^'+(indexed?'[0-9]{1,3}\\s+':'')+'([0-9]{1,12})\\s+('+moneyToken+')(?:\\s*(?:dong|vnd|d))?\\s*$'));
      if(match&&integer(match[2])>0)add(match[1],integer(match[2]));
      else if(/^\d/.test(clean))warnings.push('Có dòng trong bảng chưa đọc rõ mã máy hoặc số tiền.');
    }
  }
  const computedTotal=rows.reduce((sum,row)=>sum+row.amount,0);
  if(!rows.length||rows.length>500)warnings.push('Danh sách phải có 1–500 máy.');
  if(declaredCount!==rows.length)warnings.push('Tổng số máy không khớp hoặc chưa đọc được.');
  if(declaredTotal!==computedTotal)warnings.push('Tổng tiền không khớp hoặc chưa đọc được.');
  return {rows,declaredCount,declaredTotal,computedTotal,warnings,demo,ok:warnings.length===0};
}

export function validateReview(rows,declaredCount,declaredTotal,demo=false) {
  const warnings=[],seen=new Set(),clean=[];
  for(const row of rows) {
    const code=String(row.code??'').trim().replace(/^DEMO-/,''),value=integer(row.amount);
    if(!/^\d{1,12}$/.test(code)||!value){warnings.push('Có dòng thiếu mã ATM hoặc số tiền hợp lệ.');continue;}
    if(seen.has(code))warnings.push('Mã máy trùng.');
    seen.add(code);clean.push({code:(demo?'DEMO-':'')+code,amount:value});
  }
  const computedTotal=clean.reduce((sum,row)=>sum+row.amount,0);
  if(!clean.length||clean.length>500)warnings.push('Cần 1–500 máy.');
  const count=integer(declaredCount,500),total=integer(declaredTotal,MAX_TOTAL);
  if(count!==clean.length)warnings.push('Tổng số máy chưa khớp giấy gốc.');
  if(total!==computedTotal)warnings.push('Tổng tiền chưa khớp giấy gốc.');
  return {rows:clean,declaredCount:count,declaredTotal:total,computedTotal,warnings,demo,ok:warnings.length===0};
}

// OCR arithmetic is NOT proof of ATM identity. Compare ordered code/amount
// pairs from separate recognition passes, preserving leading zeros.
// Conflicting/unconfirmed codes are not carried into the editable table.
export function reconcilePhotoReadings(readings) {
  const candidates=readings.filter(r=>r&&Array.isArray(r.rows));
  const valid=candidates.filter(r=>r.ok);
  const key=r=>JSON.stringify([r.demo,r.declaredCount,r.declaredTotal,r.rows.map(x=>[x.code,x.amount])]);
  const pair=x=>JSON.stringify([x.code,x.amount]);
  const identityConflict=candidates.some((r,i)=>candidates.slice(i+1).some(s=>{
    const map=new Map(s.rows.map(x=>[x.code,x.amount]));
    // Any different amount assigned to a shared code is a conflict.
    return r.rows.some(x=>map.has(x.code)&&map.get(x.code)!==x.amount);
  }));
  const totalsConflict=['declaredCount','declaredTotal'].some(field=>new Set(candidates.map(r=>r[field]).filter(v=>v!=null)).size>1);
  if(valid.length>=2&&!identityConflict&&!totalsConflict&&valid.every(r=>key(r)===key(valid[0]))&&
      candidates.every(r=>r.rows.every(x=>valid[0].rows.some(y=>pair(x)===pair(y))))) {
    return {...valid[0],notices:[...(valid[0].notices||[]),'Hai lượt OCR thống nhất danh sách; vẫn phải đối chiếu từng mã và số tiền trên giấy gốc.']};
  }
  // A complete region pass reads each printed field more than once; an
  // incomplete full-page pass may omit rows. It must not veto a recovered
  // row merely because it failed to read it. Any contradictory numeric
  // candidate or printed total still prevents this recovery path.
  const regional=valid.find(r=>r.recognitionMode==='word-regions'&&r.verifiedFields===true);
  if(regional&&!identityConflict&&!totalsConflict&&candidates.every(r=>r.rows.every(x=>regional.rows.some(y=>pair(x)===pair(y))))) {
    return {...regional,notices:[...(regional.notices||[]),'Đã đọc lại từng vùng độc lập; cần nhập mã từ giấy gốc trước khi tạo phiên.']};
  }
  const base=[...candidates].sort((a,b)=>b.rows.length-a.rows.length)[0];
  if(!base)return {rows:[],declaredCount:null,declaredTotal:null,computedTotal:0,demo:false,ok:false,warnings:['Không đọc được dữ liệu.']};
  // Retain only the intersection of independently read pairs; do not pick
  // a competing ID because it fits the number of machines or grand total.
  const rows=base.rows.filter(x=>candidates.length>=2&&candidates.every(r=>r.rows.some(y=>pair(x)===pair(y))));
  const agreedField=field=>{const seen=candidates.map(r=>r[field]).filter(v=>v!=null);return seen.length>=2&&seen.every(v=>v===seen[0])?seen[0]:null;};
  return {rows,declaredCount:agreedField('declaredCount'),declaredTotal:agreedField('declaredTotal'),computedTotal:rows.reduce((s,r)=>s+r.amount,0),demo:base.demo,ok:false,warnings:['Mã ATM hoặc số tiền chưa được các lượt OCR xác nhận thống nhất. Đã loại các dòng chưa chắc chắn; chụp lại hoặc bổ sung từng mã theo giấy gốc. Không chọn kết quả chỉ vì khớp tổng.'],notices:[]};
}

// Independent human code entry must agree even if all OCR passes agree.
export function matchesReviewedCodes(rows,entered){
 return Array.isArray(rows)&&rows.length>0&&Array.isArray(entered)&&rows.length===entered.length&&rows.every((row,i)=>typeof entered[i]==='string'&&/^\d{1,12}$/.test(entered[i])&&entered[i]===String(row.code).replace(/^DEMO-/,''));
}

// Keep each OCR pass separate for manual review, never mix or auto-import
// competing codes. A blank pass must not hide all the information from UI.
export function reviewCandidates(readings) {
 const result=[],seen=new Set();
 for(const r of readings){
  if(!r||!Array.isArray(r.rows)||!r.rows.length)continue;
  const key=JSON.stringify(r.rows.map(x=>[x.code,x.amount]));
  if(seen.has(key))continue;
  seen.add(key);
  result.push({rows:r.rows.map(x=>({...x})),declaredCount:r.declaredCount,declaredTotal:r.declaredTotal,computedTotal:r.computedTotal,demo:r.demo,ok:false,warnings:['Danh sách đọc được chưa xác minh.']});
 }
 return result;
}


// Raw text and physical row reconstruction are two views of the SAME OCR pass.
// Choose a more complete view only when the other is its consistent subset;
// neither view counts as additional independent recognition evidence.
export function choosePassLayout(raw,visual){
 if(!visual?.rows?.length)return raw;
 if(!raw?.rows?.length)return visual;
 const compatible=raw.demo===visual.demo&&['declaredCount','declaredTotal'].every(k=>raw[k]==null||visual[k]==null||raw[k]===visual[k]);
 const subset=(a,b)=>a.rows.every(x=>b.rows.some(y=>x.code===y.code&&x.amount===y.amount));
 if(!compatible)return raw;
 if(subset(raw,visual)&&(visual.rows.length>raw.rows.length||(visual.ok&&!raw.ok)))return visual;
 return raw;
}


// An unreadable pass is not a contradictory reading. Expose a repeated,
// complete candidate for review without granting authority to import it.
// Never combine different lists or resolve a competing ID by arithmetic.
export function repeatedReview(readings){
 const passes=readings.filter(r=>r&&Array.isArray(r.rows));
 const counts=[...new Set(passes.map(r=>r.declaredCount).filter(v=>v!=null))];
 if(counts.length!==1||counts[0]<1)return null;
 const key=r=>JSON.stringify([r.demo,r.rows.map(x=>[x.code,x.amount])]);
 const full=passes.filter(r=>r.rows.length===counts[0]&&new Set(r.rows.map(x=>x.code)).size===counts[0]);
 const first=full[0];
 if(!first||full.filter(r=>key(r)===key(first)).length<2)return null;
 if(!passes.every(r=>r.demo===first.demo&&r.rows.every(x=>first.rows.some(y=>x.code===y.code&&x.amount===y.amount))))return null;
 const totals=[...new Set(passes.map(r=>r.declaredTotal).filter(v=>v!=null))];
 return {...first,ok:false,declaredCount:counts[0],declaredTotal:totals.length===1?totals[0]:null,
 warnings:['Danh sách được đọc lặp lại nhưng chưa xác minh đầy đủ. Không dùng làm nguồn A trước khi soát giấy gốc.'],notices:[]};
}

// Independent printed footer (read from pixels, never from calculated sum)
// can resolve a missing total, but cannot override a contradictory reading.
export function resolveMissingFooter(readings,total){
 const draft=repeatedReview(readings);
 if(!draft||!Number.isSafeInteger(total)||total<=0)return null;
 if(readings.some(r=>r?.declaredTotal!=null&&r.declaredTotal!==total))return null;
 // Recover only missing grand totals, never a group validation failure.
 const matching=readings.filter(r=>r?.rows?.length===draft.rows.length&&r.declaredCount===draft.declaredCount&&r.rows.every((x,i)=>x.code===draft.rows[i].code&&x.amount===draft.rows[i].amount)&&Array.isArray(r.warnings)&&r.warnings.every(w=>w==='Tổng tiền không khớp hoặc chưa đọc được.'));
 if(matching.length<2)return null;
 const verified=validateReview(draft.rows,draft.declaredCount,total,draft.demo);
 if(!verified.ok)return null;
 return {...verified,notices:['Danh sách trùng nhau ở nhiều lượt; tổng tiền được đọc độc lập từ vùng cuối giấy. Vẫn phải soát từng mã và số tiền từ giấy gốc.']};
}
