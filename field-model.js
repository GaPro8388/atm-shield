// Bundled configurations are FICTIONAL DEMO data. Source A may be scanned,
// reviewed or entered locally; no operational amounts are bundled here.
// One ATM has four cassettes inside ONE outer sack. Its appearance identifies
// the whole fictional plan; it does not prove the physical cash inside a sack.
import { CONFIG, PROFILES, demoAmount, uid } from './data.js';

const labels = ['Trăng tím', 'Sao xanh', 'Mây cam'];
const colors = ['#8a68da', '#32ab9a', '#ed9a55'];
const symbols = ['moon', 'star', 'cloud'];
export const SACKS = Object.freeze(PROFILES.map((profile, index) => Object.freeze({
  id: profile.id,
  label: labels[index],
  color: colors[index],
  symbol: symbols[index],
  counts: Object.freeze([...profile.counts]),
  amount: demoAmount(profile)
})));

const countValid = value => Number.isSafeInteger(value) && value >= 0 && value <= 10000;
const copy = value => structuredClone(value);
const now = () => new Date().toISOString();
const sackFor = id => SACKS.find(sack => sack.id === id);
const validCode = value => /^(?:DEMO-[A-Z0-9-]{1,24}|[0-9]{1,12})$/.test(value || '');

export function parseAuthorizedAmount(value) {
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value > 0 && value <= 1e12) return value;
    throw Error('Số tiền ủy quyền phải là số nguyên dương, tối đa 1.000 tỷ đồng.');
  }
  const raw = String(value ?? '').trim();
  if (!/^(?:[0-9]+|[0-9]{1,3}([., ])[0-9]{3}(?:\1[0-9]{3})*)$/.test(raw)) {
    throw Error('Nhập số tiền trên ủy quyền bằng chữ số; dấu phân cách phải theo nhóm ba số.');
  }
  return parseAuthorizedAmount(Number(raw.replace(/[., ]/g,'')));
}

export function hasFieldPlan(atm) {
  const profile = sackFor(atm.profileId), plan = atm.plan;
  return Boolean(profile && atm.configId === CONFIG.id && atm.amount === profile.amount &&
    plan?.version === 1 && plan.id === CONFIG.id + ':' + profile.id &&
    Array.isArray(plan.denominations) && plan.denominations.length === 4 &&
    plan.denominations.every((value,index) => value === CONFIG.denominations[index]) &&
    Array.isArray(plan.counts) && plan.counts.length === 4 &&
    plan.counts.every((value,index) => value === profile.counts[index]));
}

// Optional local setup specifies denomination choices only, never expected counts.
// Its immutable snapshot belongs to the ATM; later local edits do not rewrite it.
const allowedDenominations = new Set([10000,20000,50000,100000,200000,500000]);
export function normalizeCassetteSetup(value) {
  if (value?.version !== 1 || !Array.isArray(value.options) || value.options.length !== 4 ||
      !value.options.every(options => Array.isArray(options) && options.length > 0 && options.length <= 6 &&
        new Set(options).size === options.length && options.every(n => allowedDenominations.has(n)))) {
    throw Error('Cấu hình mệnh giá phải có bốn hộp với các lựa chọn VND hợp lệ.');
  }
  return { version:1, options:value.options.map(options => [...options]) };
}
export function hasFieldCassetteSetup(atm) {
  if (hasFieldPlan(atm)) return true;
  try { normalizeCassetteSetup(atm.cassetteSetup);return true; } catch { return false; }
}
export function getFieldDenominations(atm) {
  if (hasFieldPlan(atm)) return [...atm.plan.denominations];
  if (!hasFieldCassetteSetup(atm)) return [null,null,null,null];
  return atm.cassetteSetup.options.map((options,index) =>
    options.length === 1 ? options[0] : options.includes(atm.b?.denominations?.[index]) ? atm.b.denominations[index] : null);
}
export function hasFieldDenominations(atm) {
  return hasFieldCassetteSetup(atm) && getFieldDenominations(atm).every(n => allowedDenominations.has(n));
}
const newB = setup => ({ counts:[null,null,null,null], confirmedAt:null,
  ...(setup ? {denominations:setup.options.map(options => options.length === 1 ? options[0] : null)} : {}) });
