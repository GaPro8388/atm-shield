import test from 'node:test';
import assert from 'node:assert/strict';
import {CONFIG,PROFILES,demoAmount} from '../data.js';
import {
  SACKS,createFieldWorkspace,createFieldSession,createPoint,updatePoint,
  getFieldSession,getFieldATM,setCassetteCount,selectSack,confirmKSV,confirmCBGN,
  evaluateATM,completeFieldATM,recheckFieldATM,aggregatePoint,aggregateSession,closeFieldSession
} from '../field-model.js';

// Entirely fictional catalog. No operational markings, amounts or document data.
const day='2026-12-13';
const authorization=(count=3)=>Array.from({length:count},(_,i)=>({
  code:`DEMO-FIELD-${String(i+1).padStart(3,'0')}`,profileId:PROFILES[i%PROFILES.length].id
}));
function fixture(count=3){
  const workspace=createFieldWorkspace();
  const session=createFieldSession(workspace,{name:'Phiên minh họa',groupId:'G1',day,shift:'am',authorization:authorization(count)});
  return {workspace,session,atms:session.atms};
}
function assigned(count=1){
  const ctx=fixture(count);
  ctx.point=createPoint(ctx.workspace,ctx.session.id,{name:'Điểm minh họa',atmIds:ctx.atms.map(a=>a.id)});
  return ctx;
}
function inputB(ctx,atm,counts=PROFILES.find(p=>p.id===atm.profileId).counts){
  ctx.workspace.role='ksv';
  counts.forEach((n,i)=>setCassetteCount(ctx.workspace,ctx.session.id,atm.id,i,n));
}
function confirmBoth(ctx,atm,{counts,sackId=atm.profileId,cbgnFirst=false}={}){
  const confirmBag=()=>{
    ctx.workspace.role='cbgn';selectSack(ctx.workspace,ctx.session.id,atm.id,sackId);
    confirmCBGN(ctx.workspace,ctx.session.id,atm.id,{attested:true});
  };
  if(cbgnFirst)confirmBag();
  inputB(ctx,atm,counts);confirmKSV(ctx.workspace,ctx.session.id,atm.id,{attested:true});
  if(!cbgnFirst)confirmBag();
}

test('V2 starts empty: no session, point or checklist is generated without demand',()=>{
  const w=createFieldWorkspace();assert.equal(w.schema,2);assert.equal(w.role,'cbgn');
  assert.deepEqual(w.sessions,[]);assert.deepEqual(w.events,[]);assert.equal(w.activeSessionId,null);
});

test('Each ATM has four blank cassette counts but one outer sack selection',()=>{
  const {atms}=fixture();
  for(const a of atms){assert.deepEqual(a.b.counts,[null,null,null,null]);assert.equal(a.b.confirmedAt,null);
    assert.equal(a.c.sackId,null);assert.equal(a.c.confirmedAt,null);assert.equal(a.c.features,undefined);assert.equal(a.pointId,null);}
  assert.equal(SACKS.length,PROFILES.length);
  for(const p of PROFILES)assert.equal(SACKS.find(s=>s.id===p.id).amount,demoAmount(p));
});

test('A session requires nonempty, unique and known fictional authorization rows',()=>{
  const base={name:'Phiên',groupId:'G1',day,shift:'am'};
  for(const rows of [[],[{code:'DEMO-1',profileId:'UNKNOWN'}],
    [{code:'DEMO-1',profileId:'SIM-A'},{code:'DEMO-1',profileId:'SIM-B'}],
    [{code:'NOT-A-DEMO',profileId:'SIM-A'}]]){
    const w=createFieldWorkspace();assert.throws(()=>createFieldSession(w,{...base,authorization:rows}));assert.equal(w.sessions.length,0);
  }
});

