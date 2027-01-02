import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  writeBatch
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const OWNER_EMAIL = 'thanawit1995@gmail.com';
const TEMP_DEVICE_KEY = 'sb_temp_device_mode_v1';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);

let _activeUnsubs = [];
let _clinicScheduleLockedDates = new Set();
let _latestGeminiDoc = null;

function isTempDeviceMode() {
  try {
    return window.localStorage.getItem(TEMP_DEVICE_KEY) === '1';
  } catch {
    return false;
  }
}

async function applyAuthPersistence(tempMode) {
  try {
    await setPersistence(auth, tempMode ? browserSessionPersistence : browserLocalPersistence);
  } catch (err) {
    console.warn('Could not update auth persistence:', err && err.message ? err.message : err);
  }
}

// Apply persistence mode immediately on load.
applyAuthPersistence(isTempDeviceMode());

function normalizeLocalhostForAuth() {
  try {
    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
      window.location.replace(standaloneUrl.toString());
      return true;
    }
  } catch {}
  return false;
}

function getStandaloneUrl() {
  try {
    const u = new URL(window.location.href);
    if (u.hostname === '127.0.0.1') u.hostname = 'localhost';
    return u.toString();
  } catch {
    return '/';
  }
}

function isEmbeddedContext() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function handleFirestoreError(error, operationType, path) {
  const u = auth.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u ? u.uid : null,
      email: u ? u.email : null,
      emailVerified: u ? u.emailVerified : null,
      isAnonymous: u ? u.isAnonymous : null,
      tenantId: u ? u.tenantId : null,
      providerInfo: u && Array.isArray(u.providerData)
        ? u.providerData.map(p => ({ providerId: p.providerId, email: p.email }))
        : []
    }
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  const wrapped = new Error(JSON.stringify(errInfo));
  wrapped.firestoreInfo = errInfo;
  return wrapped;
}

function isAuthorizedOwner(user) {
  if (!user || !user.email) return false;
  return String(user.email).toLowerCase() === OWNER_EMAIL && user.emailVerified === true;
}

function reassembleChunkedIndex(snap) {
  let meta = { generated_at: '', counts: { total: 0, by_collection: {} } };
  const chunks = [];
  snap.forEach(d => {
    const id = d.id;
    const data = d.data() || {};
    if (id === 'meta') {
      meta = {
        generated_at: String(data.generated_at || ''),
        counts: data.counts || { total: Number(data.total || 0), by_collection: {} },
        total: Number(data.total || 0),
        chunk_count: Number(data.chunk_count || 0),
        categories: Number(data.categories || 0)
      };
    } else if (id.startsWith('chunk_')) {
      const idx = Number.isFinite(Number(data.chunk_index))
        ? Number(data.chunk_index)
        : Number(id.slice(6)) || 0;
      chunks.push({ idx, items: Array.isArray(data.items) ? data.items : [] });
    }
  });
  chunks.sort((a, b) => a.idx - b.idx);
  const items = [];
  for (const ch of chunks) {
    for (const it of ch.items) items.push(it);
  }
  const byCol = {};
  for (const it of items) {
    const c = (it && (it.collection || it.links_to)) || 'Other';
    byCol[c] = (byCol[c] || 0) + 1;
  }
  return {
    generated_at: meta.generated_at || '',
    categories: meta.categories || 0,
    counts: { total: items.length, by_collection: byCol },
    items
  };
}