const started = atm => Boolean(atm.startedAt || atm.revision > 1 || atm.b?.confirmedAt || atm.c?.confirmedAt || atm.postLoad ||
  atm.c?.sackId || atm.b?.counts?.some(value => value !== null));

function requireRole(workspace, ...roles) {
  if (!roles.includes(workspace.role)) throw Error('Vai trò hiện tại không được thực hiện thao tác này.');
}

function requireOpen(session) {
  if (session.closedAt) throw Error('Phiên đã kết thúc; không chỉnh sửa checklist hoặc phân bổ.');
}

function requireAttestation(options) {
  if (options?.attested !== true) throw Error('Cần xác nhận riêng cho máy ATM đang kiểm tra.');
}

function normalizedName(value, fallback) {
  const name = String(value ?? '').trim() || fallback;
  if (!name || name.length > 80) throw Error('Tên phải có từ 1 đến 80 ký tự.');
  return name;
}

function validDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function createFieldWorkspace() {
  return { schema: 2, role: 'cbgn', theme: 'light', activeSessionId: null, sessions: [], events: [] };
}

export function getFieldSession(workspace, id = workspace.activeSessionId) {
  const session = workspace.sessions.find(item => item.id === id);
  if (!session) throw Error('Không tìm thấy phiên tiếp quỹ.');
  return session;
}

export function getFieldATM(workspace, sessionId, atmId) {
  const session = getFieldSession(workspace, sessionId);
  const atm = session.atms.find(item => item.id === atmId);
  if (!atm) throw Error('Máy ATM không thuộc danh sách đã duyệt của phiên này.');
  return atm;
}

function allocatedATM(workspace, sessionId, atmId) {
  const session = getFieldSession(workspace, sessionId);
  requireOpen(session);
  const atm = getFieldATM(workspace, sessionId, atmId);
  const point = session.points.find(item => item.id === atm.pointId && item.atmIds.includes(atm.id));
  if (!point) throw Error('Phân bổ máy vào một điểm tiếp quỹ trước khi kiểm soát.');
  return { session, atm, point };
}

function addEvent(workspace, session, type, { atm = null, point = null, detail = '', changes = null } = {}) {
  const evaluated = atm ? evaluateATM(atm) : null;
  const disclosed = Boolean(evaluated?.result);
  const event = {
    id: uid(), at: now(), type, role: workspace.role,
    sessionId: session.id, sessionName: session.name,
    atmId: atm?.id ?? null, code: atm?.code ?? null,
    pointId: point?.id ?? atm?.pointId ?? null,
    revision: atm?.revision ?? null, detail,
    result: disclosed ? copy(evaluated.result) : null,
    evidence: disclosed ? {
      counts: [...atm.b.counts], sackId: atm.c.sackId,
      bAt: atm.b.confirmedAt, cAt: atm.c.confirmedAt
    } : null,
    changes: changes ? copy(changes) : null
  };
  workspace.events.push(event);
  return event;
}

