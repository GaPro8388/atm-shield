import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateTextSkew,normalizeLighting} from '../document-engine.js';
function textImage(deg){
 const w=600,h=500,gray=new Uint8Array(w*h).fill(238),s=Math.tan(deg*Math.PI/180);
 for(let line=0;line<8;line++)for(let x=60;x<530;x++)if((x+line*7)%23<15){
  const y=Math.round(75+line*43+(x-w/2)*s);
  for(let d=0;d<4;d++)gray[(y+d)*w+x]=24;
 }
 return {gray,w,h};
}
for(const angle of [-5,-2,0,2,5])test('skew '+angle,()=>{
 const {gray,w,h}=textImage(angle),r=estimateTextSkew(gray,w,h);
 assert.ok(Math.abs(r.angle-angle)<=.5,JSON.stringify(r));
});
test('blank image never rotates',()=>assert.equal(estimateTextSkew(new Uint8Array(10000).fill(240),100,100).angle,0));
test('normalizes a shaded background without erasing dark strokes',()=>{
 const w=192,h=192,a=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)a[y*w+x]=x<96?145:230;
 a[50*w+20]=20;a[50*w+170]=20;
 const b=normalizeLighting(a,w,h);
 assert.ok(b[50*w+20]<60 && b[50*w+170]<60);
 assert.ok(Math.abs(b[30*w+20]-b[30*w+170])<=8);
 assert.equal(a[30*w+20],145);
});

import {validPageQuad,pageHomography,projectPagePoint} from '../document-engine.js';
test('perspective map reproduces four source corners',()=>{
 const q=[[.12,.08],[.92,.16],[.81,.95],[.06,.83]],h=pageHomography(q);
 for(const [i,p] of [[0,[0,0]],[1,[1,0]],[2,[1,1]],[3,[0,1]]]){
  const mapped=projectPagePoint(h,...p);
  assert.ok(Math.abs(mapped[0]-q[i][0])<1e-8);
  assert.ok(Math.abs(mapped[1]-q[i][1])<1e-8);
 }
});
test('invalid corner order and cropped sliver blocked',()=>{
 assert.equal(validPageQuad([[0,0],[1,1],[1,0],[0,1]]),false);
 assert.equal(validPageQuad([[0,0],[.2,0],[.2,.2],[0,.2]]),false);
 assert.throws(()=>pageHomography([[0,0],[1,1],[1,0],[0,1]]));
});
