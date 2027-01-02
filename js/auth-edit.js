/* ==================== v9.18.0: QUICK CAPTURE, OFFLINE QUEUE, MARKS SYNC & DETAIL MODAL ==================== */
const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbzAKCgicYdiqh_KPb6n7LUKyBC4hxnQH5mdMGnNRnN2xa7DYYPWnYF7epiyrcgdy8jTcQ/exec';
const SB_API_URL_KEY = 'sb_api_url_v1';
const SB_AUTH_USER_KEY = 'sb_auth_user_v1';
const SB_CAPTURE_CFG_KEY = 'sb_capture_cfg_v1';
const SB_CAPTURE_QUEUE_KEY = 'sb_capture_queue_v1';
let captureCfg = { url: '', token: '' };
let authUsername = '';
let captureQueue = [];
let _editMode = 'clinic';
let _currentDetailPrompt = '';
let _currentDetailCtx = null;
let _openedGmailAt = 0;
let _lastGmailPullAt = 0;
let _gmailSyncInFlight = false;
let _gmailPushInFlight = 0;
let _gmailSyncAuthMissing = false;

function getSavedApiUrl() {
  if (captureCfg && /^https:\/\/script\.google\.com\//i.test(captureCfg.url)) return captureCfg.url.trim();
  try {
    const u = String(localStorage.getItem(SB_API_URL_KEY) || '').trim();
    if (/^https:\/\/script\.google\.com\//i.test(u)) return u;
  } catch (e) {}
  return DEFAULT_API_URL;
}

function saveApiUrl(url) {
  const clean = String(url || '').trim();
  if (/^https:\/\/script\.google\.com\//i.test(clean)) {
    const prevUrl = String((captureCfg && captureCfg.url) || '').trim();
    try { localStorage.setItem(SB_API_URL_KEY, clean); } catch (e) {}
    captureCfg.url = clean;
    if (prevUrl && clean !== prevUrl) captureCfg.token = '';
  }
}

function getDeviceLabel() {
  try {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
    return 'Web';
  } catch (e) { return 'Web'; }
}

async function postToServerUrl(url, payload, opts = {}) {
  const cleanUrl = String(url || '').trim();
  if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error('URL เซิร์ฟเวอร์ต้องขึ้นต้นด้วย https://script.google.com/');
  }
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 25000;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('หมดเวลาการเชื่อมต่อเซิร์ฟเวอร์');
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let json;
  try {
    if (typeof res.text === 'function') {
      const raw = await res.text();
      json = JSON.parse(raw);
    } else {
      json = await res.json();
    }
  } catch (_) {
    throw new Error('เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (ไม่ใช่ JSON)');
  }
  if (!json || !json.ok) {
    throw new Error((json && json.error) || 'Apps Script คืนค่าผิดพลาด');
  }
  return json;
}

function loadCaptureState() {
  try {
    const savedUrl = getSavedApiUrl();
    const rawCfg = localStorage.getItem(SB_CAPTURE_CFG_KEY);
    if (rawCfg) {
      const p = JSON.parse(rawCfg);
      if (p && typeof p === 'object') {
        captureCfg = {
          url: String(p.url || savedUrl || '').trim(),
          token: String(p.token || '').trim()
        };
      }
    } else if (savedUrl) {
      captureCfg = { url: savedUrl, token: '' };
    }
    if (captureCfg.url) saveApiUrl(captureCfg.url);
  } catch (e) {}
  try { authUsername = String(localStorage.getItem(SB_AUTH_USER_KEY) || '').trim(); } catch (e) { authUsername = ''; }
  try {
    const rawQ = localStorage.getItem(SB_CAPTURE_QUEUE_KEY);
    if (rawQ) {
      const q = JSON.parse(rawQ);
      captureQueue = Array.isArray(q) ? q : [];
    } else captureQueue = [];
  } catch (e) { captureQueue = []; }
}

function setSettingsStatus(type, msg) {
  const el = document.getElementById('settings-status');
  if (!el) return;
  if (!msg) { el.className = 'cap-status'; el.textContent = ''; return; }
  el.className = 'cap-status is-show is-' + type;
  el.textContent = msg;
}

function openSettingsDialog() {
  const dlg = document.getElementById('settings-dialog');
  if (!dlg) return;
  const urlEl = document.getElementById('cap-cfg-url');
  const tokEl = document.getElementById('cap-cfg-token');
  if (urlEl) urlEl.value = getSavedApiUrl() || captureCfg.url;
  if (tokEl) tokEl.value = captureCfg.token;
  refreshPrivacySettingsUi();
  const connDet = document.getElementById('settings-conn-details');
  if (connDet) connDet.open = !isCaptureConfigured();
  const credDet = document.getElementById('settings-cred-details');
  if (credDet && !authUsername) credDet.open = true;
  setSettingsStatus('', '');
  openAnimatedDialog(dlg, 'settings');
}

function closeSettingsDialog(opts = {}) {
  return closeAnimatedDialog(document.getElementById('settings-dialog'), 'settings', opts);
}

function initSettingsDialog() {
  initDialogDismiss(document.getElementById('settings-dialog'), opts => closeSettingsDialog(opts));
  const credForm = document.getElementById('settings-cred-form');
  if (credForm) {
    credForm.addEventListener('submit', e => {
      e.preventDefault();
      submitSetCredentials();
    });
  }
}

function saveCaptureCfg() {
  const urlEl = document.getElementById('cap-cfg-url');
  const tokEl = document.getElementById('cap-cfg-token');
  captureCfg = {
    url: urlEl ? urlEl.value.trim() : captureCfg.url,
    token: tokEl ? tokEl.value.trim() : captureCfg.token
  };
  if (captureCfg.url) saveApiUrl(captureCfg.url);
  try { localStorage.setItem(SB_CAPTURE_CFG_KEY, JSON.stringify(captureCfg)); } catch (e) {}
  setSettingsStatus('ok', isCaptureConfigured() ? '✅ บันทึกการตั้งค่า Web App แล้ว' : '⚠️ ล้างค่าแล้ว — กรอก URL และ Token ให้ครบเพื่อเชื่อมต่อ Apps Script');
  showToast(isCaptureConfigured() ? '✅ บันทึกการตั้งค่าแล้ว' : '⚠️ ล้างค่าการเชื่อมต่อแล้ว', 2000);
  refreshPrivacySettingsUi();
  renderPriceBannerHtml('stock-price-banner');
  renderPriceBannerHtml('watchlist-price-banner');
}

function saveCaptureQueue() {
  try { localStorage.setItem(SB_CAPTURE_QUEUE_KEY, JSON.stringify(captureQueue)); } catch (e) {}
  renderEditQueue();
  updateOfflineQueueUi();
}

function isCaptureConfigured() {
  return Boolean(captureCfg && /^https:\/\/script\.google\.com\//i.test(captureCfg.url) && captureCfg.token);
}

function cleanEditableVal(v) {
  const s = String(v == null ? '' : v).trim();
  return (s === '-' || s === 'ไม่มี') ? '' : s;
}

function setEditStatus(type, msg) {
  const el = document.getElementById('edit-status');
  if (!el) return;
  if (!msg) { el.className = 'cap-status'; el.textContent = ''; return; }
  el.className = 'cap-status is-show is-' + type;
  el.textContent = msg;
}

function populateEditDatalists() {
  const projDl = document.getElementById('edit-proj-datalist');
  if (projDl) {
    projDl.innerHTML = (DB.project_board || []).map(p => `<option value="${esc(p.proj_id)}">${esc(p.name || '')}</option>`).join('');
  }
  const domDl = document.getElementById('edit-domain-datalist');
  if (domDl) {
    const doms = [...new Set((DB.project_board || []).map(p => String(p.domain || '').trim()).filter(d => d && d !== '-'))].sort();
    domDl.innerHTML = doms.map(d => `<option value="${esc(d)}"></option>`).join('');
  }
}

function updateClinicEditTotal() {
  const el = document.getElementById('edit-clinic-total');
  if (!el) return;
  const am = Math.max(0, Number(document.getElementById('edit-clinic-am-vol')?.value || 0) || 0);
  const pm = Math.max(0, Number(document.getElementById('edit-clinic-pm-vol')?.value || 0) || 0);
  const ot = Math.max(0, Number(document.getElementById('edit-clinic-ot-vol')?.value || 0) || 0);
  const total = am + pm + ot;
  el.innerHTML = `<span>รวมทั้งหมด: ${total.toLocaleString()} ราย</span><small>เช้า ${am} • บ่าย ${pm} • OT ${ot}</small>`;
}

function stepEditNumber(inputId, delta) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const cur = Math.max(0, Math.round(Number(inp.value || 0) || 0));
  const next = Math.max(0, cur + (Number(delta) || 0));
  inp.value = String(next);
  if (inputId.startsWith('det-clinic-')) {
    if (typeof updateDetailClinicTotal === 'function') updateDetailClinicTotal();
  } else {
    updateClinicEditTotal();
  }
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}

function setEditPaneVisible(mode) {
  const map = {
    clinic: 'edit-pane-clinic',
    system: 'edit-pane-system',
    '3x3': 'edit-pane-3x3'
  };
  Object.entries(map).forEach(([k, id]) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('is-hidden', k !== mode);
  });
}

function openEditClinicDialog(dateIso = '', focusField = '') {
  const dlg = document.getElementById('edit-dialog');
  if (!dlg) return;
  _editMode = 'clinic';
  setEditPaneVisible('clinic');

  const targetDate = String(dateIso || '').trim() || getTodayBangkokIso();
  const briefRow = (DB.brief_log || []).find(r => r.date === targetDate) || null;
  const wkRow = findWeeklySchedule().find(r => r.date === targetDate) || null;
  const hasExisting = Boolean(dateIso && (briefRow || wkRow));

  const titleEl = document.getElementById('edit-dialog-title');
  if (titleEl) {
    titleEl.textContent = hasExisting ? `✏️ แก้ไขบันทึกคลินิก (${targetDate})` : '➕ เพิ่มบันทึกคลินิก';
  }

  let amWork = '', amVol = '', pmWork = '', pmVol = '', otWork = '', otVol = '', hw = false, pal = false, issue = '', action = '', linkProj = '';
  if (wkRow) {
    const bMap = briefRow ? { [briefRow.date]: briefRow } : {};
    const resolved = resolveWeeklyRow(wkRow, bMap);
    amWork = cleanEditableVal(resolved.amWork);
    amVol = resolved.amVol > 0 ? String(resolved.amVol) : '';
    pmWork = cleanEditableVal(resolved.pmWork);
    pmVol = resolved.pmVol > 0 ? String(resolved.pmVol) : '';
    otWork = cleanEditableVal(resolved.overtime);
    otVol = resolved.otVol > 0 ? String(resolved.otVol) : '';
    hw = Boolean(resolved.hw);
    pal = Boolean(resolved.pal);
    if (briefRow) {
      issue = cleanEditableVal(briefRow.issue);
      action = cleanEditableVal(briefRow.action);
      linkProj = cleanEditableVal(briefRow.link_proj);
    } else {
      issue = cleanEditableVal(resolved.note);
    }
  } else if (briefRow) {
    amWork = cleanEditableVal(briefRow.am_work);
    amVol = cleanEditableVal(briefRow.am_volume ?? briefRow.am_vol);
    pmWork = cleanEditableVal(briefRow.pm_work);
    pmVol = cleanEditableVal(briefRow.pm_volume ?? briefRow.pm_vol);
    otWork = cleanEditableVal(briefRow.overtime);
    otVol = cleanEditableVal(briefRow.ot_volume ?? briefRow.ot_vol);
    hw = String(briefRow.home_ward || '').toUpperCase() === 'Y';
    pal = String(briefRow.palliative || '').toUpperCase() === 'Y';
    issue = cleanEditableVal(briefRow.issue);
    action = cleanEditableVal(briefRow.action);
    linkProj = cleanEditableVal(briefRow.link_proj);
  }

  const dateEl = document.getElementById('edit-clinic-date');
  if (dateEl) {
    dateEl.value = targetDate;
    dateEl.readOnly = hasExisting;
  }
  document.getElementById('edit-clinic-proj').value = linkProj;
  document.getElementById('edit-clinic-am-work').value = amWork;
  document.getElementById('edit-clinic-am-vol').value = amVol;
  document.getElementById('edit-clinic-pm-work').value = pmWork;
  document.getElementById('edit-clinic-pm-vol').value = pmVol;
  document.getElementById('edit-clinic-ot').value = otWork;
  document.getElementById('edit-clinic-ot-vol').value = otVol;
  document.getElementById('edit-clinic-hw').checked = hw;
  document.getElementById('edit-clinic-pal').checked = pal;
  document.getElementById('edit-clinic-issue').value = issue;
  document.getElementById('edit-clinic-action').value = action;

  populateEditDatalists();
  updateClinicEditTotal();
  renderEditQueue();
  setEditStatus('', '');
  openAnimatedDialog(dlg, 'edit');

  const focusMap = {
    am_volume: 'edit-clinic-am-vol',
    pm_volume: 'edit-clinic-pm-vol',
    ot_volume: 'edit-clinic-ot-vol'
  };
  const focusId = focusMap[focusField] || (hasExisting ? 'edit-clinic-am-vol' : 'edit-clinic-date');
  setTimeout(() => {
    const fEl = document.getElementById(focusId);
    if (fEl) {
      fEl.focus();
      if (typeof fEl.select === 'function' && fEl.type === 'number') fEl.select();
    }
  }, 80);
}

function openEditProjectDialog(projId = '') {
  const dlg = document.getElementById('edit-dialog');
  if (!dlg) return;
  _editMode = 'system';
  setEditPaneVisible('system');

  const pid = String(projId || '').trim().toUpperCase();
  const existing = pid ? (DB.project_board || []).find(p => String(p.proj_id || '').trim().toUpperCase() === pid) : null;
  const titleEl = document.getElementById('edit-dialog-title');
  if (titleEl) {
    titleEl.textContent = existing ? `✏️ แก้ไขโครงการ (${existing.proj_id})` : '➕ เพิ่มโครงการระบบใหม่';
  }

  const idEl = document.getElementById('edit-proj-id');
  if (idEl) {
    idEl.value = existing ? existing.proj_id : pid;
    idEl.readOnly = Boolean(existing);
  }
  const phaseEl = document.getElementById('edit-proj-phase');
  const phaseVal = existing ? (String(existing.phase || 'planning').trim().toLowerCase() || 'planning') : 'planning';
  if (phaseEl) {
    const hasOpt = Array.from(phaseEl.options).some(o => o.value === phaseVal);
    if (!hasOpt && phaseVal) {
      const opt = document.createElement('option');
      opt.value = phaseVal;
      opt.textContent = phaseVal;
      phaseEl.appendChild(opt);
    }
    phaseEl.value = phaseVal;
  }
  const impactEl = document.getElementById('edit-proj-impact');
  const impVal = existing ? (String(existing.impact || 'medium').trim().toLowerCase() || '-') : 'medium';
  if (impactEl) {
    const normalizedImp = /high/i.test(impVal) ? 'high' : (/med/i.test(impVal) ? 'medium' : (/low/i.test(impVal) ? 'low' : '-'));
    impactEl.value = normalizedImp;
  }

  document.getElementById('edit-proj-name').value = existing ? cleanEditableVal(existing.name) : '';
  document.getElementById('edit-proj-domain').value = existing ? cleanEditableVal(existing.domain) : '';
  const dueRaw = existing ? cleanEditableVal(existing.due) : '';
  document.getElementById('edit-proj-due').value = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : '';
  document.getElementById('edit-proj-stakeholder').value = existing ? cleanEditableVal(existing.stakeholder) : '';
  document.getElementById('edit-proj-blocker').value = existing ? cleanEditableVal(existing.blocker) : '';
  document.getElementById('edit-proj-next').value = existing ? cleanEditableVal(existing.next_action) : '';

  const qRow = document.getElementById('edit-proj-quick-row');
  const qStart = document.getElementById('edit-proj-quick-start');
  const qDone = document.getElementById('edit-proj-quick-done');
  const qUnblock = document.getElementById('edit-proj-quick-unblock');
  if (qRow) {
    if (!existing) {
      qRow.classList.add('is-hidden');
    } else {
      const bucket = typeof kanbanBucketOf === 'function' ? kanbanBucketOf(existing.phase) : 'plan';
      const hasBlk = !isEmptyPlaceholder(existing.blocker);
      const showStart = bucket === 'plan';
      const showDone = bucket !== 'done';
      if (qStart) qStart.classList.toggle('is-hidden', !showStart);
      if (qDone) qDone.classList.toggle('is-hidden', !showDone);
      if (qUnblock) qUnblock.classList.toggle('is-hidden', !hasBlk);
      qRow.classList.toggle('is-hidden', !showStart && !showDone && !hasBlk);
    }
  }

  populateEditDatalists();
  if (typeof syncAdaptiveSelect === 'function') {
    syncAdaptiveSelect('edit-proj-phase');
    syncAdaptiveSelect('edit-proj-impact');
  }
  renderEditQueue();
  setEditStatus('', '');
  openAnimatedDialog(dlg, 'edit');

  setTimeout(() => {
    const target = existing ? document.getElementById('edit-proj-next') : idEl;
    if (target) target.focus();
  }, 80);
}

function quickEditProjectAction(kind) {
  if (kind === 'start') {
    const ph = document.getElementById('edit-proj-phase');
    if (ph) { ph.value = 'in-progress'; if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect(ph); }
  } else if (kind === 'done') {
    const ph = document.getElementById('edit-proj-phase');
    if (ph) { ph.value = 'done'; if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect(ph); }
  } else if (kind === 'unblock') {
    const bl = document.getElementById('edit-proj-blocker');
    if (bl) bl.value = '';
  } else {
    return;
  }
  submitDirectEdit('system');
}

function format3x3Raw(item) {
  if (!item) return '';
  if (typeof item === 'string') return item.trim();
  const t = String(item.title || '').trim();
  const d = String(item.desc || '').trim();
  if (t && d) return `${t}: ${d}`;
  return t || d;
}

let _edit3x3SingleIdx = null;

function openEdit3x3Dialog(focusFieldId = '') {
  const dlg = document.getElementById('edit-dialog');
  if (!dlg) return;
  _editMode = '3x3';
  setEditPaneVisible('3x3');

  let singleIdx = null;
  if (typeof focusFieldId === 'number' && focusFieldId >= 0 && focusFieldId <= 2) {
    singleIdx = focusFieldId;
  } else if (typeof focusFieldId === 'string') {
    const m = focusFieldId.match(/^edit-3x3-a([0-2])$/);
    if (m) singleIdx = Number(m[1]);
  }
  _edit3x3SingleIdx = singleIdx;

  const titleEl = document.getElementById('edit-dialog-title');
  const groupTitleEl = document.getElementById('edit-3x3-group-title');
  const hintEl = document.getElementById('edit-3x3-hint');
  const saveBtn = document.getElementById('edit-3x3-save-btn');
  if (singleIdx !== null) {
    if (titleEl) titleEl.textContent = `✏️ แก้ไข Next Action #${singleIdx + 1}`;
    if (groupTitleEl) groupTitleEl.textContent = `🔵 Next Action #${singleIdx + 1}`;
    if (hintEl) hintEl.textContent = '💡 บันทึกเฉพาะรายการนี้ลงไฟล์ Living Weekly (คงรายการอื่น, Bottlenecks และ Wins เดิมไว้)';
    if (saveBtn) saveBtn.textContent = '💾 บันทึก & ซิงก์';
  } else {
    if (titleEl) titleEl.textContent = '🔵 แก้ไข 3 Next Actions';
    if (groupTitleEl) groupTitleEl.textContent = '🔵 3 Next Actions (ก้าวถัดไป)';
    if (hintEl) hintEl.textContent = '💡 บันทึกเฉพาะ 3 Next Actions ลงไฟล์ Living Weekly สัปดาห์ปัจจุบัน (คง Bottlenecks และ Systems Wins เดิมไว้)';
    if (saveBtn) saveBtn.textContent = '💾 บันทึก Next Actions & ซิงก์';
  }

  const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || DB.w42_summary_3x3 || {};
  const actions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
  for (let i = 0; i < 3; i++) {
    const inp = document.getElementById(`edit-3x3-a${i}`);
    if (!inp) continue;
    inp.value = format3x3Raw(Array.isArray(actions) ? actions[i] : null);
    if (singleIdx !== null) {
      inp.classList.toggle('is-hidden', i !== singleIdx);
      inp.rows = (i === singleIdx ? 4 : 2);
    } else {
      inp.classList.remove('is-hidden');
      inp.rows = 2;
    }
  }

  renderEditQueue();
  setEditStatus('', '');
  openAnimatedDialog(dlg, 'edit');
  setTimeout(() => {
    const targetId = singleIdx !== null ? `edit-3x3-a${singleIdx}` : (focusFieldId || 'edit-3x3-a0');
    const target = document.getElementById(targetId) || document.getElementById('edit-3x3-a0');
    if (target) {
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' });
      target.focus();
    }
  }, 80);
}

function closeEditDialog(opts = {}) {
  _edit3x3SingleIdx = null;
  return closeAnimatedDialog(document.getElementById('edit-dialog'), 'edit', opts);
}