export function createFieldSession(workspace, options = {}) {
  requireRole(workspace, 'cbgn');
  const { groupId, day, shift, authorization } = options;
  if (!/^G[1-5]$/.test(groupId || '') || !validDay(day || '') || !['am', 'pm'].includes(shift)) {
    throw Error('Chọn nhóm ATM, ngày hợp lệ và phiên sáng hoặc chiều.');
  }
  if (workspace.sessions.some(session => session.groupId === groupId && session.day === day && session.shift === shift)) {
    throw Error('Nhóm này đã có phiên trong ngày và buổi đang chọn.');
  }
  if (!Array.isArray(authorization) || authorization.length === 0) {
    throw Error('Cần danh sách ATM trên ủy quyền đã được soát và xác nhận; không tạo phiên trống.');
  }
  const seen = new Set();
  const atms = authorization.map(row => {
    const code = String(row.code ?? '').trim();
    if (!validCode(code)) throw Error('Mã ATM phải là dãy số hoặc mã minh họa bắt đầu DEMO-.');
    if (seen.has(code)) throw Error('Mã ATM bị trùng trong giấy ủy quyền.');
    seen.add(code);
    const sack = sackFor(row.profileId);
    if (row.profileId && !sack) throw Error('Cấu hình minh họa không tồn tại.');
    if (sack && !code.startsWith('DEMO-')) throw Error('Không gán cấu hình minh họa cho mã ATM nhập từ ủy quyền.');
    const amount = parseAuthorizedAmount(row.amount ?? sack?.amount);
    if (sack && amount !== sack.amount) throw Error('Số tiền nguồn A khác cấu hình minh họa; bỏ cấu hình mẫu để nhập theo ủy quyền.');
    if (sack && row.cassetteSetup) throw Error('Không trộn cấu hình cục bộ với bộ minh họa.');
    const cassetteSetup = row.cassetteSetup ? normalizeCassetteSetup(row.cassetteSetup) : null;
    return {
      id: uid(), code, profileId: sack?.id || null, configId: sack ? CONFIG.id : null, amount,
      sourceMode: sack ? 'demo' : 'authorization',
      plan: sack ? { id: CONFIG.id + ':' + sack.id, version: 1, denominations: [...CONFIG.denominations], counts: [...sack.counts] } : null,
      pointId: null,
      ...(cassetteSetup ? {cassetteSetup} : {}),
      b: newB(cassetteSetup),
      c: { sackId: null, confirmedAt: null },
      postLoad: null, revision: 1, startedAt: null
    };
  });
  const session = {
    id: uid(), name: normalizedName(options.name, 'Phiên DEMO'), groupId, day, shift,
    createdAt: now(), authorization: atms.map(atm => ({ code: atm.code, profileId: atm.profileId, amount: atm.amount, sourceMode:atm.sourceMode })),
    points: [], atms, closedAt: null
  };
  workspace.sessions.push(session);
  workspace.activeSessionId = session.id;
  addEvent(workspace, session, 'session_created', { detail: 'Khởi tạo phiên từ danh sách nguồn A đã đối chiếu và xác nhận.' });
  return session;
}

function pointMembers(session, atmIds, pointId = null) {
  if (!Array.isArray(atmIds) || atmIds.length === 0) throw Error('Mỗi điểm cần ít nhất một máy ATM.');
  if (new Set(atmIds).size !== atmIds.length) throw Error('Một máy chỉ được chọn một lần trong điểm.');
  return atmIds.map(id => {
    const atm = session.atms.find(item => item.id === id);
    if (!atm) throw Error('Không được thêm máy ngoài danh sách ủy quyền của phiên.');
    if (atm.pointId && atm.pointId !== pointId) throw Error('Máy ATM đã được phân bổ vào điểm khác.');
    if (started(atm)) throw Error('Không đổi phân bổ máy đã bắt đầu kiểm soát.');
    return atm;
  });
}

export function createPoint(workspace, sessionId, options = {}) {
  requireRole(workspace, 'cbgn');
  const session = getFieldSession(workspace, sessionId);
  requireOpen(session);
  const members = pointMembers(session, options.atmIds);
  const point = { id: uid(), name: normalizedName(options.name, 'Điểm ' + String(session.points.length + 1).padStart(2, '0')), atmIds: members.map(atm => atm.id), createdAt: now() };
  session.points.push(point);
  members.forEach(atm => { atm.pointId = point.id; });
  addEvent(workspace, session, 'point_created', { point, detail: 'Tạo điểm và phân bổ máy từ danh sách đã duyệt.', changes: { before: [], after: [...point.atmIds] } });
  return point;
}

