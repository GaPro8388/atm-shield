// Find actual ink components in a dynamically located ATM field, including
// digits missed by full-page OCR. No fixed machine-code length or count.
export function segmentInk(gray,w,h,{withMask=false}={}){
 if(w<3||h<3||gray.length!==w*h||w*h>1500000)return withMask?{boxes:[],mask:null}:[];
 const stride=w+1,integral=new Float64Array(stride*(h+1));
 for(let y=0;y<h;y++){let sum=0;for(let x=0;x<w;x++){sum+=gray[y*w+x];integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;}}
 const radius=Math.max(5,Math.min(22,Math.round(h*.27))),mask=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const l=Math.max(0,x-radius),r=Math.min(w,x+radius+1),t=Math.max(0,y-radius),b=Math.min(h,y+radius+1);
  const mean=(integral[b*stride+r]-integral[t*stride+r]-integral[b*stride+l]+integral[t*stride+l])/((r-l)*(b-t));
  mask[y*w+x]=gray[y*w+x]<mean-13?1:0;
 }
 const seen=new Uint8Array(mask.length),queue=new Int32Array(mask.length),components=[],clean=withMask?new Uint8Array(mask.length):null;
 for(let pos=0;pos<mask.length;pos++){
  if(!mask[pos]||seen[pos])continue;
  let head=0,tail=1;queue[0]=pos;seen[pos]=1;let l=w,r=0,t=h,b=0;
  while(head<tail){const v=queue[head++],x=v%w,y=(v/w)|0;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
   for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){const p=yy*w+xx;if(mask[p]&&!seen[p]){seen[p]=1;queue[tail++]=p;}}
  }
  if(b-t+1>=h*.24&&tail>=Math.max(8,h*.15)&&r-l+1<w*.25){components.push({l,r,t,b});if(clean)for(let i=0;i<tail;i++)clean[queue[i]]=1;}
 }
 const groups=[];
 for(const c of components.sort((a,b)=>a.l-b.l)){
  const p=groups.at(-1);
  if(p&&c.l-p.r<Math.max(3,h*.25)){p.r=Math.max(p.r,c.r);p.t=Math.min(p.t,c.t);p.b=Math.max(p.b,c.b);}
  else groups.push({...c});
 }
 const boxes=groups.filter(c=>c.r-c.l+1>=h*.18).map(c=>({x:c.l,y:c.t,width:c.r-c.l+1,height:c.b-c.t+1}));
 return withMask?{boxes,mask:clean}:boxes;
}
export function codeListConsensus(readings){
 const lists=readings.filter(a=>Array.isArray(a)&&a.length);
 if(lists.length<2||lists.some(a=>a.some(x=>typeof x!=='string'||!/^\d{1,12}$/.test(x))))return null;
 const first=JSON.stringify(lists[0]);return lists.every(a=>JSON.stringify(a)===first)?lists[0]:null;
}
export async function readInkStrip(source,rect,recognize){
 if(!rect||!recognize)return null;
 const x=Math.max(0,Math.floor(rect.x)),y=Math.max(0,Math.floor(rect.y));
 const w=Math.min(source.width-x,Math.ceil(rect.width)),h=Math.min(source.height-y,Math.ceil(rect.height));
 if(w<3||h<3||w*h>1500000)return null;
 const strip=document.createElement('canvas');strip.width=w;strip.height=h;const ctx=strip.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(source,x,y,w,h,0,0,w,h);
 const rgba=ctx.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
 for(let i=0;i<gray.length;i++)gray[i]=Math.round(rgba[i*4]*.299+rgba[i*4+1]*.587+rgba[i*4+2]*.114);
 const {boxes,mask}=segmentInk(gray,w,h,{withMask:true});if(!boxes.length||boxes.length>40)return null;
 const binary=document.createElement('canvas');binary.width=w;binary.height=h;const bx=binary.getContext('2d'),pixels=bx.createImageData(w,h);
 for(let i=0;i<mask.length;i++){const k=i*4,v=mask[i]?0:255;pixels.data[k]=pixels.data[k+1]=pixels.data[k+2]=v;pixels.data[k+3]=255;}bx.putImageData(pixels,0,0);
 const readings=[];
 for(const [mode,view] of [['8',binary],['7',strip]]){
  const list=[];
  for(const b of boxes){
   const pad=3,xx=Math.max(0,b.x-pad),yy=Math.max(0,b.y-pad),ww=Math.min(w-xx,b.width+pad*2),hh=Math.min(h-yy,b.height+pad*2);
   const c=document.createElement('canvas'),scale=Math.min(4,Math.max(2,64/hh));c.width=Math.ceil(ww*scale)+32;c.height=Math.ceil(hh*scale)+32;
   const cx=c.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,c.width,c.height);cx.drawImage(view,xx,yy,ww,hh,16,16,c.width-32,c.height-32);
   const r=await recognize(c,mode,{tessedit_char_whitelist:'0123456789',preserve_interword_spaces:'0'});
   const v=String(r?.text??'').trim();
   if(!/^\d{1,12}$/.test(v)){list.length=0;break;}list.push(v);
  }
  readings.push(list);
 }
 return codeListConsensus(readings);
}
