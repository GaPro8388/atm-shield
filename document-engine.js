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
 canvas=deskewCanvas(canvas,{preserveLayout:true}).canvas;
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

// Estimate the baseline angle from dark text pixels in a bounded thumbnail.
// This is a rotation correction, NOT a four-corner perspective transform.
// A weak/ambiguous estimate leaves the original orientation unchanged.
export function estimateTextSkew(gray,width,height) {
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<40||height<40||gray.length!==width*height)return {angle:0,gain:1,reason:'too-small'};
 const hist=new Uint32Array(256),points=[];
 const mx=Math.ceil(width*.06),my=Math.ceil(height*.06);
 let n=0;
 for(let y=my;y<height-my;y++)for(let x=mx;x<width-mx;x++){hist[gray[y*width+x]]++;n++;}
 let background=255,cumulative=0;
 for(let i=0;i<256;i++){cumulative+=hist[i];if(cumulative>=n*.85){background=i;break;}}
 const threshold=Math.min(170,background-45);
 if(threshold<20)return {angle:0,gain:1,reason:'low-contrast'};
 for(let y=my;y<height-my;y++)for(let x=mx;x<width-mx;x++)if(gray[y*width+x]<threshold)points.push(x-width/2,y-height/2);
 const ink=points.length/2;
 if(ink<100||ink>n*.30)return {angle:0,gain:1,reason:'insufficient-text'};
 const bins=new Float64Array(height+Math.ceil(width*.35)+8),middle=bins.length/2;
 function score(deg){
  bins.fill(0);const a=deg*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
  for(let k=0;k<points.length;k+=2){const v=points[k+1]*cos-points[k]*sin+middle,i=Math.floor(v),f=v-i;if(i>=0&&i+1<bins.length){bins[i]+=1-f;bins[i+1]+=f;}}
  let sum=0;for(const b of bins)sum+=b*b;return sum;
 }
 const zero=score(0);let best=zero,angle=0;
 for(let i=-32;i<=32;i++){const a=i/4;if(a===0)continue;const s=score(a);if(s>best){best=s;angle=a;}}
 const gain=best/Math.max(1,zero);
 // At search boundary we cannot establish the actual rotation reliably.
 if(Math.abs(angle)>=8||Math.abs(angle)<.5||gain<1.08)return {angle:0,gain,reason:'ambiguous'};
 return {angle,gain,reason:'corrected'};
}

function canvasGray(canvas) {
 const ctx=canvas.getContext('2d',{willReadFrequently:true}),pixels=ctx.getImageData(0,0,canvas.width,canvas.height),d=pixels.data;
 const gray=new Uint8Array(canvas.width*canvas.height);
 for(let i=0,j=0;i<d.length;i+=4,j++)gray[j]=Math.round(d[i]*.299+d[i+1]*.587+d[i+2]*.114);
 return {ctx,pixels,gray};
}
export function deskewCanvas(source,{preserveLayout=false}={}) {
 const scale=Math.min(1,700/Math.max(source.width,source.height)),thumb=document.createElement('canvas');
 thumb.width=Math.max(1,Math.round(source.width*scale));thumb.height=Math.max(1,Math.round(source.height*scale));
 const t=thumb.getContext('2d');t.fillStyle='#fff';t.fillRect(0,0,thumb.width,thumb.height);t.drawImage(source,0,0,thumb.width,thumb.height);
 const result=estimateTextSkew(canvasGray(thumb).gray,thumb.width,thumb.height);
 if(!result.angle)return {...result,canvas:source};
 const a=-result.angle*Math.PI/180,out=document.createElement('canvas');
 out.width=preserveLayout?source.width:Math.ceil(source.width*Math.abs(Math.cos(a))+source.height*Math.abs(Math.sin(a)));
 out.height=preserveLayout?source.height:Math.ceil(source.height*Math.abs(Math.cos(a))+source.width*Math.abs(Math.sin(a)));
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);ctx.translate(out.width/2,out.height/2);ctx.rotate(a);ctx.drawImage(source,-source.width/2,-source.height/2);ctx.resetTransform();
 return {...result,canvas:out};
}
// Local background compensation as a fallback, not destructive binarisation.
// Sample bright paper in tiles, interpolate smoothly and retain grayscale strokes.
export function normalizeLighting(gray,width,height,tile=96) {
 if(gray.length!==width*height||width<1||height<1||!Number.isInteger(tile)||tile<16)throw Error('Invalid image dimensions');
 const cols=Math.ceil(width/tile),rows=Math.ceil(height/tile),bg=new Float32Array(cols*rows),hist=new Uint32Array(256);
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  hist.fill(0);let n=0;
  for(let y=j*tile;y<Math.min(height,(j+1)*tile);y+=3)for(let x=i*tile;x<Math.min(width,(i+1)*tile);x+=3){hist[gray[y*width+x]]++;n++;}
  let cum=0,v=255;for(let k=0;k<256;k++){cum+=hist[k];if(cum>=n*.85){v=k;break;}}
  bg[j*cols+i]=Math.max(100,v);
 }
 const out=new Uint8Array(gray.length);
 for(let y=0;y<height;y++){
  const gy=Math.max(0,Math.min(rows-1,(y+.5)/tile-.5)),j=Math.floor(gy),fy=gy-j,j1=Math.min(rows-1,j+1);
  for(let x=0;x<width;x++){
   const gx=Math.max(0,Math.min(cols-1,(x+.5)/tile-.5)),i=Math.floor(gx),fx=gx-i,i1=Math.min(cols-1,i+1);
   const b=(bg[j*cols+i]*(1-fx)+bg[j*cols+i1]*fx)*(1-fy)+(bg[j1*cols+i]*(1-fx)+bg[j1*cols+i1]*fx)*fy;
   out[y*width+x]=Math.min(255,Math.round(gray[y*width+x]*245/b));
  }
 }
 return out;
}
export function lightingCanvas(source){
 const out=document.createElement('canvas');out.width=source.width;out.height=source.height;
 out.getContext('2d').drawImage(source,0,0);const {ctx,pixels,gray}=canvasGray(out),corrected=normalizeLighting(gray,out.width,out.height);
 for(let i=0,j=0;i<pixels.data.length;i+=4,j++)pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=corrected[j];
 ctx.putImageData(pixels,0,0);return out;
}