export function updatePoint(workspace, sessionId, pointId, options = {}) {
  requireRole(workspace, 'cbgn');
  const session = getFieldSession(workspace, sessionId);
  requireOpen(session);
  const point = session.points.find(item => item.id === pointId);
  if (!point) throw Error('Không tìm thấy điểm tiếp quỹ trong phiên.');
  const previous = session.atms.filter(atm => atm.pointId === point.id);
  if (previous.some(started)) throw Error('Điểm đã bắt đầu nghiệp vụ; không thay đổi phân bổ.');
  const members = pointMembers(session, options.atmIds, pointId);
  const name = normalizedName(options.name, point.name);
  const before = { name: point.name, atmIds: [...point.atmIds] };
  previous.forEach(atm => { atm.pointId = null; });
  members.forEach(atm => { atm.pointId = point.id; });
  point.name = name;
  point.atmIds = members.map(atm => atm.id);
  addEvent(workspace, session, 'point_updated', { point, detail: 'Sửa phân bổ trước khi thực hiện nghiệp vụ.', changes: { before, after: { name, atmIds: [...point.atmIds] } } });
  return point;
}

export function setCassetteCount(workspace, sessionId, atmId, index, value) {
  requireRole(workspace, 'ksv');
  const { atm } = allocatedATM(workspace, sessionId, atmId);
  if (!hasFieldCassetteSetup(atm)) throw Error('Chưa cấu hình mệnh giá bốn cassette cho nguồn A này.');
  if (!Number.isInteger(index) || index < 0 || index > 3) throw Error('Cassette phải từ hộp 1 đến hộp 4.');
  if (value !== null && !countValid(value)) throw Error('Số tờ phải là số nguyên từ 0 đến 10.000; để trống khi chưa kiểm.');
  if (atm.b.confirmedAt || atm.postLoad) throw Error('KSV đã xác nhận; mở kiểm tra lại trước khi nhập mới.');
  atm.b.counts[index] = value;
  if (value !== null) atm.startedAt ||= now();
  return atm;
}

export function configureFieldCassettes(workspace, sessionId, atmId, setup) {
  requireRole(workspace,'ksv');
  const {session,atm} = allocatedATM(workspace,sessionId,atmId);
  if (hasFieldPlan(atm) || atm.cassetteSetup || started(atm)) throw Error('Không đổi cấu hình máy đã có cấu hình hoặc đã bắt đầu kiểm soát.');
  atm.cassetteSetup=normalizeCassetteSetup(setup);
  atm.b=newB(atm.cassetteSetup);
  addEvent(workspace,session,'cassette_setup_assigned',{atm,detail:'Áp dụng cấu hình mệnh giá cục bộ; chưa có số tờ chuẩn hoặc kết luận khớp.'});
  return atm;
}

export function setCassetteDenomination(workspace, sessionId, atmId, index, value) {
  requireRole(workspace,'ksv');
  const {atm} = allocatedATM(workspace,sessionId,atmId);
  if (hasFieldPlan(atm) || !hasFieldCassetteSetup(atm)) throw Error('Máy này không có lựa chọn mệnh giá cục bộ.');
  if (!Number.isInteger(index) || index < 0 || index > 3) throw Error('Cassette phải từ hộp 1 đến hộp 4.');
  if (value !== null && !atm.cassetteSetup.options[index].includes(value)) throw Error('Mệnh giá không thuộc cấu hình hộp này.');
  if (atm.b.confirmedAt || atm.postLoad) throw Error('KSV đã xác nhận; mở kiểm tra lại trước khi đổi mệnh giá.');
  atm.b.denominations[index]=value;
  if (value !== null) atm.startedAt ||= now();
  return atm;
}

export function selectSack(workspace, sessionId, atmId, sackId) {
  requireRole(workspace, 'cbgn');
  const { atm } = allocatedATM(workspace, sessionId, atmId);
  if (!hasFieldPlan(atm) && sackId !== 'unknown') throw Error('Chưa có cấu hình nhận diện tải cho nguồn A này; không dùng mẫu giả lập để suy ra.');
  if (sackId !== 'unknown' && !sackFor(sackId)) throw Error('Chọn một tải minh họa hoặc Không xác định được.');
  if (atm.c.confirmedAt || atm.postLoad) throw Error('CBGN đã xác nhận; mở kiểm tra lại trước khi chọn tải mới.');
  atm.c.sackId = sackId;
  atm.startedAt ||= now();
  return atm;
}