test('Groups, working days and AM/PM sessions keep independent ATM and allocation data',()=>{
  const w=createFieldWorkspace();
  const inputs=[['G1',day,'am'],['G1',day,'pm'],['G2',day,'am'],['G1','2026-12-14','am']];
  const sessions=inputs.map(([groupId,day,shift])=>createFieldSession(w,{name:'Phiên minh họa',groupId,day,shift,authorization:authorization(1)}));
  createPoint(w,sessions[0].id,{name:'Điểm riêng',atmIds:[sessions[0].atms[0].id]});
  assert.equal(new Set(sessions.flatMap(s=>s.atms.map(a=>a.id))).size,4);
  assert.equal(sessions[0].points.length,1);
  for(const s of sessions.slice(1)){assert.deepEqual(s.points,[]);assert.equal(s.atms[0].pointId,null);assert.deepEqual(s.atms[0].b.counts,[null,null,null,null]);}
  assert.throws(()=>createFieldSession(w,{name:'Trùng phạm vi',groupId:'G1',day,shift:'am',authorization:authorization(1)}));
  assert.equal(w.sessions.length,4);
});

test('A point accepts one ATM or many ATMs without a one/two-machine limit',()=>{
  const single=assigned(1);assert.equal(single.point.atmIds.length,1);
  const many=assigned(30);assert.equal(many.point.atmIds.length,30);
  assert.ok(many.atms.every(a=>a.pointId===many.point.id));
});

test('Points must be nonempty and contain only unique ATM IDs from their authorization',()=>{
  const ctx=fixture(2);const before=structuredClone(ctx.session);
  for(const atmIds of [[],['unknown'],[ctx.atms[0].id,ctx.atms[0].id]]){
    assert.throws(()=>createPoint(ctx.workspace,ctx.session.id,{name:'Điểm lỗi',atmIds}));
    assert.deepEqual(ctx.session,before);
  }
});

test('One ATM cannot be allocated to two points, or to a point in another session',()=>{
  const ctx=fixture(2);createPoint(ctx.workspace,ctx.session.id,{name:'Điểm 1',atmIds:[ctx.atms[0].id]});
  assert.throws(()=>createPoint(ctx.workspace,ctx.session.id,{name:'Điểm trùng',atmIds:[ctx.atms[0].id,ctx.atms[1].id]}));
  assert.equal(ctx.atms[1].pointId,null,'failed duplicate allocation must not partially allocate another ATM');
  const other=createFieldSession(ctx.workspace,{name:'Phiên khác',groupId:'G2',day,shift:'am',authorization:authorization(1)});
  assert.throws(()=>createPoint(ctx.workspace,other.id,{name:'Sai phiên',atmIds:[ctx.atms[1].id]}));
  assert.equal(other.points.length,0);
});

test('Allocation can be edited before work starts and releases removed ATMs',()=>{
  const ctx=fixture(3);const p=createPoint(ctx.workspace,ctx.session.id,{name:'Điểm 1',atmIds:[ctx.atms[0].id,ctx.atms[1].id]});
  updatePoint(ctx.workspace,ctx.session.id,p.id,{name:'Điểm đổi',atmIds:[ctx.atms[1].id,ctx.atms[2].id]});
  assert.equal(ctx.atms[0].pointId,null);assert.equal(ctx.atms[1].pointId,p.id);assert.equal(ctx.atms[2].pointId,p.id);
  assert.deepEqual(p.atmIds,[ctx.atms[1].id,ctx.atms[2].id]);
  assert.ok(ctx.workspace.events.some(e=>e.pointId===p.id&&e.detail),'allocation changes are audited');
});

test('A draft entry locks point allocation so an ATM cannot silently move mid-inspection',()=>{
  const ctx=assigned(2);inputB(ctx,ctx.atms[0],[null,null,0,null]);ctx.workspace.role='cbgn';
  const before=structuredClone(ctx.point);
  assert.throws(()=>updatePoint(ctx.workspace,ctx.session.id,ctx.point.id,{name:'Điểm',atmIds:[ctx.atms[1].id]}));
  assert.deepEqual(ctx.point,before);
});

test('Opening a recheck must not unlock allocation for a point that already started inspection',()=>{
  const ctx=assigned(2),a=ctx.atms[0];confirmBoth(ctx,a,{sackId:'SIM-B'});
  recheckFieldATM(ctx.workspace,ctx.session.id,a.id,'Kiểm tra lại tại đúng điểm hiện hành');
  assert.deepEqual(a.b.counts,[null,null,null,null]);
  const before=structuredClone(ctx.point);
  assert.throws(()=>updatePoint(ctx.workspace,ctx.session.id,ctx.point.id,{name:'Điểm đổi sau khi làm',atmIds:[ctx.atms[1].id]}));
  assert.deepEqual(ctx.point,before);
});

