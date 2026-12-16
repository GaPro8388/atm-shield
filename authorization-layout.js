// Dynamic word coordinates from OCR, not fixed coordinates or bank presets.
import {parseAuthorization,parseAuthorizationAmount} from './ocr-parser.js?v=130';
const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().trim();
const midpoint=line=>(line.bbox.y0+line.bbox.y1)/2;
const words=line=>(line?.words||[]).filter(word=>word.bbox&&word.text?.trim());
const afterColon=line=>{
  const items=words(line),index=items.findIndex(word=>/[:=]/.test(word.text));
  return index>=0?items[index]:null;
};
function mergeVisualRow(anchor,lines,tag) {
  if(!anchor)return null;
  const original=words(anchor);
  if(!original.length)return anchor;
  const reference=tag==='total'?afterColon(anchor):original.find(word=>tag.test(norm(word.text)));
  if(!reference)return anchor;
  const b=reference.bbox,center=(b.y0+b.y1)/2,tolerance=(b.y1-b.y0)*.95;
  const selected=[...original],keys=new Set(original.map(word=>JSON.stringify(word.bbox)+word.text));
  for(const line of lines)for(const word of words(line)) {
    const key=JSON.stringify(word.bbox)+word.text;
    if(!keys.has(key)&&Math.abs((word.bbox.y0+word.bbox.y1)/2-center)<=tolerance) {
      selected.push(word);keys.add(key);
    }
  }
  selected.sort((a,b)=>a.bbox.x0-b.bbox.x0);
  return {...anchor,words:selected,text:selected.map(word=>word.text).join(' ')};
}

// Reassemble physically aligned text when page segmentation separates distant
// columns into blocks. Do not invent characters or use expected amounts.
export function visualRows(data) {
 const all=(data?.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(words)));
 if(!all.length)return [];
 const heights=all.map(w=>w.bbox.y1-w.bbox.y0).filter(h=>h>0).sort((a,b)=>a-b);
 const typical=heights[Math.floor(heights.length/2)]||12;
 const center=w=>(w.bbox.y0+w.bbox.y1)/2;
 const sorted=[...all].sort((a,b)=>center(a)-center(b));
 const rows=[];
 for(const w of sorted){
  const y=center(w);let best=null,dist=Infinity;
  for(const r of rows.slice(-5)){
   const d=Math.abs(y-r.y);
   if(d<=typical*.57&&d<dist){best=r;dist=d;}
  }
  if(!best){rows.push({y,words:[w]});continue;}
  best.words.push(w);best.y=best.words.reduce((n,item)=>n+center(item),0)/best.words.length;
 }
 return rows.sort((a,b)=>a.y-b.y).map(r=>{
  const items=r.words.sort((a,b)=>a.bbox.x0-b.bbox.x0);
  return {text:items.map(w=>w.text).join(' '),words:items,bbox:{x0:Math.min(...items.map(w=>w.bbox.x0)),y0:Math.min(...items.map(w=>w.bbox.y0)),x1:Math.max(...items.map(w=>w.bbox.x1)),y1:Math.max(...items.map(w=>w.bbox.y1))}};
 });
}
export function readVisualText(data){
 const rows=visualRows(data);return rows.length?rows.map(r=>r.text).join('\n'):'';
}

export function detectAuthorizationLayout(data) {
  const visual=visualRows(data);
  const original=(data?.blocks||[]).flatMap(block=>(block.paragraphs||[]).flatMap(paragraph=>paragraph.lines||[]))
    .filter(line=>line.bbox).sort((a,b)=>midpoint(a)-midpoint(b));
  const lines=visual.length?visual:original;
  const headings=lines.filter(line=>/^(?:[*•=\-]\s*)?(?:loai\s+may|co\s+cau)\b/.test(norm(line.text))&&/\d/.test(line.text));
  if(!headings.length||headings.length>20)return null;
  const last=midpoint(headings.at(-1));
  const totalCount=lines.find(line=>midpoint(line)>last&&/^tong.*(?:loai.*may|so\s+may)/.test(norm(line.text)));
  const totalMoney=lines.find(line=>midpoint(line)>last&&/^tong\s+tien\b/.test(norm(line.text)));
  if(!totalCount||!totalMoney)return null;
  const end=Math.min(midpoint(totalCount),midpoint(totalMoney));
  const groups=headings.map((heading,index)=>{
    const top=midpoint(heading),bottom=headings[index+1]?midpoint(headings[index+1]):end;
    const members=lines.filter(line=>midpoint(line)>top&&midpoint(line)<bottom);
    return {heading,
      count:mergeVisualRow(members.find(line=>/tong\s*so\b/.test(norm(line.text))),members,/^(?:so|tongso)[:=]?$/),
      ids:mergeVisualRow(members.find(line=>/^(?:tiep\s+quy|ma\s+(?:may\s+)?atm)/.test(norm(line.text))),members,/^(?:atm|aim)[:.]?$/),
      subtotal:mergeVisualRow(members.find(line=>/thanh\s+tien/.test(norm(line.text))),members,/^tien[:=]?$/)};
  });
  if(groups.some(group=>!group.count||!group.ids||!group.subtotal))return null;
  return {groups,totalCount:mergeVisualRow(totalCount,lines,'total'),totalMoney:mergeVisualRow(totalMoney,lines,'total')};
}

