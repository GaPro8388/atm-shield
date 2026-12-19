import { money } from './core.js';
import {
  SACKS, parseAuthorizedAmount, hasFieldPlan, hasFieldCassetteSetup, getFieldDenominations,
  normalizeCassetteSetup, configureFieldCassettes, setCassetteDenomination,
  createFieldWorkspace, createFieldSession, createPoint, updatePoint,
  getFieldSession, getFieldATM, setCassetteCount, selectSack, confirmKSV,
  confirmCBGN, completeFieldATM, recheckFieldATM, evaluateATM,
  aggregatePoint, aggregateSession, closeFieldSession
} from './field-model.js?v=vision-web-4';
import { readFieldState, writeFieldState } from './field-store.js';
import { openAuthorizationScanner } from './ocr-ui.js?v=vision-web-4';

const $ = selector => document.querySelector(selector);
const main = $('#field-main');
const dialog = $('#field-dialog');
// Optional amounts supplied only by the loopback preview server. No operational
// presets or bag rules are embedded in the public bundle.
const localAmounts = (() => {
  try {
    const value = JSON.parse(document.querySelector('#field-local-presets')?.textContent || '{}');
    return [...new Set((value.amounts || []).filter(n => Number.isSafeInteger(n) && n > 0 && n <= 1e12))];
  } catch { return []; }
})();
const localCassetteSetup = (() => {
  try {
    const value=JSON.parse(document.querySelector('#field-local-presets')?.textContent || '{}');
    return normalizeCassetteSetup(value.cassetteSetup);
  } catch { return null; }
})();
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const statusLabels = { unstarted:'Chưa thực hiện', in_progress:'Đang thực hiện', warning:'Có cảnh báo', mismatch:'Sai lệch', matched:'Đã khớp checklist', completed:'Hoàn thành' };
const eventLabels = { cassette_setup_assigned:'Áp dụng mệnh giá bốn hộp', session_created:'Tạo phiên', point_created:'Tạo điểm và phân bổ máy', point_updated:'Sửa phân bổ', ksv_confirmed:'KSV xác nhận', cbgn_confirmed:'CBGN xác nhận tải', matched:'Đối chiếu khớp', mismatch:'Sai lệch · dừng nạp', recheck:'Mở lần kiểm tra lại', completed:'Xác nhận sau nạp', session_closed:'Kết thúc phiên' };
const roleLabels = { ksv:'KSV', cbgn:'CBGN', vault:'Trực kho' };
const paths = {
  home:'m3 11 9-8 9 8 M5 10v11h14V10 M9 21v-7h6v7',
  sessions:'m12 2 10 6-10 6L2 8Z M2 12l10 6 10-6 M2 16l10 6 10-6',
  points:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  monitor:'M3 4h18v13H3Z M8 21h8 M12 17v4 M6 13l4-4 4 2 4-4',
  history:'M3 5v5h5 M3 10a9 9 0 1 1 1 8 M12 7v5l4 2',
  plus:'M12 4v16 M4 12h16', check:'m5 12 4 4L19 6',
  lock:'M6 10h12v11H6Z M8 10V6a4 4 0 0 1 8 0v4',
  back:'m14 5-7 7 7 7 M7 12h14', next:'m10 5 7 7-7 7 M17 12H3',
  ksv:'M5 3h14v18H5Z M8 7h8 M8 11h2 M14 11h2 M8 15h2 M14 15h2',
  cbgn:'M8 7V5a4 4 0 0 1 8 0v2 M5 7h14l2 14H3Z',
  moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  sun:'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  alert:'m12 3 10 18H2Z M12 9v5 M12 17v1', close:'m6 6 12 12 M6 18 18 6'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.points}"/></svg>`;

// Illustrations are fictional symbols. No real sack marking convention is used.
function sackArt(sack = null) {
  const color = sack?.color || '#8293aa';
  const symbol = sack?.symbol === 'moon'
    ? '<path d="M83 59a14 14 0 1 0 16 20 16 16 0 0 1-16-20Z" fill="white"/>'
    : sack?.symbol === 'star'
      ? '<path d="m88 55 5 10 12 2-9 8 2 12-10-6-10 6 2-12-9-8 12-2Z" fill="white"/>'
      : sack?.symbol === 'cloud'
        ? '<path d="M75 81a9 9 0 0 1 0-18 14 14 0 0 1 25 0 9 9 0 0 1 0 18Z" fill="white"/>'
        : '<path d="M76 62h24v26H76Z M82 58v8 M94 58v8" fill="none" stroke="white" stroke-width="3"/>';
  return `<svg viewBox="0 0 170 150" role="img" aria-label="${sack ? esc(sack.label) + ' · tải minh họa' : 'Một tải có quai xách chứa bốn cassette'}"><ellipse cx="88" cy="137" rx="56" ry="7" fill="#142c5215"/><path d="M64 33V19c0-14 43-14 43 0v14" fill="none" stroke="${color}" stroke-width="9"/><path d="m42 37 22-10 65 9-1 87-25 12-65-10Z" fill="${color}"/><path d="m103 47 26-11-1 87-25 12Z" fill="#142c52" opacity=".2"/><path d="m42 37 61 10 26-11-65-9Z" fill="white" opacity=".18"/><path d="m49 45 46 8v69l-48-7Z" fill="white" opacity=".08"/>${symbol}</svg>`;
}

let state, revision = 0, screen = 'home', pointId = null, atmId = null;
let busy = false, saveQueue = Promise.resolve(), pendingWrites = 0, toastTimer, waitingWorker, offlineReady = false;
let offlineRetryTimer, offlineRetryCount = 0;
let monitorGroup = 'all', monitorDay = '', monitorShift = 'all';

const session = () => state.sessions.find(item => item.id === state.activeSessionId) || null;
const point = () => session()?.points.find(item => item.id === pointId) || null;
const atm = () => session()?.atms.find(item => item.id === atmId) || null;
const pointATMs = (s, id) => s.atms.filter(item => item.pointId === id);
const dateLabel = value => value ? value.split('-').reverse().join('/') : '';
const dateTime = value => new Date(value).toLocaleString('vi-VN', { hour:'2-digit', minute:'2-digit', day:'2-digit', month:'2-digit' });
const today = () => {
  const parts = new Intl.DateTimeFormat('en', { timeZone:'Asia/Ho_Chi_Minh', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
  const value = type => parts.find(part => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
};
const badge = status => `<span class="field-status ${status}">${statusLabels[status]}</span>`;
const started = a => a.startedAt || a.revision > 1 || a.b.counts.some(value => value !== null) || a.c.sackId || a.b.confirmedAt || a.c.confirmedAt || a.postLoad;

function toast(message) {
  $('#field-toast').textContent = message;
  $('#field-toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#field-toast').classList.remove('visible'), 4500);
}

function persist() {
  const snapshot = structuredClone(state);
  pendingWrites++;
  if ($('#field-save-status')) $('#field-save-status').textContent = 'Đang lưu trên thiết bị…';
  const task = saveQueue.catch(() => {}).then(async () => {
    revision = await writeFieldState(snapshot, revision);
    $('#field-storage-error').hidden = true;
  });
  saveQueue = task;
  return task.then(() => {
    if ($('#field-save-status')) $('#field-save-status').textContent = 'Đã lưu trên thiết bị';
  }).catch(error => {
    $('#field-storage-error').hidden = false;
    $('#field-storage-error').textContent = 'Chưa lưu được: ' + error.message;
    throw error;
  }).finally(() => { pendingWrites--; });
}

async function mutate(action) {
  if (busy) return false;
  busy = true;
  const before = structuredClone(state);
  const blocked = [...document.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')];
  blocked.forEach(element => { element.disabled = true; });
  try {
    action();
    await persist();
    render();
    return true;
  } catch (error) {
    state = before;
    render();
    toast(error.message);
    return false;
  } finally {
    busy = false;
    blocked.forEach(element => { if (element.isConnected) element.disabled = false; });
  }
}

function go(next) {
  screen = next;
  pointId = null;
  atmId = null;
  render();
  window.scrollTo({ top:0, behavior:'auto' });
}

function contextPicker() {
  if (!state.sessions.length) return '';
  return `<div class="field-context"><label for="field-session">Phiên đang thao tác<select id="field-session">${state.sessions.map(s => `<option value="${esc(s.id)}" ${s.id === state.activeSessionId ? 'selected' : ''}>${esc(s.name)} · Nhóm ${s.groupId.slice(1)} · ${dateLabel(s.day)} · ${s.shift === 'am' ? 'Sáng' : 'Chiều'}</option>`).join('')}</select></label>${session() ? `<div class="field-scope"><span>Kho VBB · Minh họa</span><span>Nhóm ${session().groupId.slice(1)}</span><span>${dateLabel(session().day)} · ${session().shift === 'am' ? 'Phiên sáng' : 'Phiên chiều'}</span><span>${session().closedAt ? 'Đã kết thúc' : 'Phiên đang mở'}</span></div>` : ''}</div>`;
}

function empty(title, description, action = '', actionLabel = '') {
  return `<section class="field-empty">${icon('points')}<h2>${title}</h2><p>${description}</p>${action ? `<button class="button" data-field-action="${action}">${actionLabel}</button>` : ''}</section>`;
}

function fieldStats(s) {
  const all = s?.atms || [], statuses = all.map(a => evaluateATM(a).status);
  return `<div class="stats"><div class="stat"><strong>${all.length.toString().padStart(2,'0')}</strong><span>Máy trong phiên</span></div><div class="stat green"><strong>${statuses.filter(v => v === 'completed').length.toString().padStart(2,'0')}</strong><span>Đã hoàn thành</span></div><div class="stat orange"><strong>${all.filter(a => !a.pointId).length.toString().padStart(2,'0')}</strong><span>Chưa phân điểm</span></div><div class="stat red"><strong>${statuses.filter(v => v === 'mismatch').length.toString().padStart(2,'0')}</strong><span>Sai lệch</span></div></div>`;
}

function home() {
  return `<button class="button success full ocr-home" id="field-home-scan" data-field-action="scan-authorization">${icon('ksv')}Quét giấy ủy quyền</button><p class="note">Đầu ngày: quét giấy → soát danh sách ATM và số tiền → tạo phiên.</p><div class="field-heading"><div><div class="field-kicker">MỘT ĐIỂM · NHIỀU MÁY · KIỂM SOÁT RIÊNG</div><h1>Đúng tải, đúng máy.<br>Rõ từng điểm nạp.</h1><p>Chọn điểm và máy ATM trước khi kiểm soát. Mỗi máy dùng một tải chứa đủ bốn cassette.</p></div><div class="field-home-art">${sackArt()}</div></div>${contextPicker()}${fieldStats(session())}<div class="field-home-cards"><button class="feature purple" data-field-action="role-ksv">${icon('ksv')}<strong>Giao diện KSV</strong><small>Nhập bốn cassette của từng máy</small></button><button class="feature blue" data-field-action="role-cbgn">${icon('cbgn')}<strong>Giao diện CBGN</strong><small>Chọn một tải tại điểm nạp</small></button></div><div class="actions"><button class="button" data-field-action="new-session">${icon('plus')}Tạo phiên tiếp quỹ</button><button class="button secondary" data-field-action="points">${icon('points')}Điểm tiếp quỹ</button></div><div class="field-principle">${sackArt()}<div><strong>1 máy ATM = 4 cassette = 1 tải</strong><p>CBGN chọn tải cho đúng máy tại điểm nạp. Hai vai xác nhận độc lập; không gợi ý số tiền trên các mẫu tải.</p></div></div><section class="panel field-test-reset" aria-labelledby="field-test-title"><div><h2 id="field-test-title">Công cụ kiểm thử</h2><p class="note">Làm sạch các phiên V2 trên thiết bị này để quét và thử lại từ đầu.</p></div><button type="button" id="field-reset-test" class="button danger" data-field-action="reset-test-data" ${state.sessions.length||state.events.length?'':'disabled'}>Làm sạch dữ liệu test</button></section><details class="field-details"><summary>Phạm vi của giao diện thử nghiệm</summary><p>Ba mẫu tải có hình Trăng, Sao, Mây là dữ liệu hư cấu. Không sử dụng quy ước nhận diện thật. Kết quả chỉ đối chiếu dữ liệu nhập, không xác minh tiền vật lý trong tải. Chuyển vai là mô phỏng tại một thiết bị, chưa có xác thực hoặc đồng bộ nhiều thiết bị.</p><p><a href="./index.html">Mở bản V1 / OCR và lịch sử cũ</a>. Dữ liệu V1 được giữ riêng; giao diện này không tự chuyển đổi hay ghi đè lịch sử cũ.</p></details>`;
}

function sessionList() {
  return `<div class="field-heading"><div><div class="field-kicker">KHO VBB · 5 NHÓM MINH HỌA</div><h1>Phiên tiếp quỹ</h1><p>Chỉ tạo phiên khi có danh sách máy cần nạp.</p></div>${state.role === 'cbgn' ? '<button class="button small" data-field-action="new-session">+ Tạo phiên</button>' : ''}</div>${state.sessions.length ? `<div class="field-card-grid">${state.sessions.map(s => `<article class="field-point"><div class="field-point-head"><h2>${esc(s.name)}</h2>${badge(aggregateSession(s))}</div><p class="field-point-count">Nhóm ${s.groupId.slice(1)} · ${dateLabel(s.day)} · ${s.shift === 'am' ? 'Sáng' : 'Chiều'}</p><div class="field-code-list"><span>${s.atms.length} máy</span><span>${s.points.length} điểm nạp</span><span>${s.closedAt ? 'Đã kết thúc phiên' : 'Đang mở'}</span></div><div class="actions"><button class="button secondary" data-field-action="select-session" data-id="${esc(s.id)}">Mở danh sách điểm</button></div></article>`).join('')}</div>` : empty('Chưa có phiên tiếp quỹ', 'CBGN chọn nhóm, ngày, buổi và xác nhận danh sách máy trên ủy quyền để khởi tạo phiên.', state.role === 'cbgn' ? 'new-session' : 'role-cbgn', state.role === 'cbgn' ? 'Tạo phiên đầu tiên' : 'Chuyển giao diện CBGN')}`;
}

function authorizationView(s) {
  if(state.role==='ksv')return '';
  const total=s.authorization.reduce((sum,row)=>sum+row.amount,0);
  return `<details class="field-details" id="field-authorization-list" ${s.points.length ? '' : 'open'}><summary>Danh sách máy từ ủy quyền · ${s.authorization.length} máy</summary><div class="table-wrap"><table><thead><tr><th>Mã ATM</th><th>Số tiền ủy quyền (VND)</th></tr></thead><tbody>${s.authorization.map(row=>`<tr><td>${esc(row.code)}</td><td>${money(row.amount)}</td></tr>`).join('')}</tbody><tfoot><tr><th>TỔNG CỘNG</th><td>${money(total)}</td></tr></tfoot></table></div></details>`;
}

function pointList() {
  const s = session();
  if (!s) return sessionList();
  const unallocated = s.atms.filter(a => !a.pointId);
  const completed = aggregateSession(s) === 'completed';
  return `<div class="field-heading"><div><div class="field-kicker">BƯỚC 1 · CHỌN ĐIỂM NẠP</div><h1>Điểm tiếp quỹ</h1><p>Mỗi điểm có ít nhất một máy. Chọn điểm để mở checklist từng ATM.</p></div>${state.role === 'cbgn' && !s.closedAt ? '<button class="button small" data-field-action="new-point">+ Tạo điểm</button>' : ''}</div>${contextPicker()}${authorizationView(s)}${unallocated.length ? `<div class="field-unallocated"><strong>${unallocated.length} máy chưa phân bổ điểm</strong><p>${unallocated.map(a => esc(a.code)).join(' · ')}</p>${state.role === 'cbgn' && !s.closedAt ? '<button class="button small secondary" data-field-action="new-point">Phân bổ vào điểm nạp</button>' : '<p>CBGN cần tạo điểm trước khi KSV kiểm soát.</p>'}</div>` : ''}${s.points.length ? `<div class="field-card-grid">${s.points.map(p => { const members = pointATMs(s,p.id); return `<article class="field-point" data-point="${esc(p.id)}"><div class="field-point-head"><h2>${esc(p.name)}</h2>${badge(aggregatePoint(s,p.id))}</div><p class="field-point-count">${members.length} máy · ${members.filter(a => a.postLoad).length} hoàn thành</p><div class="field-code-list">${members.map(a => `<span>${esc(a.code)}</span>`).join('')}</div><div class="actions"><button class="button" data-field-action="open-point" data-id="${esc(p.id)}">Mở điểm nạp</button>${state.role === 'cbgn' && !s.closedAt && !members.some(started) ? `<button class="button secondary" data-field-action="edit-point" data-id="${esc(p.id)}">Sửa phân bổ</button>` : ''}</div></article>`; }).join('')}</div>` : empty('Tạo điểm nạp đầu tiên', 'Chọn một hoặc nhiều máy từ danh sách ủy quyền. Máy đã phân điểm sẽ không xuất hiện trong danh sách chưa phân bổ.', state.role === 'cbgn' ? 'new-point' : '', 'Tạo điểm tiếp quỹ')}${state.role === 'cbgn' ? `<section class="panel"><h3>${s.closedAt ? 'Phiên đã kết thúc' : 'Kết thúc phiên'}</h3><p class="note">${s.closedAt ? 'Các checklist và lịch sử được giữ để tra cứu.' : completed ? 'Tất cả máy đã hoàn thành sau nạp. CBGN có thể kết thúc phiên.' : 'Cần phân bổ toàn bộ máy và hoàn thành xác nhận sau nạp của từng máy.'}</p>${!s.closedAt ? `<button class="button success" data-field-action="close-session" ${completed ? '' : 'disabled'}>Kết thúc phiên</button>` : ''}</section>` : ''}`;
}

function pointDetail() {
  const s = session(), p = point();
  if (!s || !p) return pointList();
  const members = pointATMs(s,p.id);
  return `<button class="back" data-field-action="points">${icon('back')}Tất cả điểm nạp</button><div class="field-heading"><div><div class="field-kicker">BƯỚC 2 · CHỌN MÁY ATM</div><h1>${esc(p.name)}</h1><p>${members.length} máy tại điểm này · Mỗi máy một checklist riêng.</p></div>${badge(aggregatePoint(s,p.id))}</div>${contextPicker()}<div class="field-card-grid">${members.map(a => { const e = evaluateATM(a);return `<article class="field-point" data-field-atm="${esc(a.code)}"><div class="field-point-head"><h2>${esc(a.code)}</h2>${badge(e.status)}</div><div class="checks"><span class="${a.b.confirmedAt ? 'done' : ''}"><i></i>KSV</span><span class="${a.c.confirmedAt ? 'done' : ''}"><i></i>CBGN · 1 tải</span><span class="${a.postLoad ? 'done' : ''}"><i></i>Sau nạp</span></div><p class="note">${s.closedAt ? 'Phiên đã kết thúc · chỉ xem' : state.role === 'ksv' ? 'Nhập số tờ bốn cassette của máy này.' : state.role === 'cbgn' ? 'Chọn tải đang nạp cho đúng mã máy.' : 'Theo dõi tiến độ xác nhận của hai vai.'}</p><button class="button full ${e.status === 'mismatch' ? 'danger' : 'secondary'}" data-field-action="open-atm" data-id="${esc(a.id)}">${e.status === 'completed' || s.closedAt ? 'Xem checklist' : 'Kiểm soát máy này'}</button></article>`; }).join('')}</div>`;
}

function resultView(a) {
  const evaluated = evaluateATM(a), r = evaluated.result;
  if (!r) return `<aside class="result pending" data-field-result="pending"><h2>Chưa kết luận khớp</h2><p>${evaluated.issues.map(esc).join('<br>')}</p><div class="lock-note">${icon('lock')}Chưa mở dữ liệu kiểm soát của vai còn lại.</div></aside>`;
  const matched = ['matched','completed'].includes(evaluated.status);
  return `<aside class="result ${matched ? 'matched' : 'mismatch'}" data-field-result="${evaluated.status}"><h2>${evaluated.status === 'completed' ? 'Đã hoàn thành máy' : matched ? 'Dữ liệu A / B / C khớp' : 'DỪNG NẠP · Có sai lệch'}</h2><p>${matched ? 'Kết quả đối chiếu dữ liệu giả lập. Không xác minh tiền thực tế bên trong tải.' : 'Đối chiếu lại đúng máy, bốn cassette và tải đang chọn.'}</p>${state.role !== 'cbgn' ? `<div class="result-numbers"><div><span>A · Ủy quyền</span><strong>${money(r.a)}</strong></div><div><span>B · KSV</span><strong>${money(r.b)}</strong></div><div><span>C · Tải danh định</span><strong>${money(r.c)}</strong></div></div>` : '<p>Phần chọn tải không hiển thị bảng quy đổi đặc điểm thành tiền.</p>'}${!matched ? `<div class="diff">${state.role !== 'cbgn' ? `B − A: <strong>${money(r.differences.bMinusA)}</strong><br>C − A: <strong>${money(r.differences.cMinusA)}</strong><br>` : ''}${r.cassetteErrors.length ? `KSV cần kiểm tra hộp: <strong>${r.cassetteErrors.join(', ')}</strong>. Phân bổ cassette được so với cấu hình A đã duyệt.<br>` : ''}${r.c !== r.a ? 'Tải được chọn chưa phù hợp máy này.' : ''}</div>` : ''}${a.postLoad ? `<p>Sau nạp: ${dateTime(a.postLoad)}</p>` : ''}</aside>`;
}

function bTotal(a) {
  const denominations=getFieldDenominations(a);
  return a.b.counts.every(value => Number.isInteger(value) && value >= 0 && value <= 10000) && denominations.every(Boolean)
    ? money(a.b.counts.reduce((sum,value,i) => sum + value * denominations[i],0))
    : 'Chưa đủ bốn hộp';
}

function ksvView(a) {
  if (!hasFieldCassetteSetup(a)) return `<section class="panel"><div class="role-heading"><strong>KSV · Bốn cassette</strong><span class="role-chip">NGUỒN B</span></div><div class="lock-note">${icon('lock')}Chưa có cấu hình mệnh giá bốn cassette cho máy này.</div>${localCassetteSetup && !session().closedAt && !started(a) ? '<button class="button secondary full" data-field-action="configure-cassettes">Áp dụng cấu hình mệnh giá cục bộ</button>' : ''}<p class="note">Nguồn A được giữ nguyên theo giấy ủy quyền. Không tự dùng cơ cấu minh họa để thay thế.</p></section>`;
  const locked = Boolean(a.b.confirmedAt || session().closedAt);
  const denominations=getFieldDenominations(a);
  const denominationCell=(value,i)=>{
    const choices=a.cassetteSetup?.options[i];
    return choices?.length>1 ? `<select data-field-denomination="${i}" aria-label="Mệnh giá cassette ${i+1}" required ${locked?'disabled':''}><option value="">Chọn mệnh giá</option>${choices.map(n=>`<option value="${n}" ${value===n?'selected':''}>${new Intl.NumberFormat('vi-VN').format(n)}</option>`).join('')}</select>` : new Intl.NumberFormat('vi-VN').format(value);
  };
  return `<section class="panel"><div class="role-heading"><strong>KSV · Bốn cassette</strong><span class="role-chip">NGUỒN B</span></div>
    <p class="note">Nhập số tờ đã kiểm soát của đúng máy đang mở. ${hasFieldPlan(a)?'Mệnh giá lấy từ cấu hình minh họa.':'Chọn mệnh giá hộp có nhiều lựa chọn theo cassette thực tế; không suy ra từ tổng tiền ủy quyền.'}</p>
    ${!hasFieldPlan(a)?'<div class="lock-note">Chưa có số tờ chuẩn từng hộp và đầy đủ cấu hình tải. Có thể lưu xác nhận KSV; chưa kết luận cơ cấu khớp hoặc hoàn thành máy.</div>':''}
    <form data-field-form="ksv"><div class="table-wrap"><table class="cassette-table"><thead><tr><th>Hộp</th><th>Mệnh giá</th><th>Số tờ</th><th>Thành tiền</th></tr></thead><tbody>${denominations.map((value,i)=>`<tr><td>C${i+1}</td><td>${denominationCell(value,i)}</td><td><input id="field-count-${i}" data-field-count="${i}" aria-label="Số tờ cassette ${i+1}" inputmode="numeric" pattern="[0-9]+" maxlength="5" autocomplete="off" required value="${a.b.counts[i] ?? ''}" ${locked?'disabled':''}></td><td id="field-line-${i}">${a.b.counts[i]===null||!value?'—':money(a.b.counts[i]*value)}</td></tr>`).join('')}</tbody></table></div>
    <div class="field-b-total"><small>Tổng KSV nhập</small><strong id="field-b-total">${bTotal(a)}</strong></div>
    ${locked?`<div class="field-confirmed">${icon('check')}<div><strong>${a.b.confirmedAt?'KSV đã xác nhận riêng máy này':'Phiên đã kết thúc'}</strong><p>${a.b.confirmedAt?dateTime(a.b.confirmedAt):'Chỉ xem dữ liệu lưu.'}</p></div></div>`:`<label class="check-label"><input id="field-b-agree" type="checkbox" required><span>Tôi đã kiểm soát độc lập đủ bốn cassette cho máy <strong>${esc(a.code)}</strong> tại <strong>${esc(point().name)}</strong>.</span></label><p id="field-form-error" class="form-error" role="alert"></p><button class="button success full" type="submit">Xác nhận KSV · ${esc(a.code)}</button>`}<p class="note" id="field-save-status">Đã lưu trên thiết bị</p></form></section>`;
}

function cbgnView(a) {
  if (!hasFieldPlan(a)) return `<section class="panel"><div class="role-heading"><strong>CBGN · Một tải cho máy</strong><span class="role-chip">NGUỒN C</span></div><div class="field-sack-intro">${sackArt()}<div><strong>${esc(a.code)} · ${esc(point().name)}</strong><p>Một tải chứa đủ bốn cassette.</p></div></div><div class="lock-note">${icon('lock')}Chưa có quy ước nhận diện tải được cấu hình cho nguồn A này. Không dùng các mẫu Trăng/Sao/Mây để suy ra cơ cấu tiền trên giấy.</div><p class="note">Máy giữ trạng thái chờ kiểm tra; chưa cho xác nhận hoàn thành.</p></section>`;
  const locked = Boolean(a.c.confirmedAt || session().closedAt);
  return `<section class="panel"><div class="role-heading"><strong>CBGN · Chọn một tải</strong><span class="role-chip">NGUỒN C</span></div><div class="field-sack-intro">${sackArt()}<div><strong>Một tải chứa đủ bốn cassette</strong><p>Quan sát tải đang nạp cho <strong>${esc(a.code)}</strong> tại <strong>${esc(point().name)}</strong>. Chỉ chọn một mẫu bên dưới.</p></div></div><form data-field-form="cbgn"><div class="field-sack-options" role="radiogroup" aria-label="Chọn một tải cho ATM">${SACKS.map(sack => `<label class="field-sack-option"><input type="radio" name="field-sack" value="${sack.id}" ${a.c.sackId === sack.id ? 'checked' : ''} ${locked ? 'disabled' : ''} required>${sackArt(sack)}<strong>${esc(sack.label)}</strong><small>Mẫu minh họa</small></label>`).join('')}</div><label class="field-unknown"><input type="radio" name="field-sack" value="unknown" ${a.c.sackId === 'unknown' ? 'checked' : ''} ${locked ? 'disabled' : ''} required>Không xác định được tải</label><p class="field-selection-note">Dấu hình trên tải chỉ minh họa cơ cấu danh định của cả tải. Không có quy ước nhận diện thật trong bản công khai.</p>${locked ? `<div class="field-confirmed">${icon('check')}<div><strong>${a.c.confirmedAt ? 'CBGN đã xác nhận một tải cho máy này' : 'Phiên đã kết thúc'}</strong><p>${a.c.confirmedAt ? dateTime(a.c.confirmedAt) : 'Chỉ xem dữ liệu lưu.'}</p></div></div>` : `<label class="check-label"><input id="field-c-agree" type="checkbox" required><span>Tôi đã đối chiếu đúng <strong>máy ${esc(a.code)}</strong> và tải đang chọn tại điểm nạp này.</span></label><p id="field-form-error" class="form-error" role="alert"></p><button class="button success full" type="submit">Xác nhận CBGN · ${esc(a.code)}</button>`}<p class="note" id="field-save-status">Đã lưu trên thiết bị</p></form>${evaluateATM(a).status === 'matched' && !session().closedAt ? `<form data-field-form="post-load" class="field-details"><h3>Xác nhận sau nạp</h3><label class="check-label"><input id="field-post-agree" type="checkbox" required><span>Tôi xác nhận đã đối chiếu lại sau thao tác nạp mô phỏng của riêng máy <strong>${esc(a.code)}</strong>.</span></label><button class="button success full" type="submit">Hoàn thành máy ${esc(a.code)}</button></form>` : ''}</section>`;
}

function vaultView(a) {
  return `<section class="panel"><div class="role-heading"><strong>Trực kho · Theo dõi</strong><span class="role-chip">MÔ PHỎNG</span></div><p class="note">${esc(point().name)} · ${esc(a.code)}</p><div class="sum-line"><span>A · Số tiền theo ủy quyền</span><strong>${money(a.amount)}</strong></div><div class="field-inline-state ${a.b.confirmedAt ? 'done' : ''}">${icon(a.b.confirmedAt ? 'check' : 'lock')}KSV ${a.b.confirmedAt ? 'đã xác nhận' : 'chưa xác nhận'}</div><div class="field-inline-state ${a.c.confirmedAt ? 'done' : ''}">${icon(a.c.confirmedAt ? 'check' : 'lock')}CBGN ${a.c.confirmedAt ? 'đã xác nhận một tải' : 'chưa xác nhận tải'}</div><div class="field-inline-state ${a.postLoad ? 'done' : ''}">${icon(a.postLoad ? 'check' : 'lock')}${a.postLoad ? 'Đã xác nhận sau nạp' : 'Chưa hoàn thành sau nạp'}</div><p class="note">Dữ liệu trên thiết bị này. Trực kho không nhập thay checklist của hai vai.</p></section>`;
}

function machineView() {
  const a = atm(), p = point(), s = session();
  if (!a || !p || a.pointId !== p.id) { atmId = null; return pointDetail(); }
  const members = pointATMs(s,p.id), position = members.findIndex(item => item.id === a.id);
  return `<button class="back" data-field-action="back-to-point">${icon('back')}${esc(p.name)} · ${members.length} máy</button><div class="field-atm-context"><div><small>ĐIỂM NẠP: ${esc(p.name)}</small><h1>${esc(a.code)}</h1><p>${roleLabels[state.role]} · Lần kiểm tra ${a.revision} · ${s.closedAt ? 'Phiên đã kết thúc' : 'Checklist riêng máy này'}</p></div>${icon(state.role === 'ksv' ? 'ksv' : 'cbgn')}</div><div class="field-machine-stepper"><button class="button secondary small" data-field-action="step-atm" data-step="-1" ${position === 0 ? 'disabled' : ''}>${icon('back')}Máy trước</button><span>Máy ${position+1} / ${members.length}</span><button class="button secondary small" data-field-action="step-atm" data-step="1" ${position === members.length-1 ? 'disabled' : ''}>Máy tiếp${icon('next')}</button></div><div class="field-machine-grid"><div>${state.role === 'ksv' ? ksvView(a) : state.role === 'cbgn' ? cbgnView(a) : vaultView(a)}${!s.closedAt && state.role !== 'vault' && started(a) ? '<button class="button secondary" data-field-action="recheck">Mở kiểm tra lại máy này</button>' : ''}</div><div class="field-result-column">${resultView(a)}<p class="note">Chọn máy tiếp không xác nhận máy hiện tại. Mỗi ATM cần đủ xác nhận độc lập và bước sau nạp.</p></div></div><div class="section-title"><h2>Lịch sử máy này</h2><small>${badge(evaluateATM(a).status)}</small></div>${eventList(state.events.filter(e => e.sessionId === s.id && e.atmId === a.id).slice(-10))}`;
}

function eventList(events) {
  return events.length ? `<div class="timeline">${[...events].reverse().map(event => `<article class="event ${event.type === 'mismatch' ? 'mismatch' : ''}"><strong>${event.code ? esc(event.code) + ' · ' : ''}${eventLabels[event.type] || 'Cập nhật kiểm soát'}</strong><small>${dateTime(event.at)} · ${roleLabels[event.role] || 'Mô phỏng'}${event.revision ? ' · Lần ' + event.revision : ''}</small><p>${esc(event.detail)}</p>${event.type === 'mismatch' && event.result && state.role !== 'cbgn' ? `<p>B − A: ${money(event.result.differences.bMinusA)} · C − A: ${money(event.result.differences.cMinusA)}</p>` : ''}</article>`).join('')}</div>` : '<div class="empty">Chưa có sự kiện kiểm soát.</div>';
}

function historyView() {
  return `<div class="field-heading"><div><div class="field-kicker">DẤU VẾT THEO PHIÊN</div><h1>Lịch sử xử lý</h1><p>Giữ lại phân bổ, xác nhận và các lần sai lệch trước khi kiểm tra lại.</p></div></div>${contextPicker()}${eventList(state.events.filter(e => !session() || e.sessionId === session().id))}`;
}

function monitorView() {
  const filtered = state.sessions.filter(s => (monitorGroup === 'all' || s.groupId === monitorGroup) && (!monitorDay || s.day === monitorDay) && (monitorShift === 'all' || s.shift === monitorShift));
  const all = filtered.flatMap(s => s.atms);
  return `<div class="field-heading"><div><div class="field-kicker">TRỰC KHO MÔ PHỎNG</div><h1>Giám sát điểm nạp</h1><p>Chỉ phản ánh dữ liệu trên thiết bị hiện tại.</p></div></div><div class="panel field-form-grid"><label class="form-field">Nhóm<select id="field-filter-group"><option value="all">Tất cả 5 nhóm</option>${[1,2,3,4,5].map(n => `<option value="G${n}" ${monitorGroup === 'G'+n ? 'selected' : ''}>Nhóm ${n}</option>`).join('')}</select></label><label class="form-field">Ngày<input id="field-filter-day" type="date" value="${monitorDay}"></label><label class="form-field">Buổi<select id="field-filter-shift"><option value="all">Cả sáng và chiều</option><option value="am" ${monitorShift === 'am' ? 'selected' : ''}>Sáng</option><option value="pm" ${monitorShift === 'pm' ? 'selected' : ''}>Chiều</option></select></label></div><div class="field-alert-count"><span>${filtered.length} phiên phát sinh</span><span>${all.length} máy</span><span>${all.filter(a => a.postLoad).length} hoàn thành</span><span>${filtered.reduce((n,s) => n+s.points.length,0)} điểm nạp</span><span>${all.filter(a => ['mismatch'].includes(evaluateATM(a).status) || a.c.sackId === 'unknown').length} cảnh báo</span></div><div class="field-card-grid">${filtered.map(s => `<article class="field-point"><div class="field-point-head"><h2>${esc(s.name)}</h2>${badge(aggregateSession(s))}</div><p class="field-point-count">Nhóm ${s.groupId.slice(1)} · ${dateLabel(s.day)} · ${s.shift === 'am' ? 'Sáng' : 'Chiều'}</p><div class="field-code-list"><span>${s.points.length} điểm</span><span>${s.atms.length} máy</span><span>${s.atms.filter(a => a.postLoad).length} hoàn thành</span></div><div class="actions"><button class="button secondary" data-field-action="select-session" data-id="${esc(s.id)}">Xem điểm và máy</button></div></article>`).join('') || empty('Chưa có phiên theo bộ lọc', 'Không tự tạo phiên sáng hoặc chiều khi chưa có nhu cầu.')}</div>`;
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  $('#field-theme').innerHTML = icon(state.theme === 'dark' ? 'sun' : 'moon');
  document.querySelectorAll('[data-field-role]').forEach(button => {
    const active = button.dataset.fieldRole === state.role;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  });
  const navLabels = { home:'Trang chủ', sessions:'Phiên', points:'Điểm nạp', monitor:'Giám sát', history:'Lịch sử' };
  document.querySelectorAll('[data-field-nav]').forEach(button => {
    const key = button.dataset.fieldNav;
    button.innerHTML = icon(key) + `<span>${navLabels[key]}</span>`;
    button.classList.toggle('active',key === screen);
    button.setAttribute('aria-current',key === screen ? 'page' : 'false');
  });
  main.innerHTML = atmId ? machineView() : pointId ? pointDetail() : ({ home, sessions:sessionList, points:pointList, monitor:monitorView, history:historyView }[screen] || home)();
  bind();
}

function showDialog(title,body) {
  $('#field-dialog-content').innerHTML = `<div class="dialog-head"><h2>${title}</h2><button type="button" data-field-action="close-dialog" aria-label="Đóng">×</button></div><div class="dialog-body">${body}</div>`;
  dialog.showModal();
}

function newSessionDialog() {
  if (state.role !== 'cbgn') { toast('Chuyển sang giao diện CBGN để tạo phiên.'); return; }
  showDialog('Tạo phiên từ giấy ủy quyền', `<form id="field-session-form"><div class="field-form-grid">
    <label class="form-field span-two">Tên phiên<input name="name" value="Phiên tiếp quỹ" maxlength="80" required></label>
    <label class="form-field">Nhóm ATM<select name="group">${[1,2,3,4,5].map(n=>`<option value="G${n}">Nhóm ${n}</option>`).join('')}</select></label>
    <label class="form-field">Ngày làm việc<input name="day" type="date" value="${today()}" required></label>
    <label class="form-field">Buổi<select name="shift"><option value="am">Phiên sáng</option><option value="pm">Phiên chiều</option></select></label></div>
    <p class="note">Đầu ngày, quét giấy ủy quyền để lấy danh sách ATM và số tiền từng máy. Soát mã máy, số máy và tổng tiền rồi xác nhận tạo phiên; không cần nhập lại danh sách.</p>
    <button class="button success full ocr-home" type="button" id="field-scan-auth">Quét giấy ủy quyền</button>
    <details id="field-manual-auth" class="field-details"><summary>Nhập tay dự phòng / dữ liệu minh họa</summary><fieldset id="field-manual-fields" class="field-manual-fields" disabled>
    <p class="note">Chỉ nhập theo giấy gốc khi không quét được. Không nhập thành tiền của cả nhóm vào một máy.</p>
    ${localAmounts.length ? `<p class="note">Có ${localAmounts.length} cơ cấu tổng tiền từ giấy ủy quyền trong danh mục riêng trên máy này. Chọn cho từng ATM; một tải chứa bốn cassette. Chưa có bảng mệnh giá và số tờ từng hộp thì chưa thể kết luận khớp.</p>` : ''}
    <div class="table-wrap"><table class="field-auth-table"><thead><tr><th>Mã ATM</th><th>Số tiền ủy quyền (VND)</th><th></th></tr></thead><tbody id="field-auth-rows"></tbody><tfoot><tr><th colspan="3" id="field-auth-total">Chưa có số tiền</th></tr></tfoot></table></div>
    <div class="actions"><button class="button secondary small" type="button" id="field-add-auth">+ Thêm máy</button><button class="button secondary small" type="button" id="field-demo-auth">Nạp dữ liệu minh họa</button></div>
    <label class="check-label"><input id="field-a-agree" type="checkbox" required><span>Tôi đã đối chiếu từng mã ATM và số tiền với giấy ủy quyền. Hai vai vẫn phải kiểm soát riêng từng máy.</span></label>
    <button class="button secondary full" type="submit">Xác nhận & tạo phiên</button></fieldset></details><p id="field-dialog-error" class="form-error" role="alert"></p></form>`);
  const form=$('#field-session-form');
  const manual=$('#field-manual-auth'),manualFields=$('#field-manual-fields');
  manual.ontoggle=()=>{manualFields.disabled=!manual.open;};
  const sessionOptions=()=>({name:form.elements.name.value,groupId:form.elements.group.value,day:form.elements.day.value,shift:form.elements.shift.value});
  const saveSession=async options=>{
    // Validate before queuing the save; a failed save keeps the OCR review open.
    createFieldSession(structuredClone(state),options);
    if(!await mutate(()=>{createFieldSession(state,options);screen='points';pointId=null;atmId=null;})) {
      throw Error('Phiên chưa được lưu. Kiểm tra thông báo lưu trữ rồi thử lại.');
    }
  };
  $('#field-scan-auth').onclick=()=>{
    for(const key of ['name','group','day','shift'])if(!form.elements[key].reportValidity())return;
    // Do not replace a manually entered list without an explicit new session.
    if([...$('#field-auth-rows').rows].some(row=>row.querySelector('[data-auth-code]').value||row.querySelector('[data-auth-amount]').value)) {
      $('#field-dialog-error').textContent='Danh sách nhập tay đang có dữ liệu. Hoàn tất danh sách này hoặc mở lại Tạo phiên để quét giấy.';return;
    }
    const options=sessionOptions();
    openAuthorizationScanner({dialog,modal:showDialog,sessionName:options.name,maxNameLength:80,
      title:'Quét ủy quyền · Tạo phiên tiếp quỹ',importLabel:'Xác nhận & tạo phiên',
      importSession:async({name,rows})=>{
        const authorization=rows.map(row=>({code:row.code,amount:row.amount,...(localCassetteSetup ? {cassetteSetup:localCassetteSetup} : {})}));
        await saveSession({...options,name,authorization});
      }
    });
  };
  let counter = 0;
  const updateTotal = () => {
    const rows=[...$('#field-auth-rows').rows];let total=0,complete=rows.length>0;
    for (const row of rows) {
      const input=row.querySelector('[data-auth-amount]');
      try { total+=parseAuthorizedAmount(input.value);input.setCustomValidity(''); }
      catch(error) { complete=false;input.setCustomValidity(error.message); }
    }
    $('#field-auth-total').textContent=`${rows.length} máy · ${complete ? 'TỔNG CỘNG: '+money(total) : 'Chưa nhập đủ số tiền hợp lệ'}`;
    $('#field-a-agree').checked=false;
  };
  const addRow = (sample=null) => {
    const row=document.createElement('tr');counter++;
    if(sample)row.dataset.profileId=sample.id;
    row.innerHTML=`<td><input aria-label="Mã ATM ${counter}" data-auth-code value="${sample ? 'DEMO-ATM-'+String(counter).padStart(3,'0') : ''}" placeholder="Mã máy trên giấy" required pattern="(?:DEMO-(?:[A-Z0-9]|-){1,24}|[0-9]{1,12})" maxlength="29"></td><td>${localAmounts.length ? `<select data-auth-structure aria-label="Cơ cấu tiền máy ${counter}"><option value="">Chọn cơ cấu theo ủy quyền</option>${localAmounts.map(n=>`<option value="${n}">${money(n)} / máy</option>`).join('')}<option value="custom">Số tiền khác — nhập bên dưới</option></select>` : ''}<input data-auth-amount aria-label="Số tiền ủy quyền máy ${counter}" inputmode="numeric" autocomplete="off" placeholder="Nhập theo ủy quyền" value="${sample ? new Intl.NumberFormat('vi-VN').format(sample.amount) : ''}" required maxlength="22"></td><td><button class="icon-button" type="button" aria-label="Bỏ máy khỏi ủy quyền">×</button></td>`;
    const code=row.querySelector('[data-auth-code]'), amount=row.querySelector('[data-auth-amount]');
    const structure=row.querySelector('[data-auth-structure]');
    const syncStructure=()=>{
      if (!structure) return;
      let n;try { n=parseAuthorizedAmount(amount.value); } catch { /* Incomplete manual entry. */ }
      structure.value=localAmounts.includes(n) ? String(n) : amount.value ? 'custom' : '';
    };
    amount.oninput=()=>{delete row.dataset.profileId;syncStructure();updateTotal();};
    if (structure) structure.onchange=()=>{
      delete row.dataset.profileId;
      amount.value=localAmounts.includes(Number(structure.value)) ? new Intl.NumberFormat('vi-VN').format(Number(structure.value)) : '';
      updateTotal();
      if(structure.value==='custom')amount.focus();
    };
    syncStructure();
    code.oninput=()=>{if(!code.value.startsWith('DEMO-'))delete row.dataset.profileId;$('#field-a-agree').checked=false;};
    row.querySelector('button').onclick=()=>{row.remove();updateTotal();};
    $('#field-auth-rows').append(row);updateTotal();
  };
  addRow();
  $('#field-add-auth').onclick=()=>addRow();
  $('#field-demo-auth').onclick=()=>{
    if([...$('#field-auth-rows').rows].some(row=>row.querySelector('[data-auth-code]').value||row.querySelector('[data-auth-amount]').value)) {toast('Danh sách đang có dữ liệu. Tạo phiên riêng nếu muốn thử bộ minh họa.');return;}
    $('#field-auth-rows').replaceChildren();counter=0;SACKS.forEach(sack=>addRow(sack));
  };
  $('#field-session-form').onsubmit=async event=>{
    event.preventDefault();
    if(!$('#field-manual-auth').open){$('#field-scan-auth').click();return;}
    try {
      const authorization=[...$('#field-auth-rows').rows].map(row=>({code:row.querySelector('[data-auth-code]').value.trim(),amount:parseAuthorizedAmount(row.querySelector('[data-auth-amount]').value),profileId:row.dataset.profileId||null,...(!row.dataset.profileId && localCassetteSetup ? {cassetteSetup:localCassetteSetup} : {})}));
      await saveSession({...sessionOptions(),authorization});
      dialog.close();
    } catch(error) {$('#field-dialog-error').textContent=error.message;}
  };
}

async function beginAuthorizationScan() {
  if(state.role!=='cbgn' && !await mutate(()=>{state.role='cbgn';}))return;
  newSessionDialog();
}

function pointDialog(editId = null) {
  const s = session();
  if (!s || state.role !== 'cbgn' || s.closedAt) { toast('CBGN tạo và phân bổ điểm trong phiên đang mở.'); return; }
  const p = s.points.find(item => item.id === editId);
  const available = s.atms.filter(a => !a.pointId || a.pointId === p?.id);
  showDialog(p ? 'Sửa phân bổ điểm nạp' : 'Tạo điểm tiếp quỹ',`<form id="field-point-form"><label class="form-field">Tên điểm nạp<input id="field-point-name" maxlength="80" value="${esc(p?.name || 'Điểm '+String(s.points.length+1).padStart(2,'0'))}" required></label><p class="note">Chọn ít nhất một máy. Mỗi máy chỉ thuộc một điểm trong phiên; không tự suy đoán địa chỉ.</p><div class="field-allocate-list">${available.map(a => `<label><input type="checkbox" name="point-atm" value="${a.id}" ${a.pointId === p?.id ? 'checked' : ''}><span><strong>${esc(a.code)}</strong><small>Trong danh sách ủy quyền của phiên</small></span><span class="field-allocate-amount">${money(a.amount)}</span></label>`).join('') || '<p class="note">Toàn bộ máy đã phân bổ vào điểm khác.</p>'}</div><p id="field-dialog-error" class="form-error" role="alert"></p><button class="button full" type="submit">${p ? 'Lưu phân bổ điểm' : 'Tạo điểm và phân bổ máy'}</button></form>`);
  $('#field-point-form').onsubmit = async event => {
    event.preventDefault();
    const options = { name:$('#field-point-name').value, atmIds:[...dialog.querySelectorAll('[name="point-atm"]:checked')].map(input => input.value) };
    try {
      if (p) updatePoint(structuredClone(state),s.id,p.id,options);else createPoint(structuredClone(state),s.id,options);
      const ok = await mutate(() => { if (p) updatePoint(state,s.id,p.id,options);else createPoint(state,s.id,options); });
      if (ok) dialog.close();
    } catch (error) { $('#field-dialog-error').textContent = error.message; }
  };
}

function bind() {
  if ($('#field-session')) $('#field-session').onchange = event => mutate(() => { state.activeSessionId = event.target.value;pointId = null;atmId = null; });
  if ($('#field-filter-group')) $('#field-filter-group').onchange = event => { monitorGroup = event.target.value;render(); };
  if ($('#field-filter-day')) $('#field-filter-day').onchange = event => { monitorDay = event.target.value;render(); };
  if ($('#field-filter-shift')) $('#field-filter-shift').onchange = event => { monitorShift = event.target.value;render(); };
  main.querySelectorAll('[data-field-count]').forEach(input => {
    input.oninput = () => {
      if (busy) return;
      const index = Number(input.dataset.fieldCount), raw = input.value.trim();
      const value = raw === '' ? null : /^\d+$/.test(raw) ? Number(raw) : NaN;
      try {
        setCassetteCount(state,session().id,atm().id,index,value);
        input.setCustomValidity('');
        const denomination=getFieldDenominations(atm())[index];
        $('#field-line-'+index).textContent = value === null || !denomination ? '—' : money(value*denomination);
        if ($('#field-b-agree')) $('#field-b-agree').checked=false;
        $('#field-b-total').textContent = bTotal(atm());
        if ($('#field-form-error')) $('#field-form-error').textContent = '';
        persist().catch(() => {});
      } catch (error) {
        // An invalid replacement must not silently retain an older valid count
        // when the operator changes role, leaves this page, or reloads.
        setCassetteCount(state,session().id,atm().id,index,null);
        persist().catch(() => {});
        input.setCustomValidity(error.message);
        $('#field-line-'+index).textContent = '—';
        if ($('#field-b-agree')) $('#field-b-agree').checked=false;
        $('#field-b-total').textContent = 'Kiểm tra số tờ';
        if ($('#field-form-error')) $('#field-form-error').textContent = error.message;
      }
    };
  });
  main.querySelectorAll('[data-field-denomination]').forEach(input=>{
    input.onchange=()=>{
      if(busy)return;
      const index=Number(input.dataset.fieldDenomination);
      try {
        setCassetteDenomination(state,session().id,atm().id,index,input.value?Number(input.value):null);
        if($('#field-b-agree'))$('#field-b-agree').checked=false;
        const denomination=getFieldDenominations(atm())[index], count=atm().b.counts[index];
        $('#field-line-'+index).textContent=count===null||!denomination?'—':money(count*denomination);
        $('#field-b-total').textContent=bTotal(atm());
        if($('#field-form-error'))$('#field-form-error').textContent='';
        persist().catch(()=>{});
      } catch(error){input.value=getFieldDenominations(atm())[index]||'';toast(error.message);}
    };
  });
  main.querySelectorAll('[name="field-sack"]').forEach(input => {
    input.onchange = () => {
      if (busy) return;
      try { selectSack(state,session().id,atm().id,input.value);persist().catch(() => {}); }
      catch (error) { toast(error.message); }
    };
  });
  main.querySelectorAll('[data-field-form]').forEach(form => {
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || !form.checkValidity()) return;
      const action = { ksv:confirmKSV, cbgn:confirmCBGN, 'post-load':completeFieldATM }[form.dataset.fieldForm];
      const attested = Boolean(form.querySelector('input[type="checkbox"]:checked'));
      try {
        action(structuredClone(state),session().id,atm().id,{ attested });
        await mutate(() => action(state,session().id,atm().id,{ attested }));
      } catch (error) {
        const field = form.querySelector('.form-error');
        if (field) field.textContent = error.message;else toast(error.message);
      }
    };
  });
}

document.addEventListener('click',async event => {
  const nav = event.target.closest('[data-field-nav]');
  if (nav && !busy) { go(nav.dataset.fieldNav);return; }
  const role = event.target.closest('[data-field-role]');
  if (role && !busy) { if (state.role !== role.dataset.fieldRole) await mutate(() => { state.role = role.dataset.fieldRole; });return; }
  const button = event.target.closest('[data-field-action]');
  if (!button || busy) return;
  const action = button.dataset.fieldAction;
  if (action === 'close-dialog') { dialog.close();return; }
  if (action === 'reset-test-data') {
    if (dialog.open || (!state.sessions.length && !state.events.length)) return;
    const count = state.sessions.length;
    const machines = state.sessions.reduce((sum,s) => sum+s.atms.length,0);
    showDialog('Làm sạch dữ liệu test?', `<p class="note">Xóa vĩnh viễn ${count} phiên, ${machines} máy và toàn bộ điểm nạp, checklist, lịch sử V2 trên thiết bị này. Không xóa dữ liệu V1, mô hình AI, bộ nhớ đệm ứng dụng hoặc giao diện sáng/tối.</p><label class="field-test-ack"><input id="field-reset-ack" type="checkbox"> Tôi xác nhận đây là dữ liệu thử nghiệm và đồng ý xóa.</label><div class="actions"><button class="button secondary" type="button" data-field-action="close-dialog">Hủy</button><button class="button danger" type="button" id="field-reset-confirm" disabled>Xóa dữ liệu test</button></div>`);
    $('#field-reset-ack').onchange = () => { $('#field-reset-confirm').disabled = !$('#field-reset-ack').checked; };
    $('#field-reset-confirm').onclick = async () => {
      if (busy || !$('#field-reset-ack').checked) return;
      // Reuse the revision-checked IndexedDB transaction; never clear the
      // database or reset its revision, including across multiple tabs.
      if (await mutate(() => { state.sessions = [];state.events = [];state.activeSessionId = null;state.role = 'cbgn'; })) {
        dialog.close();
        monitorGroup = 'all';monitorDay = '';monitorShift = 'all';
        go('home');
        toast('Đã làm sạch dữ liệu test. Có thể quét giấy ủy quyền lại.');
      }
    };
    return;
  }
  if (action === 'scan-authorization') {
    await beginAuthorizationScan();
  }
  else if (action === 'new-session') newSessionDialog();
  else if(action==='configure-cassettes' && localCassetteSetup) {
    try { await mutate(()=>configureFieldCassettes(state,session().id,atm().id,localCassetteSetup)); }
    catch(error){toast(error.message);}
  }
  else if (action === 'new-point') pointDialog();
  else if (action === 'edit-point') pointDialog(button.dataset.id);
  else if (action === 'points') go('points');
  else if (action === 'role-ksv' || action === 'role-cbgn') { await mutate(() => { state.role = action === 'role-ksv' ? 'ksv' : 'cbgn'; });go('points'); }
  else if (action === 'select-session') { await mutate(() => { state.activeSessionId = button.dataset.id; });go('points'); }
  else if (action === 'open-point') { pointId = button.dataset.id;atmId = null;screen = 'points';render();window.scrollTo({ top:0,behavior:'auto' }); }
  else if (action === 'open-atm') { atmId = button.dataset.id;render();window.scrollTo({ top:0,behavior:'auto' }); }
  else if (action === 'back-to-point') { atmId = null;render(); }
  else if (action === 'step-atm') {
    const members = pointATMs(session(),pointId), position = members.findIndex(a => a.id === atmId), next = members[position+Number(button.dataset.step)];
    if (next) { atmId = next.id;render();window.scrollTo({ top:0,behavior:'auto' }); }
  } else if (action === 'recheck') {
    showDialog('Mở kiểm tra lại máy này',`<form id="field-recheck-form"><p class="note">${esc(atm().code)} · ${esc(point().name)}. Giữ lịch sử cũ, xóa số tờ và tải đang chọn để hai vai kiểm soát lại độc lập.</p><label class="form-field">Lý do<textarea id="field-recheck-reason" rows="3" maxlength="200" required></textarea></label><p id="field-dialog-error" class="form-error" role="alert"></p><button class="button danger full" type="submit">Mở lần kiểm tra mới</button></form>`);
    $('#field-recheck-form').onsubmit = async event => {
      event.preventDefault();const reason = $('#field-recheck-reason').value.trim();
      try {
        recheckFieldATM(structuredClone(state),session().id,atm().id,reason);
        if (await mutate(() => recheckFieldATM(state,session().id,atm().id,reason))) dialog.close();
      } catch (error) { $('#field-dialog-error').textContent = error.message; }
    };
  } else if (action === 'close-session') {
    showDialog('Kết thúc phiên tiếp quỹ',`<p class="note">${esc(session().name)} · ${session().points.length} điểm · ${session().atms.length} máy. Chỉ kết thúc khi mọi máy đã hoàn thành sau nạp.</p><button class="button success full" id="field-close-confirm">Xác nhận kết thúc phiên</button>`);
    $('#field-close-confirm').onclick = async () => { if (await mutate(() => closeFieldSession(state,session().id))) dialog.close(); };
  }
});

$('#field-theme').onclick = () => mutate(() => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; });
window.addEventListener('beforeunload',event => { if (pendingWrites) { event.preventDefault();event.returnValue = ''; } });
function network() {
  $('#field-network').textContent = navigator.onLine ? (offlineReady ? 'Offline sẵn sàng' : 'Cục bộ') : 'Đang offline';
  $('#field-network').classList.toggle('offline',!navigator.onLine);
}
async function checkOfflineReady() {
  clearTimeout(offlineRetryTimer);
  offlineReady = false;
  const controller = navigator.serviceWorker.controller;
  if (!controller) { network();retryOfflineCheck();return; }
  const cacheName = await new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close();resolve(null); },1200);
    channel.port1.onmessage = event => { clearTimeout(timer);channel.port1.close();resolve(event.data); };
    controller.postMessage('GET_CACHE_VERSION',[channel.port2]);
  });
  if (cacheName === 'atm-shield-demo-v2-nv-auto-1') {
    const cache = await caches.open(cacheName);
    const assets = ['field.html','field-app.js?v=nv-auto-1','field-model.js?v=vision-web-4','field-store.js','field.css?v=vision-web-4','styles.css','data.js','core.js','authorization-layout.js?v=vision-web-4','ocr-ui.js?v=vision-web-4','browser-vision.js?v=vision-web-4','code-strip.js?v=strip-2','ocr-parser.js?v=vision-web-4','document-engine.js?v=vision-web-4','ocr.css?v=vision-web-4'];
    offlineReady = (await Promise.all(assets.map(path => cache.match(new URL(path,location.href).href)))).every(Boolean);
  }
  network();
  if (offlineReady) offlineRetryCount = 0;
  else retryOfflineCheck();
}
function retryOfflineCheck() {
  // A controller claim or its first message can arrive after the initial
  // readiness check. Retry the same cache verification; never infer readiness.
  if (offlineRetryCount >= 3) return;
  offlineRetryCount++;
  offlineRetryTimer = setTimeout(() => { checkOfflineReady().catch(() => {}); },750);
}
window.addEventListener('online',network);
window.addEventListener('offline',network);
async function setupOffline() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js',{ scope:'./' });
    const offer = worker => { waitingWorker = worker;$('#field-update').hidden = false; };
    if (registration.waiting) offer(registration.waiting);
    registration.addEventListener('updatefound',() => {
      const worker = registration.installing;
      worker.addEventListener('statechange',() => { if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker); });
    });
    $('#field-update-button').onclick = async () => {
      await saveQueue;
      waitingWorker?.postMessage('SKIP_WAITING');
    };
    let refreshing = false;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange',() => {
      checkOfflineReady().catch(() => {});
      if (hadController && !refreshing) { refreshing = true;location.reload(); }
    });
    await navigator.serviceWorker.ready;
    await checkOfflineReady();
  } catch { $('#field-network').textContent = 'Offline chưa sẵn sàng'; }
}

try {
  const saved = await readFieldState();
  state = saved.workspace || createFieldWorkspace();
  revision = saved.revision;
  if (state.schema !== 2) throw Error('Bản lưu chưa tương thích. Không tự xóa dữ liệu.');
  if (!saved.workspace) await persist();
  render();network();setupOffline();
  const entry=new URL(location.href);
  if(entry.searchParams.get('scan')==='1') {
    entry.searchParams.delete('scan');history.replaceState(null,'',entry);
    await beginAuthorizationScan();
  }
} catch (error) {
  main.innerHTML = `<section class="panel"><h1>Chưa mở được bản lưu</h1><p class="note">${esc(error.message)}</p><p class="note">Dữ liệu cũ không bị xóa. Kiểm tra quyền lưu trữ của trình duyệt rồi tải lại.</p></section>`;
}