function initEditDialog() {
  initDialogDismiss(document.getElementById('edit-dialog'), opts => closeEditDialog(opts));
  const clinicForm = document.getElementById('edit-pane-clinic');
  if (clinicForm) {
    clinicForm.addEventListener('submit', e => {
      e.preventDefault();
      submitDirectEdit('clinic');
    });
  }
  const sysForm = document.getElementById('edit-pane-system');
  if (sysForm) {
    sysForm.addEventListener('submit', e => {
      e.preventDefault();
      submitDirectEdit('system');
    });
  }
  const form3x3 = document.getElementById('edit-pane-3x3');
  if (form3x3) {
    form3x3.addEventListener('submit', e => {
      e.preventDefault();
      submitDirectEdit('3x3');
    });
  }
}

function renderEditQueue() {
  const box = document.getElementById('edit-queue-box');
  if (!box) return;
  if (!captureQueue.length) {
    box.classList.add('is-hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('is-hidden');
  const labelOf = it => it.action === 'capture_clinic'
    ? `🏥 คลินิก ${it.date || ''}`
    : (it.action === 'capture_project'
      ? `🚀 ${it.proj_id || 'โปรเจกต์'}`
      : (it.action === 'capture_weekly_3x3'
        ? '💡 สรุป 3x3 สัปดาห์นี้'
        : `📥 ${it.title || it.topic || 'โน้ต'}`));
  box.innerHTML = `
    <div class="cap-queue-head">
      <span>⏳ คิวรอส่ง (${captureQueue.length} รายการ)</span>
      <button type="button" class="btn-sm primary" onclick="flushCaptureQueue()">📤 ส่งทั้งหมด</button>
    </div>
    <div class="cap-queue-list">
      ${captureQueue.map((it, idx) => `<div class="cap-queue-row">
        <span class="cap-queue-txt">${esc(labelOf(it))}</span>
        <button type="button" class="btn-sm" data-cap-del-idx="${idx}" aria-label="ลบออกจากคิว">🗑️</button>
      </div>`).join('')}
    </div>
  `;
}

function removeCaptureQueueItem(idx) {
  if (!Number.isFinite(idx) || idx < 0 || idx >= captureQueue.length) return;
  captureQueue.splice(idx, 1);
  saveCaptureQueue();
  showToast('ลบรายการออกจากคิวแล้ว', 1600);
}

async function postToCaptureEndpoint(payload, opts = {}) {
  if (!isCaptureConfigured()) {
    throw new Error('ยังไม่ได้ตั้งค่า Web App URL และเซสชัน (เข้าสู่ระบบใหม่อีกครั้ง)');
  }
  const body = Object.assign({ token: captureCfg.token }, payload);
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 25000;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    // ใช้ text/plain เพื่อหลีกเลี่ยง CORS preflight บน Apps Script Web App
    res = await fetch(captureCfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('หมดเวลาการเชื่อมต่อเซิร์ฟเวอร์');
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let json;
  try {
    if (typeof res.text === 'function') {
      const raw = await res.text();
      json = JSON.parse(raw);
    } else {
      json = await res.json();
    }
  } catch (_) {
    throw new Error('เซิร์ฟเวอร์ตอบกลับผิดรูปแบบ (ไม่ใช่ JSON)');
  }
  if (!json || !json.ok) {
    throw new Error((json && json.error) || 'Apps Script คืนค่าผิดพลาด');
  }
  return json;
}

function buildDirectEditPayload(type) {
  if (type === 'clinic') {
    const date = (document.getElementById('edit-clinic-date').value || getTodayBangkokIso()).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('กรุณาเลือกวันที่ให้ถูกต้อง');
    return {
      action: 'capture_clinic',
      replace: true,
      date,
      am_work: (document.getElementById('edit-clinic-am-work').value || '').trim(),
      am_volume: (document.getElementById('edit-clinic-am-vol').value || '').trim(),
      pm_work: (document.getElementById('edit-clinic-pm-work').value || '').trim(),
      pm_volume: (document.getElementById('edit-clinic-pm-vol').value || '').trim(),
      overtime: (document.getElementById('edit-clinic-ot').value || '').trim(),
      ot_volume: (document.getElementById('edit-clinic-ot-vol').value || '').trim(),
      home_ward: document.getElementById('edit-clinic-hw').checked ? 'Y' : 'N',
      palliative: document.getElementById('edit-clinic-pal').checked ? 'Y' : 'N',
      issue: (document.getElementById('edit-clinic-issue').value || '').trim(),
      action_note: (document.getElementById('edit-clinic-action').value || '').trim(),
      link_proj: (document.getElementById('edit-clinic-proj').value || '').trim()
    };
  }
  if (type === 'system') {
    const proj_id = (document.getElementById('edit-proj-id').value || '').trim().toUpperCase();
    const name = (document.getElementById('edit-proj-name').value || '').trim();
    if (!proj_id) throw new Error('กรุณาระบุรหัสโครงการ เช่น HA-001');
    if (!name) throw new Error('กรุณาระบุชื่อโครงการ');
    return {
      action: 'capture_project',
      replace: true,
      proj_id,
      name,
      domain: (document.getElementById('edit-proj-domain').value || '').trim(),
      phase: (document.getElementById('edit-proj-phase').value || 'planning').trim(),
      impact: (document.getElementById('edit-proj-impact').value || '-').trim(),
      due: (document.getElementById('edit-proj-due').value || '').trim(),
      stakeholder: (document.getElementById('edit-proj-stakeholder').value || '').trim(),
      blocker: (document.getElementById('edit-proj-blocker').value || '').trim(),
      next_action: (document.getElementById('edit-proj-next').value || '').trim()
    };
  }
  if (type === '3x3') {
    const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || DB.w42_summary_3x3 || {};
    let actions = [];
    if (_edit3x3SingleIdx !== null) {
      const rawActions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
      const merged = (Array.isArray(rawActions) ? rawActions : []).map(format3x3Raw);
      while (merged.length <= _edit3x3SingleIdx) merged.push('');
      merged[_edit3x3SingleIdx] = String(document.getElementById(`edit-3x3-a${_edit3x3SingleIdx}`)?.value || '').trim();
      actions = merged.map(v => String(v || '').trim()).filter(v => v && v !== '-');
    } else {
      for (let i = 0; i < 3; i++) {
        const val = String(document.getElementById(`edit-3x3-a${i}`)?.value || '').trim();
        if (val && val !== '-') actions.push(val);
      }
    }
    if (!actions.length) {
      throw new Error('กรุณากรอกอย่างน้อย 1 รายการใน 3 Next Actions');
    }
    const keepList = arr => (Array.isArray(arr) ? arr : [])
      .map(format3x3Raw)
      .filter(v => v && v !== '-');
    const bottlenecks = keepList(w3.bottlenecks || w3['3_bottlenecks'] || w3.Bottlenecks);
    const wins = keepList(w3.systems_wins || w3.wins || w3['3_systems_wins'] || w3['Systems Wins']);
    return {
      action: 'capture_weekly_3x3',
      bottlenecks,
      wins,
      actions
    };
  }
  throw new Error('ประเภทข้อมูลไม่ถูกต้อง');
}

function parse3x3ClientItem(raw) {
  const s = String(raw || '').trim();
  const idx = s.indexOf(':');
  if (idx !== -1) {
    return { title: s.slice(0, idx).trim(), desc: s.slice(idx + 1).trim() };
  }
  return { title: s, desc: '' };
}

function applyOptimistic3x3Edit(payload) {
  const prev = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || DB.w42_summary_3x3 || {};
  const parsedActions = (payload.actions || []).map(parse3x3ClientItem);
  const next = Object.assign({}, prev, { actions: parsedActions });
  if (Object.prototype.hasOwnProperty.call(prev, 'next_actions')) {
    next.next_actions = parsedActions;
  }
  DB.weekly_summary_3x3 = next;
  if (DB.w42_summary_3x3) DB.w42_summary_3x3 = next;
  updateTabCounts();
  ['today', 'clinic'].forEach(t => dirtyTabs.add(t));
  ensureTabRendered(activeTab);
  scheduleIdleTabPrewarm();
}

function applyOptimisticClinicEdit(payload) {
  if (!DB.brief_log) DB.brief_log = [];
  const nextRow = {
    date: payload.date,
    am_work: payload.am_work || '-',
    am_volume: payload.am_volume !== '' ? payload.am_volume : '-',
    pm_work: payload.pm_work || '-',
    pm_volume: payload.pm_volume !== '' ? payload.pm_volume : '-',
    overtime: payload.overtime || 'ไม่มี',
    ot_volume: payload.ot_volume !== '' ? payload.ot_volume : '-',
    home_ward: payload.home_ward || 'N',
    palliative: payload.palliative || 'N',
    issue: payload.issue || '-',
    action: payload.action_note || '-',
    link_proj: payload.link_proj || '-'
  };
  nextRow._q = Object.values(nextRow).filter(v => v != null).join(' ').toLowerCase();

  const bIdx = DB.brief_log.findIndex(r => r.date === payload.date);
  if (bIdx >= 0) {
    const existing = DB.brief_log[bIdx];
    DB.brief_log[bIdx] = Object.assign({}, existing, nextRow);
  } else {
    DB.brief_log.push(nextRow);
  }

  const amN = num(nextRow.am_volume);
  const pmN = num(nextRow.pm_volume);
  const otN = num(nextRow.ot_volume);
  const totN = amN + pmN + otN;
  const noteStr = [payload.issue, payload.action_note].filter(Boolean).join(' • ') || '-';
  [DB.weekly_living_schedule, DB.weekly_schedule, DB.w42_living_schedule].forEach(arr => {
    if (!Array.isArray(arr)) return;
    const wkIdx = arr.findIndex(r => r && r.date === payload.date);
    if (wkIdx >= 0) {
      arr[wkIdx] = Object.assign({}, arr[wkIdx], {
        am_work: nextRow.am_work,
        am_volume: nextRow.am_volume,
        pm_work: nextRow.pm_work,
        pm_volume: nextRow.pm_volume,
        overtime: nextRow.overtime,
        ot_volume: nextRow.ot_volume,
        total: totN > 0 ? String(totN) : '-',
        home_ward: nextRow.home_ward,
        palliative: nextRow.palliative,
        issue_action: noteStr
      });
    }
  });

  projectBacklinksCache = null;
  updateTabCounts();
  ['today', 'clinic', 'system'].forEach(t => dirtyTabs.add(t));
  ensureTabRendered(activeTab);
  scheduleIdleTabPrewarm();
}

function applyOptimisticProjectEdit(payload) {
  if (!DB.project_board) DB.project_board = [];
  const nextRow = {
    proj_id: payload.proj_id,
    name: payload.name || '-',
    domain: payload.domain || '-',
    phase: payload.phase || 'planning',
    stakeholder: payload.stakeholder || '-',
    blocker: payload.blocker || '-',
    next_action: payload.next_action || '-',
    due: payload.due || '-',
    last_update: getTodayBangkokIso(),
    impact: payload.impact || '-'
  };
  nextRow._q = Object.values(nextRow).filter(v => v != null).join(' ').toLowerCase();

  const pIdx = DB.project_board.findIndex(p => String(p.proj_id || '').trim().toUpperCase() === payload.proj_id);
  if (pIdx >= 0) {
    DB.project_board[pIdx] = Object.assign({}, DB.project_board[pIdx], nextRow);
  } else {
    DB.project_board.push(nextRow);
  }

  projectBacklinksCache = null;
  updateTabCounts();
  ['today', 'system', 'clinic'].forEach(t => dirtyTabs.add(t));
  ensureTabRendered(activeTab);
  scheduleIdleTabPrewarm();
}

async function submitDirectEdit(type) {
  let payload;
  try { payload = buildDirectEditPayload(type); }
  catch (e) { setEditStatus('err', '⚠️ ' + e.message); return; }

  const btnId = type === 'clinic'
    ? 'edit-clinic-save-btn'
    : (type === '3x3' ? 'edit-3x3-save-btn' : 'edit-proj-save-btn');
  const saveBtn = document.getElementById(btnId);
  if (type === 'clinic') applyOptimisticClinicEdit(payload);
  else if (type === '3x3') applyOptimistic3x3Edit(payload);
  else applyOptimisticProjectEdit(payload);

  if (!isCaptureConfigured() || !navigator.onLine) {
    captureQueue.push(Object.assign({}, payload, { queued_at: new Date().toISOString() }));
    saveCaptureQueue();
    closeEditDialog();
    showToast(!isCaptureConfigured() ? '⏳ บันทึกในเครื่องและเก็บเข้าคิวรอส่งแล้ว' : '⏳ ไม่มีอินเทอร์เน็ต — เก็บเข้าคิวรอซิงก์อัตโนมัติแล้ว', 2800);
    return;
  }

  if (saveBtn) saveBtn.disabled = true;
  setEditStatus('ok', '⏳ กำลังบันทึกและซิงก์...');
  try {
    const res = await postToCaptureEndpoint(payload);
    closeEditDialog();
    const wkNote = (type === 'clinic' && res.weekly_updated) ? ' & ตารางสัปดาห์' : '';
    const label = type === 'clinic' ? 'ข้อมูลคลินิก' : (type === '3x3' ? 'สรุป 3x3' : 'โครงการ');
    const syncNote = res.synced === false
      ? ` (เขียนลง Doc แล้ว แต่ซิงก์พลาด: ${res.sync_error || 'error'})`
      : '';
    showToast(`✅ บันทึก${label}${wkNote}สำเร็จ${syncNote}`, 2800);
    if (res.synced !== false) setTimeout(() => syncData(true), 1200);
  } catch (err) {
    captureQueue.push(Object.assign({}, payload, { queued_at: new Date().toISOString() }));
    saveCaptureQueue();
    setEditStatus('err', `⚠️ ส่งไม่สำเร็จ (${err.message}) — เก็บเข้าคิวรอส่งอัตโนมัติแล้ว`);
    showToast('⚠️ ส่งไม่สำเร็จ เก็บไว้ในคิวแล้ว', 2800);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

async function quickUpdateProjectField(projId, patch, toastOk) {
  const pid = String(projId || '').trim().toUpperCase();
  if (!pid) return;
  const existing = (DB.project_board || []).find(p => String(p.proj_id || '').trim().toUpperCase() === pid);
  if (!existing) {
    showToast('⚠️ ไม่พบโครงการ ' + pid, 2200);
    return;
  }
  const basePayload = {
    action: 'capture_project',
    replace: true,
    proj_id: existing.proj_id || pid,
    name: cleanEditableVal(existing.name) || pid,
    domain: cleanEditableVal(existing.domain),
    phase: cleanEditableVal(existing.phase) || 'planning',
    impact: cleanEditableVal(existing.impact) || '-',
    due: cleanEditableVal(existing.due),
    stakeholder: cleanEditableVal(existing.stakeholder),
    blocker: cleanEditableVal(existing.blocker),
    next_action: cleanEditableVal(existing.next_action)
  };
  const payload = Object.assign({}, basePayload, patch || {});
  applyOptimisticProjectEdit(payload);

  if (!isCaptureConfigured() || !navigator.onLine) {
    captureQueue.push(Object.assign({}, payload, { queued_at: new Date().toISOString() }));
    saveCaptureQueue();
    showToast(`${toastOk} (เก็บเข้าคิวรอซิงก์แล้ว)`, 2600);
    return;
  }
  try {
    const res = await postToCaptureEndpoint(payload);
    showToast(toastOk, 2200);
    if (res.synced !== false) setTimeout(() => syncData(true), 1200);
  } catch (err) {
    captureQueue.push(Object.assign({}, payload, { queued_at: new Date().toISOString() }));
    saveCaptureQueue();
    showToast(`⚠️ ซิงก์ไม่สำเร็จ (${err.message}) — เก็บไว้ในคิวแล้ว`, 2800);
  }
}

function quickAdvanceProjectPhase(projId, nextPhase) {
  const phase = String(nextPhase || '').trim() || 'in-progress';
  const msg = phase === 'done'
    ? `✅ ปิดงาน ${projId} แล้ว`
    : `▶ ย้าย ${projId} ไปเป็น ${phase} แล้ว`;
  return quickUpdateProjectField(projId, { phase }, msg);
}

function quickClearProjectBlocker(projId) {
  return quickUpdateProjectField(projId, { blocker: '' }, '🔓 ปลด Blocker แล้ว');
}

async function flushCaptureQueue(opts = {}) {
  if (_queueFlushing) return;
  if (!captureQueue.length) {
    if (!opts.silentEmpty) setEditStatus('ok', 'ไม่มีรายการค้างในคิว');
    return;
  }
  if (!isCaptureConfigured()) {
    setEditStatus('err', '⚠️ กรุณาเข้าสู่ระบบก่อนส่งคิว');
    return;
  }
  _queueFlushing = true;
  setEditStatus('ok', `⏳ กำลังส่งคิว ${captureQueue.length} รายการ...`);
  let sent = 0;
  try {
    while (captureQueue.length > 0) {
      const item = captureQueue[0];
      try {
        const payload = Object.assign({}, item);
        delete payload.queued_at;
        await postToCaptureEndpoint(payload);
        captureQueue.shift();
        sent++;
        saveCaptureQueue();
      } catch (err) {
        const msg = String((err && err.message) || err || '');
        if (/เซสชัน|หมดอายุ|unauthorized|invalid token|invalid session|HTTP 401|HTTP 403/i.test(msg)) {
          setEditStatus('err', '🔒 เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
          wipeLocalSessionData();
          showAuthGate('login', '🔒 เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
          return;
        }
        setEditStatus('err', `⚠️ ส่งสำเร็จ ${sent} รายการ, ค้าง ${captureQueue.length} รายการ (${msg})`);
        saveCaptureQueue();
        return;
      }
    }
    setEditStatus('ok', `✅ ส่งคิวครบ ${sent} รายการแล้ว`);
    showToast(`✅ ส่งคิวครบ ${sent} รายการแล้ว`, 2600);
    setTimeout(() => syncData(true), 1200);
  } finally {
    _queueFlushing = false;
  }
}

async function testCaptureConnection() {
  saveCaptureCfg();
  if (!isCaptureConfigured()) return;
  setSettingsStatus('ok', '⏳ กำลังทดสอบเชื่อมต่อ Apps Script...');
  try {
    const res = await postToCaptureEndpoint({ action: 'ping' });
    setSettingsStatus('ok', `✅ เชื่อมต่อสำเร็จ! Sync Engine v${res.version || '-'} (${res.server_time || ''})`);
    showToast('✅ เชื่อมต่อ Apps Script สำเร็จ', 2200);
  } catch (err) {
    setSettingsStatus('err', `❌ เชื่อมต่อไม่สำเร็จ: ${err.message}`);
  }
}

async function triggerRemotePriceRefresh() {
  if (!isCaptureConfigured()) {
    openSettingsDialog();
    setSettingsStatus('warn', 'ℹ️ ตั้งค่า Web App URL & Token ก่อนสั่งอัปเดตราคาทันทีจากในแอป (หรือรันอัตโนมัติทุกวัน 04:00 น.)');
    return;
  }
  showToast('⏳ กำลังสั่งอัปเดตราคาสินทรัพย์ทั้งหมด...', 2400);
  try {
    const res = await postToCaptureEndpoint({ action: 'refresh_prices' });
    const ps = res.price_sync || {};
    if (ps.failed > 0) {
      showToast(`⚠️ อัปเดตราคาแล้ว: สำเร็จ ${ps.ok}/${ps.total}, พลาด ${ps.failed} ตัว`, 3800);
    } else {
      showToast(`🟢 อัปเดตราคาสินทรัพย์ครบ ${ps.ok}/${ps.total} ตัวแล้ว`, 2800);
    }
    setTimeout(() => syncData(false), 1200);
  } catch (err) {
    showToast(`❌ อัปเดตราคาไม่สำเร็จ: ${err.message}`, 3600);
  }
}

async function syncNoteSummariesWithCloud(opts = {}) {
  if (_noteSumSyncInFlight) return false;
  if (!noteSummariesDirty || !isCaptureConfigured()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  _noteSumSyncInFlight = true;
  const startSeq = noteSummariesMutSeq;
  try {
    const res = await postToCaptureEndpoint({
      action: 'save_note_summary',
      note_summaries: noteSummariesMap
    });
    if (res && res.note_summaries && typeof applyMergedCloudNoteSummaries === 'function') {
      applyMergedCloudNoteSummaries(res.note_summaries);
    }
    if (noteSummariesMutSeq === startSeq) {
      noteSummariesDirty = false;
      saveLocalNoteSummaries();
    }
    return true;
  } catch (err) {
    const msg = String((err && err.message) || err || '');
    if (/ไม่รู้จัก\s*action/i.test(msg)) return false;
    if (!opts.silent) setSettingsStatus('err', `❌ ซิงก์สรุปโน้ตไม่สำเร็จ: ${msg}`);
    return false;
  } finally {
    _noteSumSyncInFlight = false;
  }
}

async function syncMarksWithCloud(mode = 'merge', opts = {}) {
  const silent = Boolean(opts && opts.silent);
  if (!isCaptureConfigured()) return false;
  if (_marksSyncInFlight) {
    _marksSyncPending = true;
    return false;
  }
  _marksSyncInFlight = true;
  const startSeq = marksMutSeq;
  if (!silent) setSettingsStatus('ok', '⏳ กำลังซิงก์หมุดปัก & รายการติ๊กเสร็จ...');
  try {
    const payload = mode === 'pull'
      ? { action: 'sync_marks', mode: 'pull' }
      : Object.assign({ action: 'sync_marks', mode }, buildMarksPayload());
    const res = await postToCaptureEndpoint(payload);
    if (res.marks) {
      applyMergedCloudMarks(res.marks);
    }
    if (mode !== 'pull' && marksMutSeq === startSeq) {
      marksDirty = false;
      saveLocalMarks();
    }
    _lastMarksPullAt = Date.now();
    const statusEl = document.getElementById('marks-sync-status');
    if (statusEl) {
      statusEl.textContent = `ซิงก์ล่าสุดเมื่อ ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${Object.keys(pinMap).length} หมุด, ${Object.keys(doneMap).length} เสร็จ)`;
    }
    if (!silent) {
      setSettingsStatus('ok', `✅ ซิงก์หมุด & ติ๊กเสร็จเรียบร้อย (${Object.keys(pinMap).length} หมุด, ${Object.keys(doneMap).length} เสร็จ)`);
      showToast('☁️ ซิงก์หมุดและติ๊กเสร็จข้ามเครื่องแล้ว', 2400);
    }
    if (marksDirty && marksMutSeq !== startSeq) {
      _marksSyncPending = true;
    }
    return true;
  } catch (err) {
    if (!silent) setSettingsStatus('err', `❌ ซิงก์ไม่สำเร็จ: ${err.message}`);
    else {
      const statusEl = document.getElementById('marks-sync-status');
      if (statusEl) statusEl.textContent = `⚠️ ซิงก์อัตโนมัติรอเชื่อมต่อ: ${err.message}`;
    }
    return false;
  } finally {
    _marksSyncInFlight = false;
    if (_marksSyncPending) {
      _marksSyncPending = false;
      setTimeout(() => { syncMarksWithCloud('merge', { silent: true }); }, 150);
    }
  }
}

/* ==================== v9.19.0 / v9.24.0: OWNER LOCK GATE, LOCAL PIN, BIOMETRIC, AUTO-LOCK & PAIRING ==================== */
function getStoredPinRecord() {
  try {
    const raw = localStorage.getItem(SB_LOCAL_PIN_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return (p && p.salt && p.hash) ? p : null;
  } catch (e) { return null; }
}

function hasLocalPin() {
  return Boolean(getStoredPinRecord());
}

function getStoredBiometricRecord() {
  try {
    const raw = localStorage.getItem(SB_BIOMETRIC_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw);
    return (b && b.id && b.rawId) ? b : null;
  } catch (e) { return null; }
}

function hasBiometricLock() {
  return Boolean(getStoredBiometricRecord());
}

function hasDeviceLock() {
  return hasLocalPin() || hasBiometricLock();
}

function isPinSessionUnlocked() {
  if (!hasDeviceLock()) return true;
  try { return sessionStorage.getItem(SB_PIN_UNLOCKED_KEY) === '1'; } catch (e) { return false; }
}

function isAppUnlocked() {
  return isCaptureConfigured() && isPinSessionUnlocked();
}

function getAutoLockMinutes() {
  if (_cachedAutoLockMins !== null) return _cachedAutoLockMins;
  try {
    const v = Number(localStorage.getItem(SB_AUTOLOCK_MIN_KEY) || 0);
    _cachedAutoLockMins = [0, 5, 15, 30].includes(v) ? v : 0;
  } catch (e) { _cachedAutoLockMins = 0; }
  return _cachedAutoLockMins;
}

function setAutoLockMinutes(val) {
  const n = Number(val);
  const safe = [0, 5, 15, 30].includes(n) ? n : 0;
  _cachedAutoLockMins = safe;
  try { localStorage.setItem(SB_AUTOLOCK_MIN_KEY, String(safe)); } catch (e) {}
  _lastActivityAt = Date.now();
  showToast(safe > 0 ? `⏱️ ล็อกอัตโนมัติเมื่อไม่ใช้งาน ${safe} นาที` : '⏱️ ปิดการล็อกอัตโนมัติแล้ว', 2200);
}

function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return bytesToB64(arr).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(b64url) {
  let b64 = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return b64ToBytes(b64);
}

function utf8ToB64Url(str) {
  const bytes = new TextEncoder().encode(str);
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToUtf8(b64url) {
  let b64 = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return new TextDecoder().decode(b64ToBytes(b64));
}

function abortPendingBiometric() {
  if (_bioAbortController) {
    try { _bioAbortController.abort(); } catch (e) {}
    _bioAbortController = null;
  }
}

async function checkBiometricSupport() {
  if (_bioSupportCached) return _bioSupportCached;
  if (!window.isSecureContext) {
    _bioSupportCached = { supported: false, reason: 'ต้องเปิดผ่าน HTTPS หรือ localhost เท่านั้น' };
    return _bioSupportCached;
  }
  if (typeof window.PublicKeyCredential === 'undefined' || !navigator.credentials || typeof navigator.credentials.create !== 'function' || typeof navigator.credentials.get !== 'function') {
    _bioSupportCached = { supported: false, reason: 'เบราว์เซอร์นี้ไม่รองรับ WebAuthn / สแกนนิ้ว' };
    return _bioSupportCached;
  }
  try {
    if (typeof window.PublicKeyCredential.getClientCapabilities === 'function') {
      const caps = await window.PublicKeyCredential.getClientCapabilities();
      if (caps && (caps.userVerifyingPlatformAuthenticator || caps.passkeyPlatformAuthenticator)) {
        _bioSupportCached = { supported: true, reason: '' };
        return _bioSupportCached;
      }
    }
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      const ok = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      _bioSupportCached = ok
        ? { supported: true, reason: '' }
        : { supported: false, reason: 'อุปกรณ์นี้ยังไม่มีตัวสแกนนิ้ว / Face ID ที่พร้อมใช้งาน' };
      return _bioSupportCached;
    }
  } catch (e) {
    _bioSupportCached = { supported: false, reason: 'ตรวจสอบความพร้อมการสแกนนิ้วไม่สำเร็จ' };
    return _bioSupportCached;
  }
  _bioSupportCached = { supported: false, reason: 'อุปกรณ์นี้ไม่รองรับ Platform Authenticator' };
  return _bioSupportCached;
}

function derToP1363Signature(derBytes, coordLen = 32) {
  const bytes = derBytes instanceof Uint8Array ? derBytes : new Uint8Array(derBytes);
  if (bytes.length === coordLen * 2 && bytes[0] !== 0x30) return bytes;
  if (bytes.length < 8 || bytes[0] !== 0x30) {
    throw new Error('รูปแบบลายเซ็น ECDSA (DER) ไม่ถูกต้อง');
  }
  let pos = 1;
  let seqLen = bytes[pos++];
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    if (lenBytes < 1 || lenBytes > 2 || pos + lenBytes > bytes.length) {
      throw new Error('ความยาวลำดับ DER ไม่ถูกต้อง');
    }
    seqLen = 0;
    for (let i = 0; i < lenBytes; i++) seqLen = (seqLen << 8) | bytes[pos++];
  }
  if (pos + seqLen > bytes.length) {
    throw new Error('ความยาวลำดับ DER เกินขนาดข้อมูล');
  }
  const readInt = () => {
    if (pos + 2 > bytes.length || bytes[pos++] !== 0x02) {
      throw new Error('ไม่พบจำนวนเต็ม DER');
    }
    const len = bytes[pos++];
    if (pos + len > bytes.length) throw new Error('ความยาวจำนวนเต็ม DER ไม่ครบ');
    let slice = bytes.subarray(pos, pos + len);
    pos += len;
    while (slice.length > 0 && slice[0] === 0x00 && slice.length > coordLen) {
      slice = slice.subarray(1);
    }
    if (slice.length > coordLen) throw new Error('ค่า r/s เกินขนาดที่รองรับ');
    const out = new Uint8Array(coordLen);
    out.set(slice, coordLen - slice.length);
    return out;
  };
  const r = readInt();
  const s = readInt();
  const sig = new Uint8Array(coordLen * 2);
  sig.set(r, 0);
  sig.set(s, coordLen);
  return sig;
}

async function verifyBiometricAssertion(assertion, expectedChallengeB64Url, storedRec, expectedOrigin) {
  if (!assertion || !assertion.response || !storedRec) {
    return { ok: false, error: 'ข้อมูลการยืนยันตัวตนไม่ครบถ้วน' };
  }
  const rawIdBytes = assertion.rawId ? new Uint8Array(assertion.rawId) : null;
  const gotId = assertion.id || (rawIdBytes ? bytesToB64Url(rawIdBytes) : '');
  const expectedId = storedRec.id || storedRec.rawId;
  if (!gotId || (gotId !== storedRec.id && gotId !== storedRec.rawId)) {
    return { ok: false, error: 'credential ID ไม่ตรงกับที่ลงทะเบียนไว้ในเครื่องนี้' };
  }
  if (rawIdBytes && storedRec.rawId && bytesToB64Url(rawIdBytes) !== storedRec.rawId && gotId !== expectedId) {
    return { ok: false, error: 'rawId ไม่ตรงกับที่ลงทะเบียนไว้' };
  }

  let clientData;
  try {
    const cdBytes = new Uint8Array(assertion.response.clientDataJSON);
    clientData = JSON.parse(new TextDecoder().decode(cdBytes));
  } catch (e) {
    return { ok: false, error: 'อ่าน clientDataJSON ไม่ได้' };
  }
  if (!clientData || clientData.type !== 'webauthn.get') {
    return { ok: false, error: 'ประเภทการยืนยันตัวตนไม่ถูกต้อง' };
  }
  if (!expectedChallengeB64Url || clientData.challenge !== expectedChallengeB64Url) {
    return { ok: false, error: 'Challenge ไม่ตรงกัน (อาจมีการส่งซ้ำ)' };
  }
  if (expectedOrigin && clientData.origin !== expectedOrigin) {
    return { ok: false, error: 'Origin ไม่ตรงกับเว็บไซต์นี้' };
  }

  const authData = assertion.response.authenticatorData ? new Uint8Array(assertion.response.authenticatorData) : null;
  if (!authData || authData.length < 37) {
    return { ok: false, error: 'ข้อมูล authenticatorData ไม่สมบูรณ์' };
  }
  if (expectedOrigin && window.crypto && window.crypto.subtle && typeof URL === 'function') {
    try {
      const rpId = new URL(expectedOrigin).hostname;
      const expectedRpHash = new Uint8Array(await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)));
      let diff = 0;
      for (let i = 0; i < 32; i++) diff |= authData[i] ^ expectedRpHash[i];
      if (diff !== 0) {
        return { ok: false, error: 'RP ID ไม่ตรงกับโดเมนนี้' };
      }
    } catch (e) {
      return { ok: false, error: 'ตรวจสอบ RP ID ไม่สำเร็จ' };
    }
  }
  const flags = authData[32];
  // Bit 0 (0x01) = User Present (UP), Bit 2 (0x04) = User Verified (UV)
  if ((flags & 0x05) !== 0x05) {
    return { ok: false, error: 'ไม่ผ่านการยืนยันตัวตนด้วยเจ้าของเครื่อง (UP/UV)' };
  }

  if (storedRec.spki) {
    const alg = Number(storedRec.alg);
    if (!window.crypto || !window.crypto.subtle) {
      return { ok: false, error: 'เบราว์เซอร์นี้ไม่รองรับการตรวจสอบลายเซ็น WebAuthn' };
    }
    if (!assertion.response.signature) {
      return { ok: false, error: 'ไม่พบลายเซ็นดิจิทัลจากอุปกรณ์' };
    }
    if (alg !== -7 && alg !== -257 && alg !== -8) {
      return { ok: false, error: 'อัลกอริทึมลายเซ็น WebAuthn ไม่รองรับ' };
    }
    try {
      const cdHash = new Uint8Array(await window.crypto.subtle.digest('SHA-256', new Uint8Array(assertion.response.clientDataJSON)));
      const signedData = new Uint8Array(authData.length + cdHash.length);
      signedData.set(authData, 0);
      signedData.set(cdHash, authData.length);
      const spkiBytes = b64ToBytes(storedRec.spki);
      const rawSig = new Uint8Array(assertion.response.signature);
      let pubKey;
      let valid = false;
      if (alg === -7) {
        pubKey = await window.crypto.subtle.importKey(
          'spki', spkiBytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']
        );
        const sigP1363 = derToP1363Signature(rawSig, 32);
        valid = await window.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, sigP1363, signedData);
      } else if (alg === -257) {
        pubKey = await window.crypto.subtle.importKey(
          'spki', spkiBytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']
        );
        valid = await window.crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, pubKey, rawSig, signedData);
      } else if (alg === -8) {
        pubKey = await window.crypto.subtle.importKey(
          'spki', spkiBytes, { name: 'Ed25519' }, false, ['verify']
        );
        valid = await window.crypto.subtle.verify({ name: 'Ed25519' }, pubKey, rawSig, signedData);
      }
      if (!valid) {
        return { ok: false, error: 'ลายเซ็นยืนยันตัวตนไม่ถูกต้อง' };
      }
    } catch (e) {
      return { ok: false, error: 'ตรวจสอบลายเซ็นดิจิทัลไม่สำเร็จ' };
    }
  }
  return { ok: true };
}

async function registerBiometricUnlock() {
  const sup = await checkBiometricSupport();
  if (!sup.supported) {
    setSettingsStatus('err', '⚠️ ' + (sup.reason || 'อุปกรณ์นี้ไม่รองรับการสแกนนิ้ว / Face ID'));
    showToast('⚠️ ' + (sup.reason || 'ไม่รองรับการสแกนนิ้ว'), 3000);
    return false;
  }
  abortPendingBiometric();
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  _bioAbortController = ctrl;
  try {
    const challenge = new Uint8Array(32);
    const userId = new Uint8Array(16);
    window.crypto.getRandomValues(challenge);
    window.crypto.getRandomValues(userId);
    const uname = authUsername || 'owner';
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Second Brain' },
        user: { id: userId, name: uname, displayName: uname },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -8 },
          { type: 'public-key', alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'preferred',
          userVerification: 'required'
        },
        attestation: 'none',
        timeout: 60000
      },
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    if (!cred) {
      setSettingsStatus('err', '⚠️ ยกเลิกการลงทะเบียนสแกนนิ้ว');
      return false;
    }
    const rawIdBytes = new Uint8Array(cred.rawId);
    let transports = ['internal'];
    if (cred.response && typeof cred.response.getTransports === 'function') {
      const t = cred.response.getTransports();
      if (Array.isArray(t) && t.length) transports = t;
    }
    let spki = '';
    let alg = null;
    if (cred.response && typeof cred.response.getPublicKey === 'function') {
      try {
        const pk = cred.response.getPublicKey();
        if (pk) spki = bytesToB64(new Uint8Array(pk));
      } catch (e) {}
    }
    if (cred.response && typeof cred.response.getPublicKeyAlgorithm === 'function') {
      try {
        const a = cred.response.getPublicKeyAlgorithm();
        if (Number.isFinite(a)) alg = a;
      } catch (e) {}
    }
    const rec = {
      id: cred.id || bytesToB64Url(rawIdBytes),
      rawId: bytesToB64Url(rawIdBytes),
      transports,
      spki,
      alg,
      created_at: new Date().toISOString()
    };
    localStorage.setItem(SB_BIOMETRIC_KEY, JSON.stringify(rec));
    try { sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1'); } catch (e) {}
    refreshPrivacySettingsUi();
    applyPrivateMetadataUi();
    setSettingsStatus('ok', '✅ เปิดใช้งานปลดล็อกด้วยสแกนนิ้ว / Face ID เรียบร้อยแล้ว');
    showToast('✅ เปิดใช้งานสแกนนิ้ว / Face ID แล้ว', 2600);
    return true;
  } catch (err) {
    const name = err && err.name;
    let msg = 'ลงทะเบียนสแกนนิ้วไม่สำเร็จ';
    if (name === 'NotAllowedError') msg = 'ยกเลิกหรือหมดเวลาการสแกนนิ้ว / Face ID';
    else if (name === 'SecurityError') msg = 'ต้องเปิดผ่าน HTTPS และโดเมนที่ปลอดภัย';
    else if (name === 'NotSupportedError') msg = 'อุปกรณ์นี้ไม่รองรับการลงทะเบียนสแกนนิ้ว';
    else if (name === 'AbortError') msg = 'ยกเลิกคำขอสแกนนิ้วก่อนหน้า';
    else if (err && err.message) msg = err.message;
    setSettingsStatus('err', '⚠️ ' + msg);
    if (name !== 'AbortError') showToast('⚠️ ' + msg, 2800);
    return false;
  } finally {
    if (_bioAbortController === ctrl) _bioAbortController = null;
  }
}

async function unlockWithBiometric() {
  const stored = getStoredBiometricRecord();
  if (!stored) {
    setAuthStatus('err', '⚠️ ยังไม่ได้เปิดใช้งานสแกนนิ้วในเครื่องนี้');
    return false;
  }
  if (!navigator.credentials || typeof navigator.credentials.get !== 'function') {
    setAuthStatus('err', '⚠️ เบราว์เซอร์นี้ไม่รองรับ WebAuthn');
    return false;
  }
  abortPendingBiometric();
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  _bioAbortController = ctrl;
  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);
    const challengeB64Url = bytesToB64Url(challenge);
    setAuthStatus('info', '👆 กรุณายืนยันตัวตนด้วยสแกนนิ้ว / Face ID...');
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{
          type: 'public-key',
          id: b64UrlToBytes(stored.rawId),
          transports: Array.isArray(stored.transports) && stored.transports.length ? stored.transports : ['internal']
        }],
        userVerification: 'required',
        timeout: 60000
      },
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    const verified = await verifyBiometricAssertion(assertion, challengeB64Url, stored, window.location.origin);
    if (!verified.ok) {
      setAuthStatus('err', '❌ ' + (verified.error || 'ยืนยันตัวตนไม่สำเร็จ'));
      return false;
    }
    const inp = document.getElementById('auth-pin-input');
    if (inp) inp.value = '';
    try { sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1'); } catch (e) {}
    enterUnlockedApp();
    showToast('🔓 ปลดล็อกด้วยสแกนนิ้ว / Face ID เรียบร้อยแล้ว', 2000);
    return true;
  } catch (err) {
    const name = err && err.name;
    if (name === 'NotAllowedError') {
      setAuthStatus('info', hasLocalPin() ? 'ยกเลิกการสแกนนิ้ว — ใช้รหัส PIN แทนได้ค่ะ' : 'ยกเลิกหรือหมดเวลาการสแกนนิ้ว — แตะลองใหม่ได้ค่ะ');
    } else if (name === 'AbortError') {
      // Quietly ignore aborted prompt
    } else {
      setAuthStatus('err', '❌ ปลดล็อกด้วยสแกนนิ้วไม่สำเร็จ: ' + ((err && err.message) || name || 'error'));
    }
    return false;
  } finally {
    if (_bioAbortController === ctrl) _bioAbortController = null;
  }
}