// Four user-selected corners, clockwise TL, TR, BR, BL in normalized coordinates.
export function validPageQuad(points) {
 if(!Array.isArray(points)||points.length!==4||points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1)))return false;
 let area=0;
 for(let i=0;i<4;i++){
  const a=points[i],b=points[(i+1)%4],c=points[(i+2)%4];
  const ab=[b[0]-a[0],b[1]-a[1]],bc=[c[0]-b[0],c[1]-b[1]];
  if(Math.hypot(...ab)<.08||ab[0]*bc[1]-ab[1]*bc[0]<.008)return false;
  area+=a[0]*b[1]-a[1]*b[0];
 }
 return area/2>=.12;
}
export function pageHomography(points){
 if(!validPageQuad(points))throw Error('Bốn góc giấy chưa hợp lệ; chọn theo chiều kim đồng hồ, không cắt mất trang.');
 const corners=[[0,0],[1,0],[1,1],[0,1]],m=[];
 for(let i=0;i<4;i++){
  const [u,v]=corners[i],[x,y]=points[i];
  m.push([u,v,1,0,0,0,-x*u,-x*v,x],[0,0,0,u,v,1,-y*u,-y*v,y]);
 }
 for(let i=0;i<8;i++){
  let p=i;for(let j=i+1;j<8;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;
  [m[i],m[p]]=[m[p],m[i]];
  const pivot=m[i][i];if(Math.abs(pivot)<1e-10)throw Error('Không thể căn phối cảnh.');
  for(let k=i;k<9;k++)m[i][k]/=pivot;
  for(let j=0;j<8;j++)if(j!==i){const f=m[j][i];for(let k=i;k<9;k++)m[j][k]-=f*m[i][k];}
 }
 const h=m.map(row=>row[8]);
 if(corners.some(([u,v])=>h[6]*u+h[7]*v+1<=1e-6))throw Error('Góc giấy bị biến dạng quá mức; hãy chụp lại.');
 return h;
}
export function projectPagePoint(h,u,v){
 const d=h[6]*u+h[7]*v+1;
 return [(h[0]*u+h[1]*v+h[2])/d,(h[3]*u+h[4]*v+h[5])/d];
}
// Inverse projective mapping with bilinear pixel interpolation; local, bounded.
export function rectifyPage(source,points){
 const h=pageHomography(points);
 const dist=(a,b)=>Math.hypot((a[0]-b[0])*source.width,(a[1]-b[1])*source.height);
 const w=Math.max(dist(points[0],points[1]),dist(points[3],points[2]));
 const ht=Math.max(dist(points[0],points[3]),dist(points[1],points[2]));
 const scale=Math.min(1,2600/Math.max(w,ht),Math.sqrt(5e6/(w*ht)));
 const out=document.createElement('canvas');out.width=Math.max(2,Math.round(w*scale));out.height=Math.max(2,Math.round(ht*scale));
 const ctx=out.getContext('2d'),dst=ctx.createImageData(out.width,out.height),d=dst.data;
 const src=source.getContext('2d',{willReadFrequently:true}).getImageData(0,0,source.width,source.height).data;
 for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){
  const u=x/(out.width-1),v=y/(out.height-1),den=h[6]*u+h[7]*v+1;
  const sx=Math.max(0,Math.min(source.width-1,(h[0]*u+h[1]*v+h[2])/den*(source.width-1)));
  const sy=Math.max(0,Math.min(source.height-1,(h[3]*u+h[4]*v+h[5])/den*(source.height-1)));
  const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(source.width-1,x0+1),y1=Math.min(source.height-1,y0+1),fx=sx-x0,fy=sy-y0;
  const a=(y0*source.width+x0)*4,b=(y0*source.width+x1)*4,c=(y1*source.width+x0)*4,e=(y1*source.width+x1)*4,k=(y*out.width+x)*4;
  for(let z=0;z<3;z++)d[k+z]=(src[a+z]*(1-fx)+src[b+z]*fx)*(1-fy)+(src[c+z]*(1-fx)+src[e+z]*fx)*fy;
  d[k+3]=255;
 }
 ctx.putImageData(dst,0,0);return out;
}
