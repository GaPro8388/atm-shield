import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFieldWorkspace,createFieldSession,createPoint,configureFieldCassettes,
  normalizeCassetteSetup,getFieldDenominations,hasFieldCassetteSetup,hasFieldDenominations,
  setCassetteDenomination,setCassetteCount,confirmKSV,recheckFieldATM,evaluateATM,
  completeFieldATM,closeFieldSession,updatePoint
} from '../field-model.js';

// Deliberately synthetic box order and choices, not the private local template.
const setup=()=>({version:1,options:[[100000],[50000],[200000],[20000,10000]]});
function fixture(config=setup()) {
  const w=createFieldWorkspace();
  const s=createFieldSession(w,{groupId:'G1',day:'2026-12-16',shift:'am',authorization:[{code:'990099',amount:123456789,...(config?{cassetteSetup:config}:{})}]});
  const a=s.atms[0], p=createPoint(w,s.id,{name:'Điểm thử mệnh giá',atmIds:[a.id]});w.role='ksv';
  return {w,s,a,p};
}
test('Local denomination setup fixes single-choice boxes but leaves multi-choice box unselected',()=>{
  const {a}=fixture();assert.equal(hasFieldCassetteSetup(a),true);assert.equal(hasFieldDenominations(a),false);
  assert.deepEqual(getFieldDenominations(a),[100000,50000,200000,null]);
  assert.deepEqual(a.b.counts,[null,null,null,null]);
});
for(const value of [null,{}, {version:2,options:setup().options}, {version:1,options:[[100000]]},
  {version:1,options:[[100000],[50000],[200000],[20000,20000]]},
  {version:1,options:[[100000],[50000],[200000],[12345]]}]) {
  test('Malformed denomination setup is rejected: '+JSON.stringify(value),()=>assert.throws(()=>normalizeCassetteSetup(value)));
}
for(const choice of [20000,10000]) {
  test(`Selected denomination ${choice} is preserved and KSV confirmation never implies full match`,()=>{
    const {w,s,a}=fixture();[11,22,33,44].forEach((n,i)=>setCassetteCount(w,s.id,a.id,i,n));
    assert.throws(()=>confirmKSV(w,s.id,a.id,{attested:true}),/mệnh giá/);
    setCassetteDenomination(w,s.id,a.id,3,choice);
    assert.equal(getFieldDenominations(a)[3],choice);
    assert.equal(a.b.counts[3]*getFieldDenominations(a)[3],44*choice);
    confirmKSV(w,s.id,a.id,{attested:true});
    assert.equal(evaluateATM(a).result,null);assert.ok(a.b.confirmedAt);
    assert.throws(()=>setCassetteDenomination(w,s.id,a.id,3,choice));
    w.role='cbgn';assert.throws(()=>completeFieldATM(w,s.id,a.id,{attested:true}));assert.throws(()=>closeFieldSession(w,s.id));
    const restored=structuredClone(w);assert.equal(getFieldDenominations(restored.sessions[0].atms[0])[3],choice);
  });
}
test('Choice changes do not invent note counts and can be cleared',()=>{
  const {w,s,a}=fixture();setCassetteCount(w,s.id,a.id,3,41);
  setCassetteDenomination(w,s.id,a.id,3,20000);setCassetteDenomination(w,s.id,a.id,3,10000);
  assert.equal(a.b.counts[3],41);setCassetteDenomination(w,s.id,a.id,3,null);
  assert.equal(getFieldDenominations(a)[3],null);assert.equal(hasFieldDenominations(a),false);
});
test('Unconfigured denomination, invalid box and wrong role are blocked',()=>{
  const {w,s,a}=fixture();assert.throws(()=>setCassetteDenomination(w,s.id,a.id,3,500000));
  assert.throws(()=>setCassetteDenomination(w,s.id,a.id,4,20000));
  assert.throws(()=>setCassetteDenomination(w,s.id,a.id,0,50000));
  w.role='cbgn';assert.throws(()=>setCassetteDenomination(w,s.id,a.id,3,20000));
});
test('Recheck clears variable denomination and counts, preserves confirmed KSV snapshot',()=>{
  const {w,s,a}=fixture();setCassetteDenomination(w,s.id,a.id,3,10000);
  [11,22,33,44].forEach((n,i)=>setCassetteCount(w,s.id,a.id,i,n));confirmKSV(w,s.id,a.id,{attested:true});
  const event=w.events.find(e=>e.type==='ksv_confirmed'), snapshot=structuredClone(event);
  recheckFieldATM(w,s.id,a.id,'Kiểm tra lại mệnh giá');
  assert.deepEqual(a.b.counts,[null,null,null,null]);assert.equal(getFieldDenominations(a)[3],null);
  assert.deepEqual(event,snapshot);assert.deepEqual(event.changes.ksv.denominations,[100000,50000,200000,10000]);
});
test('Explicit setup for an older unstarted ATM is snapshotted and audited',()=>{
  const {w,s,a}=fixture(null), config=setup();configureFieldCassettes(w,s.id,a.id,config);config.options[0][0]=50000;
  assert.equal(getFieldDenominations(a)[0],100000);assert.equal(w.events.at(-1).type,'cassette_setup_assigned');
  assert.throws(()=>configureFieldCassettes(w,s.id,a.id,setup()));
});
test('Denomination input locks allocation even after clearing or rechecking',()=>{
  const {w,s,a,p}=fixture();setCassetteDenomination(w,s.id,a.id,3,20000);setCassetteDenomination(w,s.id,a.id,3,null);
  w.role='cbgn';assert.throws(()=>updatePoint(w,s.id,p.id,{name:'Đổi điểm',atmIds:[a.id]}));
  recheckFieldATM(w,s.id,a.id,'Kiểm tra lại');assert.throws(()=>updatePoint(w,s.id,p.id,{name:'Đổi điểm',atmIds:[a.id]}));
});
test('Session setup is snapshotted without modifying the source A amount or caller template',()=>{
  const config=setup(), {a}=fixture(config);config.options[3].push(50000);
  assert.deepEqual(a.cassetteSetup.options[3],[20000,10000]);assert.equal(a.amount,123456789);assert.equal(a.plan,null);
});
