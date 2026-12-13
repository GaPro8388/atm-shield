import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAuthorizedAmount, hasFieldPlan, createFieldWorkspace, createFieldSession,
  createPoint, setCassetteCount, selectSack, confirmKSV, evaluateATM, closeFieldSession
} from '../field-model.js';

// Arbitrary synthetic values only; no operational paper or sack mapping.
const base={name:'Phiên thử nhập nguồn A',groupId:'G1',day:'2026-12-15',shift:'am'};
for(const input of [123456789,'123456789','123.456.789','123,456,789','123 456 789']) {
  test(`Authorization money accepts an exact whole amount: ${input}`,()=>assert.equal(parseAuthorizedAmount(input),123456789));
}
for(const input of ['',null,0,-1,'1.23','1,234.567','1e8','-100','100 đồng',1.5,1000000000001]) {
  test(`Authorization rejects missing, ambiguous or invalid money: ${String(input)}`,()=>assert.throws(()=>parseAuthorizedAmount(input)));
}
test('Manual source A is authoritative and is not replaced by the three demo options',()=>{
  const w=createFieldWorkspace();
  const s=createFieldSession(w,{...base,authorization:[{code:'990001',amount:'123.456.789'},{code:'DEMO-CUSTOM',amount:234567891}]});
  assert.deepEqual(s.atms.map(a=>a.amount),[123456789,234567891]);
  assert.equal(s.atms[0].code,'990001');assert.equal(s.atms[0].profileId,null);assert.equal(s.atms[0].plan,null);
  assert.equal(s.authorization[0].sourceMode,'authorization');
});
test('Money equal to a demo total does not silently attach the demo cassette or sack configuration',()=>{
  const w=createFieldWorkspace();const s=createFieldSession(w,{...base,authorization:[{code:'990001',amount:91000000}]});
  assert.equal(hasFieldPlan(s.atms[0]),false);assert.equal(evaluateATM(s.atms[0]).result,null);
});
test('Missing real cassette/sack configuration stays pending and blocks completion',()=>{
  const w=createFieldWorkspace();const s=createFieldSession(w,{...base,authorization:[{code:'990001',amount:123456789}]});const a=s.atms[0];
  createPoint(w,s.id,{name:'Điểm thử',atmIds:[a.id]});
  w.role='ksv';assert.throws(()=>setCassetteCount(w,s.id,a.id,0,100));assert.throws(()=>confirmKSV(w,s.id,a.id,{attested:true}));
  w.role='cbgn';assert.throws(()=>selectSack(w,s.id,a.id,'SIM-A'));
  assert.equal(evaluateATM(a).result,null);assert.throws(()=>closeFieldSession(w,s.id));
});
test('A conflicting explicit amount is never overridden by a demo profile',()=>{
  const w=createFieldWorkspace();assert.throws(()=>createFieldSession(w,{...base,authorization:[{code:'DEMO-CONFLICT',profileId:'SIM-A',amount:123456789}]}));
  assert.equal(w.sessions.length,0);
});
test('A demo plan is not assigned to a numeric code entered from an authorization',()=>{
  const w=createFieldWorkspace();assert.throws(()=>createFieldSession(w,{...base,authorization:[{code:'990001',profileId:'SIM-A',amount:91000000}]}));
});
test('Explicit demo data remains available without changing the legacy workflow',()=>{
  const w=createFieldWorkspace();const s=createFieldSession(w,{...base,authorization:[{code:'DEMO-SAMPLE',profileId:'SIM-A',amount:'91.000.000'}]});
  assert.equal(hasFieldPlan(s.atms[0]),true);assert.equal(s.atms[0].sourceMode,'demo');
});
