import {decodeCTC} from './neurovision-decode.js';
import {locateNumericRegions} from './neurovision-scan.js?v=nv-auto-1';

const $ = id => document.getElementById(id);
const file = $('nv-file'), camera = $('nv-camera'), photo = $('nv-photo'), box = $('nv-box');
const run = $('nv-run'), reset = $('nv-reset'), readRegion = $('nv-read-region'), manual = $('nv-manual');
const canvas = $('nv-input'), status = $('nv-status'), out = $('nv-result');
let url = null, first = null, region = null, busy = false, loaded = false, session = null, ort = null;
const message = s => { status.textContent = s; };

function controls() {
  run.disabled = busy || !loaded;
  readRegion.disabled = busy || !region || !manual.checked;
  reset.disabled = busy || !loaded || !manual.checked;
  for (const input of [file, camera, manual, $('nv-clear')]) input.disabled = busy;
  $('nv-image').classList.toggle('nv-selecting', loaded && manual.checked);
  $('nv-progress').hidden = !busy;
}
function unselect() {
  first = null; region = null; box.style.display = 'none'; out.textContent = '—'; controls();
}
function clearResults() {
  $('nv-rows').replaceChildren(); $('nv-boxes').replaceChildren(); $('nv-results').hidden = true;
}
function clear() {
  loaded = false;
  if (url) URL.revokeObjectURL(url);
  url = null; photo.removeAttribute('src'); file.value = ''; camera.value = '';
  manual.checked = false; $('nv-advanced').open = false; $('nv-photo-panel').hidden = true;
  clearResults(); unselect(); canvas.getContext('2d').clearRect(0, 0, 256, 32); message('Chưa chọn ảnh.');
}
function choose(input) {
  const selected = input.files[0];
  if (!selected) return;
  if (selected.size > 20 * 1024 * 1024 || !selected.type.startsWith('image/')) {
    input.value = ''; message('Chọn ảnh tối đa 20 MB.'); return;
  }
  clear();
  url = URL.createObjectURL(selected); photo.src = url;
  $('nv-photo-panel').hidden = false; message('Đang mở ảnh…');
}
file.onchange = () => choose(file); camera.onchange = () => choose(camera);
photo.onload = () => { loaded = true; controls(); message('Ảnh đã sẵn sàng. Bấm Nhận diện ảnh.'); };
photo.onerror = () => { clear(); message('Không mở được ảnh. Chọn ảnh khác.'); };
manual.onchange = () => { unselect(); message(manual.checked ? 'Chạm hai góc đối diện của một vùng số.' : 'Bấm Nhận diện ảnh để tự tìm vùng số.'); };
photo.onclick = e => {
  if (busy || !loaded || !manual.checked) return;
  const r = photo.getBoundingClientRect();
  const p = {x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))};
  if (!first) { unselect(); first = p; message('Chạm góc đối diện.'); return; }
  const x = Math.min(first.x, p.x), y = Math.min(first.y, p.y), w = Math.abs(first.x - p.x), h = Math.abs(first.y - p.y);
  first = null;
  if (w * photo.naturalWidth < 6 || h * photo.naturalHeight < 6) { message('Vùng quá nhỏ. Khoanh lại.'); return; }
  region = {x, y, w, h};
  Object.assign(box.style, {display: 'block', left: (100 * x) + '%', top: (100 * y) + '%', width: (100 * w) + '%', height: (100 * h) + '%'});
  message('Đã chọn vùng. Bấm Đọc vùng đã chọn.'); controls();
};
reset.onclick = () => { unselect(); message('Chạm hai góc đối diện của một vùng số.'); };
$('nv-clear').onclick = clear;