export function evaluateATM(atm) {
  const issues = [];
  const profile = sackFor(atm.profileId);
  const plan = atm.plan;
  if (!hasFieldPlan(atm)) issues.push('Đã lưu số tiền nguồn A; chưa có số tờ chuẩn từng hộp và đầy đủ quy ước nhận diện tải cho cơ cấu này.');
  if (!validCode(atm.code)) issues.push('Thiếu mã ATM hợp lệ.');
  try { parseAuthorizedAmount(atm.amount); } catch { issues.push('Số tiền nguồn A không hợp lệ.'); }
  if (!atm.b?.confirmedAt) issues.push('Chờ KSV xác nhận độc lập bốn cassette.');
  if (!atm.c?.confirmedAt) issues.push('Chờ CBGN xác nhận một tải cho máy này.');
  if (!Array.isArray(atm.b?.counts) || atm.b.counts.length !== 4 || !atm.b.counts.every(countValid)) issues.push('Chưa nhập đủ số tờ hợp lệ của bốn cassette.');
  if (hasFieldCassetteSetup(atm) && !hasFieldDenominations(atm)) issues.push('Chưa chọn đủ mệnh giá cho bốn cassette.');
  const selected = sackFor(atm.c?.sackId);
  if (!selected) issues.push(atm.c?.sackId === 'unknown' ? 'Không xác định được tải; chưa thể kết luận khớp.' : 'Chưa chọn tải đang nạp cho máy này.');
  if (issues.length) return { status: started(atm) ? 'in_progress' : 'unstarted', issues, result: null };
  const b = atm.b.counts.reduce((sum, count, index) => sum + count * plan.denominations[index], 0);
  const c = selected.amount;
  const cassetteErrors = atm.b.counts.flatMap((count, index) => count !== plan.counts[index] ? [index + 1] : []);
  const matched = b === atm.amount && c === atm.amount && selected.id === profile.id && cassetteErrors.length === 0;
  const result = { a: atm.amount, b, c, differences: { bMinusA: b - atm.amount, cMinusA: c - atm.amount, bMinusC: b - c }, cassetteErrors };
  return {
    status: matched ? (atm.postLoad ? 'completed' : 'matched') : 'mismatch',
    issues: matched ? [] : ['DỪNG NẠP · Dữ liệu kiểm soát chưa khớp.', ...(cassetteErrors.length ? ['Kiểm tra lại cassette ' + cassetteErrors.join(', ') + '.'] : []), ...(selected.id !== profile.id ? ['Tải được chọn không phù hợp cơ cấu giả lập của máy.'] : [])],
    result
  };
}

function recordOutcome(workspace, session, atm) {
  const outcome = evaluateATM(atm);
  if (outcome.status === 'matched' || outcome.status === 'mismatch') {
    addEvent(workspace, session, outcome.status, { atm, detail: outcome.status === 'mismatch' ? 'Dừng nạp và kiểm tra lại nguồn gây sai lệch.' : 'Ba nguồn dữ liệu giả lập phù hợp; còn bước xác nhận sau nạp.' });
  }
}

export function confirmKSV(workspace, sessionId, atmId, options) {
  requireRole(workspace, 'ksv');
  requireAttestation(options);
  const { session, atm } = allocatedATM(workspace, sessionId, atmId);
  if (!hasFieldDenominations(atm)) throw Error('Chưa có đủ mệnh giá bốn cassette để KSV xác nhận.');
  if (atm.b.confirmedAt || atm.postLoad) throw Error('Máy này đã được KSV xác nhận.');
  if (atm.b.counts.length !== 4 || !atm.b.counts.every(countValid)) throw Error('Nhập riêng đủ bốn số tờ hợp lệ trước khi xác nhận.');
  atm.b.confirmedAt = now();
  atm.startedAt ||= atm.b.confirmedAt;
  addEvent(workspace, session, 'ksv_confirmed', { atm, detail: 'KSV xác nhận độc lập từng cassette của máy này.', changes:{ksv:{counts:[...atm.b.counts],denominations:getFieldDenominations(atm)}} });
  recordOutcome(workspace, session, atm);
  return atm;
}

