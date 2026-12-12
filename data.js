// FICTIONAL public demonstration data. Not an operational bank/bag convention.
export const CONFIG = Object.freeze({id:'SIM-4',name:'Cơ cấu giả lập 4 cassette',denominations:[500000,200000,100000,50000]});
export const SHAPES = ['Trăng khuyết','Ngôi sao','Lục giác','Đám mây'];
export const COLORS = ['Tím oải hương','Xanh bạc hà','Cam đào'];
export const PATTERNS = ['Kẻ chéo','Chấm bi','Ô vuông'];
export const PROFILES = [
  {id:'SIM-A',counts:[120,100,80,60],color:COLORS[0],pattern:PATTERNS[0]},
  {id:'SIM-B',counts:[100,120,100,80],color:COLORS[1],pattern:PATTERNS[1]},
  {id:'SIM-C',counts:[80,140,120,100],color:COLORS[2],pattern:PATTERNS[2]}
];
export const BAGS = PROFILES.flatMap(p=>p.counts.map((count,i)=>({id:`${p.id}-${i+1}`,color:p.color,shape:SHAPES[i],pattern:p.pattern,denomination:CONFIG.denominations[i],count})));
export const demoAmount = p => p.counts.reduce((sum,n,i)=>sum+n*CONFIG.denominations[i],0);
export const emptyFeatures = () => CONFIG.denominations.map(()=>({color:'',shape:'',pattern:''}));
export const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function makeATM(code,amount){return {id:uid(),code,amount,configId:CONFIG.id,b:{counts:[null,null,null,null],confirmedAt:null},c:{features:emptyFeatures(),confirmedAt:null},postLoad:null,revision:1};}
export function makeSession(name,withDemo=false){return {id:uid(),name,createdAt:new Date().toISOString(),atms:withDemo?PROFILES.map((p,i)=>makeATM(`DEMO-ATM-00${i+1}`,demoAmount(p))):[]};}
export function initialWorkspace(){const session=makeSession('Phiên trải nghiệm 01',true);return {schema:1,activeSessionId:session.id,sessions:[session],events:[],role:'vault',theme:'light'};}