// Two pixel preparations or segmentation passes must agree. Do not resolve digits by
// choosing whichever list happens to fit the amount or expected machine count.
export function numericConsensus(readings,{money=false}={}) {
  const counts=new Map();
  for(const reading of readings) {
    const raw=String(reading?.text??'').trim();
    let value;
    if(raw==='')value='';
    else if(money&&/^(?:\d+|\d{1,3}([., ])\d{3}(?:\1\d{3})*)$/.test(raw))value=raw.replace(/[., ]/g,'');
    else if(!money&&/^\d{1,12}$/.test(raw))value=raw;
    else continue;
    counts.set(value,(counts.get(value)||0)+1);
  }
  // Empty OCR is an abstention when another pass saw a numeric value.
  if([...counts.keys()].some(value=>value!==''))counts.delete('');
  const agreed=[...counts].filter(([,count])=>count>=2);
  return agreed.length===1?{ok:true,value:agreed[0][0]}:{ok:false,value:null};
}

// Machine IDs are literal strings, not numbers to be guessed. A conflicting
// nonempty reading (even an OCR letter) invalidates the candidate.
export function strictCodeConsensus(readings) {
 const values=readings.map(r=>String(r?.text??'').trim()).filter(Boolean);
 if(values.length<2||values.some(v=>!/^\d{1,12}$/.test(v)||v!==values[0]))return {ok:false,value:null};
 return {ok:true,value:values[0]};
}

// Read a whole numeric field, preserving printed spaces and leading zeros.
// Unlike OCR word boxes, a field crop can recover words the page pass missed.
export function strictListConsensus(readings) {
 const lists=readings.map(r=>String(r?.text??'').trim()).filter(Boolean).map(s=>/^\d{1,12}(?:[\s,;]+\d{1,12})*$/.test(s)?s.split(/[\s,;]+/):null);
 if(lists.length<2||lists.some(v=>v===null))return {ok:false,ids:[]};
 const key=JSON.stringify(lists[0]);
 if(lists.some(v=>JSON.stringify(v)!==key)||new Set(lists[0]).size!==lists[0].length)return {ok:false,ids:[]};
 return {ok:true,ids:lists[0]};
}

export function resolveGroupCount(reading,{amount,subtotal,ids}) {
  if(reading.ok&&reading.value!=='')return {...reading,derived:false};
  const count=ids.length;
  if(!count||new Set(ids).size!==count||!amount||!subtotal.ok||!/^\d+$/.test(subtotal.value??''))return {...reading,derived:false};
  // This derives a group cardinality, never an ATM code or a monetary value.
  // A conflicting visible count must not be overridden by this calculation.
  if((reading.candidates||[]).some(value=>Number(value)!==count))return {...reading,derived:false};
  if(amount*count!==Number(subtotal.value))return {...reading,derived:false};
  return {ok:true,value:String(count),derived:true};
}