function prepare(selected) {
  const {x, y, w, h} = selected, sw = Math.max(1, Math.round(w * photo.naturalWidth)), sh = Math.max(1, Math.round(h * photo.naturalHeight));
  const scale = Math.min(1, 1024 / sw, 256 / sh), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
  const cx = c.getContext('2d', {willReadFrequently: true}); cx.fillStyle = 'white'; cx.fillRect(0, 0, c.width, c.height);
  cx.drawImage(photo, Math.round(x * photo.naturalWidth), Math.round(y * photo.naturalHeight), sw, sh, 0, 0, c.width, c.height);
  const pixels = cx.getImageData(0, 0, c.width, c.height).data;
  let l = c.width, t = c.height, r = -1, b = -1;
  for (let yy = 0; yy < c.height; yy++) for (let xx = 0; xx < c.width; xx++) {
    const i = (yy * c.width + xx) * 4;
    if (.299 * pixels[i] + .587 * pixels[i + 1] + .114 * pixels[i + 2] < 150) { l = Math.min(l, xx); r = Math.max(r, xx); t = Math.min(t, yy); b = Math.max(b, yy); }
  }
  if (r < l || b < t) throw Error('Không tìm thấy nét số đủ rõ.');
  const iw = r - l + 1, ih = b - t + 1, k = Math.min(18 / ih, 240 / iw);
  const ctx = canvas.getContext('2d', {willReadFrequently: true}); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 256, 32);
  ctx.drawImage(c, l, t, iw, ih, 6, 6, Math.max(1, Math.round(iw * k)), Math.max(1, Math.round(ih * k)));
  const data = ctx.getImageData(0, 0, 256, 32).data, gray = new Float32Array(256 * 32);
  for (let i = 0; i < gray.length; i++) gray[i] = (.299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2]) / 255;
  return gray;
}
async function read(selected) {
  const gray = prepare(selected);
  if (!session) {
    ort = await import('./vendor/neurovision/ort.wasm.min.mjs');
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL('./vendor/vision/wasm/', location.href).href;
    session = await ort.InferenceSession.create(new URL('./vendor/neurovision/neurovision.onnx', location.href).href, {executionProviders: ['wasm']});
  }
  const logits = (await session.run({image: new ort.Tensor('float32', gray, [1, 1, 32, 256])})).log_probs;
  if (logits.dims.join(',') !== '64,1,13' || !logits.data.every(Number.isFinite)) throw Error('Kết quả mô hình không hợp lệ.');
  return decodeCTC(logits.data);
}
async function findRegions() {
  // Bound the page canvas and release the detector before loading V4.
  if (session) { await session.release(); session = null; }
  const scale = Math.min(1, 2000 / Math.max(photo.naturalWidth, photo.naturalHeight), Math.sqrt(3e6 / (photo.naturalWidth * photo.naturalHeight)));
  const page = document.createElement('canvas');
  page.width = Math.max(1, Math.round(photo.naturalWidth * scale)); page.height = Math.max(1, Math.round(photo.naturalHeight * scale));
  page.getContext('2d').drawImage(photo, 0, 0, page.width, page.height);
  const {createVisionEngine} = await import('./vendor/vision/engine.js');
  const engine = await createVisionEngine();
  try {
    const [result] = await engine.predict(page, {textDetLimitType: 'max', textDetLimitSideLen: 2000, textDetMaxSideLimit: 2400, textRecScoreThresh: .5});
    return locateNumericRegions(page, result.items);
  } finally { await engine.dispose(); page.width = 1; page.height = 1; }
}
function addResult(selected, value, issue = '') {
  const tr = document.createElement('tr'), imageCell = tr.insertCell(), valueCell = tr.insertCell();
  const crop = document.createElement('canvas');
  const w = Math.max(1, Math.round(selected.w * photo.naturalWidth)), h = Math.max(1, Math.round(selected.h * photo.naturalHeight));
  const scale = Math.min(1, 260 / w, 96 / h); crop.width = Math.max(1, Math.round(w * scale)); crop.height = Math.max(1, Math.round(h * scale));
  crop.setAttribute('aria-label', 'Vùng số ' + ($('nv-rows').rows.length + 1));
  crop.getContext('2d').drawImage(photo, Math.round(selected.x * photo.naturalWidth), Math.round(selected.y * photo.naturalHeight), w, h, 0, 0, crop.width, crop.height);
  imageCell.append(crop);
  const agrees = !issue && value && value === selected.expected;
  tr.dataset.nvState = agrees ? 'unverified' : value ? 'conflict' : 'unreadable';
  const text = document.createElement('span'); text.dataset.nvNumber = ''; text.textContent = agrees ? value : value ? 'Cần soát' : 'Chưa đọc được'; valueCell.append(text);
  const note = document.createElement('small');
  if (value && !agrees) { const raw = document.createElement('small'); raw.dataset.nvRaw = ''; raw.textContent = 'V4 đọc: ' + value; valueCell.append(raw); }
  note.textContent = issue || (agrees ? 'Cần soát ảnh gốc' : 'Hai lượt đọc khác nhau · sửa vùng đọc'); valueCell.append(note);
  $('nv-rows').append(tr); $('nv-results').hidden = false;
  const marker = document.createElement('span');
  Object.assign(marker.style, {left: (100 * selected.x) + '%', top: (100 * selected.y) + '%', width: (100 * selected.w) + '%', height: (100 * selected.h) + '%'});
  $('nv-boxes').append(marker);
}
run.onclick = async () => {
  if (busy || !loaded) return;
  busy = true; manual.checked = false; unselect(); clearResults(); controls();
  try {
    message('Đang tìm các vùng số trên ảnh… Lần đầu cần tải bộ nhận diện.');
    const regions = await findRegions();
    if (!regions.length) { message('Chưa tìm thấy vùng số. Thử ảnh rõ hơn hoặc mở Sửa vùng đọc.'); return; }
    let unread = 0;
    for (const [i, selected] of regions.entries()) {
      message('Đang đọc vùng số ' + (i + 1) + '/' + regions.length + '…');
      if (selected.expected === null) { addResult(selected, '', 'Chưa tách rõ các cụm số · sửa vùng đọc'); unread++; continue; }
      try { const value = await read(selected); addResult(selected, value); if (!value || value !== selected.expected) unread++; }
      catch (e) { addResult(selected, '', e.message); unread++; }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    message('Đã xử lý ' + regions.length + ' vùng số.' + (unread ? ' Có ' + unread + ' vùng cần kiểm tra thêm.' : '') + ' Soát lại ảnh gốc; kết quả chưa xác minh.');
  } catch (e) { message('Chưa nhận diện được: ' + e.message); }
  finally { busy = false; controls(); }
};
readRegion.onclick = async () => {
  if (busy || !region || !manual.checked) return;
  busy = true; controls(); out.textContent = '—'; message('Đang đọc vùng đã chọn…');
  try { out.textContent = (await read(region)) || 'Chưa đọc được'; message('Đã đọc vùng đã chọn. Soát lại ảnh gốc.'); }
  catch (e) { message('Chưa đọc được: ' + e.message); }
  finally { busy = false; controls(); }
};
controls();
