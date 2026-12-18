import {decodeCTC} from './neurovision-decode.js';
const $=id=>document.getElementById(id),file=$('nv-file'),photo=$('nv-photo'),box=$('nv-box'),run=$('nv-run'),reset=$('nv-reset'),canvas=$('nv-input'),status=$('nv-status'),out=$('nv-result');
let url=null,first=null,region=null,busy=false,session=null,ort=null,generation=0;
const message=s=>status.textContent=s;
function controls(){run.disabled=busy||!region;reset.disabled=busy||!photo.naturalWidth;file.disabled=busy;$('nv-clear').disabled=busy;}
function unselect(){first=null;region=null;box.style.display='none';out.textContent='—';controls();}
function clear(){generation++;unselect();if(url)URL.revokeObjectURL(url);url=null;photo.removeAttribute('src');file.value='';$('nv-image').hidden=true;canvas.getContext('2d').clearRect(0,0,256,32);message('Chưa chọn ảnh.');controls();}
file.onchange=()=>{const f=file.files[0];if(!f)return;if(f.size>20*1024*1024||!f.type.startsWith('image/')){message('Chọn ảnh tối đa 20 MB.');return;}generation++;unselect();if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(f);photo.src=url;$('nv-image').hidden=false;message('Chạm góc thứ nhất của cụm số.');};
photo.onload=controls;photo.onerror=()=>{clear();message('Không mở được ảnh.');};
photo.onclick=e=>{
 if(busy||!photo.naturalWidth)return;
 const r=photo.getBoundingClientRect(),p={x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};
 if(!first){unselect();first=p;message('Chạm góc đối diện.');return;}
 const x=Math.min(first.x,p.x),y=Math.min(first.y,p.y),w=Math.abs(first.x-p.x),h=Math.abs(first.y-p.y);first=null;
 if(w*photo.naturalWidth<6||h*photo.naturalHeight<6){message('Vùng quá nhỏ. Khoanh lại.');return;}
 region={x,y,w,h};Object.assign(box.style,{display:'block',left:(100*x)+'%',top:(100*y)+'%',width:(100*w)+'%',height:(100*h)+'%'});message('Đã khoanh một cụm số.');controls();
};
reset.onclick=()=>{unselect();message('Chạm góc thứ nhất.');};$('nv-clear').onclick=clear;
function prepare(){
 const {x,y,w,h}=region,sw=Math.round(w*photo.naturalWidth),sh=Math.round(h*photo.naturalHeight);
 const scale=Math.min(1,1024/sw,256/sh),c=document.createElement('canvas');c.width=Math.max(1,Math.round(sw*scale));c.height=Math.max(1,Math.round(sh*scale));
 const cx=c.getContext('2d',{willReadFrequently:true});cx.fillStyle='white';cx.fillRect(0,0,c.width,c.height);cx.drawImage(photo,Math.round(x*photo.naturalWidth),Math.round(y*photo.naturalHeight),sw,sh,0,0,c.width,c.height);
 const pixels=cx.getImageData(0,0,c.width,c.height).data;let l=c.width,t=c.height,r=-1,b=-1;
 for(let yy=0;yy<c.height;yy++)for(let xx=0;xx<c.width;xx++){const i=(yy*c.width+xx)*4;if(.299*pixels[i]+.587*pixels[i+1]+.114*pixels[i+2]<150){l=Math.min(l,xx);r=Math.max(r,xx);t=Math.min(t,yy);b=Math.max(b,yy);}}
 if(r<l||b<t)throw Error('Không tìm thấy nét số đủ rõ.');
 const iw=r-l+1,ih=b-t+1,k=Math.min(18/ih,240/iw);const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,256,32);ctx.drawImage(c,l,t,iw,ih,6,6,Math.max(1,Math.round(iw*k)),Math.max(1,Math.round(ih*k)));
 const data=ctx.getImageData(0,0,256,32).data,gray=new Float32Array(256*32);for(let i=0;i<gray.length;i++)gray[i]=(.299*data[4*i]+.587*data[4*i+1]+.114*data[4*i+2])/255;return gray;
}
run.onclick=async()=>{if(busy||!region)return;busy=true;controls();out.textContent='—';const g=generation;try{
 const gray=prepare();message('Đang tải mô hình V4 và đọc trên thiết bị…');
 if(!session){ort=await import('./vendor/neurovision/ort.wasm.min.mjs');ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=new URL('./vendor/vision/wasm/',location.href).href;session=await ort.InferenceSession.create(new URL('./vendor/neurovision/neurovision.onnx',location.href).href,{executionProviders:['wasm']});}
 const logits=(await session.run({image:new ort.Tensor('float32',gray,[1,1,32,256])})).log_probs;
 if(logits.dims.join(',')!=='64,1,13')throw Error('Kích thước đầu ra mô hình không đúng.');
 const result=decodeCTC(logits.data);if(g===generation){out.textContent=result||'Không đọc được';message('Đã đọc xong. Kết quả chưa được xác minh.');}
 }catch(e){message('Chưa đọc được: '+e.message);}finally{busy=false;controls();}};