test('Clearing all current draft counts does not erase the fact that inspection started',()=>{
  const ctx=assigned(2),a=ctx.atms[0];ctx.workspace.role='ksv';
  setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,0);
  setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,null);
  assert.deepEqual(a.b.counts,[null,null,null,null]);ctx.workspace.role='cbgn';
  assert.throws(()=>updatePoint(ctx.workspace,ctx.session.id,ctx.point.id,{name:'Điểm',atmIds:[ctx.atms[1].id]}));
  assert.equal(a.pointId,ctx.point.id);
});

test('An ATM must be allocated before either role can enter or confirm its checklist',()=>{
  const ctx=fixture(1),a=ctx.atms[0];
  ctx.workspace.role='ksv';assert.throws(()=>setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,120));
  assert.throws(()=>confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  ctx.workspace.role='cbgn';assert.throws(()=>selectSack(ctx.workspace,ctx.session.id,a.id,'SIM-A'));
  assert.throws(()=>confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  assert.equal(a.b.confirmedAt,null);assert.equal(a.c.confirmedAt,null);
});

test('KSV confirmation requires four valid count entries and separate per-machine attestation',()=>{
  const ctx=assigned(2),a=ctx.atms[0];inputB(ctx,a,[120,100,null,60]);
  assert.throws(()=>confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  setCassetteCount(ctx.workspace,ctx.session.id,a.id,2,80);
  assert.throws(()=>confirmKSV(ctx.workspace,ctx.session.id,a.id));
  assert.throws(()=>confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:false}));
  confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:true});
  assert.ok(a.b.confirmedAt);assert.equal(ctx.atms[1].b.confirmedAt,null);
});

test('Invalid count edits fail without accepting negatives, fractions, strings or an invalid cassette',()=>{
  const ctx=assigned(),a=ctx.atms[0];ctx.workspace.role='ksv';
  for(const count of [-1,1.5,Infinity,NaN,10001,'120'])assert.throws(()=>setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,count));
  for(const index of [-1,4,1.5])assert.throws(()=>setCassetteCount(ctx.workspace,ctx.session.id,a.id,index,1));
  assert.deepEqual(a.b.counts,[null,null,null,null]);
  setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,0);assert.equal(a.b.counts[0],0);
});

test('CBGN confirms one chosen sack per ATM, not four bag choices or a batch',()=>{
  const ctx=assigned(2),a=ctx.atms[0];
  assert.throws(()=>confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  assert.throws(()=>selectSack(ctx.workspace,ctx.session.id,a.id,'NONEXISTENT'));
  selectSack(ctx.workspace,ctx.session.id,a.id,a.profileId);
  assert.throws(()=>confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:false}));
  confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:true});
  assert.equal(a.c.sackId,'SIM-A');assert.ok(a.c.confirmedAt);assert.equal(ctx.atms[1].c.confirmedAt,null);
});

for(const cbgnFirst of [false,true])test(`Independent results stay hidden until both roles attest (${cbgnFirst?'CBGN':'KSV'} first)`,()=>{
  const ctx=assigned(),a=ctx.atms[0];
  if(cbgnFirst){selectSack(ctx.workspace,ctx.session.id,a.id,a.profileId);confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:true});}
  else{inputB(ctx,a);confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:true});}
  const r=evaluateATM(a);assert.equal(r.result,null);assert.equal(r.status,'in_progress');
  assert.ok(ctx.workspace.events.every(e=>e.result===null&&e.evidence===null),'no intermediate audit exposes monetary comparison or independent source values');
});

test('Correct independent four-cassette entry and one matching outer sack produce matched, not completed',()=>{
  const ctx=assigned(),a=ctx.atms[0];confirmBoth(ctx,a);
  const r=evaluateATM(a);assert.equal(r.status,'matched');assert.equal(r.result.a,r.result.b);assert.equal(r.result.b,r.result.c);
  assert.deepEqual(r.result.cassetteErrors,[]);assert.equal(a.postLoad,null);
  assert.equal(aggregatePoint(ctx.session,ctx.point.id),'in_progress');assert.equal(aggregateSession(ctx.session),'in_progress');
});

