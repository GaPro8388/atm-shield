import {parseAuthorization,validateReview,SAMPLE,reconcilePhotoReadings,matchesReviewedCodes,reviewCandidates,choosePassLayout,repeatedReview,resolveMissingFooter} from './ocr-parser.js?v=130';
import {readAuthorizationLayout,readVisualText,readIndependentFooter} from './authorization-layout.js?v=130';
import {readTemplate,fixtureCanvas,deskewCanvas,lightingCanvas,validPageQuad,rectifyPage} from './document-engine.js?v=130';
const base=new URL('./vendor/ocr/',import.meta.url);
let loading;
function library(){if(globalThis.Tesseract)return Promise.resolve(globalThis.Tesseract);if(!loading)loading=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('tesseract.min.js',base).href;s.onload=()=>globalThis.Tesseract?resolve(globalThis.Tesseract):reject(Error('Không khởi tạo được OCR.'));s.onerror=()=>{s.remove();loading=null;reject(Error('Chưa tải được bộ OCR. Kết nối mạng hoặc chạy npm run prepare:ocr.'));};document.head.append(s);});return loading;}
const format=n=>n==null?'Chưa đọc được':new Intl.NumberFormat('vi-VN').format(n);
function totalFooter(table,columns=2){
 const foot=table.createTFoot(),tr=foot.insertRow(),label=document.createElement('th');label.scope='row';label.textContent='TỔNG CỘNG';tr.append(label);
 const value=tr.insertCell();value.dataset.ocrTotal='';value.className='ocr-money';if(columns===3)tr.insertCell();return value;
}
function sampleImage(){return new Promise((resolve,reject)=>{const c=document.createElement('canvas');c.width=1750;c.height=800;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#111';x.font='36px Arial, sans-serif';SAMPLE.split('\n').forEach((line,i)=>x.fillText(line,40,75+i*72));c.toBlob(b=>b?resolve(new File([b],'uy-quyen-demo.png',{type:'image/png'})):reject(Error('Không tạo được ảnh mẫu.')),'image/png');});}
export function openAuthorizationScanner({dialog,modal,importSession,sessionName='Phiên quét ủy quyền',maxNameLength=60,importLabel='Xác nhận & tạo checklist',title='Quét giấy ủy quyền'}){
 modal(title,'<section class="ocr-box"><p class="note" id="ocr-build">Bộ quét OCR · 130 · thử nghiệm</p><p class="note">Chụp rõ toàn bộ giấy ủy quyền hoặc chọn ảnh có sẵn. Chỉ thử bằng giấy giả lập hoặc tài liệu đã được phép. Không đưa giấy ủy quyền thật lên bản công khai. OCR chỉ là gợi ý, không xác minh danh tính máy. Ảnh được đọc ngay trên thiết bị, không tải lên máy chủ; phiên chỉ lưu danh sách đã soát và xác nhận.</p><label class="form-field">Tên phiên<input id="ocr-name" maxlength="60" value="Phiên OCR DEMO"></label><div class="actions"><label class="button secondary ocr-file">Chụp ảnh<input id="ocr-camera" type="file" accept="image/*" capture="environment"></label><label class="button secondary ocr-file">Chọn ảnh<input id="ocr-gallery" type="file" accept="image/*"></label></div><div id="ocr-crop" hidden><div class="ocr-photo"><img id="ocr-preview" alt="Ảnh xem trước" hidden><div id="ocr-region" aria-hidden="true"></div><div id="ocr-corner-markers" aria-hidden="true"></div></div><div class="actions"><button type="button" class="button secondary" id="ocr-corner-start">Căn 4 góc giấy (nếu chụp xéo)</button><button type="button" class="button secondary" id="ocr-corner-reset" hidden>Bỏ căn góc</button></div><p id="ocr-corner-status" class="note"></p><p class="note">Giới hạn vùng đọc: giữ đủ danh sách máy và các dòng tổng trên giấy ủy quyền.</p><label>Bỏ phần đầu (%) <input id="ocr-top" type="range" min="0" max="60" value="0" step="1"></label><label>Bỏ phần cuối (%) <input id="ocr-bottom" type="range" min="0" max="60" value="0" step="1"></label></div><p class="note" id="ocr-status" role="status" aria-live="polite">Chọn ảnh rõ nét, đủ trang, không nghiêng.</p><progress id="ocr-progress" max="1" value="0" hidden></progress><div class="actions"><button class="button" id="ocr-run" disabled>Nhận diện ảnh</button><button class="button secondary" id="ocr-sample">Tải ảnh mẫu vào bộ quét</button><button class="button secondary" id="ocr-demo">Thử văn bản mẫu</button><button class="button secondary" id="ocr-template">Ảnh mẫu V3 · 6 nhóm</button></div><div class="note"><label><input type="checkbox" id="ocr-roi"> Thử đọc theo vùng mẫu V3 (chỉ mẫu SHIELD ROI DEMO)</label></div><div id="ocr-result" aria-live="polite"></div><details id="ocr-advanced"><summary>Chỉnh lỗi nhận diện (nếu cần)</summary><label class="form-field">Văn bản OCR<textarea id="ocr-text" rows="5" placeholder="Nội dung OCR xuất hiện ở đây"></textarea></label><button class="button secondary full" id="ocr-check">Phân tích / kiểm tra lại</button></details><label class="check-label"><input type="checkbox" id="ocr-agree" disabled><span>Tôi đã đối chiếu mã ATM, số tiền từng máy, số máy và tổng tiền với giấy ủy quyền gốc.</span></label><button class="button success full" id="ocr-import" disabled>Xác nhận &amp; tạo checklist</button></section>');
 const $=id=>dialog.querySelector('#ocr-'+id), status=$('status');let image=null,url=null,worker=null,active=true,scanning=false,importing=false,result=null,corners=[],selectingCorners=false;
 $('name').value=sessionName;
 $('name').maxLength=maxNameLength;
 $('import').textContent=importLabel;
 const setMessage=s=>{if(active)status.textContent=s;};
 function cropChanged(){const top=Number($('top').value),bottom=Number($('bottom').value);if(top+bottom>80){$('bottom').value=80-top;}$('region').style.top=$('top').value+'%';$('region').style.bottom=$('bottom').value+'%';invalidate();}
 $('top').oninput=cropChanged;$('bottom').oninput=cropChanged;

 const cornerNames=['trên trái','trên phải','dưới phải','dưới trái'];
 function renderCorners(){
  const box=$('corner-markers');box.replaceChildren();$('preview').parentElement.classList.toggle('ocr-picking-corners',selectingCorners);
  corners.forEach(([x,y],i)=>{const marker=document.createElement('span');marker.textContent=String(i+1);marker.style.left=(100*x)+'%';marker.style.top=(100*y)+'%';box.append(marker);});
  $('corner-reset').hidden=!selectingCorners&&!corners.length;
  $('corner-status').textContent=selectingCorners?'Chạm góc '+cornerNames[corners.length]+' của tờ giấy (không cắt mất chữ).':corners.length===4?'Đã chọn bốn góc; ảnh sẽ được căn phối cảnh khi nhận diện.':'';
 }
 function resetCorners(){corners=[];selectingCorners=false;renderCorners();}
 $('corner-start').onclick=()=>{if(scanning||importing||!image)return;corners=[];selectingCorners=true;$('top').value=0;$('bottom').value=0;$('roi').checked=false;cropChanged();renderCorners();enable();$('preview').scrollIntoView({block:'center',inline:'nearest'});};
 $('corner-reset').onclick=()=>{resetCorners();invalidate();enable();};
 $('preview').parentElement.onclick=e=>{
  if(!selectingCorners||scanning||importing)return;
  const r=$('preview').getBoundingClientRect();
  if(!r.width||!r.height)return;
  corners.push([Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]);
  if(corners.length===4){selectingCorners=false;if(!validPageQuad(corners)){resetCorners();setMessage('Bốn góc chưa hợp lệ. Chọn lần lượt trên trái, trên phải, dưới phải, dưới trái.');}}
  invalidate();renderCorners();enable();
 };

 async function preparedImage(){
   const img=$('preview');if(!img.complete||!img.naturalWidth)await img.decode();
   const top=Number($('top').value)/100,bottom=Number($('bottom').value)/100;
   const y=Math.round(img.naturalHeight*top),h=Math.max(1,Math.round(img.naturalHeight*(1-top-bottom))),w=img.naturalWidth;
   if(w<400||h<300)throw Error('Ảnh quá nhỏ để đọc mã an toàn. Chụp lại ở độ phân giải cao hơn.');
   let color=document.createElement('canvas');const colorScale=Math.min(1,3200/Math.max(w,h),Math.sqrt(7e6/(w*h)));
   color.width=Math.max(1,Math.round(w*colorScale));color.height=Math.max(1,Math.round(h*colorScale));
   const colorContext=color.getContext('2d',{willReadFrequently:true});colorContext.fillStyle='#fff';colorContext.fillRect(0,0,color.width,color.height);colorContext.drawImage(img,0,y,w,h,0,0,color.width,color.height);
   if(corners.length===4)color=rectifyPage(color,corners);
   const rotation=$('roi').checked?{canvas:color,angle:0}:deskewCanvas(color);
   const canvas=document.createElement('canvas');canvas.width=rotation.canvas.width;canvas.height=rotation.canvas.height;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(rotation.canvas,0,0);
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),d=pixels.data;let sum=0;
   for(let i=0;i<d.length;i+=4)sum+=(d[i]*.299+d[i+1]*.587+d[i+2]*.114);
   const mean=sum/(d.length/4);
   for(let i=0;i<d.length;i+=4){const gray=d[i]*.299+d[i+1]*.587+d[i+2]*.114,v=Math.max(0,Math.min(255,(gray-mean)*1.45+205));d[i]=d[i+1]=d[i+2]=v;}ctx.putImageData(pixels,0,0);
   return {canvas,color,rotation:rotation.canvas,angle:rotation.angle};
 }
 const invalidate=()=>{result=null;$('result').oninput=null;$('result').replaceChildren();$('agree').checked=false;$('agree').disabled=true;$('import').disabled=true;};
 const identityOK=()=>!image||Boolean(result?.ok&&$('identity-review')&&matchesReviewedCodes(result.rows,[...$('identity-review').querySelectorAll('input')].map(x=>x.value)));
 const enable=()=>{$('run').disabled=!image||selectingCorners||scanning||importing;$('template').disabled=scanning||importing;$('roi').disabled=scanning||importing;$('check').disabled=scanning||importing;$('demo').disabled=scanning||importing;$('sample').disabled=scanning||importing;$('camera').disabled=scanning||importing;$('gallery').disabled=scanning||importing;$('text').disabled=scanning||importing;$('name').disabled=importing;$('top').disabled=scanning||importing||selectingCorners||corners.length===4;$('bottom').disabled=$('top').disabled;$('corner-start').disabled=scanning||importing||!image;$('corner-reset').disabled=scanning||importing;$('agree').disabled=!result?.ok||!identityOK()||scanning||importing;$('import').disabled=!result?.ok||!identityOK()||!$('agree').checked||scanning||importing;};
 function choose(f){if(!active||!f)return;if(!f.type.startsWith('image/')||f.size>20*1024*1024){setMessage('Chọn ảnh JPG/PNG/WebP tối đa 20 MB.');return;}if(url)URL.revokeObjectURL(url);image=f;resetCorners();$('roi').checked=false;url=URL.createObjectURL(f);$('preview').src=url;$('preview').hidden=false;$('crop').hidden=false;$('top').value=0;$('bottom').value=0;cropChanged();$('advanced').open=false;$('text').value='';invalidate();setMessage('Đã chọn ảnh. Bấm Nhận diện ảnh.');enable();}
 $('camera').onchange=e=>choose(e.target.files?.[0]);$('gallery').onchange=e=>choose(e.target.files?.[0]);
 $('sample').onclick=async()=>{try{choose(await sampleImage());}catch(e){setMessage(e.message);}};
 
 function renderIdentityReview(){
  $('identity-review')?.remove();
  if(!image||!result?.ok)return;
  const box=document.createElement('section');box.id='ocr-identity-review';box.className='ocr-identity-review';
  const title=document.createElement('h3');title.textContent='Soát mã độc lập từ giấy gốc';box.append(title);
  const help=document.createElement('p');help.className='note';help.textContent='Nhập lại từng mã ATM nhìn trực tiếp trên giấy, không sao chép kết quả OCR. Giữ số 0 đầu. Nếu khác, dùng Soát / sửa để chỉnh theo giấy gốc rồi kiểm tra lại.';box.append(help);
  const progress=document.createElement('p');progress.className='note';progress.setAttribute('role','status');box.append(progress);
  for(const [i,row] of result.rows.entries()){
   const label=document.createElement('label');label.className='form-field';label.textContent='Máy '+(i+1)+' · mã trên giấy';
   const field=document.createElement('input');field.type='text';field.inputMode='numeric';field.autocomplete='off';field.setAttribute('aria-label','Soát mã máy '+(i+1));field.dataset.expectedRow=String(i);
   label.append(field);box.append(label);
  }
  function update(){
   const inputs=[...box.querySelectorAll('input')];
   let n=0;for(const [i,el] of inputs.entries()){
    const same=el.value===result.rows[i].code.replace(/^DEMO-/,'');if(same)n++;
    el.setAttribute('aria-invalid',String(Boolean(el.value&&!same)));
   }
   progress.textContent=n+'/'+inputs.length+' mã đã soát'+(n===inputs.length?' · kiểm tra tiếp số tiền và hai tổng.':' · chưa cho tạo phiên.');
   $('result').querySelector('.ocr-good')?.classList.toggle('ocr-unverified',n!==inputs.length);
   $('agree').checked=false;enable();
  }
  box.addEventListener('input',e=>{e.stopPropagation();update();});
  $('result').append(box);update();
 }
 function showResult(parsed){invalidate();result=parsed?.rows?parsed:parseAuthorization($('text').value);const root=$('result');const summary=document.createElement('p');summary.className=result.ok?'ocr-good':'ocr-warn';summary.textContent=result.ok?(image?'OCR đọc '+result.rows.length+' máy · cần soát mã từ giấy gốc':'Tổng số máy: '+result.rows.length+' máy'):'Chưa khớp · Đọc được '+result.rows.length+'/'+format(result.declaredCount)+' máy';root.append(summary);
 const printed=document.createElement('p');printed.className='note ocr-printed';printed.textContent='Theo giấy: '+format(result.declaredCount)+' máy · '+format(result.declaredTotal)+' đ';root.append(printed);for(const notice of result.notices||[]){const note=document.createElement('p');note.className='note';note.textContent=notice;root.append(note);}if(result.warnings.length){const ul=document.createElement('ul');for(const w of result.warnings){const li=document.createElement('li');li.textContent=w;ul.append(li);}root.append(ul);}const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table');table.id='ocr-primary-table';table.innerHTML='<thead><tr><th scope="col">Mã ATM</th><th scope="col">Số tiền (đ)</th></tr></thead><tbody></tbody>';const tbody=table.tBodies[0];for(const r of result.rows){const tr=tbody.insertRow();tr.insertCell().textContent=r.code.replace(/^DEMO-/,'');tr.insertCell().textContent=format(r.amount);}totalFooter(table).textContent=format(result.computedTotal);if(!result.ok){table.tFoot.classList.add('ocr-partial');table.tFoot.querySelector('th').textContent='TỔNG TẠM · CHƯA XÁC MINH';const warning=document.createElement('p');warning.className='ocr-warn';warning.textContent='KẾT QUẢ CHƯA ĐẠT. Không dùng các dòng và tổng tạm này làm nguồn A.';root.append(warning);}wrap.append(table);root.append(wrap);
 {const edit=document.createElement('button');edit.type='button';edit.className='button secondary full';edit.textContent='Soát / sửa mã máy và số tiền';edit.id='ocr-edit-table';edit.onclick=()=>editTable(result);root.append(edit);}
 if(!result.ok&&result.reviewCandidates?.length){const details=document.createElement('details');details.className='ocr-candidates';const title=document.createElement('summary');title.textContent='Xem các lượt đọc chưa xác minh ('+result.reviewCandidates.length+')';details.append(title);for(const [i,candidate] of result.reviewCandidates.entries()){const section=document.createElement('section');const name=document.createElement('h4');name.textContent='Lượt '+(i+1)+' · '+candidate.rows.length+' dòng chưa kiểm chứng';section.append(name);const table=document.createElement('table');table.innerHTML='<thead><tr><th>Mã ATM</th><th>Số tiền (đ)</th></tr></thead><tbody></tbody>';for(const r of candidate.rows){const tr=table.tBodies[0].insertRow();tr.insertCell().textContent=r.code.replace(/^DEMO-/,'');tr.insertCell().textContent=format(r.amount);}section.append(table);const button=document.createElement('button');button.type='button';button.className='button secondary full';button.textContent='Đưa lượt này vào bảng soát tay';button.onclick=()=>editTable({...candidate,declaredCount:null,declaredTotal:null});section.append(button);details.append(section);}root.append(details);}
 renderIdentityReview();enable();}
 function editTable(original){
   const root=$('result');root.replaceChildren();result=null;$('agree').checked=false;enable();
   const note=document.createElement('p');note.className='note';note.textContent='Chỉ sửa theo giấy ủy quyền gốc. Các mã không thống nhất đã bị loại khỏi bảng; dùng + Thêm máy để nhập từ giấy. Nhập lại số máy và tổng tiền ở cuối giấy. Không tự đoán mã thiếu.';root.append(note);
   const table=document.createElement('table');table.innerHTML='<thead><tr><th scope="col">Số máy</th><th scope="col">Số tiền (đ)</th><th></th></tr></thead><tbody></tbody>';root.append(table);const body=table.tBodies[0],foot=totalFooter(table,3);
   const input=(value,label)=>{const el=document.createElement('input');el.type='text';el.inputMode='numeric';el.value=value;el.setAttribute('aria-label',label);return el;};
   function add(row={code:'',amount:''}){if(body.rows.length>=500)return;const tr=body.insertRow();tr.insertCell().append(input(String(row.code).replace(/^DEMO-/,''),'Mã ATM'));tr.insertCell().append(input(row.amount,'Số tiền ủy quyền'));const del=document.createElement('button');del.type='button';del.className='button secondary small';del.textContent='×';del.setAttribute('aria-label','Xóa dòng');del.onclick=()=>{tr.remove();dirty();};tr.insertCell().append(del);dirty();}
   const addButton=document.createElement('button');addButton.type='button';addButton.className='button secondary';addButton.textContent='+ Thêm máy';root.append(addButton);
   const count=input(original.declaredCount??'','Tổng số máy trên giấy gốc'),total=input(original.declaredTotal??'','Tổng tiền trên giấy gốc');for(const [label,el] of [['Tổng số máy trên giấy',count],['Tổng tiền trên giấy (đ)',total]]){const l=document.createElement('label');l.className='form-field';l.textContent=label;l.append(el);root.append(l);}
   const summary=document.createElement('p');summary.className='ocr-warn';root.append(summary);const verify=document.createElement('button');verify.type='button';verify.className='button full';verify.textContent='Kiểm tra bảng đã sửa';verify.id='ocr-verify-table';root.append(verify);
   function dirty(){$('identity-review')?.remove();result=null;$('agree').checked=false;foot.textContent='Chưa kiểm tra';summary.textContent='Cần kiểm tra lại bảng.';summary.className='ocr-warn';enable();}
   root.oninput=dirty;addButton.onclick=()=>add();for(const row of original.rows)add(row);if(!original.rows.length)add();
   verify.onclick=()=>{const rows=[...body.rows].map(tr=>{const fields=tr.querySelectorAll('input');return {code:fields[0].value,amount:fields[1].value};});result=validateReview(rows,count.value,total.value,original.demo);summary.className=result.ok?'ocr-good':'ocr-warn';summary.textContent=result.ok?'Tổng số máy: '+result.rows.length+' máy · Đã khớp số máy và tổng tiền giấy gốc':result.warnings.join(' · ');foot.textContent=result.ok?format(result.computedTotal):'Chưa khớp';$('agree').checked=false;renderIdentityReview();enable();};
 }
 $('check').onclick=()=>{if(image){setMessage('Ảnh đã chọn: dùng Nhận diện ảnh hoặc Soát / sửa bảng theo giấy gốc; không bỏ qua bước đối chiếu OCR.');return;}showResult();};$('roi').onchange=()=>{if($('roi').checked)resetCorners();invalidate();enable();};$('template').onclick=async()=>{try{const c=fixtureCanvas();const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));if(!blob)throw Error('Không tạo được mẫu.');choose(new File([blob],'shield-roi-demo.png',{type:'image/png'}));$('roi').checked=true;setMessage('Mẫu V3 đã sẵn sàng. Giữ nguyên khung, bấm Nhận diện ảnh.');}catch(e){setMessage(e.message);}};$('text').oninput=()=>{if(image){$('agree').checked=false;enable();return;}invalidate();enable();};$('agree').onchange=enable;
 $('demo').onclick=()=>{if(url)URL.revokeObjectURL(url);url=null;image=null;resetCorners();$('preview').removeAttribute('src');$('preview').hidden=true;$('crop').hidden=true;$('roi').checked=false;$('advanced').open=false;$('camera').value='';$('gallery').value='';$('text').value=SAMPLE;showResult();setMessage('Đang thử bộ phân tích văn bản mẫu, không phải kết quả OCR ảnh.');};
 $('run').onclick=async()=>{if(!image||scanning)return;scanning=true;invalidate();enable();$('progress').hidden=false;$('progress').value=0;$('text').value='';setMessage('Đang tải bộ OCR cục bộ…');let timer,expired=false;try{const T=await library();if(!active)return;const task=T.createWorker('vie+eng',1,{workerPath:new URL('worker.min.js',base).href,corePath:new URL('core/',base).href,langPath:new URL('lang',base).href,workerBlobURL:false,cacheMethod:'write',logger:m=>{if(active){$('progress').value=Math.max(0,Math.min(1,m.progress||0));setMessage('OCR: '+(m.status==='recognizing text'?'Đang đọc văn bản':'Đang chuẩn bị bộ nhận diện')+' '+Math.round((m.progress||0)*100)+'%');}}}).then(async w=>{if(!active||expired){await w.terminate();throw Error('Đã đóng OCR.');}worker=w;return w;});worker=await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Quá thời gian khởi tạo OCR. Thử lại khi có mạng.'));},90000);})]);clearTimeout(timer);const input=await preparedImage();const recognize=async(source,mode,parameters={})=>{await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:'',...parameters});try{return (await Promise.race([worker.recognize(source,{}, {blocks:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Quá thời gian đọc ảnh. Hãy chọn ảnh nhỏ hơn.')),60000);})])).data;}finally{clearTimeout(timer);}};if($('roi').checked){const r=await readTemplate(input.canvas,recognize,p=>{if(active)$('progress').value=p;});if(!active)return;showResult(r);setMessage(r.ok?'Đọc vùng V3 hoàn tất. Đối chiếu từng dòng.':'Mẫu V3 chưa đọc đủ; cần soát lại danh sách trước khi tạo phiên.');return;}let data=await recognize(input.color,'3');if(!active)return;
 setMessage('Đang đọc lại ảnh để đối chiếu từng mã ATM…');
 const second=await recognize(input.canvas,'6');if(!active)return;
 const candidates=[],rawCandidates=[];
 const addPass=d=>{
   const raw=parseAuthorization(d.text);
   const visualText=readVisualText(d),visual=visualText?parseAuthorization(visualText):null;
   rawCandidates.push(raw);if(visual)rawCandidates.push(visual);
   candidates.push(choosePassLayout(raw,visual));
 };
 addPass(data);addPass(second);
 let checked=reconcilePhotoReadings(candidates);
 if(!checked.ok){
   setMessage('Đang thử bù sáng cục bộ và đọc lại theo bố cục…');
   const enhanced=await recognize(lightingCanvas(input.rotation),'3');if(!active)return;
   addPass(enhanced);checked=reconcilePhotoReadings(candidates);
 }
 if(!checked.ok){
   setMessage('Đang đọc các cụm chữ số tách rời rồi ghép lại theo dòng…');
   const sparse=await recognize(input.rotation,'11');if(!active)return;
   addPass(sparse);checked=reconcilePhotoReadings(candidates);
 }
 if(!checked.ok){
   setMessage('Hai lượt đọc chưa thống nhất; kiểm tra riêng các vùng trên giấy…');
   const progress=p=>{if(active)$('progress').value=p;};
   let regional=await readAuthorizationLayout(input.rotation,second,recognize,progress);
   if(!regional&&active)regional=await readAuthorizationLayout(input.color,data,recognize,progress);
   if(!active)return;
   if(regional){candidates.push(regional);rawCandidates.push(regional);}
   checked=reconcilePhotoReadings(candidates);
 }
 if(!active)return;
 if(!checked.ok&&candidates.some(r=>r.declaredTotal==null)){
   const total=await readIndependentFooter(input.rotation,second,recognize);
   if(!active)return;
   if(total!=null){
     const recovered=resolveMissingFooter(candidates,total);
     if(recovered)checked=recovered;
     else checked.notices=[...(checked.notices||[]),'Đọc riêng dòng tổng tiền: '+format(total)+' đ · cần đối chiếu giấy gốc.'];
   }
 }
 if(!checked.ok){const draft=repeatedReview(candidates);if(draft)checked={...draft,notices:[...(checked.notices||[]),'Danh sách hiển thị chỉ để soát tay, chưa đủ căn cứ tạo phiên.']};checked.reviewCandidates=reviewCandidates(rawCandidates);checked.notices=[...(checked.notices||[]),'Các lượt đọc: '+candidates.map((r,i)=>'Lượt '+(i+1)+': '+r.rows.length+' dòng / '+(r.declaredCount??'?')+' máy'+(r.declaredTotal==null?' · chưa đọc tổng tiền':'')).join(' | ')];}
 // Keep raw OCR text available only for human review, not a bypass of the gate.
 $('text').value=data.text;
 showResult(checked);
 setMessage(checked.ok?'Các lượt OCR thống nhất. Bắt buộc soát từng mã và số tiền với giấy gốc.':'Chưa xác minh được mã máy. Chụp lại hoặc bổ sung các dòng thiếu trực tiếp từ giấy gốc.');}catch(e){setMessage('Không nhận diện được: '+e.message);}finally{clearTimeout(timer);if(worker){try{await worker.terminate();}catch{}worker=null;}scanning=false;if(active){$('progress').hidden=true;enable();}}};
 $('import').onclick=async()=>{if(!result?.ok||!identityOK()||!$('agree').checked||importing||scanning)return;const name=$('name').value.trim();if(!name){setMessage('Nhập tên phiên.');return;}importing=true;enable();try{await importSession({name,rows:result.rows});if(active)dialog.close();}catch(e){setMessage('Chưa tạo phiên: '+e.message);}finally{importing=false;if(active)enable();}};
 dialog.addEventListener('close',()=>{active=false;if(url)URL.revokeObjectURL(url);image=null;url=null;if(worker)worker.terminate().catch(()=>{});worker=null;result=null;dialog.querySelector('.ocr-box')?.remove();},{once:true});
}
