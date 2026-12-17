import test from 'node:test';
import assert from 'node:assert/strict';
import {segmentInk,codeListConsensus} from '../code-strip.js';
test('pixel segmentation groups disconnected digit strokes by gaps, not fixed ID length',()=>{
 const w=260,h=40,p=new Uint8Array(w*h).fill(225);
 for(const left of [15,25,35,90,100,110,120,200,210,220]){
  for(let y=8;y<30;y++)for(let x=left;x<left+6;x++)p[y*w+x]=15;
 }
 const boxes=segmentInk(p,w,h);
 assert.equal(boxes.length,3);assert.deepEqual(boxes.map(b=>b.width),[26,36,26]);
});
test('strict list agreement retains zeros, rejects extra and substituted IDs',()=>{
 assert.deepEqual(codeListConsensus([['007','52'],['007','52']]),['007','52']);
 assert.equal(codeListConsensus([['007'],['07']]),null);
 assert.equal(codeListConsensus([['007'],['007','8']]),null);
 assert.equal(codeListConsensus([['007'],[]]),null);
});