async function removeBiometricUnlock() {
  const ok = await openConfirmDialog({
    title: 'ปิดใช้สแกนนิ้ว / Face ID',
    message: 'ต้องการลบข้อมูลปลดล็อกด้วยสแกนนิ้ว / Face ID ของเครื่องนี้หรือไม่? (ยังใช้รหัส PIN หรือรหัสผ่านเข้าสู่ระบบได้)',
    confirmLabel: 'ปิดใช้งาน',
    danger: true
  });
  if (!ok) return;
  try {
    localStorage.removeItem(SB_BIOMETRIC_KEY);
    if (!hasDeviceLock()) sessionStorage.removeItem(SB_PIN_UNLOCKED_KEY);
  } catch (e) {}
  refreshPrivacySettingsUi();
  applyPrivateMetadataUi();
  showToast('ปิดใช้สแกนนิ้ว / Face ID เรียบร้อยแล้ว', 2000);
}

async function derivePinHash(pin, saltBytes, iter = 100000) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการเข้ารหัส PIN (Web Crypto API)');
  }
  const enc = new TextEncoder();
  const keyMat = await window.crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-256' }, keyMat, 256);
  return bytesToB64(new Uint8Array(bits));
}

function toggleAuthPassword(inputId, btn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  if (btn) btn.textContent = show ? '🙈' : '👁️';
}

function setAuthStatus(type, msg) {
  const el = document.getElementById('auth-status');
  if (!el) return;
  if (!msg) { el.className = 'auth-status'; el.textContent = ''; return; }
  el.className = 'auth-status is-show is-' + type;
  el.textContent = msg;
}

function setShellLocked(locked) {
  const shell = document.getElementById('app-shell');
  const gate = document.getElementById('auth-gate');
  document.body.classList.toggle('is-locked', locked);
  if (shell) {
    shell.inert = locked;
    shell.setAttribute('aria-hidden', locked ? 'true' : 'false');
  }
  if (gate) gate.classList.toggle('is-hidden', !locked);
  _appUnlocked = !locked;
}

const ALL_DIALOG_OVERLAYS = [
  ['sync-dialog', 'sync'],
  ['cmd-dialog', 'cmd'],
  ['backlink-dialog', 'backlink'],
  ['edit-dialog', 'edit'],
  ['settings-dialog', 'settings'],
  ['detail-dialog', 'detail'],
  ['confirm-dialog', 'confirm'],
  ['pin-dialog', 'pin'],
  ['select-popup-dialog', 'select-popup']
];

