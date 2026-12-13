// Experimental fixed-layout DEMO template, never a bank form.
// Coordinates are normalized against this synthetic page only.
export const TEMPLATE={width:1600,height:2100,groups:6,top:260,step:235};
const W=TEMPLATE.width,H=TEMPLATE.height;
const region=(x,y,w,h)=>({x:x/W,y:y/H,w:w/W,h:h/H});
export const REGIONS={marker:region(60,35,1480,85),totals:region(60,1685,1480,180),groups:Array.from({length:6},(_,i)=>{const y=TEMPLATE.top+i*TEMPLATE.step;return {header:region(60,y,1480,64),count:region(60,y+68,420,64),subtotal:region(570,y+68,960,64),ids:region(60,y+135,1480,72)};})};
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toUpperCase().trim();
const digits=s=>{const t=String(s??'').trim();if(!/^(?:\d+|\d{1,3}(?:[.,]\d{3})+)$/.test(t))return null;const v=Number(t.replace(/[.,]/g,''));return Number.isSafeInteger(v)&&v<=1e12?v:null;};
const after=(s,label)=>{const m=norm(s).match(new RegExp('^'+label+'\\s*:?\\s*(.+)$'));return m?m[1].trim():null;};
export function parseRegions(fields){
 const warnings=[],rows=[],seen=new Set();
 const marker=norm(fields.marker);const demo=/\bDEMO\b/.test(marker)&&/\bSHIELD\b/.test(marker)&&/\bROI\b/.test(marker);
 if(!demo)warnings.push('Không xác định đúng mẫu SHIELD ROI DEMO.');
 if(!Array.isArray(fields.groups)||fields.groups.length!==6)warnings.push('Chưa đọc đủ 6 vùng nhóm của mẫu.');
 for(const [i,g] of (fields.groups||[]).entries()){
  const h=after(g.header,'CO CAU'),a=digits(h),n=digits(after(g.count,'SO MAY')),sum=digits(after(g.subtotal,'THANH TIEN')),raw=after(g.ids,'MA ATM');
  const label='Nhóm '+(i+1);
  if(!a||n===null||sum===null||raw===null){warnings.push(label+': thiếu trường hoặc không đọc rõ số.');continue;}
  if(n===0){if(sum!==0||raw!=='-')warnings.push(label+': nhóm trống không nhất quán.');continue;}
  if(!/^\d{3,12}(?:[ \t]+\d{3,12})*$/.test(raw)){warnings.push(label+': mã máy không rõ.');continue;}
  const ids=raw.split(/[ \t]+/);if(n!==ids.length||sum!==a*ids.length)warnings.push(label+': số máy/thành tiền không khớp.');
  for(const id of ids){if(seen.has(id))warnings.push('Trùng mã ATM.');seen.add(id);rows.push({code:'DEMO-'+id,amount:a});}
 }
 const lines=norm(fields.totals).split(/\n+/).map(s=>s.trim()).filter(Boolean);
 const counts=lines.map(s=>after(s,'TONG SO MAY')).filter(v=>v!==null),sums=lines.map(s=>after(s,'TONG TIEN')).filter(v=>v!==null);
 const declaredCount=counts.length===1?digits(counts[0]):null,declaredTotal=sums.length===1?digits(sums[0]):null;
 const computedTotal=rows.reduce((s,r)=>s+r.amount,0);
 if(!rows.length||rows.length>500)warnings.push('Danh sách máy không hợp lệ.');
 if(declaredCount!==rows.length)warnings.push('Tổng số máy trên giấy chưa khớp.');
 if(declaredTotal!==computedTotal)warnings.push('Tổng tiền trên giấy chưa khớp.');
 return {rows,declaredCount,declaredTotal,computedTotal,warnings,demo,ok:warnings.length===0};
}
export function cropRegion(canvas,r){
 const x=Math.round(r.x*canvas.width),y=Math.round(r.y*canvas.height),w=Math.round(r.w*canvas.width),h=Math.round(r.h*canvas.height);
 const out=document.createElement('canvas');out.width=w;out.height=h;out.getContext('2d').drawImage(canvas,x,y,w,h,0,0,w,h);return out;
}
export async function readTemplate(canvas,recognize,onProgress=()=>{}){
 const tasks=2+4*REGIONS.groups.length;let done=0;
 const read=async(r,mode='7')=>{const data=await recognize(cropRegion(canvas,r),mode);onProgress(++done/tasks);return data.text.trim();};
 const marker=await read(REGIONS.marker),groups=[];
 // Never select this fixed layout unless the marker is actually read.
 if(!/\bDEMO\b/.test(norm(marker))||!/\bROI\b/.test(norm(marker)))return parseRegions({marker,groups,totals:''});
 for(const g of REGIONS.groups){groups.push({header:await read(g.header),count:await read(g.count),subtotal:await read(g.subtotal),ids:await read(g.ids)});}
 return parseRegions({marker,groups,totals:await read(REGIONS.totals,'6')});
}
// Fictional fixtures independent of any operational document.
export const FIXTURE=[{amount:31000000,ids:['701','702']},{amount:47000000,ids:[]},{amount:59000000,ids:['703','704','705']},{amount:73000000,ids:[]},{amount:83000000,ids:['706']},{amount:97000000,ids:['707','708']}];
export function fixtureFields(groups=FIXTURE){
 const rows=groups.flatMap(g=>g.ids.map(id=>({code:'DEMO-'+id,amount:g.amount})));
 const total=rows.reduce((n,r)=>n+r.amount,0);
 return {fields:{marker:'SHIELD ROI DEMO',groups:groups.map(g=>({header:'CO CAU: '+g.amount,count:'SO MAY: '+g.ids.length,subtotal:'THANH TIEN: '+g.amount*g.ids.length,ids:'MA ATM: '+(g.ids.join(' ')||'-')})),totals:'TONG SO MAY: '+rows.length+'\nTONG TIEN: '+total},rows,total};
}
export function fixtureCanvas(variant='clean'){
 const {fields}=fixtureFields(),c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
 x.fillStyle=variant==='dim'?'#c6c7c4':'#fff';x.fillRect(0,0,W,H);x.fillStyle='#111';x.font='bold 42px Arial, sans-serif';x.fillText(fields.marker,72,100);x.font='32px Arial, sans-serif';x.fillText('TAI LIEU THU NGHIEM - KHONG CO GIA TRI NGHIEP VU',72,180);
 fields.groups.forEach((g,i)=>{const y=TEMPLATE.top+i*TEMPLATE.step;x.strokeStyle='#b5b5b5';x.strokeRect(50,y-10,1500,220);x.fillStyle='#111';x.font='bold 40px Arial, sans-serif';x.fillText(g.header,72,y+50);x.font='36px Arial, sans-serif';x.fillText(g.count,72,y+116);x.fillText(g.subtotal,590,y+116);x.fillText(g.ids,72,y+188);});
 x.font='bold 42px Arial, sans-serif';fields.totals.split('\n').forEach((s,i)=>x.fillText(s,72,1740+i*78));x.font='28px Arial';x.fillText('CHU KY GIA LAP',100,1990);
 if(variant==='blur'){const copy=document.createElement('canvas');copy.width=W;copy.height=H;copy.getContext('2d').drawImage(c,0,0);x.fillStyle='#fff';x.fillRect(0,0,W,H);x.filter='blur(1.4px)';x.drawImage(copy,0,0);x.filter='none';}
 if(variant==='tilt'){const copy=document.createElement('canvas');copy.width=W;copy.height=H;copy.getContext('2d').drawImage(c,0,0);x.fillStyle='#ddd';x.fillRect(0,0,W,H);x.translate(W/2,H/2);x.rotate(0.035);x.drawImage(copy,-W/2,-H/2);x.resetTransform();}
 return c;
}
