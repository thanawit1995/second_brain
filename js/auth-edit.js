/* ==================== v10.0.0: FIREBASE AUTH, FIRESTORE EDIT, MAIL RULES & DETAIL MODAL ==================== */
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

function hasFirebaseBridge() {
  return Boolean(typeof window !== 'undefined' && window.SBFirebase);
}

function getSavedApiUrl() {
  return '';
}

function saveApiUrl() {}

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

async function postToServerUrl() {
  throw new Error('ระบบย้ายไปใช้ Cloud Firestore แล้ว (ไม่เรียก Apps Script Web App โดยตรง)');
}

function loadCaptureState() {
  captureCfg = { url: '', token: '' };
  authUsername = '';
  captureQueue = [];
  // Purge legacy plaintext secrets & caches from previous v9.x builds
  try {
    ['sb_api_url_v1', 'sb_capture_cfg_v1', 'sb_capture_queue_v1', 'sb_master_data_cache', 'sb_notion_index_cache_v1'].forEach(k => {
      localStorage.removeItem(k);
    });
  } catch (e) {}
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
  refreshPrivacySettingsUi();
  setSettingsStatus('', '');
  openAnimatedDialog(dlg, 'settings');
}

function closeSettingsDialog(opts = {}) {
  return closeAnimatedDialog(document.getElementById('settings-dialog'), 'settings', opts);
}

function initSettingsDialog() {
  initDialogDismiss(document.getElementById('settings-dialog'), opts => closeSettingsDialog(opts));
}

function saveCaptureCfg() {}

function saveCaptureQueue() {
  updateOfflineQueueUi();
}

function isCaptureConfigured() {
  return Boolean(_fbUserSignedIn);
}