function closeAllOpenDialogs(opts = {}) {
  const exceptId = opts && opts.except ? String(opts.except) : '';
  ALL_DIALOG_OVERLAYS.forEach(([id, overlayName]) => {
    if (exceptId && id === exceptId) return;
    const dlg = document.getElementById(id);
    if (!dlg) return;
    if (id === 'confirm-dialog' && _confirmResolver && dlg.open) {
      const res = _confirmResolver;
      _confirmResolver = null;
      try { res(false); } catch (e) {}
    }
    if (id === 'select-popup-dialog') {
      if (_activeAdaptiveSelect && _activeAdaptiveSelect.triggerBtn && typeof _activeAdaptiveSelect.triggerBtn.setAttribute === 'function') {
        _activeAdaptiveSelect.triggerBtn.setAttribute('aria-expanded', 'false');
      }
      _activeAdaptiveSelect = null;
    }
    if (dlg.open || dlg.hasAttribute('open')) {
      dlg._closing = false;
      dlg._closingViaApp = true;
      dlg.removeAttribute('data-closing');
      if (typeof dlg.close === 'function') {
        try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); }
      } else {
        dlg.removeAttribute('open');
      }
      if (typeof clearOverlayHistory === 'function') {
        clearOverlayHistory(overlayName, { skipHistoryBack: true });
      }
    }
  });
  if (typeof closeMascotPopup === 'function') closeMascotPopup({ skipHistoryBack: true });
  if (typeof closePagePicker === 'function') closePagePicker({ skipHistoryBack: true });
}

function showAuthGate(mode = 'login', msg = '') {
  abortPendingBiometric();
  closeAllOpenDialogs({ skipHistoryBack: true });
  setShellLocked(true);
  const loginForm = document.getElementById('auth-login-form');
  const setupForm = document.getElementById('auth-setup-form');
  const pinForm = document.getElementById('auth-pin-form');
  const title = document.getElementById('auth-gate-title');
  const sub = document.getElementById('auth-gate-sub');
  const guide = document.getElementById('auth-setup-guide');
  const savedUrl = getSavedApiUrl();
  if (loginForm) loginForm.classList.add('is-hidden');
  if (setupForm) setupForm.classList.add('is-hidden');
  if (pinForm) pinForm.classList.add('is-hidden');

  if (mode === 'pin') {
    const hasBio = hasBiometricLock();
    const hasPin = hasLocalPin();
    const bioWrap = document.getElementById('auth-bio-wrap');
    const bioSep = document.getElementById('auth-bio-sep');
    const pinFields = document.getElementById('auth-pin-fields');
    if (bioWrap) bioWrap.classList.toggle('is-hidden', !hasBio);
    if (bioSep) bioSep.classList.toggle('is-hidden', !(hasBio && hasPin));
    if (pinFields) pinFields.classList.toggle('is-hidden', !hasPin);
    if (pinForm) pinForm.classList.remove('is-hidden');
    if (guide) guide.style.display = 'none';
    if (title) title.textContent = 'ปลดล็อก Second Brain';
    if (sub) {
      sub.textContent = hasBio && hasPin
        ? 'สแกนนิ้ว / Face ID หรือกรอกรหัส PIN ของเครื่องนี้'
        : (hasBio ? 'ยืนยันตัวตนด้วยสแกนนิ้ว / Face ID ของเครื่องนี้' : 'กรอกรหัส PIN ของเครื่องนี้เพื่อเข้าใช้งาน');
    }
    setTimeout(() => {
      if (hasBio) document.getElementById('auth-bio-btn')?.focus();
      else if (hasPin) document.getElementById('auth-pin-input')?.focus();
    }, 50);
  } else if (mode === 'setup') {
    if (setupForm) setupForm.classList.remove('is-hidden');
    if (guide) guide.style.display = '';
    if (title) title.textContent = 'เข้าสู่ระบบครั้งแรก';
    if (sub) sub.textContent = 'เชื่อมต่อด้วย CAPTURE_TOKEN เพื่อเข้าไปตั้ง Username / Password';
    const urlEl = document.getElementById('auth-url');
    if (urlEl && savedUrl) urlEl.value = savedUrl;
    setTimeout(() => {
      if (urlEl && !urlEl.value) urlEl.focus();
      else document.getElementById('auth-token')?.focus();
    }, 50);
  } else {
    if (loginForm) loginForm.classList.remove('is-hidden');
    if (guide) guide.style.display = '';
    if (title) title.textContent = 'Second Brain (Private)';
    if (sub) sub.textContent = 'เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่านของคุณ';
    const urlWrap = document.getElementById('auth-login-url-wrap');
    const urlEl = document.getElementById('auth-login-url');
    if (urlEl && savedUrl) urlEl.value = savedUrl;
    if (urlWrap) urlWrap.style.display = savedUrl ? 'none' : '';
    const userEl = document.getElementById('auth-user');
    if (userEl && authUsername && !userEl.value) userEl.value = authUsername;
    setTimeout(() => {
      if (!savedUrl && urlEl && !urlEl.value) urlEl.focus();
      else if (userEl && !userEl.value) userEl.focus();
      else document.getElementById('auth-pass')?.focus();
    }, 50);
  }
  setAuthStatus(msg ? 'err' : '', msg);
}

function applyPrivateMetadataUi() {
  const meta = (DB && DB.metadata) || {};
  const owner = String(meta.owner || '').trim();
  const h1 = document.getElementById('hero-greeting');
  if (h1) h1.textContent = owner ? `สวัสดีค่ะ ${owner} ✨` : 'Second Brain ✨';
  if (_appUnlocked && owner) {
    document.title = `Second Brain — ${owner}`;
  } else {
    document.title = 'Second Brain — Private Workspace';
  }
  const links = meta.links || {};
  const weeklyA = document.getElementById('mp-link-weekly');
  const masterA = document.getElementById('mp-link-master');
  const weeklyUrl = safeGoogleUrl(links.weekly_folder);
  if (weeklyA) {
    if (weeklyUrl) {
      weeklyA.href = weeklyUrl;
      weeklyA.classList.remove('is-hidden');
    } else {
      weeklyA.href = '#';
      weeklyA.classList.add('is-hidden');
    }
  }
  const wkCardLink = document.getElementById('weekly-doc-link');
  if (wkCardLink) {
    const wkUrl = safeGoogleUrl(DB?.weekly_doc_url || DB?.w42_doc_url || links.weekly_folder || '');
    if (wkUrl) {
      wkCardLink.href = wkUrl;
      wkCardLink.classList.remove('is-hidden');
    } else {
      wkCardLink.href = '#';
      wkCardLink.classList.add('is-hidden');
    }
  }
  const noteDriveA = document.getElementById('note-drive-link');
  const idxUrl = safeGoogleUrl(links.reference_folder) || safeGoogleUrl(links.index_folder);
  if (noteDriveA) {
    if (idxUrl) {
      noteDriveA.href = idxUrl;
      noteDriveA.classList.remove('is-hidden');
    } else {
      noteDriveA.href = '#';
      noteDriveA.classList.add('is-hidden');
    }
  }
  const masterUrl = safeGoogleUrl(links.master_doc);
  if (masterA) {
    if (masterUrl) {
      masterA.href = masterUrl;
      masterA.classList.remove('is-hidden');
    } else {
      masterA.href = '#';
      masterA.classList.add('is-hidden');
    }
  }
  const lockBtn = document.getElementById('mp-lock-btn');
  if (lockBtn) lockBtn.classList.toggle('is-hidden', !hasDeviceLock());
}

function refreshPrivacySettingsUi() {
  const loginSt = document.getElementById('priv-login-status');
  if (loginSt) {
    loginSt.textContent = authUsername
      ? `บัญชี: ${authUsername} ✅`
      : (isCaptureConfigured() ? 'ยังไม่ได้ตั้ง Username / Password' : 'ยังไม่ได้เข้าสู่ระบบ');
  }
  const credUser = document.getElementById('cred-username');
  if (credUser && authUsername && !credUser.value) credUser.value = authUsername;
  const curWrap = document.getElementById('cred-cur-pass-wrap');
  const isSessionTok = String(captureCfg.token || '').startsWith('sess_');
  if (curWrap) curWrap.classList.toggle('is-hidden', !isSessionTok);
  const pinSt = document.getElementById('priv-pin-status');
  const rmBtn = document.getElementById('priv-pin-remove-btn');
  const hasPin = hasLocalPin();
  const hasBio = hasBiometricLock();
  const hasLock = hasPin || hasBio;
  if (pinSt) pinSt.textContent = hasPin ? 'PIN เครื่องนี้: เปิดใช้งานแล้ว ✅' : 'PIN เครื่องนี้: ยังไม่ได้ตั้ง';
  if (rmBtn) rmBtn.classList.toggle('is-hidden', !hasPin);
  const bioSt = document.getElementById('priv-bio-status');
  const bioSetupBtn = document.getElementById('priv-bio-setup-btn');
  const bioRmBtn = document.getElementById('priv-bio-remove-btn');
  if (bioSt) bioSt.textContent = hasBio ? 'สแกนนิ้ว / Face ID: เปิดใช้งานแล้ว ✅' : 'สแกนนิ้ว / Face ID: ยังไม่ได้ตั้ง';
  if (bioRmBtn) bioRmBtn.classList.toggle('is-hidden', !hasBio);
  if (bioSetupBtn) {
    bioSetupBtn.textContent = hasBio ? '👆 ลงทะเบียนใหม่' : '👆 เปิดใช้สแกนนิ้ว';
    checkBiometricSupport().then(sup => {
      if (!bioSetupBtn) return;
      bioSetupBtn.disabled = !sup.supported;
      if (!sup.supported && bioSt && !hasBio) {
        bioSt.textContent = `สแกนนิ้ว / Face ID: ไม่รองรับ (${sup.reason})`;
      }
    }).catch(() => {});
  }
  const sel = document.getElementById('priv-autolock-select');
  if (sel) {
    sel.value = String(getAutoLockMinutes());
    if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('priv-autolock-select');
  }
  const lockBtn = document.getElementById('mp-lock-btn');
  if (lockBtn) lockBtn.classList.toggle('is-hidden', !hasLock);
}

function promptSetLocalPin() {
  if (!window.crypto || !window.crypto.subtle) {
    showToast('⚠️ เบราว์เซอร์นี้ไม่รองรับการเข้ารหัส PIN (ต้องเปิดผ่าน HTTPS)', 3200);
    return;
  }
  openPinDialog();
}

async function removeLocalPin() {
  const ok = await openConfirmDialog({
    title: 'ลบรหัส PIN',
    message: 'ต้องการลบรหัส PIN สำหรับปลดล็อกเครื่องนี้หรือไม่? (ยังต้องใช้รหัสผ่านหากล็อกเอาท์)',
    confirmLabel: 'ลบ PIN',
    danger: true
  });
  if (!ok) return;
  try {
    localStorage.removeItem(SB_LOCAL_PIN_KEY);
    if (!hasDeviceLock()) sessionStorage.removeItem(SB_PIN_UNLOCKED_KEY);
  } catch (e) {}
  refreshPrivacySettingsUi();
  applyPrivateMetadataUi();
  showToast('ลบรหัส PIN เรียบร้อยแล้ว', 2000);
}

function lockAppNow() {
  if (!hasDeviceLock()) {
    openSettingsDialog();
    showToast('ตั้งรหัส PIN หรือเปิดใช้สแกนนิ้วก่อนใช้งานปุ่มล็อกแอป', 2400);
    return;
  }
  try { sessionStorage.removeItem(SB_PIN_UNLOCKED_KEY); } catch (e) {}
  showAuthGate('pin');
}

function copyServerLink() {
  const url = getSavedApiUrl();
  if (!url) {
    showToast('⚠️ กรุณาเชื่อมต่อเซิร์ฟเวอร์ก่อนคัดลอกลิงก์', 2600);
    return;
  }
  try {
    const link = window.location.origin + window.location.pathname + '#server=' + utf8ToB64Url(url);
    copyTextToClipboard(link, '🔗 คัดลอกลิงก์เปิดแอปแล้ว (ไม่มีรหัสผ่าน) — เปิดในอีกเครื่องแล้วล็อกอินด้วย Username / Password');
  } catch (e) {
    showToast('❌ สร้างลิงก์ไม่สำเร็จ', 2400);
  }
}

function copyDevicePairingLink() {
  copyServerLink();
}

function wipeLocalSessionData(opts = {}) {
  abortPendingBiometric();
  closeAllOpenDialogs({ skipHistoryBack: true });
  const keepApiUrl = !opts.wipeServerUrl;
  const savedUrl = keepApiUrl ? getSavedApiUrl() : '';
  if (_marksSyncTimer) { clearTimeout(_marksSyncTimer); _marksSyncTimer = null; }
  _marksSyncPending = false;
  try {
    Object.keys(localStorage).forEach(k => {
      if (!k.startsWith('sb_')) return;
      if (keepApiUrl && k === SB_API_URL_KEY) return;
      localStorage.removeItem(k);
    });
    Object.keys(sessionStorage).forEach(k => { if (k.startsWith('sb_')) sessionStorage.removeItem(k); });
    if (savedUrl) localStorage.setItem(SB_API_URL_KEY, savedUrl);
  } catch (e) {}
  DB = {};
  NOTION_INDEX = { generated_at: '', counts: { total: 0, by_collection: {} }, items: [] };
  if (typeof invalidateUnifiedNotesCache === 'function') invalidateUnifiedNotesCache();
  doneMap = {}; doneDelMap = {};
  pinMap = {}; pinDelMap = {};
  marksDirty = false;
  noteSummariesMap = {};
  noteSummariesDirty = false;
  noteSummariesMutSeq = 0;
  _cachedAutoLockMins = 0;
  lastDataStamp = '';
  lastSyncSource = 'unknown';
  authUsername = '';
  captureCfg = { url: savedUrl, token: '' };
  captureQueue = [];
  clinicPeriod = 'all';
  mailHideRead = false;
  _openedGmailAt = 0;
  _lastGmailPullAt = 0;
  _gmailSyncAuthMissing = false;
  [
    'cap-cfg-token', 'auth-token', 'auth-pass', 'auth-pin-input',
    'cred-cur-pass', 'cred-new-pass', 'pin-input-1', 'pin-input-2'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  [
    'today-content', 'weekly-tbody', 'weekly-mobile',
    'clinic-tbody', 'clinic-mobile',
    'system-tbody', 'system-mobile', 'system-kanban',
    'stock-tbody', 'stock-mobile',
    'mail-tbody', 'mail-mobile',
    'watchlist-tbody', 'watchlist-mobile',
    'note-tbody', 'note-mobile', 'note-rediscovery-list'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  if (typeof TAB_ORDER !== 'undefined' && typeof dirtyTabs !== 'undefined') {
    TAB_ORDER.forEach(t => dirtyTabs.add(t));
  }
  updateOfflineQueueUi();
  if (typeof syncMailHideReadBtn === 'function') syncMailHideReadBtn();
  applyPrivateMetadataUi();
}

async function logoutAndWipeDevice(opts = {}) {
  const allDevices = Boolean(opts && opts.allDevices);
  const confirmMsg = allDevices
    ? 'ออกจากระบบทุกเครื่องพร้อมกัน? เครื่องอื่นทั้งหมดจะต้องล็อกอินด้วยรหัสผ่านใหม่ทันที'
    : 'ออกจากระบบและล้างข้อมูลออกจากเครื่องนี้?';
  const ok = await openConfirmDialog({
    title: allDevices ? 'ออกจากระบบทุกเครื่อง' : 'ออกจากระบบเครื่องนี้',
    message: confirmMsg,
    confirmLabel: allDevices ? 'ออกทุกเครื่อง' : 'ออกจากระบบ',
    danger: true
  });
  if (!ok) return;
  let remoteLogoutFailed = false;
  if (isCaptureConfigured()) {
    try {
      await postToServerUrl(captureCfg.url, { token: captureCfg.token, action: 'logout', all_devices: allDevices }, { timeoutMs: 4000 });
    } catch (e) {
      remoteLogoutFailed = true;
    }
  }
  if (allDevices && remoteLogoutFailed) {
    const proceed = await openConfirmDialog({
      title: 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ',
      message: 'ไม่สามารถเพิกถอนเซสชันบนเครื่องอื่นได้ในขณะนี้ เซสชันอื่นอาจยังใช้งานได้จนกว่าจะลองใหม่ตอนออนไลน์ ต้องการล้างข้อมูลออกจากเครื่องนี้เลยหรือไม่?',
      confirmLabel: 'ล้างเครื่องนี้เลย',
      danger: true
    });
    if (!proceed) return;
  }
  wipeLocalSessionData(opts);
  showAuthGate('login');
  showToast(
    allDevices && remoteLogoutFailed
      ? '⚠️ ล้างเครื่องนี้แล้ว แต่เซสชันเครื่องอื่นอาจยังทำงานอยู่ (กรุณาลองใหม่เมื่อออนไลน์)'
      : (allDevices ? '🚫 ออกจากระบบทุกเครื่องเรียบร้อยแล้ว' : '🚪 ออกจากระบบและล้างข้อมูลเครื่องนี้แล้ว'),
    allDevices && remoteLogoutFailed ? 4200 : 2600
  );
}

async function loginWithPassword(url, username, password) {
  const cleanUrl = String(url || getSavedApiUrl() || '').trim();
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '').trim();
  if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error('กรุณากรอกลิงก์ Apps Script Web App URL ให้ถูกต้อง');
  }
  if (!cleanUser || !cleanPass) {
    throw new Error('กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบ');
  }
  const res = await postToServerUrl(cleanUrl, {
    action: 'login',
    username: cleanUser,
    password: cleanPass,
    device_label: getDeviceLabel()
  });
  saveApiUrl(cleanUrl);
  captureCfg = { url: cleanUrl, token: String(res.session_token || '').trim() };
  authUsername = String(res.username || cleanUser).trim();
  try {
    localStorage.setItem(SB_CAPTURE_CFG_KEY, JSON.stringify(captureCfg));
    localStorage.setItem(SB_AUTH_USER_KEY, authUsername);
    sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1');
  } catch (e) {}
  if (res.marks) applyMergedCloudMarks(res.marks);
  if (res.note_summaries && typeof applyMergedCloudNoteSummaries === 'function') {
    applyMergedCloudNoteSummaries(res.note_summaries);
  }
  if (res.notion_index && typeof setNotionIndexData === 'function') {
    setNotionIndexData(res.notion_index);
  }
  if (res.data) {
    DB = normalizeDbClient(res.data);
    lastDataStamp = dataStampOf(res.data);
    lastSyncSource = 'live';
    try { localStorage.setItem('sb_master_data_cache', JSON.stringify(res.data)); } catch (e) {}
  }
  const passEl = document.getElementById('auth-pass');
  if (passEl) passEl.value = '';
  enterUnlockedApp({ skipInitialSync: Boolean(res.data) });
  showToast(`✅ ยินดีต้อนรับ ${authUsername}`, 2200);
  return true;
}

