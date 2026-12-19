import test from 'node:test';
import assert from 'node:assert/strict';
import {numericBoxes} from '../neurovision-scan.js';

const item = (text, x, y) => ({text, poly: [[x,y],[x+100,y],[x+100,y+20],[x,y+20]]});
test('automatic candidates retain zeros, decimal punctuation and variable lengths in page order', () => {
  const boxes = numericBoxes([item('120,000',300,90),item('01984',300,50),item('007',20,50)],800,600);
  assert.deepEqual(boxes.map(b => b.text), ['007','01984','120,000']);
});
test('labels, ambiguous letters and malformed detector polygons cannot become numeric results', () => {
  const boxes = numericBoxes([item('Ma ATM 00733',0,0),item('00I33',0,40),{text:'00733',poly:[[null,0],[10,0],[10,20],[0,20]]},item('8',1000,40)],800,600);
  assert.deepEqual(boxes, []);
});
test('a joined detector candidate remains literal for pixel boundary checks, without guessing code length', () => {
  assert.equal(numericBoxes([item('007 01984',10,10)],800,600)[0].text, '007 01984');
});