// Tighten a wide numeric strip around actual dark pixels before scaling.
// Preserve every ink column, including punctuation and leading zeroes.
export function inkBounds(data,width,height,threshold=190){
 let x0=width,y0=height,x1=-1,y1=-1;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4;
  if(data[i+3]<128||Math.max(data[i],data[i+1],data[i+2])>=threshold)continue;
  x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
 }
 return x1<x0?null:{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1};
}
function crop(source,rectangle,variant) {
  const x=Math.max(0,Math.floor(rectangle.x)),y=Math.max(0,Math.floor(rectangle.y));
  const width=Math.min(source.width-x,Math.ceil(rectangle.width));
  const height=Math.min(source.height-y,Math.ceil(rectangle.height));
  if(width<2||height<2)return null;
  const local=document.createElement('canvas');local.width=width;local.height=height;
  const ctx=local.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,x,y,width,height,0,0,width,height);
  if(variant!=='raw') {
    const pixels=ctx.getImageData(0,0,width,height),d=pixels.data;
    for(let i=0;i<d.length;i+=4) {
      // Printed black ink and blue pen differ in chroma. This only prepares
      // pixels; it does not replace characters or fill missing ATM numbers.
      const intensity=variant==='blue'?d[i+2]+2*Math.max(0,d[i+2]-d[i]):Math.max(d[i],d[i+1],d[i+2]);
      const value=intensity<(variant==='blue'?220:180)?0:255;
      d[i]=d[i+1]=d[i+2]=value;
    }
    ctx.putImageData(pixels,0,0);
  }
  const bounds=rectangle.tight?inkBounds(ctx.getImageData(0,0,width,height).data,width,height):null;
  const area=bounds||{x:0,y:0,width,height};
  const output=document.createElement('canvas');const scale=Math.min(4,3200/Math.max(area.width,area.height));const pad=12;output.width=Math.max(2,Math.round(area.width*scale))+2*pad;output.height=Math.max(2,Math.round(area.height*scale))+2*pad;
  const ox=output.getContext('2d');ox.fillStyle='#fff';ox.fillRect(0,0,output.width,output.height);ox.drawImage(local,area.x,area.y,area.width,area.height,pad,pad,output.width-2*pad,output.height-2*pad);
  return output;
}

export function numberRectangle(line,{total=false,money=false}={}) {
  const items=words(line);
  let label;
  if(money) {
    const index=items.findIndex(word=>/^tien[:=]?$/i.test(norm(word.text)));
    label=total?(afterColon(line)||items.find(w=>/^la$/.test(norm(w.text)))):index>=0?items[index]:null;
  } else label=total?(afterColon(line)||items.find(w=>/^la$/.test(norm(w.text)))):items.find(word=>/^(?:so|tongso)[:=]?$/.test(norm(word.text)));
  if(!label)return null;
  const unit=items.find(word=>word.bbox.x0>label.bbox.x1&&
    (money?/^dong[.,:]?$/.test(norm(word.text)):/^(?:may|my)[.,:]?$/.test(norm(word.text))));
  // OCR sometimes misses the unit or attaches it to the numeric word.
  // Use the observed numeric boxes only, never a calculated amount.
  if(!unit){
    const numeric=items.filter(w=>w.bbox.x0>label.bbox.x1&&/^\d[\d.,]*(?:dong|may)?[.]?$/.test(norm(w.text)));
    if(!numeric.length)return null;
    const a=label.bbox,h=a.y1-a.y0;
    const left=Math.min(...numeric.map(w=>w.bbox.x0))-h*.2,right=Math.max(...numeric.map(w=>w.bbox.x1))+h*.2;
    return {x:left,y:Math.min(...numeric.map(w=>w.bbox.y0))-h*.25,width:right-left,height:Math.max(...numeric.map(w=>w.bbox.y1))-Math.min(...numeric.map(w=>w.bbox.y0))+h*.5};
  }
  const a=label.bbox,b=unit.bbox,h=Math.max(a.y1-a.y0,b.y1-b.y0);
  const colon=items.find(word=>/^[:=]$/.test(word.text)&&word.bbox.x0>=a.x1&&word.bbox.x1<b.x0);
  const left=colon?colon.bbox.x1:a.x1;
  return {x:left+1,y:Math.min(a.y0,b.y0)-h*.24,width:b.x0-left-2,height:Math.max(a.y1,b.y1)-Math.min(a.y0,b.y0)+h*.48};
}

// Read the printed footer as a line as well as a numeric crop. A large
// whitespace gap can cause the page OCR to lose the right-hand amount.
export function footerLineRectangle(line,source){
 const items=words(line);if(!items.length)return null;
 const y0=Math.min(...items.map(w=>w.bbox.y0)),y1=Math.max(...items.map(w=>w.bbox.y1)),h=y1-y0;
 const x=Math.max(0,Math.min(...items.map(w=>w.bbox.x0))-h*.3);
 return {x,y:y0-h*.3,width:source.width-x,height:h*1.6};
}
export function footerMoneyReading(text){
 const clean=norm(text);
 // Require a total-money label and a single terminal numeric token.
 const m=clean.match(/^tong\s+tien\b[^\d\n]*?(\d{1,3}(?:[., ]\d{3})+|\d+)\s*(?:dong|vnd|d)?[.;]?\s*$/);
 return m?m[1]:'';
}