async function submitSetCredentials() {
  if (!isCaptureConfigured()) {
    setSettingsStatus('err', '⚠️ กรุณาเข้าสู่ระบบก่อนตั้งชื่อผู้ใช้และรหัสผ่าน');
    return;
  }
  const u = String(document.getElementById('cred-username')?.value || '').trim();
  const curPass = String(document.getElementById('cred-cur-pass')?.value || '').trim();
  const newPass = String(document.getElementById('cred-new-pass')?.value || '').trim();
  if (u.length < 3) {
    setSettingsStatus('err', '⚠️ ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร');
    return;
  }
  if (newPass.length < 6) {
    setSettingsStatus('err', '⚠️ รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
    return;
  }
  const btn = document.getElementById('cred-save-btn');
  if (btn) btn.disabled = true;
  setSettingsStatus('ok', '⏳ กำลังบันทึกรหัสผ่านใหม่...');
  try {
    const res = await postToCaptureEndpoint({
      action: 'set_credentials',
      username: u,
      current_password: curPass,
      new_password: newPass,
      device_label: getDeviceLabel()
    });
    if (res.session_token) {
      captureCfg.token = String(res.session_token).trim();
      try { localStorage.setItem(SB_CAPTURE_CFG_KEY, JSON.stringify(captureCfg)); } catch (e) {}
    }
    authUsername = String(res.username || u).trim();
    try { localStorage.setItem(SB_AUTH_USER_KEY, authUsername); } catch (e) {}
    const cpEl = document.getElementById('cred-cur-pass');
    const npEl = document.getElementById('cred-new-pass');
    if (cpEl) cpEl.value = '';
    if (npEl) npEl.value = '';
    refreshPrivacySettingsUi();
    setSettingsStatus('ok', `✅ ตั้งบัญชี ${authUsername} เรียบร้อยแล้ว (เครื่องอื่นต้องล็อกอินใหม่)`);
    showToast('✅ บันทึก Username / Password เรียบร้อย', 2400);
  } catch (err) {
    setSettingsStatus('err', `❌ บันทึกไม่สำเร็จ: ${err.message}`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function verifyAndPairCredentials(url, token, opts = {}) {
  const cleanUrl = String(url || '').trim();
  const cleanTok = String(token || '').trim();
  if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error('URL ต้องขึ้นต้นด้วย https://script.google.com/');
  }
  if (!cleanTok) {
    throw new Error('กรุณากรอก CAPTURE_TOKEN');
  }
  const prevCfg = Object.assign({}, captureCfg);
  captureCfg = { url: cleanUrl, token: cleanTok };
  try {
    const res = await postToCaptureEndpoint({ action: 'get_data', known_updated: '' });
    saveApiUrl(cleanUrl);
    try { localStorage.setItem(SB_CAPTURE_CFG_KEY, JSON.stringify(captureCfg)); } catch (e) {}
    if (res.marks) applyMergedCloudMarks(res.marks);
    if (res.note_summaries && typeof applyMergedCloudNoteSummaries === 'function') {
      applyMergedCloudNoteSummaries(res.note_summaries);
    }
    if (res.notion_index && typeof setNotionIndexData === 'function') {
      setNotionIndexData(res.notion_index);
    }
    if (res.data) {
      DB = normalizeDbClient(res.data);
      lastDataStamp = dataStampOf(res.data);
      lastSyncSource = 'live';
      try { localStorage.setItem('sb_master_data_cache', JSON.stringify(res.data)); } catch (e) {}
    }
    try { sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1'); } catch (e) {}
    enterUnlockedApp({ skipInitialSync: Boolean(res.data) });
    if (!opts.silent) showToast('✅ ยืนยันตัวตนสำเร็จ — ตั้ง Username / Password ในเมนู 🛡️ ความเป็นส่วนตัว ได้เลย', 3200);
    return true;
  } catch (err) {
    captureCfg = prevCfg;
    throw err;
  }
}

async function handlePairingHash() {
  const h = String(window.location.hash || '');
  const sm = h.match(/#server=([A-Za-z0-9\-_]+)/);
  if (sm) {
    const encodedUrl = sm[1];
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    try {
      const serverUrl = b64UrlToUtf8(encodedUrl).trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(?:\?.*)?$/i.test(serverUrl)) {
        throw new Error('ลิงก์เซิร์ฟเวอร์ไม่ถูกต้อง');
      }
      const prevUrl = getSavedApiUrl();
      if (prevUrl && serverUrl === prevUrl) {
        showAuthGate('login');
        setAuthStatus('ok', '🔗 เชื่อมต่อเซิร์ฟเวอร์เดิมแล้ว');
        return true;
      }
      if (prevUrl && serverUrl !== prevUrl) {
        captureCfg.token = '';
        showAuthGate('login');
        const urlWrap = document.getElementById('auth-login-url-wrap');
        const urlEl = document.getElementById('auth-login-url');
        if (urlWrap) urlWrap.style.display = '';
        if (urlEl) urlEl.value = serverUrl;
        setAuthStatus('warn', '⚠️ ลิงก์นี้ขอเปลี่ยนเซิร์ฟเวอร์ปลายทาง — โปรดตรวจสอบ URL ด้านบนก่อนกรอกรหัสผ่าน');
        return true;
      }
      saveApiUrl(serverUrl);
      showAuthGate('login');
      const urlEl = document.getElementById('auth-login-url');
      if (urlEl) urlEl.value = serverUrl;
      setAuthStatus('ok', '🔗 เชื่อมต่อลิงก์เซิร์ฟเวอร์แล้ว — กรอก Username / Password เพื่อเข้าสู่ระบบ');
      return true;
    } catch (err) {
      showAuthGate('login', '❌ ลิงก์เปิดแอปไม่ถูกต้อง: ' + (err.message || err));
      return false;
    }
  }
  const m = h.match(/#pair=([A-Za-z0-9\-_]+)/);
  if (!m) return false;
  // Immediately wipe deprecated pairing token from URL bar and history
  if (window.history && window.history.replaceState) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  showAuthGate('login');
  setAuthStatus('err', '⚠️ ลิงก์จับคู่แบบเก่า (#pair=) ถูกปิดใช้งานเพื่อความปลอดภัย — ใช้ลิงก์เปิดแอป (#server=) แล้วล็อกอินด้วย Username / Password แทน');
  return false;
}

const SB_PIN_FAILS_KEY = 'sb_pin_fails_v1';
function getPinFailState() {
  try {
    const raw = sessionStorage.getItem(SB_PIN_FAILS_KEY);
    if (!raw) return { count: 0, lockedUntil: 0 };
    const p = JSON.parse(raw);
    return {
      count: Math.max(0, Number(p && p.count) || 0),
      lockedUntil: Math.max(0, Number(p && p.lockedUntil) || 0)
    };
  } catch (e) { return { count: 0, lockedUntil: 0 }; }
}
function savePinFailState(st) {
  try {
    if (!st || (st.count <= 0 && st.lockedUntil <= 0)) sessionStorage.removeItem(SB_PIN_FAILS_KEY);
    else sessionStorage.setItem(SB_PIN_FAILS_KEY, JSON.stringify(st));
  } catch (e) {}
}
function clearPinFailState() {
  savePinFailState(null);
}

function initAuthGate() {
  const loginForm = document.getElementById('auth-login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async e => {
      e.preventDefault();
      const url = document.getElementById('auth-login-url')?.value || getSavedApiUrl();
      const user = document.getElementById('auth-user')?.value || '';
      const pass = document.getElementById('auth-pass')?.value || '';
      const btn = document.getElementById('auth-login-btn');
      if (btn) btn.disabled = true;
      setAuthStatus('info', '⏳ กำลังตรวจสอบชื่อผู้ใช้และรหัสผ่าน...');
      try {
        await loginWithPassword(url, user, pass);
      } catch (err) {
        setAuthStatus('err', '❌ ' + (err.message || err));
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }
  const setupForm = document.getElementById('auth-setup-form');
  if (setupForm) {
    setupForm.addEventListener('submit', async e => {
      e.preventDefault();
      const url = document.getElementById('auth-url')?.value || '';
      const tok = document.getElementById('auth-token')?.value || '';
      const btn = document.getElementById('auth-submit-btn');
      if (btn) btn.disabled = true;
      setAuthStatus('info', '⏳ กำลังตรวจสอบสิทธิ์กับ Apps Script...');
      try {
        await verifyAndPairCredentials(url, tok);
      } catch (err) {
        setAuthStatus('err', '❌ เข้าสู่ระบบไม่สำเร็จ: ' + (err.message || err));
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }
  const pinForm = document.getElementById('auth-pin-form');
  if (pinForm) {
    pinForm.addEventListener('submit', async e => {
      e.preventDefault();
      const rec = getStoredPinRecord();
      const inp = document.getElementById('auth-pin-input');
      const pin = String(inp?.value || '').trim();
      if (!rec) {
        if (hasBiometricLock()) {
          unlockWithBiometric();
          return;
        }
        enterUnlockedApp();
        return;
      }
      const failSt = getPinFailState();
      const now = Date.now();
      if (failSt.lockedUntil && now < failSt.lockedUntil) {
        const secs = Math.max(1, Math.ceil((failSt.lockedUntil - now) / 1000));
        setAuthStatus('err', `⏳ กรอก PIN ผิดหลายครั้ง กรุณารออีก ${secs} วินาที`);
        return;
      }
      try {
        const hash = await derivePinHash(pin, b64ToBytes(rec.salt), rec.iter || 100000);
        if (hash === rec.hash) {
          abortPendingBiometric();
          clearPinFailState();
          if (inp) inp.value = '';
          try { sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1'); } catch (err) {}
          enterUnlockedApp();
          showToast('🔓 ปลดล็อกเรียบร้อยแล้ว', 1800);
        } else {
          const nextCount = failSt.count + 1;
          if (nextCount >= 10) {
            wipeLocalSessionData();
            clearPinFailState();
            showAuthGate('login', '🔒 กรอก PIN ผิดครบ 10 ครั้ง — ล้างแคชเครื่องแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่');
            return;
          }
          if (nextCount >= 5) {
            savePinFailState({ count: nextCount, lockedUntil: Date.now() + 30000 });
            setAuthStatus('err', `❌ รหัส PIN ไม่ถูกต้อง (${nextCount}/10) — ล็อกชั่วคราว 30 วินาที`);
          } else {
            savePinFailState({ count: nextCount, lockedUntil: 0 });
            setAuthStatus('err', `❌ รหัส PIN ไม่ถูกต้อง (${nextCount}/10)`);
          }
          if (inp) inp.select();
        }
      } catch (err) {
        setAuthStatus('err', '❌ ตรวจสอบ PIN ไม่สำเร็จ: ' + (err.message || err));
      }
    });
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(evName => {
    window.addEventListener(evName, () => { _lastActivityAt = Date.now(); }, { passive: true });
  });
  if (!_autoLockTimer) {
    _autoLockTimer = setInterval(() => {
      if (!_appUnlocked || (typeof document !== 'undefined' && document.hidden)) return;
      const mins = _cachedAutoLockMins !== null ? _cachedAutoLockMins : getAutoLockMinutes();
      if (mins <= 0 || !hasDeviceLock()) return;
      if (Date.now() - _lastActivityAt >= mins * 60 * 1000) {
        try { sessionStorage.removeItem(SB_PIN_UNLOCKED_KEY); } catch (e) {}
        showAuthGate('pin');
      }
    }, 15000);
  }
}

let _appBootedOnce = false;
function enterUnlockedApp(opts = {}) {
  _lastActivityAt = Date.now();
  clearPinFailState();
  setShellLocked(false);
  if (!lastDataStamp) {
    try {
      const cached = localStorage.getItem('sb_master_data_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object') {
          DB = normalizeDbClient(parsed);
          lastDataStamp = dataStampOf(parsed);
          lastSyncSource = 'cache';
        }
      }
    } catch (e) {}
  }
  if (typeof loadCachedNotionIndex === 'function' && !(NOTION_INDEX && Array.isArray(NOTION_INDEX.items) && NOTION_INDEX.items.length)) {
    loadCachedNotionIndex();
  }
  applyPrivateMetadataUi();
  refreshPrivacySettingsUi();
  if (lastDataStamp) renderAll();
  else renderSkeletons();
  positionTabIndicator(activeTab, { instant: true, scroll: false });
  applyTabTheme(activeTab, 0, false);
  syncWeeklyViewControls();
  TAB_ORDER.forEach(t => syncFilterDrawerUi(t));
  if (typeof updateClock === 'function') updateClock();
  if (typeof schedulePreloadOutfits === 'function') schedulePreloadOutfits();
  if (!_appBootedOnce) {
    _appBootedOnce = true;
  }
  if (!opts.skipInitialSync) {
    syncData(true);
  }
}

function copyTextToClipboard(text, okMsg = '📋 คัดลอกแล้ว') {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(okMsg, 2200)).catch(() => fallbackCopyText(text, okMsg));
  } else {
    fallbackCopyText(text, okMsg);
  }
}

function fallbackCopyText(text, okMsg) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(okMsg, 2200);
  } catch (e) {
    showToast('❌ คัดลอกไม่สำเร็จ', 2200);
  }
}

let _detailEditMode = false;
let _currentDetailDocUrl = '';

function setDetailStatus(type, msg) {
  const el = document.getElementById('detail-status');
  if (!el) return;
  if (!msg) { el.className = 'cap-status'; el.textContent = ''; return; }
  el.className = 'cap-status is-show is-' + type;
  el.textContent = msg;
}

function setDetailFooterMode(editing, opts = {}) {
  const editEl = document.getElementById('detail-edit-btn');
  const promptEl = document.getElementById('detail-prompt-btn');
  const docEl = document.getElementById('detail-doc-link');
  const saveEl = document.getElementById('detail-save-btn');
  const cancelEl = document.getElementById('detail-cancel-edit-btn');
  if (editing) {
    if (editEl) editEl.classList.add('is-hidden');
    if (promptEl) promptEl.classList.add('is-hidden');
    if (docEl) docEl.classList.add('is-hidden');
    if (saveEl) saveEl.classList.remove('is-hidden');
    if (cancelEl) cancelEl.classList.remove('is-hidden');
  } else {
    const docIsPrimary = opts.docPrimary !== undefined ? Boolean(opts.docPrimary) : !opts.canEdit;
    if (saveEl) saveEl.classList.add('is-hidden');
    if (cancelEl) cancelEl.classList.add('is-hidden');
    if (promptEl) promptEl.classList.remove('is-hidden');
    if (editEl) {
      editEl.textContent = opts.editLabel || '✏️ แก้ไข';
      editEl.classList.toggle('primary', !docIsPrimary);
      editEl.classList.toggle('is-hidden', !opts.canEdit);
    }
    if (docEl) {
      docEl.textContent = opts.docLabel || '📄 เปิดเอกสาร';
      docEl.classList.toggle('primary', docIsPrimary);
      if (opts.docUrl) { docEl.href = opts.docUrl; docEl.classList.remove('is-hidden'); }
      else { docEl.classList.add('is-hidden'); }
    }
  }
}

function updateDetailClinicTotal() {
  const el = document.getElementById('det-clinic-total');
  if (!el) return;
  const am = Math.max(0, Number(document.getElementById('det-clinic-am-vol')?.value || 0) || 0);
  const pm = Math.max(0, Number(document.getElementById('det-clinic-pm-vol')?.value || 0) || 0);
  const ot = Math.max(0, Number(document.getElementById('det-clinic-ot-vol')?.value || 0) || 0);
  el.innerHTML = `<span>รวมทั้งหมด: ${(am + pm + ot).toLocaleString()} ราย</span><small>เช้า ${am} • บ่าย ${pm} • OT ${ot}</small>`;
}

function initDetailDialog() {
  initDialogDismiss(document.getElementById('detail-dialog'), opts => closeDetailDialog(opts));
}

function closeDetailDialog(opts = {}) {
  _detailEditMode = false;
  setDetailStatus('', '');
  return closeAnimatedDialog(document.getElementById('detail-dialog'), 'detail', opts);
}

function copyCurrentDetailPrompt() {
  if (!_currentDetailPrompt) return;
  copyTextToClipboard(_currentDetailPrompt, '✨ คัดลอกบริบทสำหรับถาม Gemini แล้ว');
}

function cancelDetailInlineEdit() {
  if (!_currentDetailCtx) {
    closeDetailDialog();
    return;
  }
  openDetailDialog(_currentDetailCtx.type, _currentDetailCtx.key, { skipOpen: true });
}

function quickDetailProjectAction(kind) {
  if (kind === 'start') {
    const ph = document.getElementById('det-proj-phase');
    if (ph) { ph.value = 'in-progress'; if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect(ph); }
  } else if (kind === 'done') {
    const ph = document.getElementById('det-proj-phase');
    if (ph) { ph.value = 'done'; if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect(ph); }
  } else if (kind === 'unblock') {
    const bl = document.getElementById('det-proj-blocker');
    if (bl) bl.value = '';
  } else {
    return;
  }
  submitDetailInlineEdit();
}

function editCurrentDetailItem() {
  if (!_currentDetailCtx) return;
  const ctx = _currentDetailCtx;
  const titleEl = document.getElementById('detail-dialog-title');
  const bodyEl = document.getElementById('detail-dialog-body');
  if (!bodyEl || !titleEl) return;

  let formHtml = '';
  let focusId = '';

  if (ctx.type === '3x3_action') {
    const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || DB.w42_summary_3x3 || {};
    const actions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
    const idx = Number(ctx.key);
    const item = Array.isArray(actions) ? actions[idx] : null;
    if (!item) return;
    titleEl.textContent = `✏️ แก้ไข Next Action #${idx + 1}`;
    formHtml = `
      <form id="detail-inline-form" class="cap-form" novalidate>
        <label class="cap-field">
          <span>🔵 รายละเอียด Next Action</span>
          <textarea id="det-3x3-text" rows="4" placeholder="หัวข้อ: รายละเอียดสิ่งที่จะทำต่อ">${esc(format3x3Raw(item))}</textarea>
        </label>
        <p class="cap-hint">💡 รองรับรูปแบบ "หัวข้อ: รายละเอียด" • บันทึกเฉพาะข้อนี้ลงไฟล์ Living Weekly (คงข้ออื่นและ Bottlenecks/Wins เดิมไว้)</p>
      </form>
    `;
    focusId = 'det-3x3-text';
  } else if (ctx.type === 'clinic') {
    const targetDate = String(ctx.key || '').trim() || getTodayBangkokIso();
    const briefRow = (DB.brief_log || []).find(r => r.date === targetDate) || null;
    const wkRow = (typeof findWeeklySchedule === 'function' ? findWeeklySchedule() : []).find(r => r.date === targetDate) || null;
    let amWork = '', amVol = '', pmWork = '', pmVol = '', otWork = '', otVol = '', hw = false, pal = false, issue = '', action = '', linkProj = '';
    if (wkRow && typeof resolveWeeklyRow === 'function') {
      const bMap = briefRow ? { [briefRow.date]: briefRow } : {};
      const resolved = resolveWeeklyRow(wkRow, bMap);
      amWork = cleanEditableVal(resolved.amWork);
      amVol = resolved.amVol > 0 ? String(resolved.amVol) : '';
      pmWork = cleanEditableVal(resolved.pmWork);
      pmVol = resolved.pmVol > 0 ? String(resolved.pmVol) : '';
      otWork = cleanEditableVal(resolved.overtime);
      otVol = resolved.otVol > 0 ? String(resolved.otVol) : '';
      hw = Boolean(resolved.hw);
      pal = Boolean(resolved.pal);
      if (briefRow) {
        issue = cleanEditableVal(briefRow.issue);
        action = cleanEditableVal(briefRow.action);
        linkProj = cleanEditableVal(briefRow.link_proj);
      } else {
        issue = cleanEditableVal(resolved.note);
      }
    } else if (briefRow) {
      amWork = cleanEditableVal(briefRow.am_work);
      amVol = cleanEditableVal(briefRow.am_volume ?? briefRow.am_vol);
      pmWork = cleanEditableVal(briefRow.pm_work);
      pmVol = cleanEditableVal(briefRow.pm_volume ?? briefRow.pm_vol);
      otWork = cleanEditableVal(briefRow.overtime);
      otVol = cleanEditableVal(briefRow.ot_volume ?? briefRow.ot_vol);
      hw = String(briefRow.home_ward || '').toUpperCase() === 'Y';
      pal = String(briefRow.palliative || '').toUpperCase() === 'Y';
      issue = cleanEditableVal(briefRow.issue);
      action = cleanEditableVal(briefRow.action);
      linkProj = cleanEditableVal(briefRow.link_proj);
    }
    titleEl.textContent = `✏️ แก้ไขบันทึกคลินิก (${targetDate})`;
    formHtml = `
      <form id="detail-inline-form" class="cap-form" novalidate>
        <div class="edit-total-bar" id="det-clinic-total"><span>รวมทั้งหมด: 0 ราย</span><small>เช้า 0 • บ่าย 0 • OT 0</small></div>
        <div class="cap-row-work">
          <label class="cap-field"><span>🌅 งานเช้า</span><input type="text" id="det-clinic-am-work" value="${esc(amWork)}" placeholder="เช่น รพ.สต.บ้านสวน"></label>
          <div class="cap-field">
            <span id="lbl-det-am-vol">ยอดเช้า (ราย)</span>
            <div class="num-stepper">
              <button type="button" data-step-target="det-clinic-am-vol" data-step-delta="-1" aria-label="ลดยอดเช้า">−</button>
              <input type="number" min="0" inputmode="numeric" id="det-clinic-am-vol" value="${esc(amVol)}" aria-labelledby="lbl-det-am-vol" placeholder="0" oninput="updateDetailClinicTotal()">
              <button type="button" data-step-target="det-clinic-am-vol" data-step-delta="1" aria-label="เพิ่มยอดเช้า">+</button>
            </div>
          </div>
        </div>
        <div class="cap-row-work">
          <label class="cap-field"><span>🌇 งานบ่าย</span><input type="text" id="det-clinic-pm-work" value="${esc(pmWork)}" placeholder="เช่น OPD Fammed"></label>
          <div class="cap-field">
            <span id="lbl-det-pm-vol">ยอดบ่าย (ราย)</span>
            <div class="num-stepper">
              <button type="button" data-step-target="det-clinic-pm-vol" data-step-delta="-1" aria-label="ลดยอดบ่าย">−</button>
              <input type="number" min="0" inputmode="numeric" id="det-clinic-pm-vol" value="${esc(pmVol)}" aria-labelledby="lbl-det-pm-vol" placeholder="0" oninput="updateDetailClinicTotal()">
              <button type="button" data-step-target="det-clinic-pm-vol" data-step-delta="1" aria-label="เพิ่มยอดบ่าย">+</button>
            </div>
          </div>
        </div>
        <div class="cap-row-work">
          <label class="cap-field"><span>🌙 นอกเวลา (OT)</span><input type="text" id="det-clinic-ot" value="${esc(otWork)}" placeholder="เช่น คลินิกนอกเวลา"></label>
          <div class="cap-field">
            <span id="lbl-det-ot-vol">ยอด OT (ราย)</span>
            <div class="num-stepper">
              <button type="button" data-step-target="det-clinic-ot-vol" data-step-delta="-1" aria-label="ลดยอดนอกเวลา">−</button>
              <input type="number" min="0" inputmode="numeric" id="det-clinic-ot-vol" value="${esc(otVol)}" aria-labelledby="lbl-det-ot-vol" placeholder="0" oninput="updateDetailClinicTotal()">
              <button type="button" data-step-target="det-clinic-ot-vol" data-step-delta="1" aria-label="เพิ่มยอดนอกเวลา">+</button>
            </div>
          </div>
        </div>
        <div class="cap-checks">
          <label><input type="checkbox" id="det-clinic-hw"${hw ? ' checked' : ''}> 🏠 Home Ward</label>
          <label><input type="checkbox" id="det-clinic-pal"${pal ? ' checked' : ''}> 🕊️ Palliative</label>
        </div>
        <label class="cap-field"><span>ประเด็น / ปัญหา</span><input type="text" id="det-clinic-issue" value="${esc(issue)}" placeholder="เว้นว่างหากไม่มี"></label>
        <label class="cap-field"><span>การดำเนินการ</span><input type="text" id="det-clinic-action" value="${esc(action)}" placeholder="สิ่งที่ดำเนินการหรือส่งต่อ"></label>
        <label class="cap-field"><span>ลิงก์โปรเจกต์</span><input type="text" id="det-clinic-proj" value="${esc(linkProj)}" list="edit-proj-datalist" placeholder="เช่น HA-001"></label>
      </form>
    `;
    focusId = 'det-clinic-am-vol';
  } else if (ctx.type === 'system') {
    const pid = String(ctx.key || '').trim().toUpperCase();
    const p = (DB.project_board || []).find(r => String(r.proj_id || '').trim().toUpperCase() === pid);
    if (!p) return;
    const phaseVal = String(p.phase || 'planning').trim().toLowerCase() || 'planning';
    const basePhases = ['planning', 'in-progress', 'doing', 'pilot', 'review', 'done', 'dropped'];
    if (!basePhases.includes(phaseVal)) basePhases.push(phaseVal);
    const impRaw = String(p.impact || 'medium').trim().toLowerCase();
    const impVal = /high/i.test(impRaw) ? 'high' : (/med/i.test(impRaw) ? 'medium' : (/low/i.test(impRaw) ? 'low' : '-'));
    const dueRaw = cleanEditableVal(p.due);
    const dueVal = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : '';
    const bucket = typeof kanbanBucketOf === 'function' ? kanbanBucketOf(p.phase) : 'plan';
    const hasBlk = !isEmptyPlaceholder(p.blocker);
    const showStart = bucket === 'plan';
    const showDone = bucket !== 'done';
    titleEl.textContent = `✏️ แก้ไขโครงการ (${p.proj_id})`;
    formHtml = `
      <form id="detail-inline-form" class="cap-form" novalidate>
        ${(showStart || showDone || hasBlk) ? `<div class="edit-quick-row">
          <span class="edit-quick-lbl">⚡ ทางลัด:</span>
          ${showStart ? `<button type="button" class="btn-sm quick-phase-btn" onclick="quickDetailProjectAction('start')">▶ เริ่มทำ</button>` : ''}
          ${showDone ? `<button type="button" class="btn-sm quick-phase-btn is-done" onclick="quickDetailProjectAction('done')">✅ เสร็จแล้ว</button>` : ''}
          ${hasBlk ? `<button type="button" class="btn-sm quick-unblock-btn" onclick="quickDetailProjectAction('unblock')">🔓 ปลด Blocker</button>` : ''}
        </div>` : ''}
        <label class="cap-field"><span>ชื่อโครงการ *</span><input type="text" id="det-proj-name" value="${esc(cleanEditableVal(p.name))}" placeholder="ระบุชื่อโครงการ"></label>
        <div class="cap-row-2">
          <label class="cap-field"><span>Phase</span>
            <select id="det-proj-phase">${basePhases.map(ph => `<option value="${esc(ph)}"${ph === phaseVal ? ' selected' : ''}>${esc(ph)}</option>`).join('')}</select>
          </label>
          <label class="cap-field"><span>Impact</span>
            <select id="det-proj-impact">${['high', 'medium', 'low', '-'].map(iv => `<option value="${iv}"${iv === impVal ? ' selected' : ''}>${iv}</option>`).join('')}</select>
          </label>
        </div>
        <div class="cap-row-2">
          <label class="cap-field"><span>Domain</span><input type="text" id="det-proj-domain" value="${esc(cleanEditableVal(p.domain))}" list="edit-domain-datalist" placeholder="เช่น quality"></label>
          <label class="cap-field"><span>กำหนดส่ง (Due)</span><input type="date" id="det-proj-due" value="${esc(dueVal)}"></label>
        </div>
        <label class="cap-field"><span>ผู้เกี่ยวข้อง</span><input type="text" id="det-proj-stakeholder" value="${esc(cleanEditableVal(p.stakeholder))}" placeholder="ชื่อทีม/ผู้เกี่ยวข้อง"></label>
        <label class="cap-field"><span>Blocker</span><input type="text" id="det-proj-blocker" value="${esc(cleanEditableVal(p.blocker))}" placeholder="เว้นว่างหากไม่มี Blocker"></label>
        <label class="cap-field"><span>Next Action</span><textarea id="det-proj-next" rows="2" placeholder="ขั้นตอนถัดไป">${esc(cleanEditableVal(p.next_action))}</textarea></label>
      </form>
    `;
    focusId = 'det-proj-next';
  } else if (ctx.type === 'note') {
    const n = getUnifiedNotes().find(it => (it.pinKey || getPinKey('note', it)) === ctx.key);
    if (!n) return;
    const displaySummary = String(n.subtitle || n.topic || '').trim();
    const baseSummary = String(n.base_summary || '').trim();
    titleEl.textContent = `✏️ คำอธิบายย่อ — ${n.title || 'Note'}`;
    formHtml = `
      <form id="detail-inline-form" class="cap-form" novalidate>
        <label class="cap-field">
          <span>📝 สรุปสั้นๆ ของไฟล์นี้</span>
          <textarea id="det-note-summary" rows="4" maxlength="1000" placeholder="สรุปสั้นๆ ว่าไฟล์นี้เกี่ยวกับอะไร หรือประเด็นสำคัญที่อยากจำ...">${esc(displaySummary)}</textarea>
        </label>
        <p class="cap-hint">💡 บันทึกอัตโนมัติลงเครื่องและซิงก์เข้า Private Drive${baseSummary ? ` • หากลบว่างจะกลับไปแสดงบันทึกเดิม` : ''}</p>
      </form>
    `;
    focusId = 'det-note-summary';
  } else {
    return;
  }

  _detailEditMode = true;
  if (typeof disconnectAdaptiveSelectObserversIn === 'function') disconnectAdaptiveSelectObserversIn(bodyEl);
  bodyEl.innerHTML = formHtml;
  setDetailStatus('', '');
  setDetailFooterMode(true);
  if (ctx.type === 'clinic' || ctx.type === 'system') populateEditDatalists();
  if (typeof enhanceAdaptiveSelectsIn === 'function') enhanceAdaptiveSelectsIn(bodyEl);
  if (ctx.type === 'clinic') updateDetailClinicTotal();

  const inlineForm = document.getElementById('detail-inline-form');
  if (inlineForm && typeof inlineForm.addEventListener === 'function') {
    inlineForm.addEventListener('submit', e => {
      e.preventDefault();
      submitDetailInlineEdit();
    });
  }
  setTimeout(() => {
    const fEl = document.getElementById(focusId);
    if (fEl) {
      fEl.focus();
      if (typeof fEl.select === 'function' && fEl.type === 'number') fEl.select();
    }
  }, 50);
}

function buildDetailInlinePayload(ctx) {
  if (!ctx) throw new Error('ไม่พบข้อมูลที่ต้องการแก้ไข');
  if (ctx.type === '3x3_action') {
    const idx = Number(ctx.key);
    const val = String(document.getElementById('det-3x3-text')?.value || '').trim();
    const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || DB.w42_summary_3x3 || {};
    const rawActions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
    const nextActions = (Array.isArray(rawActions) ? rawActions : []).map(format3x3Raw);
    if (idx >= 0 && idx < nextActions.length) {
      nextActions[idx] = val;
    } else if (val && val !== '-') {
      nextActions.push(val);
    }
    const actions = nextActions.map(v => String(v || '').trim()).filter(v => v && v !== '-');
    if (!actions.length) {
      throw new Error('ต้องมี Next Action อย่างน้อย 1 รายการ');
    }
    const keepList = arr => (Array.isArray(arr) ? arr : [])
      .map(format3x3Raw)
      .filter(v => v && v !== '-');
    return {
      action: 'capture_weekly_3x3',
      bottlenecks: keepList(w3.bottlenecks || w3['3_bottlenecks'] || w3.Bottlenecks),
      wins: keepList(w3.systems_wins || w3.wins || w3['3_systems_wins'] || w3['Systems Wins']),
      actions
    };
  }
  if (ctx.type === 'clinic') {
    const date = String(ctx.key || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('วันที่บันทึกคลินิกไม่ถูกต้อง');
    return {
      action: 'capture_clinic',
      replace: true,
      date,
      am_work: String(document.getElementById('det-clinic-am-work')?.value || '').trim(),
      am_volume: String(document.getElementById('det-clinic-am-vol')?.value || '').trim(),
      pm_work: String(document.getElementById('det-clinic-pm-work')?.value || '').trim(),
      pm_volume: String(document.getElementById('det-clinic-pm-vol')?.value || '').trim(),
      overtime: String(document.getElementById('det-clinic-ot')?.value || '').trim(),
      ot_volume: String(document.getElementById('det-clinic-ot-vol')?.value || '').trim(),
      home_ward: document.getElementById('det-clinic-hw')?.checked ? 'Y' : 'N',
      palliative: document.getElementById('det-clinic-pal')?.checked ? 'Y' : 'N',
      issue: String(document.getElementById('det-clinic-issue')?.value || '').trim(),
      action_note: String(document.getElementById('det-clinic-action')?.value || '').trim(),
      link_proj: String(document.getElementById('det-clinic-proj')?.value || '').trim()
    };
  }
  if (ctx.type === 'system') {
    const proj_id = String(ctx.key || '').trim().toUpperCase();
    const name = String(document.getElementById('det-proj-name')?.value || '').trim();
    if (!proj_id) throw new Error('ไม่พบรหัสโครงการ');
    if (!name) throw new Error('กรุณาระบุชื่อโครงการ');
    return {
      action: 'capture_project',
      replace: true,
      proj_id,
      name,
      domain: String(document.getElementById('det-proj-domain')?.value || '').trim(),
      phase: String(document.getElementById('det-proj-phase')?.value || 'planning').trim(),
      impact: String(document.getElementById('det-proj-impact')?.value || '-').trim(),
      due: String(document.getElementById('det-proj-due')?.value || '').trim(),
      stakeholder: String(document.getElementById('det-proj-stakeholder')?.value || '').trim(),
      blocker: String(document.getElementById('det-proj-blocker')?.value || '').trim(),
      next_action: String(document.getElementById('det-proj-next')?.value || '').trim()
    };
  }
  if (ctx.type === 'note') {
    const key = String(ctx.key || '').trim();
    if (!key) throw new Error('ไม่พบรหัสโน้ต');
    return {
      action: 'save_note_summary',
      key,
      summary: String(document.getElementById('det-note-summary')?.value || '').trim().slice(0, 1000),
      ts: Date.now()
    };
  }
  throw new Error('ประเภทข้อมูลนี้ยังไม่รองรับการแก้ไข');
}

async function submitDetailInlineEdit() {
  if (!_currentDetailCtx) return;
  const ctx = _currentDetailCtx;
  let payload;
  try { payload = buildDetailInlinePayload(ctx); }
  catch (e) { setDetailStatus('err', '⚠️ ' + e.message); return; }

  if (ctx.type === 'note') {
    setLocalNoteSummary(payload.key, payload.summary, payload.ts);
    const startSumSeq = noteSummariesMutSeq;
    if (!isCaptureConfigured() || !navigator.onLine) {
      closeDetailDialog();
      showToast('💾 บันทึกคำอธิบายในเครื่องแล้ว (จะซิงก์ข้ามเครื่องเมื่อออนไลน์)', 2600);
      return;
    }
    const saveBtn = document.getElementById('detail-save-btn');
    if (saveBtn) saveBtn.disabled = true;
    setDetailStatus('ok', '⏳ กำลังบันทึกและซิงก์...');
    try {
      const res = await postToCaptureEndpoint(payload);
      if (res && res.note_summaries && typeof applyMergedCloudNoteSummaries === 'function') {
        applyMergedCloudNoteSummaries(res.note_summaries);
      }
      if (noteSummariesMutSeq === startSumSeq) {
        noteSummariesDirty = false;
        saveLocalNoteSummaries();
      }
      closeDetailDialog();
      showToast(payload.summary ? '✅ บันทึกคำอธิบายย่อแล้ว' : '✅ ล้างคำอธิบายย่อแล้ว', 2400);
    } catch (err) {
      const msg = String(err && err.message || '');
      closeDetailDialog();
      if (/ไม่รู้จัก action|save_note_summary/i.test(msg)) {
        showToast('💾 บันทึกในเครื่องแล้ว (อัปเดต Code.gs v6.8.0 เพื่อซิงก์ข้ามเครื่อง)', 3400);
      } else {
        showToast('💾 บันทึกในเครื่องแล้ว (รอซิงก์ข้ามเครื่องอัตโนมัติ)', 2800);
      }
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
    return;
  }

  if (ctx.type === 'clinic') applyOptimisticClinicEdit(payload);
  else if (ctx.type === '3x3_action') applyOptimistic3x3Edit(payload);
  else if (ctx.type === 'system') applyOptimisticProjectEdit(payload);

  if (!isCaptureConfigured() || !navigator.onLine) {
    captureQueue.push(Object.assign({}, payload, { queued_at: new Date().toISOString() }));
    saveCaptureQueue();
    closeDetailDialog();
    showToast(!isCaptureConfigured() ? '⏳ บันทึกในเครื่องและเก็บเข้าคิวรอส่งแล้ว' : '⏳ ไม่มีอินเทอร์เน็ต — เก็บเข้าคิวรอซิงก์อัตโนมัติแล้ว', 2800);
    return;
  }

  const saveBtn = document.getElementById('detail-save-btn');
  if (saveBtn) saveBtn.disabled = true;
  setDetailStatus('ok', '⏳ กำลังบันทึกและซิงก์...');
  try {
    const res = await postToCaptureEndpoint(payload);
    closeDetailDialog();
    const wkNote = (ctx.type === 'clinic' && res.weekly_updated) ? ' & ตารางสัปดาห์' : '';
    const label = ctx.type === 'clinic' ? 'ข้อมูลคลินิก' : (ctx.type === '3x3_action' ? 'Next Action' : 'โครงการ');
    const syncNote = res.synced === false
      ? ` (เขียนลง Doc แล้ว แต่ซิงก์พลาด: ${res.sync_error || 'error'})`
      : '';
    showToast(`✅ บันทึก${label}${wkNote}สำเร็จ${syncNote}`, 2800);
    if (res.synced !== false) setTimeout(() => syncData(true), 1200);
  } catch (err) {
    captureQueue.push(Object.assign({}, payload, { queued_at: new Date().toISOString() }));
    saveCaptureQueue();
    setDetailStatus('err', `⚠️ ส่งไม่สำเร็จ (${err.message}) — เก็บเข้าคิวรอส่งอัตโนมัติแล้ว`);
    showToast('⚠️ ส่งไม่สำเร็จ เก็บไว้ในคิวแล้ว', 2800);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

function openDetailDialog(type, key, opts = {}) {
  const dlg = document.getElementById('detail-dialog');
  const titleEl = document.getElementById('detail-dialog-title');
  const bodyEl = document.getElementById('detail-dialog-body');
  if (!dlg || !titleEl || !bodyEl) return;

  _currentDetailCtx = { type, key };
  _detailEditMode = false;
  setDetailStatus('', '');
  const canEdit = type === 'clinic' || type === 'system' || type === '3x3_action' || type === 'note';
  let footerOpts = { canEdit, docUrl: '' };

  let html = '';
  let docUrl = '';
  if (type === 'stock') {
    const s = (DB.stock_master || []).find(r => getPinKey('stock', r) === key || r.ticker === key);
    if (!s) return;
    const v = computeStockValuation(s);
    titleEl.textContent = `📈 ${s.ticker} — ${s.name || ''}`;
    docUrl = safeUrl(s.doc_url);
    html = `
      ${renderLivePriceMeta(s)}
      <dl class="dlg-kv">
        <dt>ตลาด / กลุ่ม</dt><dd>${esc(s.market || '-')} • ${esc(s.sector || '-')}</dd>
        <dt>Verdict / Conv.</dt><dd>${esc(s.verdict || '-')} • ${esc(s.conviction || '-')}</dd>
        <dt>ราคาตอนวิเคราะห์</dt><dd>${esc(s.price_then || '-')} (${esc(s.date_reviewed || '-')})</dd>
        <dt>Fair Value</dt><dd>${esc(s.fair_value || '-')}${v && v.upsidePct !== null ? ` (${v.upsidePct >= 0 ? '+' : ''}${v.upsidePct.toFixed(1)}%)` : ''}</dd>
        <dt>Entry Zone</dt><dd>${esc(s.entry_zone || '-')}</dd>
        <dt>รอบทบทวนถัดไป</dt><dd>${esc(s.review_next || '-')}</dd>
        <dt>Tags</dt><dd>${esc(s.tags || '-')}</dd>
      </dl>
      ${renderStockValBar(s)}
      <div class="det-section"><b>💡 Thesis</b><p>${esc(s.thesis_1line || '-')}</p></div>
      <div class="det-section"><b>⚡ Catalyst</b><p>${esc(s.catalyst || '-')}</p></div>
      <div class="det-section"><b>⚠️ ความเสี่ยงหลัก</b><p>${esc(s.key_risk || '-')}</p></div>
    `;
    _currentDetailPrompt = `ช่วยวิเคราะห์หุ้น ${s.ticker} (${s.name || ''}, ${s.market || ''}) ต่อจากข้อมูลล่าสุดใน Second Brain ของฉัน:\n- ราคาล่าสุด: ${v && v.isLive ? formatLivePrice(s.price_live, s.price_live_currency) : 'ยังไม่ซิงก์'} | ราคาตอนรีวิว: ${s.price_then || '-'} (${s.date_reviewed || '-'})\n- Fair Value: ${s.fair_value || '-'} | Entry Zone: ${s.entry_zone || '-'}\n- Verdict: ${s.verdict || '-'} (${s.conviction || '-'})\n- Thesis: ${s.thesis_1line || '-'}\n- Catalyst: ${s.catalyst || '-'}\n- ความเสี่ยงหลัก: ${s.key_risk || '-'}\n\nคำถาม: มีข่าว/ปัจจัยพื้นฐานใหม่ที่เปลี่ยน Thesis หรือควรปรับ Entry Zone / Fair Value หรือไม่?`;
  } else if (type === 'system') {
    const keyLow = String(key || '').toLowerCase();
    const p = (DB.project_board || []).find(r => String(r.proj_id || '').toLowerCase() === keyLow);
    if (!p) return;
    const bl = getProjectBacklinks(p);
    titleEl.textContent = `🚀 ${p.proj_id} — ${p.name || ''}`;
    docUrl = safeUrl(p.doc_url);
    const phaseText = !isEmptyPlaceholder(p.phase) ? String(p.phase).trim() : 'planning';
    const phaseCls = /done|complete/i.test(phaseText)
      ? 'tag-green'
      : (/drop|cancel/i.test(phaseText)
        ? 'tag-red'
        : (/progress|doing|pilot|review|active/i.test(phaseText) ? 'tag-blue' : 'tag-gray'));
    const hasImpact = !isEmptyPlaceholder(p.impact);
    const impText = hasImpact ? String(p.impact).trim() : '';
    const impCls = /high/i.test(impText) ? 'tag-green' : (/med/i.test(impText) ? 'tag-amber' : 'tag-gray');
    const hasDue = !isEmptyPlaceholder(p.due);
    const cd = (hasDue && typeof formatDueCountdown === 'function')
      ? formatDueCountdown(p.due, p.phase, getTodayBangkokIso())
      : null;
    const hasDomain = !isEmptyPlaceholder(p.domain);
    const hasBlk = !isEmptyPlaceholder(p.blocker);
    const hasStakeholder = !isEmptyPlaceholder(p.stakeholder);
    const nextActionText = !isEmptyPlaceholder(p.next_action) ? p.next_action : 'ยังไม่ได้ระบุขั้นตอนถัดไป';
    const metaParts = [];
    if (!isEmptyPlaceholder(p.last_update)) metaParts.push(`อัปเดต ${p.last_update}`);
    if (bl.logs.length > 0) metaParts.push(`Clinic ${bl.logs.length} วัน`);
    if (bl.notes.length > 0) metaParts.push(`Notes ${bl.notes.length} ไฟล์`);

    html = `
      <div class="det-badges">
        <span class="tag ${phaseCls}">${esc(phaseText)}</span>
        ${hasImpact ? `<span class="tag ${impCls}">Impact: ${esc(impText)}</span>` : ''}
        ${hasDue ? `<span class="det-due-pill">📅 ${esc(p.due)}${cd ? `<span class="countdown-badge ${esc(cd.cls)}">${esc(cd.text)}</span>` : ''}</span>` : ''}
        ${hasDomain ? `<span class="tag tag-gray">🏷️ ${esc(p.domain)}</span>` : ''}
      </div>
      ${hasBlk ? `<div class="det-section is-danger"><b>⚠️ Blocker</b><p class="danger-text">${esc(p.blocker)}</p></div>` : ''}
      <div class="det-section is-primary"><b>➡️ Next Action</b><p>${esc(nextActionText)}</p></div>
      ${hasStakeholder ? `<div class="det-info-block"><span class="det-info-lbl">👥 ผู้เกี่ยวข้อง</span><p>${esc(p.stakeholder)}</p></div>` : ''}
      ${metaParts.length > 0 ? `<div class="det-meta-foot">${metaParts.map(esc).join(' • ')}</div>` : ''}
    `;
    _currentDetailPrompt = `ช่วยวางแผนก้าวถัดไปสำหรับโครงการ ${p.proj_id}: ${p.name || ''}\n- Phase: ${p.phase || '-'} | Due: ${p.due || '-'} | Impact: ${p.impact || '-'}\n- ผู้เกี่ยวข้อง: ${p.stakeholder || '-'}\n- Blocker: ${p.blocker || '-'}\n- Next Action ปัจจุบัน: ${p.next_action || '-'}\n- อ้างอิงใน Clinic Log: ${bl.logs.length} วัน | โน้ตที่เกี่ยวข้อง: ${bl.notes.length} ไฟล์\n\nช่วยเสนอขั้นตอนย่อยที่ทำได้จริงสัปดาห์นี้และแนวทางปลด Blocker`;
  } else if (type === 'clinic') {
    let r = (DB.brief_log || []).find(x => x.date === key);
    if (!r) {
      const wk = (typeof findWeeklySchedule === 'function' ? findWeeklySchedule() : []).find(x => x.date === key);
      if (wk && typeof resolveWeeklyRow === 'function') {
        const res = resolveWeeklyRow(wk, {});
        r = {
          date: key,
          am_work: res.amWork,
          am_volume: res.amVol,
          pm_work: res.pmWork,
          pm_volume: res.pmVol,
          overtime: res.overtime,
          ot_volume: res.otVol,
          home_ward: res.hw ? 'Y' : 'N',
          palliative: res.pal ? 'Y' : 'N',
          issue: res.note || '-',
          action: '-',
          link_proj: '-'
        };
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) {
        r = {
          date: key,
          am_work: '-',
          am_volume: 0,
          pm_work: '-',
          pm_volume: 0,
          overtime: 'ไม่มี',
          ot_volume: 0,
          home_ward: 'N',
          palliative: 'N',
          issue: '-',
          action: '-',
          link_proj: '-'
        };
      } else {
        return;
      }
    }
    const am = num(r.am_volume ?? r.am_vol), pm = num(r.pm_volume ?? r.pm_vol), ot = num(r.ot_volume ?? r.ot_vol);
    titleEl.textContent = `🏥 บันทึกคลินิก ${r.date}`;
    docUrl = safeUrl(r.doc_url);
    html = `
      <dl class="dlg-kv">
        <dt>ยอดรวมทั้งวัน</dt><dd><b>${am + pm + ot} ราย</b> (เช้า ${am} • บ่าย ${pm} • OT ${ot})</dd>
        <dt>ช่วงเช้า</dt><dd>${esc(r.am_work || '-')}</dd>
        <dt>ช่วงบ่าย</dt><dd>${esc(r.pm_work || '-')}</dd>
        <dt>นอกเวลา (OT)</dt><dd>${esc(r.overtime || 'ไม่มี')}</dd>
        <dt>Home Ward / Pal.</dt><dd>${String(r.home_ward).toUpperCase() === 'Y' ? '✅ Home Ward' : '—'} / ${String(r.palliative).toUpperCase() === 'Y' ? '✅ Palliative' : '—'}</dd>
        <dt>โปรเจกต์ที่เกี่ยวข้อง</dt><dd>${esc(r.link_proj || '-')}</dd>
      </dl>
      <div class="det-section"><b>⚠️ ประเด็น / ปัญหา</b><p>${esc(r.issue || '-')}</p></div>
      <div class="det-section"><b>✅ การดำเนินการ</b><p>${esc(r.action || '-')}</p></div>
    `;
    _currentDetailPrompt = `สรุปและวิเคราะห์บันทึกคลินิกวันที่ ${r.date}:\n- เช้า: ${r.am_work || '-'} (${am} ราย)\n- บ่าย: ${r.pm_work || '-'} (${pm} ราย)\n- OT: ${r.overtime || 'ไม่มี'} (${ot} ราย)\n- ประเด็น: ${r.issue || '-'}\n- การดำเนินการ: ${r.action || '-'}\n- โปรเจกต์ที่เกี่ยวข้อง: ${r.link_proj || '-'}`;
  } else if (type === '3x3_action') {
    const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || DB.w42_summary_3x3 || null;
    const actions = w3 ? (w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || []) : [];
    const idx = Number(key);
    const item = Array.isArray(actions) ? actions[idx] : null;
    if (!item) return;
    const w3Week = w3?.week || w3?.week_code || DB.weekly_meta?.week_code || DB.metadata?.current_week || '';
    const dKey = get3x3DoneKey(w3Week, item, idx);
    const done = isDone(dKey);
    const plain = format3x3Raw(item);
    titleEl.textContent = `🔵 Next Action #${idx + 1}${w3Week ? ' (' + w3Week + ')' : ''}`;
    docUrl = '';
    html = `
      <dl class="dlg-kv">
        <dt>สัปดาห์</dt><dd>${esc(w3Week || '-')}</dd>
        <dt>สถานะ</dt><dd>${done ? '<span class="tag tag-green">✓ เสร็จแล้ว</span>' : '<span class="tag tag-blue">กำลังดำเนินการ</span>'}</dd>
      </dl>
      <div class="det-section"><b>🔵 รายละเอียด Next Action</b><p>${format3x3Item(item)}</p></div>
    `;
    _currentDetailPrompt = `ช่วยแตกขั้นตอนย่อยและแนะนำการดำเนินการสำหรับ Next Action สัปดาห์ ${w3Week || 'ปัจจุบัน'}:\n- ${plain}\n\nขอเป็นขั้นตอนที่ทำได้จริงในสัปดาห์นี้แบบกระชับ`;
  } else if (type === 'note') {
    const n = getUnifiedNotes().find(it => (it.pinKey || getPinKey('note', it)) === key);
    if (!n) return;
    const isNotion = n._src === 'notion';
    const pKey = n.pinKey || getPinKey('note', n);
    const displaySummary = String(n.subtitle || n.topic || '').trim();
    const customSummary = String(n.custom_summary || '').trim();
    const baseSummary = String(n.base_summary || '').trim();
    const reviewed = isNoteSnoozed(pKey);
    const showNblm = typeof isDrivePdfNote === 'function' && isDrivePdfNote(n);
    const nblmDone = showNblm && isNblmSynced(pKey);
    const destText = String(n.links_to || (isNotion ? (n.category || n.collection) : '') || '').trim();
    const extUrl = safeUrl(n.external_url);
    titleEl.textContent = `${isNotion ? '📓' : '📂'} ${n.title || 'Note'}`;
    docUrl = safeUrl(n.url);
    html = `
      <div class="det-badges">
        <span class="tag ${isNotion ? 'tag-notion' : 'tag-drive'}">${isNotion ? '📓 Notion' : '📂 Drive'}</span>
        ${destText ? `<span class="tag tag-gray">${esc(destText)}</span>` : ''}
        ${n.captured ? `<span class="det-due-pill">📅 ${esc(n.captured)}</span>` : ''}
        ${reviewed ? '<span class="tag tag-green">✓ ทบทวนแล้ว</span>' : ''}
        ${showNblm ? `<span class="tag ${nblmDone ? 'tag-green' : 'tag-nblm'}">${nblmDone ? '🧠 เข้า NotebookLM แล้ว' : '🧠 รอเข้า NotebookLM'}</span>` : ''}
      </div>
      ${showNblm ? `<div class="det-nblm-row"><button type="button" class="btn-sm nblm-toggle-btn${nblmDone ? ' is-done' : ''}" data-nblm-toggle="${esc(pKey)}" data-nblm-label="${esc(n.title || '')}">${nblmDone ? '✓ เข้า NotebookLM แล้ว (แตะเพื่อยกเลิก)' : '🧠 มาร์คว่าเพิ่มเข้า NotebookLM แล้ว'}</button></div>` : ''}
      ${extUrl && extUrl !== docUrl ? `<div class="det-info-block"><span class="det-info-lbl">🔗 ลิงก์ภายนอก</span><p><a href="${esc(extUrl)}" target="_blank" rel="noopener noreferrer">${esc(extUrl)}</a></p></div>` : ''}
      <div class="det-section det-note-desc-box" role="button" tabindex="0" onclick="editCurrentDetailItem()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();editCurrentDetailItem();}" title="แตะเพื่อเพิ่มหรือแก้ไขคำอธิบายย่อ">
        <b><span>📝 คำอธิบายย่อ</span><span class="det-note-edit-hint">แตะเพื่อแก้ไข</span></b>
        ${displaySummary ? `<p>${esc(displaySummary)}</p>` : '<p class="det-note-placeholder">ยังไม่มีคำอธิบายย่อ — แตะที่นี่เพื่อเขียนสรุปสั้นๆ เกี่ยวกับไฟล์นี้...</p>'}
      </div>
      ${(customSummary && baseSummary && customSummary !== baseSummary) ? `<div class="det-meta-foot">บันทึกเดิม: ${esc(baseSummary)}</div>` : ''}
    `;
    _currentDetailPrompt = `ช่วยสรุปและต่อยอดจากบันทึก "${n.title || 'Note'}":\n- แหล่งที่มา: ${isNotion ? 'Notion' : 'Google Drive'}\n- ที่อยู่ปลายทาง: ${destText || '-'}\n- คำอธิบายย่อ: ${displaySummary || 'ยังไม่มีคำอธิบาย'}\n- ลิงก์: ${docUrl || '-'}\n\nช่วยสรุปประเด็นสำคัญที่ควรทบทวนหรือคำถามสำหรับเช็กความเข้าใจ 3 ข้อ`;
    footerOpts = {
      canEdit: true,
      docUrl,
      editLabel: displaySummary ? '✏️ แก้คำอธิบาย' : '✏️ เพิ่มคำอธิบาย',
      docLabel: isNotion ? '📓 เปิดใน Notion' : '📄 เปิดไฟล์หลัก',
      docPrimary: Boolean(docUrl)
    };
  } else {
    return;
  }

  if (typeof disconnectAdaptiveSelectObserversIn === 'function') disconnectAdaptiveSelectObserversIn(bodyEl);
  bodyEl.innerHTML = html;
  _currentDetailDocUrl = docUrl;
  footerOpts.docUrl = docUrl;
  setDetailFooterMode(false, footerOpts);
  if (!opts.skipOpen) {
    openAnimatedDialog(dlg, 'detail');
  }
}

/* ==================== GLOBAL COMMAND PALETTE (Ctrl+K) ==================== */
const CMD_ACTIONS = [
  { id: 'act-edit-clinic', ico: '✏️', title: 'แก้ไขยอดคลินิกวันนี้', sub: 'เปิดหน้าแก้ไขจำนวนผู้ป่วยและบันทึกคลินิกวันนี้', badge: 'คำสั่ง', kw: 'edit clinic volume patient แก้ไข คลินิก ยอด ผู้ป่วย', run: () => openEditClinicDialog(getTodayBangkokIso(), 'am_volume') },
  { id: 'act-edit-3x3', ico: '🔵', title: 'แก้ไข 3 Next Actions สัปดาห์นี้', sub: 'แก้ไขรายการ 3 Next Actions ในไฟล์ Weekly', badge: 'คำสั่ง', kw: '3x3 weekly summary next action แก้ไข สรุป', run: () => openEdit3x3Dialog() },
  { id: 'act-add-project', ico: '➕', title: 'เพิ่มโครงการระบบใหม่', sub: 'สร้างรายการใหม่บน Project Board', badge: 'คำสั่ง', kw: 'add project system new เพิ่ม โครงการ ระบบ', run: () => openEditProjectDialog('') },
  { id: 'act-mail-read-all', ico: '✓', title: 'อ่านอีเมลทั้งหมด (Read All)', sub: 'ทำเครื่องหมายอ่านแล้วทั้งหมดและซิงก์กับ Gmail', badge: 'คำสั่ง', kw: 'mail email read all gmail อ่านทั้งหมด เมล', run: () => markMailsReadBulk(findMailList()) },
  { id: 'act-check-update', ico: '⬆️', title: 'เช็กอัปเดตเวอร์ชันแอป', sub: 'ตรวจสอบ Service Worker เวอร์ชันล่าสุดและแจ้งให้รีโหลด', badge: 'คำสั่ง', kw: 'update version reload sw อัปเดต เวอร์ชัน รีโหลด', run: () => checkAppUpdate({ silent: false }) },
  { id: 'tab-today', ico: '☀️', title: 'ไปที่ Today (ศูนย์รวมวันนี้)', sub: 'ภารกิจวันนี้ งานด่วน และรายการปักหมุด (กด 1 / Alt+1 / Ctrl+1)', badge: 'Alt+1', kw: 'today วันนี้ action center urgent ด่วน', run: () => switchTab('today', { replaceHistory: true }) },
  { id: 'tab-clinic', ico: '🏥', title: 'ไปที่ Clinic (คลินิก)', sub: 'ตารางงานสัปดาห์ 3x3 และ Brief Log (กด 2 / Alt+2 / Ctrl+2)', badge: 'Alt+2', kw: 'clinic คลินิก weekly brief log ผู้ป่วย', run: () => switchTab('clinic', { replaceHistory: true }) },
  { id: 'tab-system', ico: '🚀', title: 'ไปที่ System (โครงการระบบ)', sub: 'กระดานติดตามโครงการพัฒนาระบบปฐมภูมิ (กด 3 / Alt+3 / Ctrl+3)', badge: 'Alt+3', kw: 'system project ระบบ โครงการ board', run: () => switchTab('system', { replaceHistory: true }) },
  { id: 'tab-stock', ico: '📈', title: 'ไปที่ Stock (หุ้น Deep Dive)', sub: 'ทะเบียนวิเคราะห์หุ้นเชิงลึกและ Fair Value (กด 4 / Alt+4 / Ctrl+4)', badge: 'Alt+4', kw: 'stock หุ้น deep dive thesis fair value', run: () => switchTab('stock', { replaceHistory: true }) },
  { id: 'tab-mail', ico: '📧', title: 'ไปที่ Mail (สรุปอีเมล)', sub: 'Email Digest รายวันและ Action items (กด 5 / Alt+5 / Ctrl+5)', badge: 'Alt+5', kw: 'mail email เมล อีเมล gmail digest', run: () => switchTab('mail', { replaceHistory: true }) },
  { id: 'tab-watchlist', ico: '🔭', title: 'ไปที่ Watchlist (หุ้นรอคัดกรอง)', sub: 'รายการหุ้นรอ Deep Dive และคะแนน (กด 6 / Alt+6 / Ctrl+6)', badge: 'Alt+6', kw: 'watchlist หุ้น รอ คะแนน screen', run: () => switchTab('watchlist', { replaceHistory: true }) },
  { id: 'tab-note', ico: '📥', title: 'ไปที่ Notes (คลังโน้ต & เอกสาร)', sub: 'ค้นหาโน้ตทั้งหมดใน 04_Inbox-Notes (กด 7 / Alt+7 / Ctrl+7)', badge: 'Alt+7', kw: 'note inbox โน้ต เอกสาร drive notebook', run: () => switchTab('note', { replaceHistory: true }) },
  { id: 'act-sync', ico: '🔄', title: 'ซิงก์ข้อมูลล่าสุดตอนนี้', sub: 'ดึงข้อมูลล่าสุดจาก Private Drive ผ่าน Apps Script (Alt+R)', badge: 'Alt+R', kw: 'sync refresh ซิงก์ รีเฟรช โหลดใหม่', run: () => syncData(false) },
  { id: 'act-theme', ico: '🌗', title: 'สลับโหมดมืด / โหมดสว่าง', sub: 'เปลี่ยนธีมสีของแอปทันที', badge: 'คำสั่ง', kw: 'theme dark light ธีม มืด สว่าง', run: () => toggleTheme() },
  { id: 'act-theme-system', ico: '💻', title: 'ใช้ธีมตามระบบเครื่อง (กลางวัน/กลางคืน)', sub: 'ปรับโหมดสว่าง-มืดอัตโนมัติตามการตั้งค่าเครื่อง', badge: 'คำสั่ง', kw: 'theme system auto ธีม ระบบ อัตโนมัติ กลางวัน กลางคืน', run: () => setThemePreference('system', { toast: true }) },
  { id: 'act-view', ico: '📱', title: 'สลับมุมมอง Auto / Desktop / Mobile', sub: 'เปลี่ยนรูปแบบการแสดงผลตารางและการ์ด', badge: 'คำสั่ง', kw: 'view desktop mobile auto มุมมอง', run: () => { cycleViewMode(); showToast('สลับมุมมองเป็น ' + viewMode.toUpperCase(), 1800); } },
  { id: 'act-diag', ico: '📋', title: 'ดูรายละเอียดการซิงก์ (Diagnostics)', sub: 'เช็คเวอร์ชันข้อมูล แหล่งที่มา และคำเตือน', badge: 'คำสั่ง', kw: 'diagnostics sync detail log รายละเอียด ซิงก์', run: () => setTimeout(() => openSyncDialog(), 80) },
  { id: 'act-privacy', ico: '🛡️', title: 'ตั้งค่าความเป็นส่วนตัว & จับคู่เครื่อง', sub: 'จัดการ PIN, ล็อกอัตโนมัติ และลิงก์จับคู่อุปกรณ์อื่น', badge: 'คำสั่ง', kw: 'privacy pin lock pair ล็อก ความเป็นส่วนตัว จับคู่', run: () => setTimeout(() => openSettingsDialog(), 80) },
  { id: 'act-export', ico: '💾', title: 'ส่งออกข้อมูล JSON (Export)', sub: 'ดาวน์โหลดไฟล์สำรองข้อมูลส่วนตัว', badge: 'คำสั่ง', kw: 'export json download สำรอง ส่งออก', run: () => exportJson() },
  { id: 'ext-weekly', ico: '📅', title: 'เปิดโฟลเดอร์ Weekly Work (Drive)', sub: 'Google Drive โฟลเดอร์ตารางงานรายสัปดาห์', badge: 'ลิงก์', kw: 'weekly folder drive โฟลเดอร์ สัปดาห์', run: () => { const u = safeGoogleUrl(DB?.metadata?.links?.weekly_folder); if (u) window.open(u, '_blank', 'noopener,noreferrer'); else showToast('ยังไม่มีลิงก์โฟลเดอร์ (ซิงก์ข้อมูลก่อน)', 2200); } },
  { id: 'ext-master', ico: '🗄️', title: 'เปิด 00_MASTER_LOG_DB (Docs)', sub: 'เอกสารฐานข้อมูลกลางบน Google Docs', badge: 'ลิงก์', kw: 'master db docs ฐานข้อมูล', run: () => { const u = safeGoogleUrl(DB?.metadata?.links?.master_doc); if (u) window.open(u, '_blank', 'noopener,noreferrer'); else showToast('ยังไม่มีลิงก์เอกสาร (ซิงก์ข้อมูลก่อน)', 2200); } },
  { id: 'ext-gmail', ico: '✉️', title: 'เปิดกล่องจดหมาย Gmail', sub: 'เปิด Gmail Inbox ในแท็บใหม่', badge: 'ลิงก์', kw: 'gmail inbox mail จดหมาย', url: 'https://mail.google.com/mail/u/0/#inbox' },
  { id: 'ext-drive', ico: '📂', title: 'เปิดโฟลเดอร์ 00_Index (Drive)', sub: 'โฟลเดอร์เก็บฐานข้อมูลส่วนตัวบน Google Drive', badge: 'ลิงก์', kw: 'drive second brain folder', run: () => { const u = safeGoogleUrl(DB?.metadata?.links?.index_folder); if (u) window.open(u, '_blank', 'noopener,noreferrer'); else showToast('ยังไม่มีลิงก์โฟลเดอร์ (ซิงก์ข้อมูลก่อน)', 2200); } }
];

function escapeRegex(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileHighlightRegex(tokens) {
  if (!tokens || !tokens.length) return null;
  const valid = tokens.filter(t => t.length > 0).map(escapeRegex);
  if (!valid.length) return null;
  return new RegExp('(' + valid.join('|') + ')', 'gi');
}

function highlightEsc(text, tokens, precompiledRe = null) {
  const s = String(text ?? '');
  const re = precompiledRe || compileHighlightRegex(tokens);
  if (!re) return esc(s);
  return s.split(re).map((part, i) => (i % 2 === 1 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

function matchesAllTokens(haystack, tokens, isLower = false) {
  if (!tokens.length) return true;
  const h = isLower ? String(haystack || '') : String(haystack || '').toLowerCase();
  return tokens.every(t => h.includes(t));
}

function setCmdScope(scope) {
  cmdScope = scope || 'all';
  document.querySelectorAll('#cmd-scopes .cmd-scope-chip').forEach(btn => {
    const sel = btn.getAttribute('data-cmd-scope') === cmdScope;
    btn.classList.toggle('active', sel);
    btn.setAttribute('aria-selected', sel ? 'true' : 'false');
  });
  cmdActiveIdx = 0;
  renderCmdResults();
  const inp = document.getElementById('cmd-input');
  if (inp) inp.focus();
}

function clearCmdInput() {
  const inp = document.getElementById('cmd-input');
  if (inp) {
    inp.value = '';
    inp.focus();
  }
  const clr = document.getElementById('cmd-clear');
  if (clr) clr.style.display = 'none';
  cmdActiveIdx = 0;
  renderCmdResults();
}

function resolvePinnedItems() {
  const entries = Object.entries(pinMap).sort((a, b) => (b[1] || 0) - (a[1] || 0));
  const out = [];
  const projMap = new Map((DB.project_board || []).map(p => [getPinKey('system', p), p]));
  const stockMap = new Map((DB.stock_master || []).map(s => [getPinKey('stock', s), s]));
  const wlMap = new Map((DB.watchlist || []).map(w => [getPinKey('watchlist', w), w]));
  const noteMap = new Map(getUnifiedNotes().map(n => [n.pinKey, n]));
  entries.forEach(([key]) => {
    const tab = key.split(':')[0];
    if (tab === 'system' && projMap.has(key)) {
      const p = projMap.get(key);
      out.push({ key, tab, ico: '🚀', title: `${p.proj_id} — ${p.name}`, sub: `${p.phase || '-'} • Due: ${p.due || '-'}`, query: p.proj_id || p.name, rowKey: key, url: safeUrl(p.doc_url) });
    } else if (tab === 'stock' && stockMap.has(key)) {
      const s = stockMap.get(key);
      out.push({ key, tab, ico: '📈', title: `${s.ticker} ${s.name ? '— ' + s.name : ''}`, sub: `${(s.verdict || '-').toUpperCase()} • FV: ${s.fair_value || '-'}`, query: s.ticker || s.name, rowKey: key, url: safeUrl(s.doc_url) });
    } else if (tab === 'watchlist' && wlMap.has(key)) {
      const w = wlMap.get(key);
      out.push({ key, tab, ico: '🔭', title: `${w.ticker} (${w.market || '-'})`, sub: `Score: ${w.score || '-'} • ${w.status || '-'}`, query: w.ticker, rowKey: key, url: safeUrl(w.screen_doc_ref) });
    } else if (tab === 'note' && noteMap.has(key)) {
      const n = noteMap.get(key);
      const isNotion = n._src === 'notion';
      out.push({
        key, tab,
        ico: isNotion ? '📓' : '📥',
        title: n.title || 'Note',
        sub: isNotion ? `${n.collection || 'Notion'} • ${n.category || '-'}` : `${n.origin || '-'} • ${n.topic || '-'}`,
        query: n.title || '',
        rowKey: key,
        url: safeUrl(n.url)
      });
    }
  });
  return out;
}

function searchCommandPalette(query, scope) {
  const q = String(query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const cap = scope === 'all' ? 5 : 25;
  const groups = [];

  if (!tokens.length && scope === 'all') {
    const pinned = resolvePinnedItems().slice(0, 6);
    if (pinned.length) {
      groups.push({
        title: '⭐ รายการที่ปักหมุดไว้',
        items: pinned.map(p => ({
          ico: p.ico, title: p.title, sub: p.sub, badge: p.tab.toUpperCase(),
          action: () => jumpToItem({ tab: p.tab, query: p.query, rowKey: p.rowKey, toastMsg: `⭐ เปิด ${p.title.slice(0, 28)}` })
        }))
      });
    }
    groups.push({
      title: '⚡ คำสั่งลัด & นำทางด่วน',
      items: CMD_ACTIONS.map(a => ({
        ico: a.ico, title: a.title, sub: a.sub, badge: a.badge,
        action: () => { if (a.url) window.open(a.url, '_blank', 'noopener,noreferrer'); else a.run(); }
      }))
    });
    return { groups, tokens };
  }

  if (scope === 'all' || scope === 'cmd') {
    const matched = CMD_ACTIONS.filter(a => matchesAllTokens(a.title + ' ' + a.sub + ' ' + a.kw, tokens)).slice(0, scope === 'cmd' ? 25 : 4);
    if (matched.length) {
      groups.push({
        title: '⚡ คำสั่ง & นำทาง',
        items: matched.map(a => ({
          ico: a.ico, title: a.title, sub: a.sub, badge: a.badge,
          action: () => { if (a.url) window.open(a.url, '_blank', 'noopener,noreferrer'); else a.run(); }
        }))
      });
    }
  }

  if (scope === 'all' || scope === 'system') {
    const matched = (DB.project_board || []).filter(p => matchesAllTokens(p._q, tokens, true)).slice(0, cap);
    if (matched.length) {
      groups.push({
        title: '🚀 System Projects',
        items: matched.map(p => ({
          ico: '🚀', title: `${p.proj_id} — ${p.name}`, sub: `${p.phase || '-'} • ${p.next_action || p.blocker || '-'}`, badge: p.phase || 'SYS',
          action: () => jumpToItem({ tab: 'system', query: p.proj_id || p.name, rowKey: getPinKey('system', p), toastMsg: `🚀 ไปที่ ${p.proj_id}` })
        }))
      });
    }
  }

  if (scope === 'all' || scope === 'stock') {
    const matched = (DB.stock_master || []).filter(s => matchesAllTokens(s._q, tokens, true)).slice(0, cap);
    if (matched.length) {
      groups.push({
        title: '📈 Stock Master',
        items: matched.map(s => ({
          ico: '📈', title: `${s.ticker} ${s.name ? '— ' + s.name : ''}`, sub: `${s.market || '-'} • FV: ${s.fair_value || '-'} • ${s.thesis_1line || ''}`, badge: (s.verdict || 'STOCK').toUpperCase(),
          action: () => jumpToItem({ tab: 'stock', query: s.ticker, rowKey: getPinKey('stock', s), toastMsg: `📈 ไปที่ ${s.ticker}` })
        }))
      });
    }
  }

  if (scope === 'all' || scope === 'watchlist') {
    const matched = (DB.watchlist || []).filter(w => matchesAllTokens(w._q, tokens, true)).slice(0, cap);
    if (matched.length) {
      groups.push({
        title: '🔭 Watchlist',
        items: matched.map(w => ({
          ico: '🔭', title: `${w.ticker} (${w.market || '-'})`, sub: `Score ${w.score || '-'} • ${w.criteria_summary || ''}`, badge: w.status || 'WL',
          action: () => jumpToItem({ tab: 'watchlist', query: w.ticker, rowKey: getPinKey('watchlist', w), toastMsg: `🔭 ไปที่ ${w.ticker}` })
        }))
      });
    }
  }

  if (scope === 'all' || scope === 'mail') {
    const matched = findMailList().filter(m => matchesAllTokens(m._q, tokens, true)).slice(0, cap);
    if (matched.length) {
      groups.push({
        title: '📧 Email Digest',
        items: matched.map(m => ({
          ico: '📧', title: m.subject || '(ไม่มีหัวข้อ)', sub: `${m.sender || '-'} • ${m.date || ''} ${m.time || ''} — ${m.summary || ''}`, badge: shortMailCat(m.category) || 'MAIL',
          action: () => jumpToItem({ tab: 'mail', query: m.subject || m.sender, rowKey: getMailDoneKey(m), toastMsg: `📧 กรองอีเมลจาก ${m.sender || ''}` })
        }))
      });
    }
  }

  if (scope === 'all' || scope === 'clinic') {
    const matchedSched = findWeeklySchedule().filter(r => matchesAllTokens([r.date, r.day_label, r.am_work, r.pm_work, r.overtime, r.issue_action].join(' '), tokens));
    const matchedLog = (DB.brief_log || []).filter(b => matchesAllTokens(b._q, tokens, true)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const seen = new Set();
    const combined = [];
    matchedSched.forEach(r => { if (r.date && !seen.has(r.date)) { seen.add(r.date); combined.push({ type: 'wk', r }); } });
    matchedLog.forEach(b => { if (b.date && !seen.has(b.date)) { seen.add(b.date); combined.push({ type: 'log', r: b }); } });
    const slice = combined.slice(0, cap);
    if (slice.length) {
      groups.push({
        title: '🏥 Clinic & Schedule',
        items: slice.map(({ type, r }) => ({
          ico: type === 'wk' ? '📅' : '🏥',
          title: `${r.date} — ${r.am_work || '-'}`,
          sub: `บ่าย: ${r.pm_work || '-'} • ${r.issue_action || r.issue || ''}`,
          badge: type === 'wk' ? 'สัปดาห์นี้' : 'LOG',
          action: () => jumpToItem({ tab: 'clinic', query: r.date, rowKey: 'clinic:' + r.date, toastMsg: `🏥 ดูบันทึกวันที่ ${r.date}` })
        }))
      });
    }
  }

  if (scope === 'all' || scope === 'note') {
    const matched = getUnifiedNotes().filter(n => matchesAllTokens(n._q, tokens, true)).slice(0, cap);
    if (matched.length) {
      groups.push({
        title: '📥 Notes & Notion Knowledge',
        items: matched.map(n => {
          const isNotion = n._src === 'notion';
          const badge = isNotion
            ? `Notion • ${n.category || n.collection || 'Note'}`
            : `Drive • ${n.origin || 'Note'}`;
          const sub = isNotion
            ? [n.collection, n.category, n.sub_category, n.authors].filter(Boolean).join(' • ')
            : `${n.origin || '-'} • ${n.captured || ''} — ${n.topic || ''}`;
          return {
            ico: isNotion ? '📓' : '📥',
            title: n.title || 'Note',
            sub,
            badge,
            action: () => jumpToItem({
              tab: 'note',
              query: n.title || n.topic,
              rowKey: n.pinKey || getPinKey('note', n),
              toastMsg: isNotion ? '📓 เปิดโน้ต Notion ใน Notes' : '📥 เปิดโน้ตใน Notes'
            })
          };
        })
      });
    }
  }

  return { groups, tokens };
}

function updateCmdActiveVisual() {
  const list = document.getElementById('cmd-results');
  const inp = document.getElementById('cmd-input');
  if (!list) return;
  const nodes = list.querySelectorAll('.cmd-item');
  nodes.forEach((el, i) => {
    const act = i === cmdActiveIdx;
    el.classList.toggle('is-active', act);
    el.setAttribute('aria-selected', act ? 'true' : 'false');
    if (act) {
      if (inp) inp.setAttribute('aria-activedescendant', el.id);
      if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    }
  });
  if (nodes.length === 0 && inp) inp.removeAttribute('aria-activedescendant');
}

function renderCmdResults() {
  const inp = document.getElementById('cmd-input');
  const list = document.getElementById('cmd-results');
  const status = document.getElementById('cmd-status');
  const clr = document.getElementById('cmd-clear');
  if (!list) return;
  const q = inp ? inp.value : '';
  if (clr) clr.style.display = q ? 'inline-flex' : 'none';
  const { groups, tokens } = searchCommandPalette(q, cmdScope);
  const hlRe = compileHighlightRegex(tokens);
  cmdCurrentItems = [];
  if (!groups.length) {
    list.innerHTML = `<div class="cmd-empty">ไม่พบผลลัพธ์สำหรับ "${esc(q.trim())}" ลองเปลี่ยนคำค้นหรือหมวดหมู่ด้านบน</div>`;
    if (status) status.textContent = '0 รายการ';
    cmdActiveIdx = 0;
    if (inp) inp.removeAttribute('aria-activedescendant');
    return;
  }
  let idx = 0;
  const html = groups.map(g => {
    const itemsHtml = g.items.map(it => {
      const i = idx++;
      cmdCurrentItems.push(it);
      return `<button type="button" id="cmd-opt-${i}" role="option" aria-selected="${i === cmdActiveIdx ? 'true' : 'false'}" class="cmd-item${i === cmdActiveIdx ? ' is-active' : ''}" data-cmd-idx="${i}">
        <span class="cmd-item-ico" aria-hidden="true">${it.ico}</span>
        <span class="cmd-item-body">
          <div class="cmd-item-title">${highlightEsc(it.title, tokens, hlRe)}</div>
          <div class="cmd-item-sub">${highlightEsc(it.sub, tokens, hlRe)}</div>
        </span>
        <span class="cmd-item-right"><span class="cmd-badge">${esc(it.badge)}</span></span>
      </button>`;
    }).join('');
    return `<div class="cmd-group-title">${esc(g.title)}</div>${itemsHtml}`;
  }).join('');
  list.innerHTML = html;
  if (cmdActiveIdx >= cmdCurrentItems.length) cmdActiveIdx = 0;
  if (status) status.textContent = `${cmdCurrentItems.length} รายการ`;
  updateCmdActiveVisual();
}

let _cmdCloseLockUntil = 0;

function executeCmdItem(idx) {
  const item = cmdCurrentItems[idx];
  if (!item || typeof item.action !== 'function') return;
  _cmdCloseLockUntil = Date.now() + 320;
  const dialog = document.getElementById('cmd-dialog');
  const inp = document.getElementById('cmd-input');
  if (inp) inp.blur();
  if (dialog && dialog.open) {
    dialog._closing = false;
    dialog._closingViaApp = true;
    dialog.removeAttribute('data-closing');
    dialog.close();
  }
  _activeOverlay = null;
  try {
    if (window.history && window.history.state && window.history.state.overlay === 'cmd') {
      window.history.replaceState({ tab: activeTab, overlay: null }, '', '#' + activeTab);
    }
  } catch (e) {}
  item.action();
}

function openCmdPalette(initialQuery = '') {
  if (Date.now() < _cmdCloseLockUntil) return;
  const confirmDlg = document.getElementById('confirm-dialog');
  const pinDlg = document.getElementById('pin-dialog');
  const editDlg = document.getElementById('edit-dialog');
  if ((confirmDlg && confirmDlg.open) || (pinDlg && pinDlg.open) || (editDlg && editDlg.open)) return;
  const dialog = document.getElementById('cmd-dialog');
  const inp = document.getElementById('cmd-input');
  if (!dialog || !inp) return;
  closeAllOpenDialogs({ except: 'cmd-dialog', skipHistoryBack: true });
  cmdScope = 'all';
  cmdActiveIdx = 0;
  document.querySelectorAll('#cmd-scopes .cmd-scope-chip').forEach(btn => {
    const sel = btn.getAttribute('data-cmd-scope') === 'all';
    btn.classList.toggle('active', sel);
    btn.setAttribute('aria-selected', sel ? 'true' : 'false');
  });
  inp.value = initialQuery;
  renderCmdResults();
  openAnimatedDialog(dialog, 'cmd');
  requestAnimationFrame(() => {
    try { inp.focus(); inp.select(); } catch (e) {}
  });
}

function closeCmdPalette(opts = {}) {
  return closeAnimatedDialog(document.getElementById('cmd-dialog'), 'cmd', opts);
}

function initCmdPalette() {
  const dialog = document.getElementById('cmd-dialog');
  const inp = document.getElementById('cmd-input');
  const scopes = document.getElementById('cmd-scopes');
  const list = document.getElementById('cmd-results');
  if (!dialog || !inp) return;
  initDialogDismiss(dialog, opts => closeCmdPalette(opts));
  let cmdDebounce = 0;
  inp.addEventListener('input', () => {
    clearTimeout(cmdDebounce);
    cmdActiveIdx = 0;
    cmdDebounce = setTimeout(renderCmdResults, 60);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!cmdCurrentItems.length) return;
      cmdActiveIdx = (cmdActiveIdx + 1) % cmdCurrentItems.length;
      updateCmdActiveVisual();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!cmdCurrentItems.length) return;
      cmdActiveIdx = (cmdActiveIdx - 1 + cmdCurrentItems.length) % cmdCurrentItems.length;
      updateCmdActiveVisual();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      // IME-safe check (Modern Web Guidance — prevents confirming Thai/CJK conversion from firing action)
      if (e.isComposing || e.keyCode === 229 || e.repeat) return;
      if (cmdCurrentItems.length) {
        const idx = cmdActiveIdx;
        _cmdCloseLockUntil = Date.now() + 320;
        setTimeout(() => executeCmdItem(idx), 0);
      }
    }
  });
  if (scopes) {
    scopes.addEventListener('click', e => {
      const btn = e.target.closest('[data-cmd-scope]');
      if (!btn) return;
      setCmdScope(btn.getAttribute('data-cmd-scope'));
    });
  }
  if (list) {
    list.addEventListener('click', e => {
      const opt = e.target.closest('[data-cmd-idx]');
      if (!opt) return;
      executeCmdItem(Number(opt.getAttribute('data-cmd-idx')));
    });
  }
}

function jumpToItem({ tab, query = '', rowKey = '', toastMsg = '' }) {
  if (!TAB_ORDER.includes(tab)) return;
  if (state[tab]) {
    state[tab].chip = '';
    if (tab === 'stock') {
      state.stock.tag = '';
      const tagSel = document.getElementById('stock-tag');
      if (tagSel) tagSel.value = '';
      if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('stock-tag');
    }
    if (tab === 'note') {
      state.note.source = '';
      state.note.collection = '';
      state.note.medCat = '';
      state.note.dest = '';
      const destSel = document.getElementById('note-dest');
      if (destSel) destSel.value = '';
      if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('note-dest');
    }
    if (tab === 'clinic' && clinicPeriod !== 'all' && rowKey) {
      const dateMatch = String(rowKey).match(/(\d{4}-\d{2}-\d{2})/);
      if (dateMatch && typeof isDateInClinicPeriod === 'function' ? !isDateInClinicPeriod(dateMatch[1]) : false) {
        clinicPeriod = 'all';
        const pSel = document.getElementById('clinic-period');
        if (pSel) pSel.value = 'all';
        if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('clinic-period');
      } else if (dateMatch) {
        const targetMs = Date.parse(dateMatch[1] + 'T00:00:00Z');
        const todayIso = typeof getTodayBangkokIso === 'function' ? getTodayBangkokIso() : '';
        const todayMs = todayIso ? Date.parse(todayIso + 'T00:00:00Z') : NaN;
        const winDays = clinicPeriod === '7d' ? 7 : (clinicPeriod === '30d' ? 30 : (clinicPeriod === '90d' ? 90 : (clinicPeriod === '14d' ? 14 : 0)));
        if (winDays > 0 && Number.isFinite(targetMs) && Number.isFinite(todayMs) && (todayMs - targetMs) > (winDays - 1) * 86400000) {
          clinicPeriod = 'all';
          const pSel = document.getElementById('clinic-period');
          if (pSel) pSel.value = 'all';
          if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('clinic-period');
          document.querySelectorAll('[data-clinic-period]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-clinic-period') === 'all');
          });
        } else if (clinicPeriod === 'month' && todayIso && dateMatch[1].slice(0, 7) !== todayIso.slice(0, 7)) {
          clinicPeriod = 'all';
          const pSel = document.getElementById('clinic-period');
          if (pSel) pSel.value = 'all';
          if (typeof syncAdaptiveSelect === 'function') syncAdaptiveSelect('clinic-period');
        }
      }
    }
    if (tab === 'mail' && mailHideRead && rowKey && doneMap && doneMap[rowKey]) {
      mailHideRead = false;
      try { localStorage.setItem(SB_MAIL_HIDE_READ_KEY, '0'); } catch (e) {}
      if (typeof syncMailHideReadBtn === 'function') syncMailHideReadBtn();
    }
    if (state[tab].page) state[tab].page = 1;
    const inp = document.getElementById(tab + '-search');
    if (inp) inp.value = query;
    const clr = document.getElementById(tab + '-clear');
    if (clr) clr.style.display = query ? 'inline-flex' : 'none';
    syncFilterDrawerUi(tab);
  }
  dirtyTabs.add(tab);
  switchTab(tab, { replaceHistory: true });
  const delayMs = (isMobileMode() && !prefersReducedMotion()) ? 330 : 40;
  clearTimeout(window._jumpHighlightTimer);
  window._jumpHighlightTimer = setTimeout(() => {
    const isKanban = tab === 'system' && systemViewMode === 'kanban';
    const container = document.getElementById(isKanban ? 'system-kanban' : (isMobileMode() ? tab + '-mobile' : tab + '-tbody'));
    let targetEl = null;
    if (container && rowKey) {
      const safeKey = (window.CSS && CSS.escape) ? CSS.escape(rowKey) : String(rowKey).replace(/["\\]/g, '\\$&');
      const bareId = String(rowKey).replace(/^system:/i, '');
      const safeBareId = (window.CSS && CSS.escape) ? CSS.escape(bareId) : bareId.replace(/["\\]/g, '\\$&');
      targetEl = container.querySelector(`[data-row-key="${safeKey}"]`)
        || container.querySelector(`[data-proj-row="${safeBareId}"]`)
        || (isKanban ? (container.querySelector(`[data-detail-key="${safeBareId}"]`) || container.querySelector(`[data-proj-id="${safeBareId}"]`)) : null);
    }
    if (!targetEl && container) {
      targetEl = container.querySelector(isKanban ? '.kanban-card' : 'tr, .m-card');
    }
    if (targetEl) {
      if (typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      }
      targetEl.classList.remove('jump-highlight');
      void targetEl.offsetWidth;
      targetEl.classList.add('jump-highlight');
      clearTimeout(targetEl._jumpClearTimer);
      targetEl._jumpClearTimer = setTimeout(() => targetEl.classList.remove('jump-highlight'), 1700);
    } else {
      const panel = document.getElementById('tab-' + tab);
      if (panel && typeof panel.scrollIntoView === 'function') {
        panel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
    }
  }, delayMs);
  if (toastMsg) showToast(toastMsg, 2200);
}