function safeDocKey(rawKey) {
  const s = String(rawKey || '').trim().slice(0, 200);
  if (!s) return '';
  return s.replace(/[/\\?#%\s.]+/g, '_').replace(/^_+/, 'k_') || 'k_note';
}

function nowIso() {
  return new Date().toISOString();
}

function unsubscribeAll() {
  for (const fn of _activeUnsubs) {
    try { fn(); } catch {}
  }
  _activeUnsubs = [];
  _clinicScheduleLockedDates = new Set();
  _latestGeminiDoc = null;
}

function notifyError(cb, err, op, path) {
  const wrapped = handleFirestoreError(err, op, path);
  if (typeof cb === 'function') cb(wrapped, op, path);
}

const DEFAULT_MAIL_RULES = [
  {
    id: 'rule_action',
    name: 'ต้องดำเนินการ / นัดหมาย',
    category: 'สิ่งที่ต้องดำเนินการ (Action items)',
    field: 'any',
    keywords: ['urgent', 'action required', 'please reply', 'deadline', 'ด่วน', 'กรุณาดำเนินการ', 'ตอบกลับ', 'ยืนยัน'],
    priority: 10,
    enabled: true
  },
  {
    id: 'rule_security',
    name: 'ความปลอดภัย & OTP',
    category: 'การแจ้งเตือนความปลอดภัย',
    field: 'any',
    keywords: ['otp', 'verification code', 'security alert', 'sign-in', 'login', 'new device', 'รหัสผ่าน', 'เข้าสู่ระบบ', 'ความปลอดภัย'],
    priority: 20,
    enabled: true
  },
  {
    id: 'rule_bank',
    name: 'ธนาคาร & ช้อปปิ้ง',
    category: 'ธุรกรรมธนาคารและช้อปปิ้งออนไลน์',
    field: 'any',
    keywords: ['receipt', 'invoice', 'payment', 'transfer', 'order', 'kbank', 'scb', 'ktb', 'shopee', 'lazada', 'ใบเสร็จ', 'โอนเงิน', 'ชำระเงิน', 'คำสั่งซื้อ'],
    priority: 30,
    enabled: true
  },
  {
    id: 'rule_calendar',
    name: 'ปฏิทิน & ประชุม',
    category: 'อัปเดตปฏิทิน',
    field: 'any',
    keywords: ['invitation:', 'meeting', 'calendar', 'google meet', 'zoom', 'เชิญประชุม', 'นัดหมาย', 'ปฏิทิน'],
    priority: 40,
    enabled: true
  },
  {
    id: 'rule_promo',
    name: 'โปรโมชั่น & ข่าวสารการตลาด',
    category: 'โฆษณาและโปรโมชั่น',
    field: 'any',
    keywords: ['unsubscribe', 'discount', 'promotion', 'sale', 'coupon', 'ส่วนลด', 'โปรโมชั่น', 'สิทธิพิเศษ', 'คูปอง'],
    priority: 50,
    enabled: true
  }
];

window.SBFirebase = {
  config: {
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
    ownerEmail: OWNER_EMAIL
  },
  OperationType,
  isEmbeddedContext,
  getStandaloneUrl,
  isAuthorizedOwner,
  isTempDeviceMode,
  async setTempDeviceMode(enabled) {
    const flag = Boolean(enabled);
    try {
      if (flag) window.localStorage.setItem(TEMP_DEVICE_KEY, '1');
      else window.localStorage.removeItem(TEMP_DEVICE_KEY);
    } catch {}
    await applyAuthPersistence(flag);
    return flag;
  },
  getCurrentUser() {
    return auth.currentUser;
  },
  onAuthChange(cb) {
    return onAuthStateChanged(auth, user => {
      if (typeof cb === 'function') cb(user);
    });
  },
  async signInWithGoogle() {
    if (normalizeLocalhostForAuth()) {
      return { redirecting: true };
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const cred = await signInWithPopup(auth, provider);
      const user = cred && cred.user;
      if (!isAuthorizedOwner(user)) {
        await fbSignOut(auth);
        const err = new Error('บัญชีนี้ไม่ได้รับอนุญาต กรุณาเข้าสู่ระบบด้วยบัญชีเจ้าของเท่านั้น');
        err.code = 'auth/owner-mismatch';
        throw err;
      }
      return { user, ok: true };
    } catch (err) {
      const code = err && err.code ? String(err.code) : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        err.showOpenInBrowser = true;
        err.standaloneUrl = getStandaloneUrl();
      }
      throw err;
    }
  },
  async signOut() {
    unsubscribeAll();
    await fbSignOut(auth);
  },
  unsubscribeAll,
  subscribeWorkspace(handlers = {}) {
    unsubscribeAll();
    const user = auth.currentUser;
    if (!isAuthorizedOwner(user)) return () => {};
    const onErr = handlers.onError;

    // 1. Clinic logs (read-only schedule + user-logged volumes)
    _activeUnsubs.push(
      onSnapshot(
        collection(db, 'clinic_logs'),
        snap => {
          const rows = [];
          const lockedSet = new Set();
          snap.forEach(d => {
            const data = d.data() || {};
            const date = String(data.date || d.id || '').trim();
            if (!date) return;
            if (data.schedule_locked === true) lockedSet.add(date);
            rows.push(Object.assign({ id: d.id, date }, data));
          });
          _clinicScheduleLockedDates = lockedSet;
          if (typeof handlers.onClinicLogs === 'function') handlers.onClinicLogs(rows);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'clinic_logs')
      )
    );

    // 2. Weekly 3x3 summaries
    _activeUnsubs.push(
      onSnapshot(
        collection(db, 'weekly_summaries'),
        snap => {
          const rows = [];
          snap.forEach(d => {
            const data = d.data() || {};
            rows.push(Object.assign({ id: d.id, week_code: data.week_code || d.id }, data));
          });
          if (typeof handlers.onWeeklySummaries === 'function') handlers.onWeeklySummaries(rows);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'weekly_summaries')
      )
    );

    // 3. Gmail snippets (latest 100)
    _activeUnsubs.push(
      onSnapshot(
        query(collection(db, 'emails'), orderBy('timestamp_ms', 'desc'), limit(100)),
        snap => {
          const rows = [];
          snap.forEach(d => {
            const data = d.data() || {};
            rows.push(Object.assign({ thread_id: data.thread_id || d.id }, data));
          });
          if (typeof handlers.onEmails === 'function') handlers.onEmails(rows);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'emails')
      )
    );

    // 4. Custom mail categorization rules
    _activeUnsubs.push(
      onSnapshot(
        collection(db, 'mail_rules'),
        snap => {
          const rows = [];
          snap.forEach(d => {
            const data = d.data() || {};
            rows.push(Object.assign({ id: d.id }, data));
          });
          rows.sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));
          if (typeof handlers.onMailRules === 'function') handlers.onMailRules(rows, snap.empty);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'mail_rules')
      )
    );

    // 5. Gemini-synced doc (System / Stock / Watchlist / price_sync / metadata / links)
    _activeUnsubs.push(
      onSnapshot(
        doc(db, 'gemini_synced', 'latest'),
        snap => {
          const data = snap.exists() ? (snap.data() || {}) : null;
          _latestGeminiDoc = data;
          if (typeof handlers.onGeminiSynced === 'function') handlers.onGeminiSynced(data);
        },
        err => notifyError(onErr, err, OperationType.GET, 'gemini_synced/latest')
      )
    );

    // 6. Chunked 05_Reference Drive index
    _activeUnsubs.push(
      onSnapshot(
        collection(db, 'reference_index'),
        snap => {
          const idx = reassembleChunkedIndex(snap);
          if (typeof handlers.onReferenceIndex === 'function') handlers.onReferenceIndex(idx);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'reference_index')
      )
    );

    // 7. Chunked Notion allowlist index
    _activeUnsubs.push(
      onSnapshot(
        collection(db, 'notion_index'),
        snap => {
          const idx = reassembleChunkedIndex(snap);
          if (typeof handlers.onNotionIndex === 'function') handlers.onNotionIndex(idx);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'notion_index')
      )
    );

    // 8. Cross-device marks (pins + done)
    _activeUnsubs.push(
      onSnapshot(
        doc(db, 'user_state', 'marks'),
        snap => {
          const data = snap.exists() ? (snap.data() || null) : null;
          if (typeof handlers.onMarks === 'function') handlers.onMarks(data);
        },
        err => notifyError(onErr, err, OperationType.GET, 'user_state/marks')
      )
    );

    // 9. Preferences
    _activeUnsubs.push(
      onSnapshot(
        doc(db, 'user_state', 'preferences'),
        snap => {
          const data = snap.exists() ? (snap.data() || null) : null;
          if (typeof handlers.onPreferences === 'function') handlers.onPreferences(data);
        },
        err => notifyError(onErr, err, OperationType.GET, 'user_state/preferences')
      )
    );

    // 10. Note summaries
    _activeUnsubs.push(
      onSnapshot(
        collection(db, 'note_summaries'),
        snap => {
          const map = {};
          snap.forEach(d => {
            const data = d.data() || {};
            const k = String(data.key || '').trim();
            if (!k) return;
            map[k] = { text: String(data.text || ''), ts: Number(data.ts || 0) };
          });
          if (typeof handlers.onNoteSummaries === 'function') handlers.onNoteSummaries(map);
        },
        err => notifyError(onErr, err, OperationType.LIST, 'note_summaries')
      )
    );

    return unsubscribeAll;
  },
  isDateScheduleLocked(dateIso) {
    return _clinicScheduleLockedDates.has(String(dateIso || '').trim());
  },
  async saveClinicLog(dateIso, userFields = {}) {
    const cleanDate = String(dateIso || '').trim();
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(cleanDate)) {
      throw new Error('วันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
    }
    const ref = doc(db, 'clinic_logs', cleanDate);
    const editablePatch = {
      am_volume: String(userFields.am_volume ?? '').trim().slice(0, 20),
      pm_volume: String(userFields.pm_volume ?? '').trim().slice(0, 20),
      ot_volume: String(userFields.ot_volume ?? '').trim().slice(0, 20),
      home_ward: userFields.home_ward === 'Y' ? 'Y' : 'N',
      palliative: userFields.palliative === 'Y' ? 'Y' : 'N',
      issue: String(userFields.issue ?? '').trim().slice(0, 2000),
      action: String(userFields.action ?? '').trim().slice(0, 2000),
      link_proj: String(userFields.link_proj ?? '').trim().slice(0, 200),
      updated_at: nowIso()
    };
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        // Send ONLY editable fields so schedule_locked immutability rules pass cleanly.
        await updateDoc(ref, editablePatch);
      } else {
        await setDoc(ref, Object.assign({
          date: cleanDate,
          schedule_locked: false
        }, editablePatch));
      }
      return { ok: true, date: cleanDate };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, `clinic_logs/${cleanDate}`);
    }
  },
  async saveWeeklySummary(weekCode, payload = {}) {
    const cleanCode = String(weekCode || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
    if (!cleanCode || cleanCode.length < 2) {
      throw new Error('รหัสสัปดาห์ไม่ถูกต้อง');
    }
    const cleanList = arr => (Array.isArray(arr) ? arr : [])
      .slice(0, 10)
      .map(it => {
        if (it && typeof it === 'object') {
          return {
            title: String(it.title || '').trim().slice(0, 200),
            desc: String(it.desc || '').trim().slice(0, 800)
          };
        }
        return String(it || '').trim().slice(0, 1000);
      })
      .filter(it => (typeof it === 'string' ? it.length > 0 : Boolean(it.title || it.desc)));
    const data = {
      week_code: cleanCode,
      range_thai: String(payload.range_thai || '').trim().slice(0, 100),
      bottlenecks: cleanList(payload.bottlenecks),
      systems_wins: cleanList(payload.systems_wins),
      next_actions: cleanList(payload.next_actions),
      updated_at: nowIso()
    };
    try {
      await setDoc(doc(db, 'weekly_summaries', cleanCode), data);
      return { ok: true, week_code: cleanCode };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, `weekly_summaries/${cleanCode}`);
    }
  },
  async updateEmailState(threadId, patch = {}) {
    const tid = String(threadId || '').trim();
    if (!tid) throw new Error('ไม่พบ thread_id ของอีเมล');
    const safePatch = { updated_at: nowIso() };
    if (typeof patch.is_unread === 'boolean') safePatch.is_unread = patch.is_unread;
    if (typeof patch.custom_category === 'string') safePatch.custom_category = patch.custom_category.trim().slice(0, 100);
    if (patch.gmail_sync_pending === '' || patch.gmail_sync_pending === 'mark_read' || patch.gmail_sync_pending === 'mark_unread') {
      safePatch.gmail_sync_pending = patch.gmail_sync_pending;
    } else if (typeof patch.is_unread === 'boolean') {
      safePatch.gmail_sync_pending = patch.is_unread ? 'mark_unread' : 'mark_read';
    }
    try {
      await updateDoc(doc(db, 'emails', tid), safePatch);
      return { ok: true };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.UPDATE, `emails/${tid}`);
    }
  },
  async markEmailsReadBulk(threadIds, isRead = true) {
    const ids = [...new Set((Array.isArray(threadIds) ? threadIds : []).map(id => String(id || '').trim()).filter(Boolean))];
    if (!ids.length) return { ok: true, count: 0 };
    const ts = nowIso();
    const pending = isRead ? 'mark_read' : 'mark_unread';
    try {
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        const slice = ids.slice(i, i + 400);
        for (const tid of slice) {
          batch.update(doc(db, 'emails', tid), {
            is_unread: !isRead,
            gmail_sync_pending: pending,
            updated_at: ts
          });
        }
        await batch.commit();
      }
      return { ok: true, count: ids.length };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.UPDATE, 'emails (batch)');
    }
  },
  async saveMailRule(rule = {}) {
    const id = String(rule.id || ('rule_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)))
      .replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
    const name = String(rule.name || '').trim().slice(0, 100);
    const category = String(rule.category || '').trim().slice(0, 100);
    const field = ['any', 'sender', 'subject', 'snippet'].includes(rule.field) ? rule.field : 'any';
    const rawKw = Array.isArray(rule.keywords)
      ? rule.keywords
      : String(rule.keywords || '').split(/[,;\n]+/);
    const keywords = [...new Set(rawKw.map(k => String(k || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 30);
    if (!name) throw new Error('กรุณาระบุชื่อกฎ');
    if (!category) throw new Error('กรุณาระบุชื่อหมวดหมู่');
    if (!keywords.length) throw new Error('กรุณาระบุคำค้นหา (Keyword) อย่างน้อย 1 คำ');
    const data = {
      name,
      category,
      field,
      keywords,
      priority: Math.max(0, Math.min(10000, Math.round(Number(rule.priority ?? 100) || 100))),
      enabled: rule.enabled !== false,
      updated_at: nowIso()
    };
    try {
      await setDoc(doc(db, 'mail_rules', id), data);
      return { ok: true, id, data };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, `mail_rules/${id}`);
    }
  },
  async deleteMailRule(ruleId) {
    const id = String(ruleId || '').trim();
    if (!id) return { ok: false };
    try {
      await deleteDoc(doc(db, 'mail_rules', id));
      return { ok: true };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.DELETE, `mail_rules/${id}`);
    }
  },
  async seedDefaultMailRulesIfEmpty() {
    try {
      const snap = await getDocs(query(collection(db, 'mail_rules'), limit(1)));
      if (!snap.empty) return false;
      const batch = writeBatch(db);
      const ts = nowIso();
      for (const r of DEFAULT_MAIL_RULES) {
        const { id, ...body } = r;
        batch.set(doc(db, 'mail_rules', id), Object.assign({}, body, { updated_at: ts }));
      }
      await batch.commit();
      return true;
    } catch (err) {
      console.warn('Seed default mail rules skipped:', err && err.message ? err.message : err);
      return false;
    }
  },
  async saveMarks(marks = {}) {
    const payload = {
      done: (marks && marks.done && typeof marks.done === 'object') ? marks.done : {},
      done_del: (marks && marks.done_del && typeof marks.done_del === 'object') ? marks.done_del : {},
      pins: (marks && marks.pins && typeof marks.pins === 'object') ? marks.pins : {},
      pins_del: (marks && marks.pins_del && typeof marks.pins_del === 'object') ? marks.pins_del : {},
      updated_at: nowIso()
    };
    try {
      await setDoc(doc(db, 'user_state', 'marks'), payload);
      return { ok: true };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, 'user_state/marks');
    }
  },
  async saveNoteSummary(rawKey, text, ts = Date.now()) {
    const key = String(rawKey || '').trim().slice(0, 240);
    const docId = safeDocKey(key);
    if (!key || !docId) throw new Error('รหัสโน้ตไม่ถูกต้อง');
    const cleanText = String(text ?? '').trim().slice(0, 1000);
    try {
      if (!cleanText) {
        await deleteDoc(doc(db, 'note_summaries', docId));
      } else {
        await setDoc(doc(db, 'note_summaries', docId), {
          key,
          text: cleanText,
          ts: Math.max(0, Math.floor(Number(ts) || Date.now())),
          updated_at: nowIso()
        });
      }
      return { ok: true };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, `note_summaries/${docId}`);
    }
  },
  async savePreferences(patch = {}) {
    const ref = doc(db, 'user_state', 'preferences');
    const data = { updated_at: nowIso() };
    if (typeof patch.mail_hide_read === 'boolean') data.mail_hide_read = patch.mail_hide_read;
    if (patch.reminder_settings && typeof patch.reminder_settings === 'object') {
      data.reminder_settings = patch.reminder_settings;
    }
    try {
      await setDoc(ref, data, { merge: true });
      return { ok: true };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, 'user_state/preferences');
    }
  },
  async requestManualSync(kind = 'gmail') {
    const ref = doc(db, 'user_state', 'sync_requests');
    const ts = nowIso();
    const data = { updated_at: ts };
    if (kind === 'prices') data.refresh_prices_at = ts;
    else data.gmail_pull_at = ts;
    try {
      await setDoc(ref, data, { merge: true });
      return { ok: true, at: ts };
    } catch (err) {
      throw handleFirestoreError(err, OperationType.WRITE, 'user_state/sync_requests');
    }
  }
};