export async function readAuthorizationLayout(source,data,recognize,onProgress=()=>{}) {
  const layout=detectAuthorizationLayout(data);
  if(!layout)return null;
  let done=0;
  const readNumber=async(rectangle,{money=false,word=false,required=false}={})=>{
    if(!rectangle)return {ok:false,value:null};
    const readings=[];
    for(const mode of !word&&!money?['8','7','11','10']:money?['7','8','13']:['8']) {
      for(const variant of ['raw','binary','blue']) {
        const image=crop(source,rectangle,variant);if(!image)return {ok:false,value:null};
        const next=await recognize(image,mode,{tessedit_char_whitelist:word?'':money?'0123456789.,':'0123456789'});
        if(required&&!next.text?.trim())continue;
        readings.push(next);const consensus=numericConsensus(readings,{money});
        if(!word&&consensus.ok)return consensus;
      }
    }
    if(word)return strictCodeConsensus(readings);
    return {ok:false,value:null,candidates:[...new Set(readings.map(reading=>String(reading.text??'').trim()).filter(value=>/^\d+$/.test(value)))]};
  };
  const readCodeStrip=async(line,label)=>{
    if(!label)return {ok:false,ids:[]};
    const b=label.bbox,h=b.y1-b.y0;
    const colon=words(line).find(w=>/^[:=]$/.test(w.text)&&w.bbox.x0>=b.x1&&w.bbox.x0-b.x1<h);
    const left=(colon?colon.bbox.x1:b.x1)+2;
    const rectangle={x:left,y:b.y0-h*.35,width:source.width-left-4,height:h*1.85};
    const readings=[];
    // The strip is explicitly the numeric ATM field, not arbitrary page text.
    // Numeric-only results are candidates; independent human review remains mandatory.
    for(const variant of ['raw','binary','blue']){
      const img=crop(source,rectangle,variant);
      if(img)readings.push(await recognize(img,'7',{tessedit_char_whitelist:'0123456789 ',preserve_interword_spaces:'1'}));
    }
    return strictListConsensus(readings);
  };
  const groups=[],issues=[],notices=[];
  for(const [index,group] of layout.groups.entries()) {
    const title=norm(group.heading.text).replace(/^(?:[*•=\-]\s*)?(?:loai\s+may|co\s+cau)\s*:?\s*/,'').split(':')[0].trim();
    const amount=parseAuthorizationAmount(title);
    const label=words(group.ids).find(word=>/^(?:atm|aim)[:.]?$/.test(norm(word.text)));
    const candidates=label?words(group.ids).filter(word=>word.bbox.x0>label.bbox.x1&&/[a-z0-9]/i.test(norm(word.text))).sort((a,b)=>a.bbox.x0-b.bbox.x0):[];
    const amountLabel=words(group.subtotal).find(word=>/^tien[:=]?$/.test(norm(word.text)));
    const countLabel=words(group.count).find(word=>/^(?:so|tongso)[:=]?$/.test(norm(word.text)));
    const amountInk=amountLabel&&words(group.subtotal).some(word=>word.bbox.x0>amountLabel.bbox.x1&&/\d/.test(word.text));
    const countInk=countLabel&&words(group.count).some(word=>word.bbox.x0>countLabel.bbox.x1&&(!amountLabel||word.bbox.x1<amountLabel.bbox.x0)&&/\d/.test(word.text));
    // Printed blank templates are not machines. The independently read grand
    // count and total must still account for every nonempty group.
    if(label&&!candidates.length&&!amountInk&&!countInk) {
      groups.push({amount,count:'',subtotal:'',ids:[]});onProgress(++done/(layout.groups.length+2));continue;
    }
    let count=await readNumber(numberRectangle(group.count),{required:true});
    const subtotal=await readNumber(numberRectangle(group.subtotal,{money:true}),{money:true,required:true});
    const ids=[];
    const strip=await readCodeStrip(group.ids,label);
    if(strip.ok)ids.push(...strip.ids);
    else if(!label)issues.push('Nhóm '+(index+1)+': chưa xác định rõ vùng mã máy.');
    else {
      const b=label.bbox,h=b.y1-b.y0;
      for(const candidate of candidates) {
        const box=candidate.bbox;
        const result=await readNumber({x:box.x0-4,y:b.y0-h*.5,width:box.x1-box.x0+8,height:h*1.65},{word:true});
        if(!result.ok)issues.push('Nhóm '+(index+1)+': có mã máy chưa được hai lượt đọc thống nhất.');
        else if(result.value)ids.push(result.value);
      }
    }
    count=resolveGroupCount(count,{amount,subtotal,ids});
    if(count.derived)notices.push('Nhóm '+(index+1)+': ô số lượng chưa đọc rõ; đã đếm mã ATM và đối chiếu với thành tiền nhóm. Soát lại số lượng trên giấy trước khi xác nhận.');
    if(!count.ok||!subtotal.ok)issues.push('Nhóm '+(index+1)+': cần soát lại số máy hoặc thành tiền.');
    if(!amount)issues.push('Nhóm '+(index+1)+': chưa đọc rõ số tiền mỗi máy.');
    groups.push({amount,count:count.value,subtotal:subtotal.value,ids,derivedCount:count.derived});
    onProgress(++done/(layout.groups.length+2));
  }
  const count=await readNumber(numberRectangle(layout.totalCount,{total:true}),{required:true});onProgress(++done/(layout.groups.length+2));
  let total=await readNumber(numberRectangle(layout.totalMoney,{total:true,money:true}),{money:true,required:true});
  if(!total.ok){
    const rectangle=footerLineRectangle(layout.totalMoney,source),readings=[];
    for(const variant of ['raw','binary','blue']){
      const img=rectangle&&crop(source,rectangle,variant);
      if(img){const read=await recognize(img,'7',{tessedit_char_whitelist:''});readings.push({text:footerMoneyReading(read.text)});}
    }
    total=numericConsensus(readings,{money:true});
  }
  // The footer label and its value can be separated by a wide blank column.
  // Read only the right-hand strip at the observed footer baseline, even if
  // the page recognizer missed every numeric word. No calculated sum input.
  if(!total.ok){
    const rectangle=footerValueStrip(layout.totalMoney,source);
    if(rectangle)total=await readNumber({...rectangle,tight:true},{money:true,required:true});
  }
  onProgress(1);
  if(!count.ok||!count.value||!total.ok||!total.value)issues.push('Chưa đọc thống nhất hai dòng tổng trên giấy.');
  const text=[...groups.flatMap(group=>[
    `Loại máy ${group.amount??'?'} đồng:`,
    `Tổng số: ${group.count??'?'} máy${group.derivedCount?' (đếm từ danh sách, đối chiếu thành tiền)':''}. Thành tiền: ${group.subtotal??'?'} đồng.`,
    `Tiếp quỹ các máy ATM: ${group.ids.join(' ')}`
  ]),`Tổng số máy: ${count.value??'?'}`,`Tổng tiền: ${total.value??'?'} đồng`].join('\n');
  const result=parseAuthorization(text);
  result.warnings.push(...issues);result.ok=result.warnings.length===0;
  return {...result,text,notices,recognitionMode:'word-regions',verifiedFields:result.ok&&groups.every(g=>!g.derivedCount)};
}