test('Wrong outer sack is a red mismatch despite a correct KSV declaration',()=>{
  const ctx=assigned(),a=ctx.atms[0];confirmBoth(ctx,a,{sackId:'SIM-B'});
  const r=evaluateATM(a);assert.equal(r.status,'mismatch');assert.equal(r.result.a,r.result.b);assert.notEqual(r.result.c,r.result.a);
  assert.equal(aggregatePoint(ctx.session,ctx.point.id),'warning');assert.equal(aggregateSession(ctx.session),'warning');
  assert.throws(()=>completeFieldATM(ctx.workspace,ctx.session.id,a.id,{attested:true}));
});

test('Wrong cassette distribution is detected even when total A, B and the sack amount agree',()=>{
  const ctx=assigned(),a=ctx.atms[0];const counts=[...PROFILES[0].counts];counts[0]-=2;counts[1]+=5;
  confirmBoth(ctx,a,{counts});const r=evaluateATM(a);
  assert.equal(r.result.a,r.result.b);assert.equal(r.result.a,r.result.c);assert.equal(r.status,'mismatch');assert.deepEqual(r.result.cassetteErrors,[1,2]);
});

test('One incorrect note reports the actual denomination difference',()=>{
  const ctx=assigned(),a=ctx.atms[0];const counts=[...PROFILES[0].counts];counts[3]++;
  confirmBoth(ctx,a,{counts});const r=evaluateATM(a);assert.equal(r.status,'mismatch');assert.equal(r.result.differences.bMinusA,CONFIG.denominations[3]);
});

test('Unidentified sack remains incomplete and cannot produce an apparently matched result',()=>{
  const ctx=assigned(),a=ctx.atms[0];confirmBoth(ctx,a,{sackId:'unknown'});
  assert.equal(evaluateATM(a).result,null);assert.equal(evaluateATM(a).status,'in_progress');
  assert.throws(()=>completeFieldATM(ctx.workspace,ctx.session.id,a.id,{attested:true}));
});

test('Confirmed roles cannot edit or repeatedly confirm without an explicit recheck',()=>{
  const ctx=assigned(),a=ctx.atms[0];confirmBoth(ctx,a);
  ctx.workspace.role='ksv';assert.throws(()=>setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,1));assert.throws(()=>confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  ctx.workspace.role='cbgn';assert.throws(()=>selectSack(ctx.workspace,ctx.session.id,a.id,'SIM-B'));assert.throws(()=>confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:true}));
});

test('Recheck clears current entries and confirmations but preserves previous mismatch evidence',()=>{
  const ctx=assigned(),a=ctx.atms[0];confirmBoth(ctx,a,{sackId:'SIM-B'});
  const event=ctx.workspace.events.find(e=>e.type==='mismatch');assert.ok(event);
  const before=structuredClone(event),count=ctx.workspace.events.length;
  assert.throws(()=>recheckFieldATM(ctx.workspace,ctx.session.id,a.id,''));
  recheckFieldATM(ctx.workspace,ctx.session.id,a.id,'Chọn lại tải minh họa đúng máy');
  assert.equal(a.revision,2);assert.deepEqual(a.b.counts,[null,null,null,null]);assert.equal(a.c.sackId,null);
  assert.equal(a.b.confirmedAt,null);assert.equal(a.c.confirmedAt,null);assert.equal(a.postLoad,null);
  assert.ok(ctx.workspace.events.length>count);assert.deepEqual(event,before);assert.equal(evaluateATM(a).result,null);
  confirmBoth(ctx,a);assert.equal(evaluateATM(a).status,'matched');assert.deepEqual(event,before);
});

test('A point finishes only after every ATM has its own post-load confirmation',()=>{
  const ctx=assigned(2);for(const a of ctx.atms)confirmBoth(ctx,a);
  assert.throws(()=>completeFieldATM(ctx.workspace,ctx.session.id,ctx.atms[0].id,{attested:false}));
  completeFieldATM(ctx.workspace,ctx.session.id,ctx.atms[0].id,{attested:true});
  assert.equal(evaluateATM(ctx.atms[0]).status,'completed');assert.equal(evaluateATM(ctx.atms[1]).status,'matched');assert.equal(aggregatePoint(ctx.session,ctx.point.id),'in_progress');
  completeFieldATM(ctx.workspace,ctx.session.id,ctx.atms[1].id,{attested:true});assert.equal(aggregatePoint(ctx.session,ctx.point.id),'completed');
});