export function confirmCBGN(workspace, sessionId, atmId, options) {
  requireRole(workspace, 'cbgn');
  requireAttestation(options);
  const { session, atm } = allocatedATM(workspace, sessionId, atmId);
  if (atm.c.confirmedAt || atm.postLoad) throw Error('Máy này đã được CBGN xác nhận.');
  if (!atm.c.sackId || (atm.c.sackId !== 'unknown' && !sackFor(atm.c.sackId))) throw Error('Chọn một tải hoặc ghi nhận Không xác định được trước khi xác nhận.');
  atm.c.confirmedAt = now();
  atm.startedAt ||= atm.c.confirmedAt;
  addEvent(workspace, session, 'cbgn_confirmed', { atm, detail: atm.c.sackId === 'unknown'
    ? 'CBGN chưa xác định được tải; giữ trạng thái chờ kiểm tra, không kết luận khớp.'
    : 'CBGN xác nhận một tải chứa bốn cassette cho đúng máy tại điểm nạp.' });
  recordOutcome(workspace, session, atm);
  return atm;
}

export function completeFieldATM(workspace, sessionId, atmId, options) {
  requireRole(workspace, 'cbgn');
  requireAttestation(options);
  const { session, atm } = allocatedATM(workspace, sessionId, atmId);
  if (atm.postLoad) throw Error('Máy đã hoàn tất xác nhận sau nạp.');
  if (evaluateATM(atm).status !== 'matched') throw Error('Chỉ xác nhận sau nạp khi ba nguồn đã khớp.');
  atm.postLoad = now();
  addEvent(workspace, session, 'completed', { atm, detail: 'CBGN xác nhận sau thao tác nạp mô phỏng cho máy này.' });
  return atm;
}

export function recheckFieldATM(workspace, sessionId, atmId, reason) {
  requireRole(workspace, 'ksv', 'cbgn');
  const { session, atm } = allocatedATM(workspace, sessionId, atmId);
  const detail = String(reason ?? '').trim();
  if (!detail || detail.length > 200) throw Error('Nhập lý do kiểm tra lại từ 1 đến 200 ký tự.');
  if (!started(atm)) throw Error('Máy chưa bắt đầu kiểm soát, không cần mở lần kiểm tra lại.');
  addEvent(workspace, session, 'recheck', { atm, detail });
  atm.b = newB(atm.cassetteSetup);
  atm.c = { sackId: null, confirmedAt: null };
  atm.postLoad = null;
  atm.revision += 1;
  return atm;
}

function aggregate(atms, unallocated = false) {
  if (atms.length === 0) return 'unstarted';
  const statuses = atms.map(atm => evaluateATM(atm).status);
  if (statuses.includes('mismatch') || atms.some(atm => atm.c?.confirmedAt && atm.c.sackId === 'unknown')) return 'warning';
  if (!unallocated && statuses.every(status => status === 'completed')) return 'completed';
  return statuses.every(status => status === 'unstarted') ? 'unstarted' : 'in_progress';
}

export function aggregatePoint(session, pointId) {
  const point = session.points.find(item => item.id === pointId);
  if (!point) throw Error('Không tìm thấy điểm tiếp quỹ.');
  const atms = session.atms.filter(atm => atm.pointId === point.id && point.atmIds.includes(atm.id));
  return aggregate(atms, atms.length !== point.atmIds.length);
}

export function aggregateSession(session) {
  const unallocated = session.atms.some(atm => !session.points.some(point => point.id === atm.pointId && point.atmIds.includes(atm.id)));
  return aggregate(session.atms, unallocated);
}

export function closeFieldSession(workspace, sessionId) {
  requireRole(workspace, 'cbgn');
  const session = getFieldSession(workspace, sessionId);
  requireOpen(session);
  if (aggregateSession(session) !== 'completed') throw Error('Không thể kết thúc: còn máy chưa phân bổ, chưa hoàn tất hoặc có cảnh báo.');
  session.closedAt = now();
  addEvent(workspace, session, 'session_closed', { detail: 'Hoàn tất toàn bộ máy tại các điểm và kết thúc phiên mô phỏng.' });
  return session;
}
