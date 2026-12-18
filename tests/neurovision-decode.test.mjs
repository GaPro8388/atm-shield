import test from 'node:test';import assert from 'node:assert/strict';import {decodeCTC} from '../neurovision-decode.js';
function frames(labels){return labels.flatMap(k=>Array.from({length:13},(_,i)=>i===k?Math.log(.99):Math.log(.01/12)));}
test('CTC preserves zero and adjacent repeated digits separated by blank',()=>assert.equal(decodeCTC(frames([1,0,1,0,4,0,4])),'0033'));
test('CTC repeated frame without blank is collapsed',()=>assert.equal(decodeCTC(frames([2,2,2,0,11,11,0,1])),'1.0'));
test('CTC rejects invalid output shape',()=>assert.throws(()=>decodeCTC([1,2])));