function setEditVolPreset(inputId, val) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.value = String(Math.max(0, Number(val) || 0));
  if (inputId.startsWith('det-clinic-')) {
    if (typeof updateDetailClinicTotal === 'function') updateDetailClinicTotal();
  } else {
    updateClinicEditTotal();
  }
  inp.dispatchEvent(new Event('input', { bubbles: true }));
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
  const grpB = document.getElementById('edit-3x3-grp-b');
  const grpW = document.getElementById('edit-3x3-grp-w');
  const hintEl = document.getElementById('edit-3x3-hint');
  const saveBtn = document.getElementById('edit-3x3-save-btn');
  if (singleIdx !== null) {
    if (titleEl) titleEl.textContent = `✏️ แก้ไข Next Action #${singleIdx + 1}`;
    if (groupTitleEl) groupTitleEl.textContent = `🔵 Next Action #${singleIdx + 1}`;
    if (grpB) grpB.classList.add('is-hidden');
    if (grpW) grpW.classList.add('is-hidden');
    if (hintEl) hintEl.textContent = '💡 บันทึกตรงเข้า Cloud Firestore (คง Bottlenecks และ Wins เดิมไว้)';
    if (saveBtn) saveBtn.textContent = '💾 บันทึก Next Action';
  } else {
    if (titleEl) titleEl.textContent = '💡 แก้ไขสรุปประจำสัปดาห์ 3x3';
    if (groupTitleEl) groupTitleEl.textContent = '🔵 3 Next Actions (ก้าวถัดไป)';
    if (grpB) grpB.classList.remove('is-hidden');
    if (grpW) grpW.classList.remove('is-hidden');
    if (hintEl) hintEl.textContent = '💡 บันทึกตรงเข้า Cloud Firestore (ไม่ต้องพึ่ง Google Doc) ซิงก์ข้ามเครื่องทันที';
    if (saveBtn) saveBtn.textContent = '💾 บันทึกสรุป 3x3';
  }

  const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || {};
  const bottlenecks = w3.bottlenecks || w3['3_bottlenecks'] || w3.Bottlenecks || [];
  const wins = w3.systems_wins || w3.wins || w3['3_systems_wins'] || w3['Systems Wins'] || [];
  const actions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
  for (let i = 0; i < 3; i++) {
    const bInp = document.getElementById(`edit-3x3-b${i}`);
    if (bInp) bInp.value = format3x3Raw(Array.isArray(bottlenecks) ? bottlenecks[i] : null);
    const wInp = document.getElementById(`edit-3x3-w${i}`);
    if (wInp) wInp.value = format3x3Raw(Array.isArray(wins) ? wins[i] : null);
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
    const targetId = singleIdx !== null ? `edit-3x3-a${singleIdx}` : (focusFieldId || 'edit-3x3-b0');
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

function getCurrentIsoWeekCode(dateIso) {
  try {
    const iso = String(dateIso || getTodayBangkokIso()).trim();
    const parts = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const day = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
    return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  } catch (e) {
    return 'W01';
  }
}

function buildDirectEditPayload(type) {
  if (type === 'clinic') {
    const date = (document.getElementById('edit-clinic-date').value || getTodayBangkokIso()).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('กรุณาเลือกวันที่ให้ถูกต้อง');
    return {
      action: 'capture_clinic',
      replace: true,
      date,
      am_volume: (document.getElementById('edit-clinic-am-vol').value || '').trim(),
      pm_volume: (document.getElementById('edit-clinic-pm-vol').value || '').trim(),
      ot_volume: (document.getElementById('edit-clinic-ot-vol').value || '').trim(),
      home_ward: document.getElementById('edit-clinic-hw').checked ? 'Y' : 'N',
      palliative: document.getElementById('edit-clinic-pal').checked ? 'Y' : 'N',
      issue: (document.getElementById('edit-clinic-issue').value || '').trim(),
      action_note: (document.getElementById('edit-clinic-action').value || '').trim(),
      link_proj: (document.getElementById('edit-clinic-proj').value || '').trim()
    };
  }
  if (type === 'system') {
    throw new Error('โครงการระบบ (System) ยังซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat)');
  }
  if (type === '3x3') {
    const w3 = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || {};
    const keepList = arr => (Array.isArray(arr) ? arr : [])
      .map(format3x3Raw)
      .filter(v => v && v !== '-');
    let bottlenecks = keepList(w3.bottlenecks || w3['3_bottlenecks'] || w3.Bottlenecks);
    let wins = keepList(w3.systems_wins || w3.wins || w3['3_systems_wins'] || w3['Systems Wins']);
    let actions = [];
    if (_edit3x3SingleIdx !== null) {
      const rawActions = w3.next_actions || w3.actions || w3['3_next_actions'] || w3['Next Actions'] || [];
      const merged = (Array.isArray(rawActions) ? rawActions : []).map(format3x3Raw);
      while (merged.length <= _edit3x3SingleIdx) merged.push('');
      merged[_edit3x3SingleIdx] = String(document.getElementById(`edit-3x3-a${_edit3x3SingleIdx}`)?.value || '').trim();
      actions = merged.map(v => String(v || '').trim()).filter(v => v && v !== '-');
    } else {
      bottlenecks = [];
      wins = [];
      for (let i = 0; i < 3; i++) {
        const bv = String(document.getElementById(`edit-3x3-b${i}`)?.value || '').trim();
        if (bv && bv !== '-') bottlenecks.push(bv);
        const wv = String(document.getElementById(`edit-3x3-w${i}`)?.value || '').trim();
        if (wv && wv !== '-') wins.push(wv);
        const av = String(document.getElementById(`edit-3x3-a${i}`)?.value || '').trim();
        if (av && av !== '-') actions.push(av);
      }
    }
    const week_code = w3.week_code || DB.weekly_meta?.week_code || getCurrentIsoWeekCode();
    return {
      action: 'capture_weekly_3x3',
      week_code,
      range_thai: w3.range_thai || DB.weekly_meta?.date_range_short || '',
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
  const prev = (typeof findWeekly3x3 === 'function' ? findWeekly3x3() : null) || DB.weekly_summary_3x3 || {};
  const parsedB = (payload.bottlenecks || []).map(parse3x3ClientItem);
  const parsedW = (payload.wins || []).map(parse3x3ClientItem);
  const parsedA = (payload.actions || []).map(parse3x3ClientItem);
  const next = Object.assign({}, prev, {
    week_code: payload.week_code || prev.week_code || getCurrentIsoWeekCode(),
    range_thai: payload.range_thai || prev.range_thai || '',
    bottlenecks: parsedB,
    systems_wins: parsedW,
    wins: parsedW,
    next_actions: parsedA,
    actions: parsedA
  });
  DB.weekly_summary_3x3 = next;
  updateTabCounts();
  ['today', 'clinic'].forEach(t => dirtyTabs.add(t));
  ensureTabRendered(activeTab);
  scheduleIdleTabPrewarm();
}

function applyOptimisticClinicEdit(payload) {
  if (!DB.brief_log) DB.brief_log = [];
  const bIdx = DB.brief_log.findIndex(r => r.date === payload.date);
  const existing = bIdx >= 0 ? DB.brief_log[bIdx] : {};
  const nextRow = Object.assign({}, existing, {
    date: payload.date,
    am_volume: payload.am_volume !== '' ? payload.am_volume : '-',
    pm_volume: payload.pm_volume !== '' ? payload.pm_volume : '-',
    ot_volume: payload.ot_volume !== '' ? payload.ot_volume : '-',
    home_ward: payload.home_ward || 'N',
    palliative: payload.palliative || 'N',
    issue: payload.issue || '-',
    action: payload.action_note || '-',
    link_proj: payload.link_proj || '-'
  });
  nextRow._q = Object.values(nextRow).filter(v => v != null).join(' ').toLowerCase();

  if (bIdx >= 0) {
    DB.brief_log[bIdx] = nextRow;
  } else {
    DB.brief_log.push(nextRow);
  }

  const amN = num(nextRow.am_volume);
  const pmN = num(nextRow.pm_volume);
  const otN = num(nextRow.ot_volume);
  const totN = amN + pmN + otN;
  const noteStr = [payload.issue, payload.action_note].filter(Boolean).join(' • ') || '-';
  [DB.weekly_living_schedule, DB.weekly_schedule].forEach(arr => {
    if (!Array.isArray(arr)) return;
    const wkIdx = arr.findIndex(r => r && r.date === payload.date);
    if (wkIdx >= 0) {
      arr[wkIdx] = Object.assign({}, arr[wkIdx], {
        am_volume: nextRow.am_volume,
        pm_volume: nextRow.pm_volume,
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

  if (!hasFirebaseBridge() || !_fbUserSignedIn) {
    setEditStatus('err', '🔒 กรุณาเข้าสู่ระบบด้วย Google Account ก่อนบันทึก');
    return;
  }

  if (saveBtn) saveBtn.disabled = true;
  setEditStatus('ok', '⏳ กำลังบันทึกลง Cloud Firestore...');
  try {
    if (type === 'clinic') {
      await window.SBFirebase.saveClinicLog(payload.date, {
        am_volume: payload.am_volume,
        pm_volume: payload.pm_volume,
        ot_volume: payload.ot_volume,
        home_ward: payload.home_ward,
        palliative: payload.palliative,
        issue: payload.issue,
        action: payload.action_note,
        link_proj: payload.link_proj
      });
    } else if (type === '3x3') {
      await window.SBFirebase.saveWeeklySummary(payload.week_code, {
        range_thai: payload.range_thai,
        bottlenecks: payload.bottlenecks.map(parse3x3ClientItem),
        systems_wins: payload.wins.map(parse3x3ClientItem),
        next_actions: payload.actions.map(parse3x3ClientItem)
      });
    }
    closeEditDialog();
    const label = type === 'clinic' ? 'ข้อมูลคลินิก' : 'สรุป 3x3';
    showToast(`✅ บันทึก${label}ลง Firestore แล้ว`, 2400);
  } catch (err) {
    setEditStatus('err', `❌ บันทึกไม่สำเร็จ: ${err.message}`);
    showToast(`❌ บันทึกไม่สำเร็จ: ${err.message}`, 3200);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

async function quickUpdateProjectField() {
  showToast('ℹ️ โครงการระบบ (System) ยังซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat)', 3000);
}

function quickAdvanceProjectPhase() {
  return quickUpdateProjectField();
}

function quickClearProjectBlocker() {
  return quickUpdateProjectField();
}

async function flushCaptureQueue(opts = {}) {
  if (!opts.silentEmpty) setEditStatus('ok', 'Firestore ซิงก์ข้อมูลอัตโนมัติในตัวแล้ว');
}

async function testCaptureConnection() {}

async function triggerRemotePriceRefresh() {
  if (!hasFirebaseBridge() || !_fbUserSignedIn) {
    showToast('🔒 กรุณาเข้าสู่ระบบก่อนขออัปเดตราคา', 2600);
    return;
  }
  showToast('⏳ ส่งคำขออัปเดตราคาแล้ว (Apps Script จะดึงรอบถัดไปหรือทุกวัน 04:00 น.)', 3200);
  try {
    await window.SBFirebase.requestManualSync('prices');
  } catch (err) {
    showToast(`❌ ส่งคำขอไม่สำเร็จ: ${err.message}`, 3200);
  }
}

async function syncNoteSummariesWithCloud(opts = {}) {
  if (_noteSumSyncInFlight || !hasFirebaseBridge() || !_fbUserSignedIn) return false;
  if (!noteSummariesDirty) return false;
  _noteSumSyncInFlight = true;
  const startSeq = noteSummariesMutSeq;
  try {
    const entries = Object.entries(noteSummariesMap || {});
    for (let i = 0; i < entries.length; i++) {
      const [k, v] = entries[i];
      await window.SBFirebase.saveNoteSummary(k, v && v.text ? v.text : '', v && v.ts ? v.ts : Date.now());
    }
    if (noteSummariesMutSeq === startSeq) {
      noteSummariesDirty = false;
      saveLocalNoteSummaries();
    }
    return true;
  } catch (err) {
    if (!opts.silent) setSettingsStatus('err', `❌ ซิงก์สรุปโน้ตไม่สำเร็จ: ${err.message}`);
    return false;
  } finally {
    _noteSumSyncInFlight = false;
  }
}

async function syncMarksWithCloud(mode = 'merge', opts = {}) {
  const silent = Boolean(opts && opts.silent);
  if (!hasFirebaseBridge() || !_fbUserSignedIn) return false;
  if (_marksSyncInFlight) {
    _marksSyncPending = true;
    return false;
  }
  _marksSyncInFlight = true;
  const startSeq = marksMutSeq;
  try {
    await window.SBFirebase.saveMarks(buildMarksPayload());
    if (marksMutSeq === startSeq) {
      marksDirty = false;
      saveLocalMarks();
    }
    _lastMarksPullAt = Date.now();
    const statusEl = document.getElementById('marks-sync-status');
    if (statusEl) {
      statusEl.textContent = `ซิงก์ล่าสุดเมื่อ ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${Object.keys(pinMap).length} หมุด, ${Object.keys(doneMap).length} เสร็จ)`;
    }
    if (!silent) showToast('☁️ ซิงก์หมุดและติ๊กเสร็จข้ามเครื่องแล้ว', 2000);
    if (marksDirty && marksMutSeq !== startSeq) _marksSyncPending = true;
    return true;
  } catch (err) {
    if (!silent) setSettingsStatus('err', `❌ ซิงก์ไม่สำเร็จ: ${err.message}`);
    return false;
  } finally {
    _marksSyncInFlight = false;
    if (_marksSyncPending) {
      _marksSyncPending = false;
      setTimeout(() => { syncMarksWithCloud('merge', { silent: true }); }, 150);
    }
  }
}

/* ==================== v10.0.0: FIREBASE AUTH, LOCAL PIN, BIOMETRIC, AUTO-LOCK & TEMP MODE ==================== */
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
    const raw = localStorage.getItem(SB_AUTOLOCK_MIN_KEY);
    if (raw === null || raw === '') {
      // Security default: 15 minutes when device lock is configured
      _cachedAutoLockMins = 15;
    } else {
      const v = Number(raw);
      _cachedAutoLockMins = [0, 5, 15, 30].includes(v) ? v : 15;
    }
  } catch (e) { _cachedAutoLockMins = 15; }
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
  ['mail-rules-dialog', 'mail-rules'],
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

function clearSensitiveDomAndMemory() {
  DB = {};
  NOTION_INDEX = { generated_at: '', counts: { total: 0, by_collection: {} }, items: [] };
  if (typeof _fbClinicLogs !== 'undefined') _fbClinicLogs = [];
  if (typeof _fbWeeklySummaries !== 'undefined') _fbWeeklySummaries = [];
  if (typeof _fbEmails !== 'undefined') _fbEmails = [];
  if (typeof _fbGeminiDoc !== 'undefined') _fbGeminiDoc = null;
  if (typeof _fbRefIndex !== 'undefined') _fbRefIndex = { generated_at: '', categories: 0, counts: { total: 0, by_collection: {} }, items: [] };
  if (typeof MAIL_RULES !== 'undefined') MAIL_RULES = [];
  if (typeof invalidateUnifiedNotesCache === 'function') invalidateUnifiedNotesCache();
  lastDataStamp = '';
  [
    'today-content', 'kpi-today', 'weekly-tbody', 'weekly-mobile', 'weekly-chart', 'weekly-3x3-body',
    'clinic-tbody', 'clinic-mobile', 'kpi-clinic', 'clinic-analytics-body',
    'system-tbody', 'system-mobile', 'system-kanban', 'kpi-system',
    'stock-tbody', 'stock-mobile', 'kpi-stock',
    'mail-tbody', 'mail-mobile', 'kpi-mail',
    'watchlist-tbody', 'watchlist-mobile', 'kpi-watchlist',
    'note-tbody', 'note-mobile', 'note-rediscovery-body', 'kpi-note',
    'detail-dialog-body'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  if (typeof TAB_ORDER !== 'undefined' && typeof dirtyTabs !== 'undefined') {
    TAB_ORDER.forEach(t => dirtyTabs.add(t));
  }
}

function showAuthGate(mode = 'login', msg = '') {
  abortPendingBiometric();
  closeAllOpenDialogs({ skipHistoryBack: true });
  setShellLocked(true);
  const loginForm = document.getElementById('auth-login-form');
  const pinForm = document.getElementById('auth-pin-form');
  const title = document.getElementById('auth-gate-title');
  const sub = document.getElementById('auth-gate-sub');
  const guide = document.getElementById('auth-setup-guide');
  const fbLink = document.getElementById('auth-browser-fallback');
  if (loginForm) loginForm.classList.add('is-hidden');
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
  } else {
    if (loginForm) loginForm.classList.remove('is-hidden');
    if (guide) guide.style.display = '';
    if (title) title.textContent = 'Second Brain (Private)';
    if (sub) sub.textContent = 'พื้นที่ส่วนตัว — เข้าสู่ระบบด้วยบัญชี Google เจ้าของ';
    if (fbLink && hasFirebaseBridge()) {
      fbLink.href = window.SBFirebase.getStandaloneUrl();
      fbLink.classList.toggle('is-hidden', !window.SBFirebase.isEmbeddedContext());
    }
  }
  setAuthStatus(msg ? 'err' : '', msg);
}

function applyPrivateMetadataUi() {
  const meta = (DB && DB.metadata) || {};
  const owner = _appUnlocked ? String(meta.owner || '').trim() : '';
  const h1 = document.getElementById('hero-greeting');
  if (h1) h1.textContent = owner ? `สวัสดีค่ะ ${owner} ✨` : 'Second Brain ✨';
  const brandSub = document.getElementById('sb-brand-sub');
  if (brandSub) brandSub.textContent = _appUnlocked ? (String(meta.workspace_label || '').trim() || 'Private Workspace') : 'Personal Workspace';
  if (_appUnlocked && owner) {
    document.title = `Second Brain — ${owner}`;
  } else {
    document.title = 'Second Brain — Private Workspace';
  }
  const links = _appUnlocked ? (meta.links || {}) : {};
  const setGoogleLink = (id, url) => {
    const el = document.getElementById(id);
    if (!el) return;
    const clean = safeGoogleUrl(url);
    if (clean) {
      el.href = clean;
      el.classList.remove('is-hidden');
    } else {
      el.href = '#';
      el.classList.add('is-hidden');
    }
  };
  setGoogleLink('mp-link-weekly', links.weekly_folder);
  setGoogleLink('weekly-doc-link', DB?.weekly_doc_url || links.weekly_folder || '');
  setGoogleLink('note-drive-link', links.reference_folder || '');
  setGoogleLink('mp-link-master', links.master_doc);
  setGoogleLink('sys-rolling-link', links.sys_rolling_doc || links.sys_rolling);
  setGoogleLink('stock-rolling-link', links.stock_rolling_doc || links.stock_rolling);
  const lockBtn = document.getElementById('mp-lock-btn');
  if (lockBtn) lockBtn.classList.toggle('is-hidden', !hasDeviceLock());
}

function refreshPrivacySettingsUi() {
  const loginSt = document.getElementById('priv-login-status');
  if (loginSt) {
    const u = hasFirebaseBridge() ? window.SBFirebase.getCurrentUser() : null;
    loginSt.textContent = u && u.email
      ? `บัญชี Google: ${u.email} ✅`
      : (_fbUserSignedIn ? 'เข้าสู่ระบบแล้ว ✅' : 'ยังไม่ได้เข้าสู่ระบบ');
  }
  const tempChk = document.getElementById('priv-temp-device-chk');
  if (tempChk && hasFirebaseBridge()) {
    tempChk.checked = Boolean(window.SBFirebase.isTempDeviceMode());
  }
  const androidBox = document.getElementById('priv-android-box');
  if (androidBox) {
    const hasBridge = Boolean(typeof window !== 'undefined' && window.SecondBrainAndroid && typeof window.SecondBrainAndroid.openNotificationSettings === 'function');
    androidBox.classList.toggle('is-hidden', !hasBridge);
  }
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

async function toggleTempDeviceMode(enabled) {
  if (!hasFirebaseBridge()) return;
  const flag = await window.SBFirebase.setTempDeviceMode(Boolean(enabled));
  showToast(
    flag
      ? '🛡️ เปิดโหมดเครื่องชั่วคราวแล้ว (ปิดแท็บจะหลุดออกจากระบบทันที)'
      : 'ℹ️ ปิดโหมดเครื่องชั่วคราวแล้ว (จำการล็อกอินบนเครื่องนี้)',
    3000
  );
}

function openAndroidReminderSettings() {
  try {
    if (window.SecondBrainAndroid && typeof window.SecondBrainAndroid.openNotificationSettings === 'function') {
      window.SecondBrainAndroid.openNotificationSettings();
    }
  } catch (e) {}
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
    message: 'ต้องการลบรหัส PIN สำหรับปลดล็อกเครื่องนี้หรือไม่?',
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
  clearSensitiveDomAndMemory();
  showAuthGate('pin');
}

function copyServerLink() {
  copyTextToClipboard(window.location.origin + window.location.pathname, '🔗 คัดลอกลิงก์เปิดแอปแล้ว');
}

function copyDevicePairingLink() {
  copyServerLink();
}

function wipeLocalSessionData() {
  abortPendingBiometric();
  closeAllOpenDialogs({ skipHistoryBack: true });
  if (_marksSyncTimer) { clearTimeout(_marksSyncTimer); _marksSyncTimer = null; }
  _marksSyncPending = false;
  try {
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith('sb_')) localStorage.removeItem(k);
    });
    Object.keys(sessionStorage).forEach(k => {
      if (k.startsWith('sb_')) sessionStorage.removeItem(k);
    });
  } catch (e) {}
  _fbClinicLogs = [];
  _fbWeeklySummaries = [];
  _fbEmails = [];
  _fbGeminiDoc = null;
  _fbRefIndex = { generated_at: '', categories: 0, counts: { total: 0, by_collection: {} }, items: [] };
  MAIL_RULES = [];
  _fbUserSignedIn = false;
  doneMap = {}; doneDelMap = {};
  pinMap = {}; pinDelMap = {};
  marksDirty = false;
  noteSummariesMap = {};
  noteSummariesDirty = false;
  noteSummariesMutSeq = 0;
  _cachedAutoLockMins = null;
  lastSyncSource = 'unknown';
  authUsername = '';
  captureCfg = { url: '', token: '' };
  captureQueue = [];
  clinicPeriod = 'all';
  mailHideRead = false;
  _openedGmailAt = 0;
  _lastGmailPullAt = 0;
  _gmailSyncAuthMissing = false;
  clearSensitiveDomAndMemory();
  ['auth-pin-input', 'pin-input-1', 'pin-input-2'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  updateOfflineQueueUi();
  if (typeof syncMailHideReadBtn === 'function') syncMailHideReadBtn();
  applyPrivateMetadataUi();
}

async function logoutAndWipeDevice() {
  const ok = await openConfirmDialog({
    title: 'ออกจากระบบเครื่องนี้',
    message: 'ออกจากระบบ Google Account และล้างข้อมูลในหน่วยความจำของเครื่องนี้?',
    confirmLabel: 'ออกจากระบบ',
    danger: true
  });
  if (!ok) return;
  try {
    if (hasFirebaseBridge()) await window.SBFirebase.signOut();
  } catch (e) {}
  wipeLocalSessionData();
  showAuthGate('login');
  showToast('🚪 ออกจากระบบและล้างข้อมูลออกจากเครื่องแล้ว', 2600);
}

async function signInWithGoogleAccount() {
  if (!hasFirebaseBridge()) {
    setAuthStatus('err', '❌ ไม่สามารถโหลดระบบยืนยันตัวตน Firebase ได้');
    return;
  }
  const btn = document.getElementById('auth-google-btn');
  const fbLink = document.getElementById('auth-browser-fallback');
  if (btn) btn.disabled = true;
  setAuthStatus('info', '⏳ กำลังเปิดหน้าต่างเข้าสู่ระบบ Google...');
  try {
    const res = await window.SBFirebase.signInWithGoogle();
    if (res && res.redirecting) return;
    setAuthStatus('ok', '✅ ยืนยันตัวตนสำเร็จ กำลังโหลดข้อมูล...');
  } catch (err) {
    const msg = (err && err.message) || 'เข้าสู่ระบบไม่สำเร็จ';
    setAuthStatus('err', '❌ ' + msg);
    if (fbLink && err && err.showOpenInBrowser) {
      fbLink.href = err.standaloneUrl || window.SBFirebase.getStandaloneUrl();
      fbLink.classList.remove('is-hidden');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function loginWithPassword() {
  return signInWithGoogleAccount();
}

async function submitSetCredentials() {}

async function verifyAndPairCredentials() {
  return signInWithGoogleAccount();
}

async function handlePairingHash() {
  const h = String(window.location.hash || '');
  if (!/#(?:pair|server)=/.test(h)) return false;
  if (window.history && window.history.replaceState) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  showAuthGate('login');
  setAuthStatus('err', '⚠️ ลิงก์จับคู่แบบเก่าถูกปิดใช้งานเพื่อความปลอดภัย — เข้าสู่ระบบด้วย Google Account แทน');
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
            if (hasFirebaseBridge()) window.SBFirebase.signOut().catch(() => {});
            wipeLocalSessionData();
            clearPinFailState();
            showAuthGate('login', '🔒 กรอก PIN ผิดครบ 10 ครั้ง — ออกจากระบบเพื่อความปลอดภัยแล้ว');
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
        clearSensitiveDomAndMemory();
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
  if (typeof rebuildDbFromFirestoreState === 'function') {
    rebuildDbFromFirestoreState({ skipRender: true });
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
  if (!opts.skipInitialSync && typeof consumePendingDeepLink === 'function') {
    consumePendingDeepLink();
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
          <label class="cap-field"><span>🌅 งานเช้า <span class="schedule-ro-badge">🔒 Calendar/Sheet</span></span><input type="text" id="det-clinic-am-work" class="is-schedule-locked" readonly value="${esc(amWork)}" placeholder="ซิงก์จากตารางเวร"></label>
          <div class="cap-field">
            <span id="lbl-det-am-vol">ยอดเช้า (ราย)</span>
            <div class="num-stepper">
              <button type="button" data-step-target="det-clinic-am-vol" data-step-delta="-1" aria-label="ลดยอดเช้า">−</button>
              <input type="number" min="0" inputmode="numeric" id="det-clinic-am-vol" value="${esc(amVol)}" aria-labelledby="lbl-det-am-vol" placeholder="0" oninput="updateDetailClinicTotal()">
              <button type="button" data-step-target="det-clinic-am-vol" data-step-delta="1" aria-label="เพิ่มยอดเช้า">+</button>
            </div>
            <div class="vol-presets">
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-am-vol', 0)">0</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-am-vol', 10)">10</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-am-vol', 20)">20</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-am-vol', 30)">30</button>
            </div>
          </div>
        </div>
        <div class="cap-row-work">
          <label class="cap-field"><span>🌇 งานบ่าย <span class="schedule-ro-badge">🔒 Calendar/Sheet</span></span><input type="text" id="det-clinic-pm-work" class="is-schedule-locked" readonly value="${esc(pmWork)}" placeholder="ซิงก์จากตารางเวร"></label>
          <div class="cap-field">
            <span id="lbl-det-pm-vol">ยอดบ่าย (ราย)</span>
            <div class="num-stepper">
              <button type="button" data-step-target="det-clinic-pm-vol" data-step-delta="-1" aria-label="ลดยอดบ่าย">−</button>
              <input type="number" min="0" inputmode="numeric" id="det-clinic-pm-vol" value="${esc(pmVol)}" aria-labelledby="lbl-det-pm-vol" placeholder="0" oninput="updateDetailClinicTotal()">
              <button type="button" data-step-target="det-clinic-pm-vol" data-step-delta="1" aria-label="เพิ่มยอดบ่าย">+</button>
            </div>
            <div class="vol-presets">
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-pm-vol', 0)">0</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-pm-vol', 10)">10</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-pm-vol', 20)">20</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-pm-vol', 30)">30</button>
            </div>
          </div>
        </div>
        <div class="cap-row-work">
          <label class="cap-field"><span>🌙 นอกเวลา (OT) <span class="schedule-ro-badge">🔒 Calendar/Sheet</span></span><input type="text" id="det-clinic-ot" class="is-schedule-locked" readonly value="${esc(otWork)}" placeholder="ซิงก์จากตารางเวร"></label>
          <div class="cap-field">
            <span id="lbl-det-ot-vol">ยอด OT (ราย)</span>
            <div class="num-stepper">
              <button type="button" data-step-target="det-clinic-ot-vol" data-step-delta="-1" aria-label="ลดยอดนอกเวลา">−</button>
              <input type="number" min="0" inputmode="numeric" id="det-clinic-ot-vol" value="${esc(otVol)}" aria-labelledby="lbl-det-ot-vol" placeholder="0" oninput="updateDetailClinicTotal()">
              <button type="button" data-step-target="det-clinic-ot-vol" data-step-delta="1" aria-label="เพิ่มยอดนอกเวลา">+</button>
            </div>
            <div class="vol-presets">
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-ot-vol', 0)">ไม่มี</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-ot-vol', 5)">5</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-ot-vol', 10)">10</button>
              <button type="button" class="vol-preset-btn" onclick="setEditVolPreset('det-clinic-ot-vol', 20)">20</button>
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
    showToast('☁️ โครงการระบบซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat) — แก้ไขผ่าน Gemini หรือ Docs โดยตรง', 3200);
    return;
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
        <p class="cap-hint">💡 ซิงก์ส่วนตัวเข้า Firebase Firestore อัตโนมัติ${baseSummary ? ` • หากลบว่างจะกลับไปแสดงบันทึกเดิม` : ''}</p>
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
  if (ctx.type === 'clinic') populateEditDatalists();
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
    const week_code = w3.week_code || w3.week || DB.weekly_meta?.week_code || getCurrentIsoWeekCode();
    return {
      action: 'capture_weekly_3x3',
      week_code,
      range_thai: String(w3.range_thai || DB.weekly_meta?.range_thai || '').trim(),
      bottlenecks: keepList(w3.bottlenecks || w3['3_bottlenecks'] || w3.Bottlenecks),
      wins: keepList(w3.systems_wins || w3.wins || w3['3_systems_wins'] || w3['Systems Wins']),
      actions
    };
  }
  if (ctx.type === 'clinic') {
    const date = String(ctx.key || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('วันที่บันทึกคลินิกไม่ถูกต้อง');
    // Omit schedule fields (am_work, pm_work, overtime) — locked read-only from Google Calendar / Sheet.
    return {
      action: 'capture_clinic',
      replace: true,
      date,
      am_volume: String(document.getElementById('det-clinic-am-vol')?.value || '').trim(),
      pm_volume: String(document.getElementById('det-clinic-pm-vol')?.value || '').trim(),
      ot_volume: String(document.getElementById('det-clinic-ot-vol')?.value || '').trim(),
      home_ward: document.getElementById('det-clinic-hw')?.checked ? 'Y' : 'N',
      palliative: document.getElementById('det-clinic-pal')?.checked ? 'Y' : 'N',
      issue: String(document.getElementById('det-clinic-issue')?.value || '').trim(),
      action_note: String(document.getElementById('det-clinic-action')?.value || '').trim(),
      link_proj: String(document.getElementById('det-clinic-proj')?.value || '').trim()
    };
  }
  if (ctx.type === 'system') {
    throw new Error('โครงการระบบซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat) — แก้ไขในแอปไม่ได้');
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

  if (!window.SBFirebase || !_fbUserSignedIn) {
    setDetailStatus('err', '⚠️ กรุณาเข้าสู่ระบบ Google ก่อนบันทึกข้อมูล');
    return;
  }

  const saveBtn = document.getElementById('detail-save-btn');
  if (saveBtn) saveBtn.disabled = true;
  setDetailStatus('ok', '⏳ กำลังบันทึกลง Firebase...');

  try {
    if (ctx.type === 'note') {
      setLocalNoteSummary(payload.key, payload.summary, payload.ts);
      const startSumSeq = noteSummariesMutSeq;
      await window.SBFirebase.saveNoteSummary(payload.key, payload.summary, payload.ts);
      if (noteSummariesMutSeq === startSumSeq) {
        noteSummariesDirty = false;
        saveLocalNoteSummaries();
      }
      closeDetailDialog();
      showToast(payload.summary ? '✅ บันทึกคำอธิบายย่อลง Firebase แล้ว' : '✅ ล้างคำอธิบายย่อแล้ว', 2400);
      return;
    }

    if (ctx.type === 'clinic') {
      applyOptimisticClinicEdit(payload);
      await window.SBFirebase.saveClinicLog(payload.date, {
        am_volume: payload.am_volume,
        pm_volume: payload.pm_volume,
        ot_volume: payload.ot_volume,
        home_ward: payload.home_ward,
        palliative: payload.palliative,
        issue: payload.issue,
        action: payload.action_note,
        link_proj: payload.link_proj
      });
      closeDetailDialog();
      showToast('✅ บันทึกข้อมูลคลินิกลง Firebase แล้ว', 2600);
    } else if (ctx.type === '3x3_action') {
      applyOptimistic3x3Edit(payload);
      await window.SBFirebase.saveWeeklySummary(payload.week_code, {
        range_thai: payload.range_thai,
        bottlenecks: payload.bottlenecks,
        systems_wins: payload.wins,
        next_actions: payload.actions
      });
      closeDetailDialog();
      showToast('✅ บันทึก Next Action ลง Firebase แล้ว', 2600);
    }
  } catch (err) {
    const msg = String((err && err.message) || err || 'error');
    setDetailStatus('err', `⚠️ บันทึกไม่สำเร็จ: ${msg.slice(0, 140)}`);
    showToast('⚠️ บันทึกลง Firebase ไม่สำเร็จ', 2800);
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
  const canEdit = type === 'clinic' || type === '3x3_action' || type === 'note';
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
      <div class="gemini-sync-note">☁️ ข้อมูลหุ้นซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat)</div>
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
      <div class="gemini-sync-note">☁️ โครงการระบบซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (Gemini Chat) — แก้ไขผ่าน Gemini หรือเปิดเอกสารด้านล่าง</div>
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
    footerOpts = {
      canEdit: false,
      docUrl,
      docLabel: '📄 เปิดเอกสาร'
    };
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
        <dt>ช่วงเช้า <span class="schedule-ro-badge">🔒</span></dt><dd>${esc(r.am_work || '-')}</dd>
        <dt>ช่วงบ่าย <span class="schedule-ro-badge">🔒</span></dt><dd>${esc(r.pm_work || '-')}</dd>
        <dt>นอกเวลา (OT) <span class="schedule-ro-badge">🔒</span></dt><dd>${esc(r.overtime || 'ไม่มี')}</dd>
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

/* ==================== MAIL RULES CRUD DIALOG ==================== */
function setMailRulesStatus(type, msg) {
  const el = document.getElementById('mail-rules-status');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'cap-status' + (type ? ' ' + type : '');
}

function resetMailRuleForm() {
  const idEl = document.getElementById('mail-rule-id');
  const nameEl = document.getElementById('mail-rule-name');
  const catEl = document.getElementById('mail-rule-category');
  const fieldEl = document.getElementById('mail-rule-field');
  const prioEl = document.getElementById('mail-rule-priority');
  const kwEl = document.getElementById('mail-rule-keywords');
  if (idEl) idEl.value = '';
  if (nameEl) nameEl.value = '';
  if (catEl) catEl.value = '';
  if (fieldEl) fieldEl.value = 'any';
  if (prioEl) prioEl.value = '50';
  if (kwEl) kwEl.value = '';
  setMailRulesStatus('', '');
  const saveBtn = document.getElementById('mail-rule-save-btn');
  if (saveBtn) saveBtn.textContent = '💾 บันทึกกฎ';
}

function renderMailRulesList() {
  const listEl = document.getElementById('mail-rules-list');
  if (!listEl) return;
  const rules = Array.isArray(MAIL_RULES) ? MAIL_RULES : [];
  if (!rules.length) {
    listEl.innerHTML = '<div class="empty-msg">ยังไม่มีกฎจัดหมวดหมู่ — เพิ่มกฎใหม่จากฟอร์มด้านบน</div>';
    return;
  }
  const fieldLabel = { any: 'ทั้งหมด', sender: 'ผู้ส่ง', subject: 'หัวข้อ', snippet: 'ข้อความ' };
  listEl.innerHTML = rules
    .slice()
    .sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100))
    .map(r => {
      const kws = Array.isArray(r.keywords) ? r.keywords.join(', ') : String(r.keywords || '');
      const disabledCls = r.enabled === false ? ' is-disabled' : '';
      return `<div class="mail-rule-item${disabledCls}">
        <div class="mail-rule-main">
          <div class="mail-rule-title">
            <span>${esc(r.name || 'กฎ')}</span>
            <span class="tag tag-blue">${esc(r.category || 'อื่นๆ')}</span>
            <span class="tag tag-gray">#${esc(String(r.priority ?? 100))} • ${esc(fieldLabel[r.field] || 'ทั้งหมด')}</span>
          </div>
          <div class="mail-rule-kws">${esc(kws)}</div>
        </div>
        <div class="mail-rule-acts">
          <button type="button" class="btn-sm" onclick="toggleMailRuleEnabled('${esc(r.id)}')" title="${r.enabled === false ? 'เปิดใช้งานกฎ' : 'ปิดใช้งานชั่วคราว'}">${r.enabled === false ? '▶ เปิด' : '⏸ ปิด'}</button>
          <button type="button" class="btn-sm" onclick="editMailRule('${esc(r.id)}')" aria-label="แก้ไขกฎ">✏️</button>
          <button type="button" class="btn-sm" onclick="deleteMailRuleById('${esc(r.id)}')" aria-label="ลบกฎ">🗑️</button>
        </div>
      </div>`;
    }).join('');
}

function openMailRulesDialog() {
  const dlg = document.getElementById('mail-rules-dialog');
  if (!dlg) return;
  resetMailRuleForm();
  renderMailRulesList();
  openAnimatedDialog(dlg, 'mail-rules');
}

function closeMailRulesDialog(opts = {}) {
  return closeAnimatedDialog(document.getElementById('mail-rules-dialog'), 'mail-rules', opts);
}

function editMailRule(ruleId) {
  const rule = (MAIL_RULES || []).find(r => r.id === ruleId);
  if (!rule) return;
  const idEl = document.getElementById('mail-rule-id');
  const nameEl = document.getElementById('mail-rule-name');
  const catEl = document.getElementById('mail-rule-category');
  const fieldEl = document.getElementById('mail-rule-field');
  const prioEl = document.getElementById('mail-rule-priority');
  const kwEl = document.getElementById('mail-rule-keywords');
  if (idEl) idEl.value = rule.id || '';
  if (nameEl) nameEl.value = rule.name || '';
  if (catEl) catEl.value = rule.category || '';
  if (fieldEl) fieldEl.value = rule.field || 'any';
  if (prioEl) prioEl.value = String(rule.priority ?? 50);
  if (kwEl) kwEl.value = Array.isArray(rule.keywords) ? rule.keywords.join(', ') : String(rule.keywords || '');
  const saveBtn = document.getElementById('mail-rule-save-btn');
  if (saveBtn) saveBtn.textContent = '💾 อัปเดตกฎ';
  if (nameEl) nameEl.focus();
}

async function toggleMailRuleEnabled(ruleId) {
  const rule = (MAIL_RULES || []).find(r => r.id === ruleId);
  if (!rule || !window.SBFirebase) return;
  try {
    await window.SBFirebase.saveMailRule(Object.assign({}, rule, { enabled: rule.enabled === false }));
    showToast(rule.enabled === false ? '✅ เปิดใช้งานกฎแล้ว' : '⏸ ปิดใช้งานกฎชั่วคราว', 1800);
  } catch (err) {
    setMailRulesStatus('err', '⚠️ อัปเดตไม่สำเร็จ: ' + (err.message || err));
  }
}

async function deleteMailRuleById(ruleId) {
  if (!ruleId || !window.SBFirebase) return;
  const rule = (MAIL_RULES || []).find(r => r.id === ruleId);
  const label = rule ? (rule.name || ruleId) : ruleId;
  const ok = typeof askConfirm === 'function'
    ? await askConfirm(`ต้องการลบกฎ "${label}" ใช่ไหม?`, { title: 'ลบกฎหมวดหมู่อีเมล', okText: 'ลบกฎ', danger: true })
    : window.confirm(`ต้องการลบกฎ "${label}" ใช่ไหม?`);
  if (!ok) return;
  try {
    await window.SBFirebase.deleteMailRule(ruleId);
    if (document.getElementById('mail-rule-id')?.value === ruleId) resetMailRuleForm();
    showToast('🗑️ ลบกฎแล้ว', 1800);
  } catch (err) {
    setMailRulesStatus('err', '⚠️ ลบไม่สำเร็จ: ' + (err.message || err));
  }
}

function createRuleFromSender(sender) {
  const raw = String(sender || '').trim();
  const emailMatch = raw.match(/<([^>]+)>/);
  const kw = (emailMatch ? emailMatch[1] : raw).replace(/["']/g, '').trim();
  openMailRulesDialog();
  const nameEl = document.getElementById('mail-rule-name');
  const fieldEl = document.getElementById('mail-rule-field');
  const kwEl = document.getElementById('mail-rule-keywords');
  const catEl = document.getElementById('mail-rule-category');
  if (nameEl) nameEl.value = kw ? `จาก ${kw.slice(0, 40)}` : '';
  if (fieldEl) fieldEl.value = 'sender';
  if (kwEl) kwEl.value = kw;
  if (catEl) catEl.focus();
}

async function submitMailRuleForm() {
  if (!window.SBFirebase || !_fbUserSignedIn) {
    setMailRulesStatus('err', '⚠️ กรุณาเข้าสู่ระบบ Google ก่อนบันทึกกฎ');
    return;
  }
  const payload = {
    id: document.getElementById('mail-rule-id')?.value || '',
    name: document.getElementById('mail-rule-name')?.value || '',
    category: document.getElementById('mail-rule-category')?.value || '',
    field: document.getElementById('mail-rule-field')?.value || 'any',
    priority: Number(document.getElementById('mail-rule-priority')?.value ?? 50),
    keywords: document.getElementById('mail-rule-keywords')?.value || '',
    enabled: true
  };
  const existing = payload.id ? (MAIL_RULES || []).find(r => r.id === payload.id) : null;
  if (existing && typeof existing.enabled === 'boolean') payload.enabled = existing.enabled;

  const btn = document.getElementById('mail-rule-save-btn');
  if (btn) btn.disabled = true;
  setMailRulesStatus('ok', '⏳ กำลังบันทึกกฎ...');
  try {
    await window.SBFirebase.saveMailRule(payload);
    resetMailRuleForm();
    setMailRulesStatus('ok', '✅ บันทึกกฎเรียบร้อย — อีเมลจะจัดหมวดใหม่ทันที');
    showToast('✅ บันทึกกฎจัดหมวดหมู่อีเมลแล้ว', 2200);
  } catch (err) {
    setMailRulesStatus('err', '⚠️ ' + (err.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

function initMailRulesDialog() {
  const dlg = document.getElementById('mail-rules-dialog');
  if (!dlg) return;
  initDialogDismiss(dlg, opts => closeMailRulesDialog(opts));
  const form = document.getElementById('mail-rule-form');
  if (form) {
    form.addEventListener('submit', e => {
      e.preventDefault();
      submitMailRuleForm();
    });
  }
}

/* ==================== GLOBAL COMMAND PALETTE (Ctrl+K) ==================== */
const CMD_ACTIONS = [
  { id: 'act-edit-clinic', ico: '✏️', title: 'แก้ไขยอดคลินิกวันนี้', sub: 'เปิดหน้าแก้ไขจำนวนผู้ป่วยและบันทึกคลินิกวันนี้', badge: 'คำสั่ง', kw: 'edit clinic volume patient แก้ไข คลินิก ยอด ผู้ป่วย', run: () => openEditClinicDialog(getTodayBangkokIso(), 'am_volume') },
  { id: 'act-edit-3x3', ico: '🔵', title: 'แก้ไขสรุป Weekly 3x3 สัปดาห์นี้', sub: 'แก้ไข Bottlenecks, Systems Wins และ Next Actions ใน Firebase', badge: 'คำสั่ง', kw: '3x3 weekly summary next action แก้ไข สรุป', run: () => openEdit3x3Dialog() },
  { id: 'act-mail-rules', ico: '⚙️', title: 'จัดการกฎจัดหมวดหมู่อีเมล', sub: 'เพิ่ม/แก้ไขกฎคัดแยก Gmail Snippet แบบส่วนตัวในแอป', badge: 'คำสั่ง', kw: 'mail rule filter category กฎ เมล หมวดหมู่', run: () => openMailRulesDialog() },
  { id: 'act-mail-read-all', ico: '✓', title: 'อ่านอีเมลทั้งหมด (Read All)', sub: 'ทำเครื่องหมายอ่านแล้วทั้งหมดและรอซิงก์กลับ Gmail', badge: 'คำสั่ง', kw: 'mail email read all gmail อ่านทั้งหมด เมล', run: () => markMailsReadBulk(findMailList()) },
  { id: 'act-check-update', ico: '⬆️', title: 'เช็กอัปเดตเวอร์ชันแอป', sub: 'ตรวจสอบ Service Worker เวอร์ชันล่าสุดและแจ้งให้รีโหลด', badge: 'คำสั่ง', kw: 'update version reload sw อัปเดต เวอร์ชัน รีโหลด', run: () => checkAppUpdate({ silent: false }) },
  { id: 'tab-today', ico: '☀️', title: 'ไปที่ Today (ศูนย์รวมวันนี้)', sub: 'ภารกิจวันนี้ งานด่วน และรายการปักหมุด (กด 1 / Alt+1 / Ctrl+1)', badge: 'Alt+1', kw: 'today วันนี้ action center urgent ด่วน', run: () => switchTab('today', { replaceHistory: true }) },
  { id: 'tab-clinic', ico: '🏥', title: 'ไปที่ Clinic (คลินิก)', sub: 'ตารางงานสัปดาห์ 3x3 และ Brief Log (กด 2 / Alt+2 / Ctrl+2)', badge: 'Alt+2', kw: 'clinic คลินิก weekly brief log ผู้ป่วย', run: () => switchTab('clinic', { replaceHistory: true }) },
  { id: 'tab-system', ico: '🚀', title: 'ไปที่ System (โครงการระบบ)', sub: 'ซิงก์ทางเดียวจาก 00_MASTER_LOG_DB (กด 3 / Alt+3 / Ctrl+3)', badge: 'Alt+3', kw: 'system project ระบบ โครงการ board', run: () => switchTab('system', { replaceHistory: true }) },
  { id: 'tab-stock', ico: '📈', title: 'ไปที่ Stock (หุ้น Deep Dive)', sub: 'ทะเบียนวิเคราะห์หุ้นเชิงลึกและ Fair Value (กด 4 / Alt+4 / Ctrl+4)', badge: 'Alt+4', kw: 'stock หุ้น deep dive thesis fair value', run: () => switchTab('stock', { replaceHistory: true }) },
  { id: 'tab-mail', ico: '📧', title: 'ไปที่ Mail (Gmail Snippet)', sub: 'Gmail Snippet + กฎจัดหมวดหมู่ในแอป (กด 5 / Alt+5 / Ctrl+5)', badge: 'Alt+5', kw: 'mail email เมล อีเมล gmail snippet', run: () => switchTab('mail', { replaceHistory: true }) },
  { id: 'tab-watchlist', ico: '🔭', title: 'ไปที่ Watchlist (หุ้นรอคัดกรอง)', sub: 'รายการหุ้นรอ Deep Dive และคะแนน (กด 6 / Alt+6 / Ctrl+6)', badge: 'Alt+6', kw: 'watchlist หุ้น รอ คะแนน screen', run: () => switchTab('watchlist', { replaceHistory: true }) },
  { id: 'tab-note', ico: '📚', title: 'ไปที่ Notes (05_Reference + Notion)', sub: 'ค้นหาไฟล์ 05_Reference และโน้ต Notion (กด 7 / Alt+7 / Ctrl+7)', badge: 'Alt+7', kw: 'note reference notion โน้ต เอกสาร drive notebook', run: () => switchTab('note', { replaceHistory: true }) },
  { id: 'act-sync', ico: '🔄', title: 'สั่งซิงก์ข้อมูล & ดึง Gmail ล่าสุด', sub: 'Firestore ซิงก์เรียลไทม์ + ส่งคำขอให้ Apps Script ดึง Gmail รอบถัดไป', badge: 'Alt+R', kw: 'sync refresh ซิงก์ รีเฟรช โหลดใหม่ gmail', run: () => { if (window.SBFirebase && _fbUserSignedIn) window.SBFirebase.requestManualSync('gmail').catch(() => {}); showToast('☁️ Firestore ซิงก์เรียลไทม์ — ส่งคำขอดึง Gmail ล่าสุดแล้ว', 2600); syncData(false); } },
  { id: 'act-theme', ico: '🌗', title: 'สลับโหมดมืด / โหมดสว่าง', sub: 'เปลี่ยนธีมสีของแอปทันที', badge: 'คำสั่ง', kw: 'theme dark light ธีม มืด สว่าง', run: () => toggleTheme() },
  { id: 'act-theme-system', ico: '💻', title: 'ใช้ธีมตามระบบเครื่อง (กลางวัน/กลางคืน)', sub: 'ปรับโหมดสว่าง-มืดอัตโนมัติตามการตั้งค่าเครื่อง', badge: 'คำสั่ง', kw: 'theme system auto ธีม ระบบ อัตโนมัติ กลางวัน กลางคืน', run: () => setThemePreference('system', { toast: true }) },
  { id: 'act-view', ico: '📱', title: 'สลับมุมมอง Auto / Desktop / Mobile', sub: 'เปลี่ยนรูปแบบการแสดงผลตารางและการ์ด', badge: 'คำสั่ง', kw: 'view desktop mobile auto มุมมอง', run: () => { cycleViewMode(); showToast('สลับมุมมองเป็น ' + viewMode.toUpperCase(), 1800); } },
  { id: 'act-diag', ico: '📋', title: 'ดูสถานะการซิงก์ (Diagnostics)', sub: 'เช็กสถานะ Firebase Firestore และแหล่งข้อมูล', badge: 'คำสั่ง', kw: 'diagnostics sync detail log รายละเอียด ซิงก์', run: () => setTimeout(() => openSyncDialog(), 80) },
  { id: 'act-privacy', ico: '🛡️', title: 'ตั้งค่าความเป็นส่วนตัว & อุปกรณ์ชั่วคราว', sub: 'จัดการบัญชี Google, PIN, ล็อกอัตโนมัติ และแจ้งเตือน Android', badge: 'คำสั่ง', kw: 'privacy pin lock temp android ล็อก ความเป็นส่วนตัว', run: () => setTimeout(() => openSettingsDialog(), 80) },
  { id: 'act-export', ico: '💾', title: 'ส่งออกข้อมูล JSON (Export)', sub: 'ดาวน์โหลดไฟล์สำรองข้อมูลส่วนตัว', badge: 'คำสั่ง', kw: 'export json download สำรอง ส่งออก', run: () => exportJson() },
  { id: 'ext-weekly', ico: '📅', title: 'เปิดโฟลเดอร์ Weekly Work (Drive)', sub: 'Google Drive โฟลเดอร์ตารางงานรายสัปดาห์', badge: 'ลิงก์', kw: 'weekly folder drive โฟลเดอร์ สัปดาห์', run: () => { const u = safeGoogleUrl(DB?.metadata?.links?.weekly_folder); if (u) window.open(u, '_blank', 'noopener,noreferrer'); else showToast('ยังไม่มีลิงก์โฟลเดอร์ (ซิงก์ข้อมูลก่อน)', 2200); } },
  { id: 'ext-master', ico: '🗄️', title: 'เปิด 00_MASTER_LOG_DB (Docs)', sub: 'เอกสารฐานข้อมูลกลางบน Google Docs', badge: 'ลิงก์', kw: 'master db docs ฐานข้อมูล', run: () => { const u = safeGoogleUrl(DB?.metadata?.links?.master_doc); if (u) window.open(u, '_blank', 'noopener,noreferrer'); else showToast('ยังไม่มีลิงก์เอกสาร (ซิงก์ข้อมูลก่อน)', 2200); } },
  { id: 'ext-gmail', ico: '✉️', title: 'เปิดกล่องจดหมาย Gmail', sub: 'เปิด Gmail Inbox ในแท็บใหม่', badge: 'ลิงก์', kw: 'gmail inbox mail จดหมาย', url: 'https://mail.google.com/mail/u/0/#inbox' },
  { id: 'ext-drive', ico: '📂', title: 'เปิดโฟลเดอร์ 05_Reference (Drive)', sub: 'โฟลเดอร์เอกสารอ้างอิงส่วนตัวบน Google Drive', badge: 'ลิงก์', kw: 'drive reference second brain folder', run: () => { const u = safeGoogleUrl(DB?.metadata?.links?.reference_folder || DB?.metadata?.links?.index_folder); if (u) window.open(u, '_blank', 'noopener,noreferrer'); else showToast('ยังไม่มีลิงก์โฟลเดอร์ (ซิงก์ข้อมูลก่อน)', 2200); } }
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
          ico: '📧', title: m.subject || '(ไม่มีหัวข้อ)', sub: `${m.sender || '-'} • ${m.date || ''} ${m.time || ''} — ${m.snippet || m.summary || ''}`, badge: shortMailCat(m.category) || 'MAIL',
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

