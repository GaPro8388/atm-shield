const alphabet='0123456789.,';
function add(a,b){if(a===-Infinity)return b;if(b===-Infinity)return a;return Math.max(a,b)+Math.log1p(Math.exp(-Math.abs(a-b)));}
export function decodeCTC(frames, classes=13, width=16){
 if(classes!==13||frames.length%classes||!frames.length||!Number.isInteger(width)||width<1)throw Error('Invalid model output');
 let beams=new Map([['',[0,-Infinity]]]);
 for(let i=0;i<frames.length;i+=classes){
  const next=new Map();
  const put=(key,index,value)=>{const a=next.get(key)||[-Infinity,-Infinity];a[index]=add(a[index],value);next.set(key,a);};
  for(const [p,[b,n]] of beams){
   const total=add(b,n);put(p,0,total+frames[i]);
   for(let k=1;k<classes;k++){const ch=alphabet[k-1],v=frames[i+k];if(p.endsWith(ch)){put(p,1,n+v);put(p+ch,1,b+v);}else put(p+ch,1,total+v);}
  }
  beams=new Map([...next].sort((a,b)=>add(...b[1])-add(...a[1])).slice(0,width));
 }
 return beams.keys().next().value;
}