test('Unallocated ATM blocks session closure even if every existing point is complete',()=>{
  const ctx=fixture(2);const p=createPoint(ctx.workspace,ctx.session.id,{name:'Điểm đầu',atmIds:[ctx.atms[0].id]});
  confirmBoth(ctx,ctx.atms[0]);completeFieldATM(ctx.workspace,ctx.session.id,ctx.atms[0].id,{attested:true});
  assert.equal(aggregatePoint(ctx.session,p.id),'completed');assert.notEqual(aggregateSession(ctx.session),'completed');assert.throws(()=>closeFieldSession(ctx.workspace,ctx.session.id));
});

test('A session supports multiple points and closes only after all authorized ATMs finish',()=>{
  const ctx=fixture(3);
  const p1=createPoint(ctx.workspace,ctx.session.id,{name:'Điểm một máy',atmIds:[ctx.atms[0].id]});
  const p2=createPoint(ctx.workspace,ctx.session.id,{name:'Điểm nhiều máy',atmIds:ctx.atms.slice(1).map(a=>a.id)});
  assert.throws(()=>closeFieldSession(ctx.workspace,ctx.session.id));
  for(const a of ctx.atms){confirmBoth(ctx,a);completeFieldATM(ctx.workspace,ctx.session.id,a.id,{attested:true});}
  assert.equal(aggregatePoint(ctx.session,p1.id),'completed');assert.equal(aggregatePoint(ctx.session,p2.id),'completed');assert.equal(aggregateSession(ctx.session),'completed');
  closeFieldSession(ctx.workspace,ctx.session.id);assert.ok(ctx.session.closedAt);
  assert.throws(()=>recheckFieldATM(ctx.workspace,ctx.session.id,ctx.atms[0].id,'Đã đóng'));
  assert.throws(()=>createPoint(ctx.workspace,ctx.session.id,{name:'Không được tạo thêm',atmIds:[ctx.atms[0].id]}));
});

test('A serialized local draft restores its scope, point assignment and separate role entries',()=>{
  const ctx=assigned(2);inputB(ctx,ctx.atms[0],[120,null,null,null]);ctx.workspace.role='cbgn';selectSack(ctx.workspace,ctx.session.id,ctx.atms[1].id,'SIM-B');
  const restored=JSON.parse(JSON.stringify(ctx.workspace));const s=getFieldSession(restored,ctx.session.id);
  assert.equal(s.groupId,'G1');assert.equal(s.day,day);assert.equal(s.shift,'am');assert.equal(s.points.length,1);
  assert.deepEqual(getFieldATM(restored,s.id,ctx.atms[0].id).b.counts,[120,null,null,null]);
  assert.equal(getFieldATM(restored,s.id,ctx.atms[1].id).c.sackId,'SIM-B');
  assert.equal(evaluateATM(getFieldATM(restored,s.id,ctx.atms[0].id)).result,null);
});

test('Role simulation still enforces each interface responsibility in the domain API',()=>{
  const ctx=assigned(),a=ctx.atms[0];
  ctx.workspace.role='cbgn';assert.throws(()=>setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,120));assert.throws(()=>confirmKSV(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  ctx.workspace.role='ksv';assert.throws(()=>selectSack(ctx.workspace,ctx.session.id,a.id,'SIM-A'));assert.throws(()=>confirmCBGN(ctx.workspace,ctx.session.id,a.id,{attested:true}));
  assert.throws(()=>createPoint(ctx.workspace,ctx.session.id,{name:'Điểm',atmIds:[a.id]}));
  ctx.workspace.role='vault';assert.throws(()=>setCassetteCount(ctx.workspace,ctx.session.id,a.id,0,120));assert.throws(()=>selectSack(ctx.workspace,ctx.session.id,a.id,'SIM-A'));assert.throws(()=>recheckFieldATM(ctx.workspace,ctx.session.id,a.id,'Không được thay vai'));
  assert.throws(()=>createFieldSession(ctx.workspace,{name:'Phiên',groupId:'G2',day,shift:'am',authorization:authorization(1)}));
});