export function footerValueStrip(line,source){
 const items=words(line);
 const label=afterColon(line)||items.find(w=>/^la[:=]?$/.test(norm(w.text)));
 if(!label)return null;
 const b=label.bbox,h=b.y1-b.y0,left=b.x1+1;
 if(source.width-left<2||h<2)return null;
 return {x:left,y:b.y0-h*.5,width:source.width-left,height:h*2};
}


// Read the footer independently of group layout detection. Each crop is
// anchored to an observed total-money label, never to the calculated sum.
export async function readIndependentFooter(source,data,recognize){
 const line=visualRows(data).find(r=>/^tong\s+tien\b/.test(norm(r.text)));
 if(!line)return null;
 const rect=footerLineRectangle(line,source);
 if(!rect)return null;
 const readings=[];
 // Crop the numeric field separately from the long label. Large blank
 // spaces can split the two into independent Tesseract text blocks.
 const strip=footerValueStrip(line,source);
 if(strip){
  for(const mode of ['7','13','8']){
   for(const variant of ['raw','binary']){
    const img=crop(source,{...strip,tight:true},variant);
    if(!img)continue;
    const result=await recognize(img,mode,{tessedit_char_whitelist:''});
    const value=norm(result.text).match(/^(\d{1,3}(?:[., ]\d{3})+|\d+)\s*(?:dong|vnd|d)?[.;]?$/);
    if(value)readings.push({text:value[1]});
   }
  }
 }
 for(const mode of ['7','13','6']){
  for(const variant of ['raw','binary']){
   const img=crop(source,rect,variant);
   if(!img)continue;
   const result=await recognize(img,mode,{tessedit_char_whitelist:''});
   const value=footerMoneyReading(result.text);
   if(value)readings.push({text:value});
  }
 }
 const values=new Set(readings.map(r=>r.text.replace(/[., ]/g,'')));
 if(values.size!==1)return null;
 const consensus=numericConsensus(readings,{money:true});
 return consensus.ok?Number(consensus.value):null;
}
