import {inkRuns} from './browser-vision.js?v=vision-web-4';

// The detector supplies locations. V4 reads source pixels; detector text
// never replaces its output. A disagreement stays visible for review.
export function numericBoxes(items, width, height) {
  const boxes = [];
  for (const item of items || []) {
    const text = String(item?.text || '').trim();
    if (!/^\d[\d.,]*(?:\s+\d[\d.,]*)*$/.test(text) || !Array.isArray(item.poly) || item.poly.length !== 4) continue;
    if (item.poly.some(p => !Array.isArray(p) || p.length !== 2 || p.some(v => !Number.isFinite(v)))) continue;
    const xs = item.poly.map(p => p[0]), ys = item.poly.map(p => p[1]);
    const left = Math.max(0, Math.floor(Math.min(...xs))), right = Math.min(width, Math.ceil(Math.max(...xs)));
    const top = Math.max(0, Math.floor(Math.min(...ys))), bottom = Math.min(height, Math.ceil(Math.max(...ys)));
    if (right - left < 3 || bottom - top < 3) continue;
    boxes.push({left, right, top, bottom, text});
  }
  return boxes.sort((a, b) => Math.abs(a.top - b.top) < Math.min(a.bottom - a.top, b.bottom - b.top) * .5 ? a.left - b.left : a.top - b.top);
}

export function locateNumericRegions(canvas, items) {
  const regions = [];
  for (const box of numericBoxes(items, canvas.width, canvas.height)) {
    const words = box.text.split(/\s+/), w = box.right - box.left, h = box.bottom - box.top;
    let parts = [{...box, expected: words.length === 1 ? box.text : null}];
    if (words.length > 1) {
      const data = canvas.getContext('2d', {willReadFrequently: true}).getImageData(box.left, box.top, w, h).data;
      const columns = new Uint32Array(w);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (.299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2] < 150) columns[x]++;
      }
      const runs = inkRuns(columns, h);
      if (runs.length === words.length) parts = runs.map(([left, right], i) => ({...box, left: box.left + left, right: box.left + right, expected: words[i]}));
    }
    for (const part of parts) {
      const pad = Math.max(2, Math.round(h * .16));
      const x = Math.max(0, part.left - pad), y = Math.max(0, part.top - pad);
      const right = Math.min(canvas.width, part.right + pad), bottom = Math.min(canvas.height, part.bottom + pad);
      regions.push({x: x / canvas.width, y: y / canvas.height, w: (right - x) / canvas.width, h: (bottom - y) / canvas.height, expected: part.expected});
    }
  }
  if (regions.length > 120) throw Error('Ảnh có quá nhiều vùng số. Chọn ảnh chỉ có phần cần đọc.');
  return regions;
}
