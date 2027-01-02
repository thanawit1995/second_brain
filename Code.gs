/**
 * ============================================================================
 * SECOND BRAIN AUTO-SYNC & WORKFLOW AUTOMATION (v6.2.0 - Defensive Sync + Upsert Merge + Auto Docs)
 * อ่าน 00_MASTER_LOG_DB + 00_EMAIL_DIGEST_LATEST (หรือ fallback Section 7)
 * + ไฟล์ Living Weekly ล่าสุด → Normalize & ตรวจ Guardrail → Upsert Merge กับ Base & Remote JSON
 * → Push ขึ้น GitHub (00_MASTER_DATA.json)
 *
 * สิ่งที่เพิ่มใน v6.1 / v6.1.2 / v6.2.0:
 *  [ระดับ 1 - Defensive Sync]
 *   1) Normalize ค่าที่ LLM อาจเขียนผิดรูป: "30 ราย"/"~25" → "30"/"25", วันที่ พ.ศ./DD-MM-YYYY → ISO,
 *      "ใช่"/"ไม่มี" → Y/N, และ PROJECT_BOARD (domain telemed→telemedicine, phase lowercase, blocker None→-)
 *   2) Smart Field-Level Merge สำหรับวันที่ซ้ำใน BRIEF_LOG และ proj_id ซ้ำใน PROJECT_BOARD
 *   3) 3x3 Parser รองรับทั้งหัวข้ออังกฤษและไทย
 *   4) Regression Guardrail: ยกเลิกการ Push อัตโนมัติหากตารางหลักลดฮวบผิดปกติ + บันทึก warnings
 *  [ระดับ 2 - แยก Email Doc & สร้าง Weekly Doc อัตโนมัติ]
 *   5) รองรับเอกสารเฉพาะทาง `00_EMAIL_DIGEST_LATEST` (สร้างด้วย initEmailDigestDoc())
 *      แยกจาก `00_MASTER_LOG_DB` และ fallback กลับ Section 7 อัตโนมัติ
 *   6) สร้างไฟล์ `YYYY-MM-DD_SYS_Weekly-Work-Wxx` ล่วงหน้าทุกเช้าวันจันทร์อัตโนมัติ
 *      จาก Google Calendar + ชีต "ตารางงาน FM Sukhothai 2569" (รัน createCurrentWeekDoc / createNextWeekDoc)
 *  [v6.2.0 - Safe Archiving & Upsert Merge]
 *   7) ดึง remote `00_MASTER_DATA.json` จาก GitHub แล้วทำ doc_url-keyed upsert merge สำหรับ `note_inbox`
 *      ป้องกันข้อมูลหายหรือติด Guardrail เมื่อตัดแถวเก่าออกจาก `00_MASTER_LOG_DB`
 *   8) รวม timestamp ของ `00_MASTER_DATA_BASE.json` ไว้ใน sync signature
 *
 * ดูคู่มืออัปเกรดและใช้งานใน SYNC_SETUP.md
 * ============================================================================
 */

const SYNC_VERSION = '6.10.0';
const SCHEMA_VERSION = '6.10-Private-PWA';

const MASTER_DB_DOC_ID = '1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8'; // 00_MASTER_LOG_DB
const INDEX_FOLDER_ID = '13VZbYJjdb71lYcL4Qdgs7pMDNN_PdK6W';           // โฟลเดอร์ 00_Index
const WEEKLY_FOLDER_ID = '1D-oCpEx6JXGSpf2qEpx-x4BBvibJgoTN';          // โฟลเดอร์ weekly_work
const INBOX_NOTES_FOLDER_ID = '1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H';     // โฟลเดอร์ 04_Inbox-Notes
const REFERENCE_FOLDER_ID = '12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN';       // โฟลเดอร์ 05_Reference
const ARCHIVE_FOLDER_ID = '1YdpgDfsj3lYnem83N6Iji7FR3XNNA5cl';         // โฟลเดอร์ 99_Archive
const BASE_JSON_FILE_ID = '1jjp_xCjNBF-rlS-Z6fpMq7RzqrkNRoC4';         // 00_MASTER_DATA_BASE.json
const LIVE_DATA_FILE_NAME = '00_MASTER_DATA_LIVE.json';                // ไฟล์ live JSON ส่วนตัวในโฟลเดอร์ 00_Index
const NOTION_INDEX_FILE_NAME = 'NOTION_INDEX_LIVE.json';               // ดัชนี Notion ส่วนตัวในโฟลเดอร์ 00_Index
const NOTE_SUMMARIES_FILE_NAME = 'NOTE_SUMMARIES_LIVE.json';           // คำอธิบายย่อโน้ตส่วนตัวในโฟลเดอร์ 00_Index
const PRICE_CACHE_FILE_NAME = 'ASSET_PRICE_CACHE_LIVE.json';           // แคชราคาสินทรัพย์ส่วนเกิน 9KB ในโฟลเดอร์ 00_Index
const SCHEDULE_SHEET_ID = '1RaR4JBKmPKo4ga9eV1FVLxng34YQOr8ICvWXJnNqCw4'; // ตารางงาน FM Sukhothai 2569
const EMAIL_DIGEST_DOC_NAME = '00_EMAIL_DIGEST_LATEST';
const DOCTOR_NAME_MATCH = 'ธนวิชญ์';
const CALENDAR_NAMES = ['JOB', 'Pealpeal-JOB'];

const GITHUB_OWNER = 'thanawit1995';
const GITHUB_REPO = 'second_brain';
const GITHUB_BRANCH = 'main';
const GITHUB_FILE_PATH = '00_MASTER_DATA.json';

const SYNC_INTERVAL_MINUTES = 10;            // ค่าที่ ScriptApp รองรับ: 1, 5, 10, 15, 30
const REF_SCAN_INTERVAL_MS = 20 * 60 * 1000; // สแกน 05_Reference & 04_Inbox-Notes ทุก 20 นาทีเมื่อไม่บังคับ
const REF_SCAN_MAX_FILES = 2000;
const INBOX_SCAN_MAX_FILES = 200;
const PRICE_REFRESH_HOUR_BKK = 4;            // อัปเดตราคาสินทรัพย์ทุกวัน 04:00 น. (Asia/Bangkok)
const PRICE_FAILED_RETRY_MS = 30 * 60 * 1000; // retry สินทรัพย์ที่ดึงราคาพลาดหลังผ่านไป 30 นาที
const PRICE_FETCH_BATCH_SIZE = 8;            // ขนาด batch สำหรับ UrlFetchApp.fetchAll
const SOFT_TIME_LIMIT_MS = 4.5 * 60 * 1000;  // ห้ามเริ่ม Push หลังเวลานี้
const HARD_DEADLINE_MS = 5.3 * 60 * 1000;    // ห้าม retry/sleep เลยเวลานี้ (GAS ตัดที่ 6 นาที)
const LOCK_WAIT_MS = 10 * 1000;
const MAX_DOPOST_BYTES = 15 * 1024 * 1024;
const PROP_VALUE_SOFT_LIMIT = 8000;          // margin ปลอดภัยต่ำกว่าลิมิต 9KB ของ PropertiesService
const RETRYABLE_HTTP = [408, 429, 500, 502, 503, 504];
const TZ = 'Asia/Bangkok';

const AUTH_MAX_FAILS = 10;
const AUTH_LOCKOUT_MS = 15 * 60 * 1000;
const PASSWORD_HASH_ITER = 10000;
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const MAX_ACTIVE_SESSIONS = 8;
const MARKS_TTL_MS = 60 * 24 * 3600 * 1000;
const MARKS_MAX_TOMBSTONES = 300;

const PROP_SIGNATURE = 'LAST_SYNCED_SIGNATURE';
const PROP_STATUS = 'LAST_SYNC_STATUS';
const PROP_TOKEN = 'GITHUB_TOKEN';
const PROP_EMAIL_DOC_ID = 'EMAIL_DIGEST_DOC_ID';
const PROP_LIVE_DATA_FILE_ID = 'LIVE_DATA_FILE_ID';
const PROP_LIVE_META = 'LIVE_DATA_META_V1';
const PROP_NOTION_INDEX_FILE_ID = 'NOTION_INDEX_FILE_ID';
const PROP_NOTION_META = 'NOTION_INDEX_META_V1';
const PROP_NOTE_SUMMARIES_FILE_ID = 'NOTE_SUMMARIES_FILE_ID';
const PROP_PRICE_CACHE_FILE_ID = 'PRICE_CACHE_FILE_ID';
const PROP_REF_SCAN_META = 'REF_SCAN_META_V1';
const PROP_SYNC_TARGET = 'SYNC_TARGET_MODE';
const PROP_AUTH_FAILS = 'AUTH_FAIL_TRACKER';
const PROP_PASS_CHANGE_FAILS = 'AUTH_PASS_CHANGE_FAIL_TRACKER';
const PROP_AUTH_CRED = 'AUTH_CRED_JSON';
const PROP_AUTH_SESSIONS = 'AUTH_SESSIONS_JSON';
const PROP_PRICE_CACHE = 'ASSET_PRICE_CACHE_V1';
const PROP_PRICE_STATUS = 'ASSET_PRICE_STATUS_V1';
const PROP_PRICE_OVERRIDES = 'PRICE_SYMBOL_OVERRIDES';
const PROP_CAPTURE_TOKEN = 'CAPTURE_TOKEN';
const PROP_USER_MARKS = 'USER_MARKS_JSON';
const PROP_ALERT_EMAIL = 'ALERT_EMAIL';
const PROP_ALERT_WEBHOOK = 'ALERT_WEBHOOK_URL';
const PROP_DISABLE_FAILURE_EMAIL = 'DISABLE_PRICE_FAILURE_EMAIL';

const DOCS_CELL_FIELDS = 'paragraph/elements(textRun(content,textStyle/link/url),richLink/richLinkProperties(title,uri))';
const DOCS_FIELDS = 'title,body/content(' + DOCS_CELL_FIELDS + ',table/tableRows/tableCells/content(' +
  DOCS_CELL_FIELDS + ',table/tableRows/tableCells/content(' + DOCS_CELL_FIELDS + ')))';

const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const THAI_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const THAI_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

/* ============================================================================
 * ENTRY POINTS
 * ========================================================================== */

/** Time-driven trigger: ซิงก์เฉพาะเมื่อเอกสารต้นทางมีการเปลี่ยนแปลง (และดึงราคาหุ้นใหม่ที่ยังไม่มีแคชอัตโนมัติ) */
function checkAndSyncToGitHub() {
  return runSync_({ force: false, trigger: 'time' });
}

/** Daily trigger (04:00 น. Asia/Bangkok): รีเฟรชราคาสินทรัพย์ทั้งหมดและ Push ขึ้น GitHub พร้อมแจ้งเตือนเมื่อพลาด */
function dailyPriceRefresh() {
  try {
    return runSync_({ force: true, refreshPrices: true, trigger: 'daily_price_0400' });
  } catch (err) {
    const props = PropertiesService.getScriptProperties();
    notifyPriceSyncFailure_({
      status: 'error',
      updated_at: nowBangkok_(),
      schedule: 'ทุกวัน 04:00 น. (Asia/Bangkok)',
      total: 0,
      ok: 0,
      failed: 1,
      newly_fetched: 0,
      failed_items: [{ ticker: 'ALL', market: '-', tried: [], error: String(err && err.message || err) }]
    }, props);
    throw err;
  }
}

/** รันเองจาก Editor: บังคับรีเฟรชราคาสินทรัพย์ทั้งหมดทันที */
function forceRefreshPrices() {
  return runSync_({ force: true, refreshPrices: true, trigger: 'manual_price' });
}

/** รันเองจาก Editor: บังคับซิงก์ทันทีแม้ signature ไม่เปลี่ยน */
function forceSyncNow() {
  return runSync_({ force: true, trigger: 'manual' });
}

/** รันเองจาก Editor เท่านั้น: ข้าม Regression Guardrail เมื่อตั้งใจลบข้อมูลจำนวนมากจริง */
function forceSyncBypassGuardrail() {
  return runSync_({ force: true, trigger: 'manual_bypass', skipGuardrail: true });
}

/** ชื่อเดิม (เผื่อมี Trigger/ปุ่มที่ยังอ้างอิงอยู่) */
function pushUpdatedJsonToGitHub() {
  return forceSyncNow();
}

/** สร้างหรือแสดง CAPTURE_TOKEN สำหรับเชื่อมต่อครั้งแรก/สำรอง */
function setupCaptureToken() {
  const props = PropertiesService.getScriptProperties();
  let tok = props.getProperty(PROP_CAPTURE_TOKEN);
  if (!tok || !tok.trim()) {
    tok = generateSecureToken_('').slice(0, 32);
    props.setProperty(PROP_CAPTURE_TOKEN, tok);
    const masked = tok.length > 8 ? (tok.slice(0, 4) + '…' + tok.slice(-4)) : '****';
    Logger.log('สร้าง CAPTURE_TOKEN ใหม่แล้ว: ' + masked + ' (ดูค่าเต็มได้ใน Project Settings → Script Properties → CAPTURE_TOKEN)');
  } else {
    Logger.log('มี CAPTURE_TOKEN ตั้งค่าไว้อยู่แล้ว (ความยาว ' + tok.length + ' ตัวอักษร)');
  }
  return tok;
}

/**
 * ตั้งค่า Username / Password จาก Apps Script Editor (1-click)
 *  - เรียก setupOwnerLogin('thanawit', 'yourpass') หรือกด Run ตรงๆ (จะใช้ INITIAL_USERNAME/INITIAL_PASSWORD หรือสุ่มรหัสชั่วคราวให้)
 */
function setupOwnerLogin(username, password) {
  const props = PropertiesService.getScriptProperties();
  const u = String(username || props.getProperty('INITIAL_USERNAME') || 'thanawit').trim();
  const rawPass = String(password || props.getProperty('INITIAL_PASSWORD') || '').trim();
  const isGenerated = !rawPass;
  const p = isGenerated ? generateSecureToken_('').slice(0, 12) : rawPass;
  const saved = saveAuthCred_(u, p, props);
  props.setProperty(PROP_SYNC_TARGET, 'private_drive');
  saveAuthSessions_([], props);
  clearAuthFailures_(props);
  Logger.log('=== ตั้งค่าบัญชีเข้าสู่ระบบ Second Brain (v' + SYNC_VERSION + ') สำเร็จ ===');
  Logger.log('Username: ' + saved.username);
  if (isGenerated) {
    Logger.log('Password (ชั่วคราว — แนะนำให้เปลี่ยนในแอปหลังเข้าสู่ระบบ): ' + p);
  } else {
    Logger.log('Password: (บันทึกแบบเข้ารหัสแล้ว)');
  }
  return { ok: true, username: saved.username, generated: isGenerated, temporary_password: isGenerated ? p : '' };
}

/** ตั้งค่าโหมดส่วนตัว (1-click): สร้าง CAPTURE_TOKEN, ย้ายการซิงก์ไป Private Drive และลบไฟล์ public บน GitHub */
function setupPrivateMode() {
  const props = PropertiesService.getScriptProperties();
  const tok = setupCaptureToken();
  props.setProperty(PROP_SYNC_TARGET, 'private_drive');
  const syncRes = forceSyncNow();
  let ghDelete = { skipped: true };
  try {
    ghDelete = deletePublicGitHubMasterJson_(Date.now() + 60 * 1000);
  } catch (err) {
    ghDelete = { deleted: false, error: String(err && err.message || err) };
    Logger.log('หมายเหตุ: ลบไฟล์ 00_MASTER_DATA.json บน GitHub ไม่สำเร็จ (' + ghDelete.error + ') — ตรวจสอบหรือลบด้วยตนเองได้');
  }
  const maskedTok = tok && tok.length > 8 ? (tok.slice(0, 4) + '…' + tok.slice(-4)) : '****';
  Logger.log('=== ตั้งค่าโหมดส่วนตัว (Private Mode v' + SYNC_VERSION + ') สำเร็จ ===');
  Logger.log('CAPTURE_TOKEN: ' + maskedTok + ' (ดูค่าเต็มได้ใน Project Settings → Script Properties → CAPTURE_TOKEN หรือค่า return)');
  Logger.log('ซิงก์เข้า Private Drive: ' + JSON.stringify(syncRes));
  Logger.log('สถานะการลบไฟล์ Public GitHub: ' + JSON.stringify(ghDelete));
  Logger.log('ขั้นตอนถัดไป: Deploy → Manage deployments → Edit → Version: New version → Execute as: Me / Who has access: Anyone แล้วเข้าสู่ระบบในแอปเพื่อตั้ง Username / Password');
  return { ok: true, token: tok, sync: syncRes, github_cleanup: ghDelete };
}

/** อนุมัติสิทธิ์เชื่อมต่อ Gmail (1-click): กด Run ใน Apps Script Editor 1 ครั้งเพื่อซิงก์สถานะอ่านแล้วกับ Gmail */
function authorizeGmailSync() {
  if (typeof GmailApp === 'undefined') {
    throw new Error('GmailApp ไม่พร้อมใช้งานในสภาพแวดล้อมนี้');
  }
  const unread = GmailApp.getInboxUnreadCount();
  Logger.log('✅ เชื่อมต่อสิทธิ์ Gmail สำเร็จ (Inbox ยังไม่อ่าน ' + unread + ' ฉบับ)');
  Logger.log('ขั้นตอนถัดไป: Deploy → Manage deployments → Edit → Version: New version เพื่อเปิดใช้การซิงก์สถานะอ่านแล้วจากในแอป');
  return { ok: true, inbox_unread: unread };
}

function sha256B64_(text) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text == null ? '' : text), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(digest);
}

function sha256Hex_(text) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text == null ? '' : text), Utilities.Charset.UTF_8);
  return digest.map(function (b) {
    return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

function generateSecureToken_(prefix) {
  const u1 = Utilities.getUuid();
  const u2 = Utilities.getUuid();
  const u3 = Utilities.getUuid();
  const b64 = sha256B64_(u1 + ':' + u2 + ':' + Date.now()).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const b64b = sha256B64_('tok2:' + u2 + ':' + u3 + ':' + Math.random()).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return String(prefix || '') + b64 + b64b.slice(0, 10);
}

function hashPassword_(password, salt, iter) {
  const rounds = Math.max(100, Number(iter || PASSWORD_HASH_ITER));
  const passStr = String(password == null ? '' : password);
  const saltStr = String(salt == null ? '' : salt);
  let acc = Utilities.base64Encode(Utilities.computeHmacSha256Signature(saltStr + ':0:' + passStr, passStr));
  for (let i = 1; i < rounds; i++) {
    acc = Utilities.base64Encode(Utilities.computeHmacSha256Signature(acc + ':' + i, saltStr + ':' + passStr));
  }
  return acc;
}

function loadAuthCred_(props) {
  props = props || PropertiesService.getScriptProperties();
  const raw = props.getProperty(PROP_AUTH_CRED);
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    if (obj && obj.username && obj.salt && obj.hash) return obj;
  } catch (e) {}
  return null;
}

function saveAuthCred_(username, password, props) {
  props = props || PropertiesService.getScriptProperties();
  const u = String(username || '').trim();
  const p = String(password || '').trim();
  if (u.length < 3 || u.length > 40) {
    throw new Error('ชื่อผู้ใช้ต้องมีความยาว 3–40 ตัวอักษร');
  }
  if (!/^[a-zA-Z0-9._@-]+$/.test(u)) {
    throw new Error('ชื่อผู้ใช้ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข และ . _ @ -');
  }
  if (p.length < 6) {
    throw new Error('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
  }
  const salt = Utilities.getUuid() + ':' + generateSecureToken_('').slice(0, 16);
  const iter = PASSWORD_HASH_ITER;
  const cred = {
    username: u,
    salt: salt,
    hash: hashPassword_(p, salt, iter),
    iter: iter,
    updated_at: nowBangkok_()
  };
  props.setProperty(PROP_AUTH_CRED, JSON.stringify(cred));
  return { username: cred.username, updated_at: cred.updated_at };
}

function loadAuthSessions_(props) {
  props = props || PropertiesService.getScriptProperties();
  const raw = props.getProperty(PROP_AUTH_SESSIONS);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const now = Date.now();
    return arr.filter(function (s) {
      return s && s.id && s.hash && Number(s.expires_at || 0) > now;
    });
  } catch (e) {
    return [];
  }
}

function saveAuthSessions_(sessions, props) {
  props = props || PropertiesService.getScriptProperties();
  const list = Array.isArray(sessions) ? sessions.slice() : [];
  list.sort(function (a, b) { return Number(b.expires_at || 0) - Number(a.expires_at || 0); });
  const capped = list.slice(0, MAX_ACTIVE_SESSIONS);
  props.setProperty(PROP_AUTH_SESSIONS, JSON.stringify(capped));
  return capped;
}

function issueSession_(props, label) {
  props = props || PropertiesService.getScriptProperties();
  const rawToken = generateSecureToken_('sess_');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const id = Utilities.getUuid();
  const sessions = loadAuthSessions_(props);
  sessions.push({
    id: id,
    hash: sha256B64_(rawToken),
    label: truncate_(String(label || 'web').trim(), 40),
    created_at: nowBangkok_(),
    expires_at: expiresAt
  });
  saveAuthSessions_(sessions, props);
  return { token: rawToken, id: id, expires_at: expiresAt };
}

function revokeSession_(rawToken, allDevices, props) {
  props = props || PropertiesService.getScriptProperties();
  if (allDevices) {
    saveAuthSessions_([], props);
    return { revoked: 'all' };
  }
  const targetHash = sha256B64_(String(rawToken || '').trim());
  const next = loadAuthSessions_(props).filter(function (s) {
    return !constantTimeEqual_(targetHash, s.hash);
  });
  saveAuthSessions_(next, props);
  return { revoked: 'single', remaining: next.length };
}

function revokeOtherSessions_(keepSessionId, props) {
  props = props || PropertiesService.getScriptProperties();
  const next = loadAuthSessions_(props).filter(function (s) {
    return s.id === keepSessionId;
  });
  saveAuthSessions_(next, props);
  return next.length;
}

function constantTimeEqual_(a, b) {
  const sa = String(a == null ? '' : a);
  const sb = String(b == null ? '' : b);
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) {
    const ca = i < sa.length ? sa.charCodeAt(i) : 0;
    const cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= (ca ^ cb);
  }
  return diff === 0;
}

function readAuthFailTracker_(props, propKey) {
  const key = propKey || PROP_AUTH_FAILS;
  try {
    const raw = props.getProperty(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { count: Number(parsed.count || 0), lockedUntil: Number(parsed.lockedUntil || 0) };
      }
    }
  } catch (e) {}
  return { count: 0, lockedUntil: 0 };
}

function checkAuthLockout_(props, propKey) {
  props = props || PropertiesService.getScriptProperties();
  const tracker = readAuthFailTracker_(props, propKey);
  if (tracker.lockedUntil && Date.now() < tracker.lockedUntil) {
    return { ok: false, rateLimited: true, error: 'ใส่รหัสผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่' };
  }
  return { ok: true };
}

function recordAuthFailure_(props, propKey) {
  props = props || PropertiesService.getScriptProperties();
  const key = propKey || PROP_AUTH_FAILS;
  const now = Date.now();
  const tracker = readAuthFailTracker_(props, key);
  const prevCount = (tracker.lockedUntil && now >= tracker.lockedUntil) ? 0 : tracker.count;
  const nextCount = prevCount + 1;
  const nextTracker = {
    count: nextCount,
    lockedUntil: nextCount >= AUTH_MAX_FAILS ? now + AUTH_LOCKOUT_MS : 0
  };
  props.setProperty(key, JSON.stringify(nextTracker));
  return Boolean(nextTracker.lockedUntil);
}

function clearAuthFailures_(props, propKey) {
  props = props || PropertiesService.getScriptProperties();
  const key = propKey || PROP_AUTH_FAILS;
  const tracker = readAuthFailTracker_(props, key);
  if (tracker.count || tracker.lockedUntil) {
    try { props.deleteProperty(key); } catch (e) { props.setProperty(key, '{}'); }
  }
}

function verifyRequestAuth_(provided, props) {
  props = props || PropertiesService.getScriptProperties();
  const cred = loadAuthCred_(props);
  const expectedToken = props.getProperty(PROP_CAPTURE_TOKEN);
  const hasToken = Boolean(expectedToken && expectedToken.trim());
  if (!cred && !hasToken) {
    return { ok: false, error: 'ยังไม่ได้ตั้งค่าระบบยืนยันตัวตนใน Apps Script (รัน setupOwnerLogin() หรือ setupPrivateMode())' };
  }
  const lockChk = checkAuthLockout_(props);
  if (!lockChk.ok) return lockChk;

  const tok = String(provided || '').trim();
  if (tok) {
    // 1. Check active revocable session tokens
    const tokHash = sha256B64_(tok);
    const sessions = loadAuthSessions_(props);
    for (let i = 0; i < sessions.length; i++) {
      if (constantTimeEqual_(tokHash, sessions[i].hash)) {
        clearAuthFailures_(props);
        return { ok: true, authType: 'session', sessionId: sessions[i].id };
      }
    }
    // 2. Check legacy/setup CAPTURE_TOKEN
    if (hasToken && constantTimeEqual_(tok, expectedToken.trim())) {
      clearAuthFailures_(props);
      return { ok: true, authType: 'capture_token' };
    }
  }
  const locked = recordAuthFailure_(props);
  if (locked) {
    return { ok: false, rateLimited: true, error: 'ใส่รหัสผิดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่' };
  }
  return { ok: false, error: 'เซสชันหมดอายุหรือรหัสไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่' };
}

function verifyAccessToken_(provided, props) {
  return verifyRequestAuth_(provided, props);
}

/**
 * Web App endpoint (Locked-down: ต้องส่ง ?token=<CAPTURE_TOKEN> ทุกครั้ง)
 *  - GET ?token=...                  → สถานะการซิงก์ล่าสุด
 *  - GET ?token=...&force=1          → สั่งซิงก์ทันที แล้วคืนสถานะ
 *  - GET ?token=...&prices=1         → สั่งรีเฟรชราคาสินทรัพย์ทันที
 */
function doGet(e) {
  const p = (e && e.parameter) || {};
  const props = PropertiesService.getScriptProperties();
  const auth = verifyAccessToken_(p.token, props);
  if (!auth.ok) {
    return jsonOut_({ ok: false, error: auth.rateLimited ? auth.error : 'Unauthorized — Private Second Brain' });
  }
  let body;
  if (p.prices === '1') {
    try {
      body = runSync_({ force: true, refreshPrices: true, trigger: 'web_price' });
    } catch (err) {
      body = { status: 'error', message: String(err && err.message || err) };
    }
  } else if (p.force === '1' || p.nocache) {
    try {
      body = runSync_({ force: true, trigger: 'web' });
    } catch (err) {
      body = { status: 'error', message: String(err && err.message || err) };
    }
  } else {
    body = getSyncStatus();
  }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

/** อ่านสถานะล่าสุดที่บันทึกไว้ใน Script Properties */
function getSyncStatus() {
  const raw = PropertiesService.getScriptProperties().getProperty(PROP_STATUS);
  try {
    return raw ? JSON.parse(raw) : { status: 'never' };
  } catch (e) {
    return { status: 'unknown', raw: raw };
  }
}

/* ============================================================================
 * CORE SYNC
 * ========================================================================== */

function runSync_(opts) {
  const started = Date.now();
  const timings = {};
  const warnings = [];
  const mark = function (name, t0) { timings[name] = Date.now() - t0; };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    Logger.log('มีการซิงก์อื่นกำลังทำงานอยู่ — ข้ามรอบนี้');
    return { status: 'skipped_locked', at: nowBangkok_() };
  }

  const props = PropertiesService.getScriptProperties();
  const prevStatus = getSyncStatus();
  let signature = '';
  try {
    let t = Date.now();
    const masterFile = DriveApp.getFileById(MASTER_DB_DOC_ID);
    const masterUpdated = masterFile.getLastUpdated().toISOString();
    const weeklyFile = getLatestWeeklyFile_();
    const emailFile = resolveEmailDigestFile_(props);
    let baseUpdated = 'no-base';
    try {
      const baseFile = DriveApp.getFileById(BASE_JSON_FILE_ID);
      if (baseFile) baseUpdated = baseFile.getLastUpdated().toISOString();
    } catch (e) {
      Logger.log('ไม่พบ 00_MASTER_DATA_BASE.json เพื่อตรวจสอบเวลาแก้ไข: ' + e);
    }
    const prevRefMeta = parseJsonObjectSafe_(props.getProperty(PROP_REF_SCAN_META));
    const shouldScanDrive = Boolean(opts.force) || !prevRefMeta.ts || (Date.now() - Number(prevRefMeta.ts) >= REF_SCAN_INTERVAL_MS);
    let refScan;
    let inboxPending;
    let refSigPart = '';
    let inboxSigPart = '';
    if (shouldScanDrive) {
      refScan = scanReferenceDriveNotes_(started + SOFT_TIME_LIMIT_MS, warnings);
      inboxPending = scanInboxPending_(started + SOFT_TIME_LIMIT_MS);
      if (refScan || inboxPending) {
        refSigPart = refScan ? refScan.sig : '';
        inboxSigPart = inboxPending ? (inboxPending.count + ':' + inboxPending.sig) : '';
        try {
          props.setProperty(PROP_REF_SCAN_META, JSON.stringify({ ts: Date.now(), ref_sig: refSigPart, inbox_sig: inboxSigPart }));
        } catch (e) {}
      }
    } else if (prevRefMeta.ref_sig || prevRefMeta.inbox_sig) {
      refSigPart = prevRefMeta.ref_sig || '';
      inboxSigPart = prevRefMeta.inbox_sig || '';
    }
    mark('drive_lookup_ms', t);

    const sigParts = [
      SYNC_VERSION,
      masterUpdated,
      weeklyFile ? weeklyFile.getName() + ':' + weeklyFile.getLastUpdated().toISOString() : 'no-weekly',
      emailFile ? emailFile.getId() + ':' + emailFile.getLastUpdated().toISOString() : 'email-in-master',
      'base:' + baseUpdated
    ];
    if (refSigPart) sigParts.push('ref:' + refSigPart);
    if (inboxSigPart) sigParts.push('inbox:' + inboxSigPart);
    signature = sigParts.join('|');

    if (!opts.force && props.getProperty(PROP_SIGNATURE) === signature) {
      Logger.log('ไม่มีการแก้ไขใหม่ (' + signature + ')');
      return { status: 'unchanged', at: nowBangkok_(), signature: signature };
    }

    if (refScan === undefined) {
      refScan = scanReferenceDriveNotes_(started + SOFT_TIME_LIMIT_MS, warnings);
      inboxPending = scanInboxPending_(started + SOFT_TIME_LIMIT_MS);
      if (refScan || inboxPending) {
        refSigPart = refScan ? refScan.sig : '';
        inboxSigPart = inboxPending ? (inboxPending.count + ':' + inboxPending.sig) : '';
        try {
          props.setProperty(PROP_REF_SCAN_META, JSON.stringify({ ts: Date.now(), ref_sig: refSigPart, inbox_sig: inboxSigPart }));
        } catch (e) {}
      }
    }

    t = Date.now();
    const masterDoc = readDocument_(MASTER_DB_DOC_ID, started + HARD_DEADLINE_MS);
    mark('read_master_doc_ms', t);

    t = Date.now();
    const weeklyDoc = weeklyFile ? readDocument_(weeklyFile.getId(), started + HARD_DEADLINE_MS) : null;
    mark('read_weekly_doc_ms', t);

    let emailDoc = null;
    if (emailFile) {
      t = Date.now();
      try {
        emailDoc = readDocument_(emailFile.getId(), started + HARD_DEADLINE_MS);
      } catch (e) {
        warnings.push('อ่าน ' + EMAIL_DIGEST_DOC_NAME + ' ไม่สำเร็จ (' + truncate_(e.message || e, 80) + ') — ใช้ข้อมูลจาก 00_MASTER_LOG_DB แทน');
      }
      mark('read_email_doc_ms', t);
    }

    t = Date.now();
    const base = readBaseJson_();
    mark('read_base_json_ms', t);

    const syncTarget = String(props.getProperty(PROP_SYNC_TARGET) || 'private_drive').trim();

    t = Date.now();
    let remote = (syncTarget === 'github_legacy')
      ? readRemoteMasterJson_(started + HARD_DEADLINE_MS)
      : readDriveLiveMasterJson_(props);
    if (!remote && syncTarget !== 'github_legacy' && props.getProperty(PROP_TOKEN)) {
      try {
        remote = readRemoteMasterJson_(started + HARD_DEADLINE_MS);
      } catch (e) {
        Logger.log('อ่าน fallback remote GitHub JSON ไม่สำเร็จ (ข้ามได้): ' + e);
      }
    }
    mark('read_remote_json_ms', t);

    t = Date.now();
    const live = extractMasterData_(masterDoc, warnings);
    let emailSource = 'master_doc';
    if (emailDoc) {
      const dedicatedEmails = extractEmailDigestFromDoc_(emailDoc, warnings);
      if (dedicatedEmails.length) {
        live.email_digest = dedicatedEmails;
        emailSource = 'dedicated_doc';
      } else {
        emailSource = 'master_doc_fallback';
      }
    }
    const weekly = weeklyDoc ? extractWeeklyData_(weeklyDoc, weeklyFile, warnings) : { meta: null, schedule: [], summary3x3: null };
    const payload = buildPayload_(base, live, weekly, remote, {
      refNotes: refScan ? refScan.notes : null,
      inboxPending: inboxPending || null
    });
    validatePayload_(payload, live, opts, prevStatus, warnings);
    mark('parse_merge_ms', t);

    t = Date.now();
    const priceSync = syncAssetPrices_(payload, props, {
      refreshAll: Boolean(opts.refreshPrices),
      trigger: opts.trigger,
      warnings: warnings,
      deadlineMs: started + SOFT_TIME_LIMIT_MS
    });
    mark('price_sync_ms', t);

    const uniqueWarnings = uniqueStrings_(warnings).slice(0, 40);
    payload.metadata.sync = {
      status: 'ok',
      code_version: SYNC_VERSION,
      trigger: opts.trigger,
      synced_at: nowBangkok_(),
      build_ms: Date.now() - started,
      email_source: emailSource,
      source: {
        master_doc_updated: masterUpdated,
        weekly_doc: weeklyFile ? weeklyFile.getName() : '',
        weekly_doc_updated: weeklyFile ? weeklyFile.getLastUpdated().toISOString() : '',
        email_doc_updated: emailFile ? emailFile.getLastUpdated().toISOString() : '',
        base_json_updated: baseUpdated
      },
      counts: countsOf_(payload),
      price_sync: priceSync,
      warnings: uniqueWarnings
    };
    if (refScan || inboxPending) {
      payload.metadata.sync.drive_scan = {
        ref_files: refScan ? refScan.notes.length : 0,
        ref_categories: refScan ? refScan.categories : 0,
        inbox_pending: inboxPending ? inboxPending.count : 0
      };
    }

    if (syncTarget !== 'github_legacy') {
      payload.metadata.architecture = 'Private Google Drive + Authenticated Apps Script';
    }

    assertTimeBudget_(started, SOFT_TIME_LIMIT_MS, 'ก่อนบันทึกข้อมูลล่าสุด');

    t = Date.now();
    const push = (syncTarget === 'github_legacy')
      ? pushPayloadToGitHub_(payload, started + HARD_DEADLINE_MS)
      : writeDriveLiveMasterJson_(payload, props);
    mark(syncTarget === 'github_legacy' ? 'github_push_ms' : 'drive_write_ms', t);

    const status = {
      status: 'ok',
      target: syncTarget,
      at: nowBangkok_(),
      trigger: opts.trigger,
      duration_ms: Date.now() - started,
      timings: timings,
      email_source: emailSource,
      commit: push.commit || push.file_id || '',
      bytes: push.bytes,
      counts: payload.metadata.sync.counts,
      price_sync: priceSync,
      warnings: uniqueWarnings,
      signature: signature
    };
    props.setProperty(PROP_SIGNATURE, signature);
    props.setProperty(PROP_STATUS, JSON.stringify(status));
    Logger.log('ซิงก์สำเร็จ: ' + JSON.stringify(status));
    return status;
  } catch (err) {
    const status = {
      status: 'error',
      at: nowBangkok_(),
      trigger: opts.trigger,
      duration_ms: Date.now() - started,
      timings: timings,
      message: String(err && err.message || err),
      warnings: uniqueStrings_(warnings).slice(0, 20),
      signature: signature
    };
    props.setProperty(PROP_STATUS, JSON.stringify(status));
    Logger.log('ซิงก์ล้มเหลว: ' + JSON.stringify(status));
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function assertTimeBudget_(started, limitMs, phase) {
  const elapsed = Date.now() - started;
  if (elapsed > limitMs) {
    throw new Error('ใช้เวลาเกินงบ (' + Math.round(elapsed / 1000) + ' วินาที) ' + phase + ' — ยกเลิกเพื่อไม่ให้ชนเพดาน 6 นาที');
  }
}

/* ============================================================================
 * GOOGLE DOCS READER (1 request ต่อเอกสาร)
 * ========================================================================== */

function readDocument_(docId, deadlineMs) {
  const limitMs = deadlineMs || (Date.now() + 60 * 1000);
  if (typeof Docs !== 'undefined' && Docs.Documents && Docs.Documents.get) {
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return Docs.Documents.get(docId, { fields: DOCS_FIELDS });
      } catch (e) {
        lastErr = e;
        const msg = String(e && e.message || e);
        if (/\b(400|401|403|404)\b|permission|not found/i.test(msg)) throw e;
        const waitMs = Math.min(8000, 1000 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 250);
        if (attempt === 3 || Date.now() + waitMs > limitMs) break;
        Logger.log('Docs.Documents.get retry ' + attempt + '/2 ใน ' + waitMs + 'ms (' + docId + '): ' + msg);
        Utilities.sleep(waitMs);
      }
    }
    throw lastErr;
  }
  const url = 'https://docs.googleapis.com/v1/documents/' + encodeURIComponent(docId) + '?fields=' + encodeURIComponent(DOCS_FIELDS);
  const res = fetchWithRetry_(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  }, limitMs);
  if (res.getResponseCode() !== 200) {
    throw new Error('อ่านเอกสาร ' + docId + ' ไม่สำเร็จ (HTTP ' + res.getResponseCode() + '). ' +
      'กรุณาเปิด Advanced Service "Google Docs API" ใน Apps Script: ' + truncate_(res.getContentText(), 300));
  }
  return JSON.parse(res.getContentText());
}

/** แปลง structural elements → { text, links[] } */
function contentToText_(content) {
  let text = '';
  const links = [];
  (content || []).forEach(function (el) {
    if (el.paragraph) {
      (el.paragraph.elements || []).forEach(function (pe) {
        const tr = pe.textRun;
        if (tr && typeof tr.content === 'string') {
          text += tr.content;
          const url = tr.textStyle && tr.textStyle.link && tr.textStyle.link.url;
          if (url && links.indexOf(url) === -1) links.push(url);
        } else if (pe.richLink && pe.richLink.richLinkProperties) {
          const props = pe.richLink.richLinkProperties;
          if (props.title) text += props.title;
          else if (props.uri) text += props.uri;
          if (props.uri && links.indexOf(props.uri) === -1) links.push(props.uri);
        }
      });
    } else if (el.table) {
      tableToMatrix_(el.table).forEach(function (row) {
        text += row.map(function (c) { return c.text; }).join(' | ') + '\n';
        row.forEach(function (c) { c.links.forEach(function (u) { if (links.indexOf(u) === -1) links.push(u); }); });
      });
    }
  });
  text = text.replace(/\u000b/g, '\n').replace(/\s+$/, '').replace(/^\s+/, '');
  return { text: text, links: links };
}

function tableToMatrix_(table) {
  return (table.tableRows || []).map(function (row) {
    return (row.tableCells || []).map(function (cell) { return contentToText_(cell.content); });
  });
}

function documentTables_(doc) {
  const out = [];
  ((doc.body && doc.body.content) || []).forEach(function (el) {
    if (el.table) out.push(tableToMatrix_(el.table));
  });
  return out;
}

function documentFullText_(doc) {
  return contentToText_((doc.body && doc.body.content) || []).text;
}

/* ============================================================================
 * DEFENSIVE NORMALIZERS (ระดับ 1)
 * ========================================================================== */

function isPlaceholder_(val) {
  const s = String(val === null || val === undefined ? '' : val).trim();
  if (!s || s === '-' || s === 'ไม่มี') return true;
  return /^\(.*รอ(อัปเดต|สรุป|ประมวลผล).*\)$/.test(s);
}

function pad2_(n) {
  n = Number(n);
  return n < 10 ? '0' + n : String(n);
}

function isValidCalendarYmd_(y, m, d) {
  if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return false;
  if (y < 1900 || y > 2399 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === m && dt.getUTCDate() === d;
}

/** แปลงวันที่ให้เป็น YYYY-MM-DD (ค.ศ.) รองรับ พ.ศ. 25xx, D/M/YYYY, และข้อความที่ครอบ ISO */
function normalizeIsoDate_(raw, warnings, ctx) {
  const s = cleanDocValue_(raw);
  if (!s) return '';

  const isoExact = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoExact) {
    let y = Number(isoExact[1]);
    const m = Number(isoExact[2]);
    const d = Number(isoExact[3]);
    const wasBe = y >= 2400;
    if (wasBe) y -= 543;
    if (!isValidCalendarYmd_(y, m, d)) {
      if (warnings) warnings.push((ctx || 'วันที่') + ': วันที่ไม่อยู่ในปฏิทิน "' + s + '"');
      return '';
    }
    if (wasBe) {
      const fixed = y + '-' + pad2_(m) + '-' + pad2_(d);
      if (warnings) warnings.push((ctx || 'วันที่') + ': แปลงปี พ.ศ. "' + s + '" → "' + fixed + '"');
      return fixed;
    }
    if (isoExact[2].length === 1 || isoExact[3].length === 1) {
      const padded = y + '-' + pad2_(m) + '-' + pad2_(d);
      if (warnings) warnings.push((ctx || 'วันที่') + ': เติม 0 หน้าวันที่ "' + s + '" → "' + padded + '"');
      return padded;
    }
    return s;
  }

  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    let y = Number(dmy[3]);
    const m = Number(dmy[2]);
    const d = Number(dmy[1]);
    if (y >= 2400) y -= 543;
    if (!isValidCalendarYmd_(y, m, d)) {
      if (warnings) warnings.push((ctx || 'วันที่') + ': วันที่ไม่อยู่ในปฏิทิน "' + s + '"');
      return '';
    }
    const fixed = y + '-' + pad2_(m) + '-' + pad2_(d);
    if (warnings) warnings.push((ctx || 'วันที่') + ': แปลงรูปแบบ "' + s + '" → "' + fixed + '"');
    return fixed;
  }

  const embedded = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (embedded) {
    const fixed = normalizeIsoDate_(embedded[1], warnings, ctx);
    if (!fixed) return '';
    if (fixed !== s && warnings) warnings.push((ctx || 'วันที่') + ': ดึงวันที่จาก "' + s + '" → "' + fixed + '"');
    return fixed;
  }

  if (warnings) warnings.push((ctx || 'วันที่') + ': รูปแบบวันที่ผิดปกติ "' + s + '"');
  return s;
}

/** ดึงตัวเลขบริสุทธิ์ออกจากข้อความ เช่น "30 ราย" → "30", "~25" → "25", "(รออัปเดต)" → fallback */
function normalizeVolume_(raw, emptyFallback, warnings, ctx) {
  const s = cleanDocValue_(raw);
  if (isPlaceholder_(s)) return emptyFallback;
  const noComma = s.replace(/,/g, '');
  if (/^\d+$/.test(noComma)) return noComma;
  const m = noComma.match(/(\d+(?:\.\d+)?)/);
  if (m) {
    if (warnings) warnings.push((ctx || 'ยอดผู้ป่วย') + ': แปลง "' + s + '" → "' + m[1] + '"');
    return m[1];
  }
  if (warnings) warnings.push((ctx || 'ยอดผู้ป่วย') + ': ไม่พบตัวเลขใน "' + s + '" (ใช้ "' + emptyFallback + '")');
  return emptyFallback;
}

function normalizeYesNo_(raw, defaultVal) {
  const s = cleanDocValue_(raw).toLowerCase();
  if (/^(?:y|yes|true|1|ใช่|มี)(?:$|\s|[(.,:/-])/.test(s)) return 'Y';
  if (/^(?:n|no|false|0|ไม่มี|ไม่|-|$)/.test(s)) return 'N';
  return defaultVal || 'N';
}

function normalizeBriefRow_(row, warnings) {
  const out = Object.assign({}, row);
  out.date = normalizeIsoDate_(out.date, warnings, 'BRIEF_LOG.date');
  const ctx = out.date ? ('BRIEF_LOG[' + out.date + ']') : 'BRIEF_LOG';
  out.am_volume = normalizeVolume_(out.am_volume !== undefined ? out.am_volume : out.am_vol, '0', warnings, ctx + '.am_volume');
  out.pm_volume = normalizeVolume_(out.pm_volume !== undefined ? out.pm_volume : out.pm_vol, '0', warnings, ctx + '.pm_volume');
  out.ot_volume = normalizeVolume_(out.ot_volume !== undefined ? out.ot_volume : out.ot_vol, '0', warnings, ctx + '.ot_volume');
  out.home_ward = normalizeYesNo_(out.home_ward, 'N');
  out.palliative = normalizeYesNo_(out.palliative, 'N');
  const ot = cleanDocValue_(out.overtime);
  out.overtime = (!ot || ot === '-') ? 'ไม่มี' : ot;
  return out;
}

/** รวมแถววันที่เดียวกันใน BRIEF_LOG แบบไม่ให้ค่า 0/-/รออัปเดต ไปทับค่าจริงที่มีอยู่แล้ว */
function dedupeLiveBriefLog_(rows, warnings) {
  const byDate = {};
  const order = [];
  const noDate = [];

  (rows || []).forEach(function (r) {
    if (!r.date) { noDate.push(r); return; }
    if (!(r.date in byDate)) {
      order.push(r.date);
      byDate[r.date] = Object.assign({}, r);
      return;
    }
    if (warnings) warnings.push('พบวันที่ซ้ำใน BRIEF_LOG: ' + r.date + ' (รวมข้อมูลให้อัตโนมัติ)');
    const base = byDate[r.date];

    ['am_volume', 'pm_volume', 'ot_volume'].forEach(function (k) {
      const nb = Number(base[k]) || 0;
      const nr = Number(r[k]) || 0;
      if (nr > 0 || (nb === 0 && r[k] !== undefined && r[k] !== '')) {
        base[k] = r[k];
      }
    });
    ['home_ward', 'palliative'].forEach(function (k) {
      if (base[k] === 'Y' || r[k] === 'Y') base[k] = 'Y';
      else base[k] = r[k] || base[k] || 'N';
    });
    if (r.overtime && r.overtime !== 'ไม่มี' && r.overtime !== '-') {
      base.overtime = r.overtime;
    }
    ['am_work', 'pm_work', 'link_proj', 'doc_url'].forEach(function (k) {
      if (!isPlaceholder_(r[k])) base[k] = r[k];
    });
    ['issue', 'action'].forEach(function (k) {
      const bVal = cleanDocValue_(base[k]);
      const rVal = cleanDocValue_(r[k]);
      if (isPlaceholder_(bVal)) {
        if (!isPlaceholder_(rVal)) base[k] = r[k];
      } else if (!isPlaceholder_(rVal) && bVal !== rVal) {
        if (rVal.indexOf(bVal) !== -1) base[k] = r[k];
        else if (bVal.indexOf(rVal) === -1) base[k] = bVal + ' | ' + rVal;
      }
    });
  });

  return order.map(function (d) { return byDate[d]; }).concat(noDate);
}

function normalizeProjectDomain_(raw, warnings, ctx) {
  const s = cleanDocValue_(raw).toLowerCase();
  if (!s) return '';
  if (s === 'telemed') {
    if (warnings) warnings.push((ctx || 'PROJECT_BOARD') + '.domain: แปลง "telemed" → "telemedicine"');
    return 'telemedicine';
  }
  return s;
}

function normalizeProjectPhase_(raw, warnings, ctx) {
  const s = cleanDocValue_(raw);
  if (!s) return '';
  let mapped = s.toLowerCase();
  if (/^(?:in[\s_-]*progress|กำลังดำเนินการ)$/i.test(s)) mapped = 'in-progress';
  else if (/^(?:done|completed?|เสร็จสิ้น|เสร็จแล้ว)$/i.test(s)) mapped = 'done';
  else if (/^(?:blocked|ติดขัด|ติดปัญหา)$/i.test(s)) mapped = 'blocked';
  else if (/^(?:planning|plan|วางแผน)$/i.test(s)) mapped = 'planning';
  else if (/^(?:pilot|ทดลองใช้)$/i.test(s)) mapped = 'pilot';
  else if (/^(?:dropped|cancelled|canceled|ยกเลิก)$/i.test(s)) mapped = 'dropped';

  if (mapped !== s && warnings) {
    warnings.push((ctx || 'PROJECT_BOARD') + '.phase: แปลง "' + s + '" → "' + mapped + '"');
  }
  return mapped;
}

function normalizeProjectImpact_(raw) {
  const s = cleanDocValue_(raw);
  if (!s) return '';
  if (/^(?:high|สูง)$/i.test(s)) return 'High';
  if (/^(?:med(?:ium)?|mid|กลาง|ปานกลาง)$/i.test(s)) return 'Medium';
  if (/^(?:low|ต่ำ)$/i.test(s)) return 'Low';
  return s;
}

function normalizeProjectBlocker_(raw) {
  const s = cleanDocValue_(raw);
  if (!s || /^(?:-|none|n\/a|nil|ไม่มี|ไม่มีอุปสรรค|ไม่มีปัญหา)$/i.test(s)) return '-';
  return s;
}

function normalizeProjectRow_(row, warnings) {
  const out = Object.assign({}, row);
  if (!out.proj_id && out.project_id) {
    out.proj_id = out.project_id;
    delete out.project_id;
  }
  out.proj_id = cleanDocValue_(out.proj_id).toUpperCase();
  const ctx = out.proj_id ? ('PROJECT_BOARD[' + out.proj_id + ']') : 'PROJECT_BOARD';
  out.domain = normalizeProjectDomain_(out.domain, warnings, ctx);
  out.phase = normalizeProjectPhase_(out.phase, warnings, ctx);
  out.impact = normalizeProjectImpact_(out.impact);
  out.blocker = normalizeProjectBlocker_(out.blocker);

  const rawDue = cleanDocValue_(out.due);
  out.due = (!rawDue || isPlaceholder_(rawDue)) ? '-' : normalizeIsoDate_(rawDue, warnings, ctx + '.due');

  const rawUpd = cleanDocValue_(out.last_update);
  out.last_update = (!rawUpd || isPlaceholder_(rawUpd)) ? '-' : normalizeIsoDate_(rawUpd, warnings, ctx + '.last_update');

  return out;
}

/** รวมแถว proj_id ซ้ำใน PROJECT_BOARD โดยเก็บค่าที่ไม่ว่างและอัปเดตสถานะล่าสุด */
function dedupeProjectBoard_(rows, warnings) {
  const byId = {};
  const order = [];
  const noId = [];

  (rows || []).forEach(function (r) {
    if (!r.proj_id) { noId.push(r); return; }
    if (!(r.proj_id in byId)) {
      order.push(r.proj_id);
      byId[r.proj_id] = Object.assign({}, r);
      return;
    }
    if (warnings) warnings.push('พบ proj_id ซ้ำใน PROJECT_BOARD: ' + r.proj_id + ' (รวมข้อมูลแถวล่าสุดให้อัตโนมัติ)');
    const base = byId[r.proj_id];
    const prevUpdate = base.last_update || '';

    if (!isPlaceholder_(r.blocker)) {
      base.blocker = r.blocker;
    } else if (r.blocker === '-' && (r.phase === 'done' || (r.last_update && r.last_update !== '-' && r.last_update >= prevUpdate))) {
      base.blocker = '-';
    }

    ['name', 'domain', 'phase', 'stakeholder', 'next_action', 'due', 'last_update', 'impact', 'doc_url'].forEach(function (k) {
      if (!isPlaceholder_(r[k])) base[k] = r[k];
    });
  });

  return order.map(function (id) { return byId[id]; }).concat(noId);
}

/* ============================================================================
 * MASTER DB & EMAIL PARSERS
 * ========================================================================== */

function cleanHeader_(h) {
  return String(h || '').replace(/[*`\\]/g, '').trim().toLowerCase();
}

function isLinkColumn_(header) {
  return /(_url|_ref)$/.test(header);
}

function resolveLink_(cell) {
  const raw = cell.text;
  if (!raw || raw === '-' || raw === 'ไม่มี') return '';
  if (/^(?:javascript|data|vbscript):/i.test(String(raw).trim())) return '';
  const md = raw.match(/\((https?:\/\/[^\s)]+)\)/i);
  if (md) {
    const safeMd = sanitizeHttpUrl_(md[1]);
    if (safeMd) return safeMd;
  }
  const plain = raw.match(/(https?:\/\/[^\s\]]+)/i);
  if (plain) {
    const safePlain = sanitizeHttpUrl_(plain[1]);
    if (safePlain) return safePlain;
  }
  if (cell.links && cell.links.length) {
    const safeRich = sanitizeHttpUrl_(cell.links[0]);
    if (safeRich) return safeRich;
  }
  return raw;
}

/** matrix → array of objects (header = แถวแรกที่มีอย่างน้อย 2 คอลัมน์ไม่ว่าง ภายใน 4 แถวแรก) */
function parseTable_(matrix) {
  if (!matrix || matrix.length < 2) return [];
  let headerIdx = -1;
  let headers = [];
  for (let r = 0; r < Math.min(matrix.length, 4); r++) {
    const hs = matrix[r].map(function (c) { return cleanHeader_(c.text); });
    if (hs.filter(Boolean).length >= 2) { headerIdx = r; headers = hs; break; }
  }
  if (headerIdx === -1) return [];

  const rows = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const obj = {};
    let hasValue = false;
    for (let c = 0; c < headers.length && c < matrix[r].length; c++) {
      const key = headers[c];
      if (!key) continue;
      const cell = matrix[r][c];
      const val = isLinkColumn_(key) ? resolveLink_(cell) : cell.text.trim();
      if (val !== '') hasValue = true;
      obj[key] = val;
    }
    if (hasValue) rows.push(obj);
  }
  return rows;
}

function classifyTable_(sample) {
  if ('am_work' in sample || 'am_volume' in sample || 'pm_work' in sample) return 'brief_log';
  if ('proj_id' in sample || 'project_id' in sample) return 'project_board';
  if ('verdict' in sample && 'ticker' in sample) return 'stock_master';
  if ('criteria_summary' in sample || 'watchlist_status' in sample || ('ticker' in sample && 'score' in sample)) return 'watchlist';
  if ('source_file' in sample || 'file_name' in sample) return 'note_inbox_recent';
  if ('thread_id' in sample || 'digest_batch' in sample || 'sender' in sample) return 'email_digest';
  return null;
}

function normalizeNoteRow_(row, warnings) {
  const out = Object.assign({}, row);
  if (out.captured) out.captured = normalizeIsoDate_(out.captured, warnings, 'NOTE_INBOX.captured');
  const docUrl = cleanDocValue_(out.doc_url);
  const linksTo = cleanDocValue_(out.links_to);
  const topic = cleanDocValue_(out.topic);
  const origin = cleanDocValue_(out.origin);
  if (isPlaceholder_(docUrl) && /^https?:\/\//i.test(linksTo) && /^(?:y|n|yes|no|ใช่|ไม่)$/i.test(topic)) {
    out.doc_url = linksTo;
    out.links_to = cleanDocValue_(out.processed);
    out.processed = normalizeYesNo_(topic, 'N');
    out.topic = origin;
    out.origin = /lecture|slide/i.test(origin) ? 'lecture' : (/notability/i.test(origin) ? 'notability' : 'other');
    if (warnings) warnings.push('NOTE_INBOX[' + (out.source_file || '?') + ']: แก้ไขคอลัมน์เลื่อนอัตโนมัติ');
  } else if (out.processed !== undefined && cleanDocValue_(out.processed) !== '') {
    out.processed = normalizeYesNo_(out.processed, 'N');
  }
  return out;
}

function normalizeWatchlistRow_(row, warnings) {
  const out = Object.assign({}, row);
  const ctx = out.ticker ? ('WATCHLIST[' + cleanDocValue_(out.ticker) + ']') : 'WATCHLIST';
  if (out.date_screened) out.date_screened = normalizeIsoDate_(out.date_screened, warnings, ctx + '.date_screened');
  if (out.score !== undefined) out.score = normalizeVolume_(out.score, '-', warnings, ctx + '.score');
  const rawLevel = cleanDocValue_(out.level);
  if (/^(?:deep_dived|pending_deep_dive|passed|dropped)$/i.test(rawLevel)) {
    const rawStatus = cleanDocValue_(out.status);
    if (rawLevel.toLowerCase() === 'deep_dived' && (!rawStatus || /^pending/i.test(rawStatus))) {
      out.status = 'deep_dived';
    }
    const sc = Number(out.score);
    out.level = (Number.isFinite(sc) && sc >= 85) ? 'High' : ((Number.isFinite(sc) && sc >= 75) ? 'Medium' : 'Low');
    if (warnings) warnings.push(ctx + ': แก้ไขค่า level "' + rawLevel + '" → "' + out.level + '" (status: "' + (out.status || '') + '")');
  }
  return out;
}

function normalizeEmailDigest_(rows, warnings, opts) {
  if (!rows || !rows.length) return [];
  const propagateBatch = Boolean(opts && opts.propagateMissingBatch);
  const norm = rows.map(function (e) {
    const copy = Object.assign({}, e);
    if (copy.date) copy.date = normalizeIsoDate_(copy.date, warnings, 'EMAIL_DIGEST.date');
    if (copy.digest_batch) copy.digest_batch = normalizeIsoDate_(copy.digest_batch, warnings, 'EMAIL_DIGEST.digest_batch');
    return copy;
  });
  const explicitBatches = norm.map(function (e) { return cleanDocValue_(e.digest_batch); }).filter(function (b) { return !isPlaceholder_(b); }).sort();
  if (propagateBatch && explicitBatches.length) {
    const latestExplicit = explicitBatches[explicitBatches.length - 1];
    norm.forEach(function (e) {
      if (isPlaceholder_(e.digest_batch)) e.digest_batch = latestExplicit;
    });
  }
  const batches = norm.map(function (e) {
    const db = cleanDocValue_(e.digest_batch);
    return !isPlaceholder_(db) ? db : cleanDocValue_(e.date);
  }).filter(function (b) { return !isPlaceholder_(b); }).sort();
  const latest = batches.length ? batches[batches.length - 1] : '';
  const filtered = latest ? norm.filter(function (e) {
    const db = cleanDocValue_(e.digest_batch);
    return (!isPlaceholder_(db) ? db : cleanDocValue_(e.date)) === latest;
  }) : norm;
  return filtered.map(function (e) {
    const tid = cleanDocValue_(e.thread_id);
    const rawUrl = cleanDocValue_(e.gmail_url);
    const fallbackUrl = sanitizeHttpUrl_(rawUrl, { httpsOnly: true, hostRe: /^mail\.google\.com$/i }) || 'https://mail.google.com/mail/u/0/#inbox';
    return {
      thread_id: tid,
      date: e.date || '',
      time: e.time || '',
      digest_batch: !isPlaceholder_(e.digest_batch) ? e.digest_batch : (e.date || ''),
      category: e.category || 'ทั่วไป',
      sender: e.sender || '-',
      subject: e.subject || '-',
      summary: e.summary || '-',
      gmail_url: !isPlaceholder_(tid) ? ('https://mail.google.com/mail/u/0/#all/' + encodeURIComponent(tid)) : fallbackUrl
    };
  });
}

function extractMasterData_(doc, warnings) {
  const out = {
    brief_log: [], project_board: [], stock_master: [], watchlist: [],
    note_inbox_recent: [], email_digest: [], table_count: 0
  };
  documentTables_(doc).forEach(function (matrix) {
    const parsed = parseTable_(matrix);
    if (!parsed.length) return;
    const kind = classifyTable_(parsed[0]);
    if (!kind) return;
    out.table_count++;
    out[kind] = out[kind].concat(parsed);
  });

  if (out.brief_log.length) {
    out.brief_log = dedupeLiveBriefLog_(out.brief_log.map(function (r) {
      return normalizeBriefRow_(r, warnings);
    }), warnings);
  }
  if (out.project_board.length) {
    out.project_board = dedupeProjectBoard_(out.project_board.map(function (r) {
      return normalizeProjectRow_(r, warnings);
    }), warnings);
  }
  if (out.watchlist.length) {
    out.watchlist = out.watchlist.map(function (w) {
      return normalizeWatchlistRow_(w, warnings);
    });
  }
  out.note_inbox_recent = (out.note_inbox_recent || []).map(function (n) {
    return normalizeNoteRow_(n, warnings);
  });
  if (out.email_digest.length) {
    out.email_digest = normalizeEmailDigest_(out.email_digest, warnings);
  }
  return out;
}

function extractEmailDigestFromDoc_(doc, warnings) {
  let rows = [];
  documentTables_(doc).forEach(function (matrix) {
    const parsed = parseTable_(matrix);
    if (!parsed.length) return;
    if (classifyTable_(parsed[0]) === 'email_digest') rows = rows.concat(parsed);
  });
  return normalizeEmailDigest_(rows, warnings, { propagateMissingBatch: true });
}

function resolveEmailDigestFile_(props) {
  props = props || PropertiesService.getScriptProperties();
  const cachedId = props.getProperty(PROP_EMAIL_DOC_ID);
  if (cachedId) {
    try {
      const f = DriveApp.getFileById(cachedId);
      if (f && (!f.isTrashed || !f.isTrashed())) return f;
    } catch (e) {}
  }
  try {
    const q = "'" + INDEX_FOLDER_ID + "' in parents and trashed = false and " +
      "mimeType = 'application/vnd.google-apps.document' and title = '" + EMAIL_DIGEST_DOC_NAME + "'";
    const it = DriveApp.searchFiles(q);
    if (it.hasNext()) {
      const f = it.next();
      props.setProperty(PROP_EMAIL_DOC_ID, f.getId());
      return f;
    }
  } catch (e) {}
  return null;
}

/* ============================================================================
 * WEEKLY FILE PARSER
 * ========================================================================== */

/** เลือกไฟล์ Living Weekly ของสัปดาห์ปัจจุบัน (ไม่ข้ามไปไฟล์สัปดาห์อนาคตที่สร้างล่วงหน้าไว้) */
function getLatestWeeklyFile_(referenceDate) {
  const q = "'" + WEEKLY_FOLDER_ID + "' in parents and trashed = false and " +
    "mimeType = 'application/vnd.google-apps.document' and title contains 'Weekly-Work'";
  const it = DriveApp.searchFiles(q);

  const todayUtc = parseUtcYmd_(Utilities.formatDate(referenceDate || new Date(), TZ, 'yyyy-MM-dd'));
  const currentSundayIso = formatUtcYmd_(addUtcDays_(getMondayOfWeek_(todayUtc), 6));

  let currentBest = null;
  let currentBestName = '';
  let fallbackBest = null;
  let fallbackBestName = '';

  while (it.hasNext()) {
    const f = it.next();
    const name = f.getName();
    if (!/^\d{4}-\d{2}-\d{2}.*Weekly-Work/i.test(name)) continue;

    const fileDate = name.substring(0, 10);
    if (fileDate <= currentSundayIso && name > currentBestName) {
      currentBestName = name;
      currentBest = f;
    }
    if (name > fallbackBestName) {
      fallbackBestName = name;
      fallbackBest = f;
    }
  }
  return currentBest || fallbackBest;
}

function cleanDocValue_(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/\*\*/g, '').replace(/\\-/g, '-').replace(/\\_/g, '_').trim();
}

function formatShortThaiDay_(label, isoDate) {
  if (isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const p = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return THAI_DAYS_SHORT[dt.getUTCDay()] + ' ' + p[2] + ' ' + THAI_MONTHS_SHORT[p[1] - 1];
  }
  return label;
}

function toShortThaiDateRange_(rangeStr) {
  if (!rangeStr) return '';
  let out = rangeStr.replace(/^ระหว่างวันที่\s*/, '');
  for (let i = 0; i < THAI_MONTHS_FULL.length; i++) {
    out = out.replace(new RegExp(THAI_MONTHS_FULL[i], 'g'), THAI_MONTHS_SHORT[i]);
  }
  return out.replace(/\s*25\d\d/g, '').replace(/\\/g, '').trim();
}

/** หา index ของคอลัมน์จากหัวตาราง (ทนต่อการสลับ/เพิ่มคอลัมน์) */
function mapWeeklyColumns_(headerTexts) {
  const h = headerTexts.map(function (t) { return cleanHeader_(t); });
  const find = function (re, fallback) {
    for (let i = 0; i < h.length; i++) if (re.test(h[i])) return i;
    return fallback;
  };
  return {
    day: 0,
    am_work: find(/am_work|งานเช้า/, 1),
    am_vol: find(/am_vol|ยอดเช้า/, 2),
    pm_work: find(/pm_work|งานบ่าย/, 3),
    pm_vol: find(/pm_vol|ยอดบ่าย/, 4),
    overtime: find(/overtime|นอกเวลา/, 5),
    total: find(/รวม|total/, 6),
    hw_pal: find(/home\s*ward|palliative/, -1),
    issue: find(/issue|action|ปัญหา/, h.length >= 9 ? 8 : 7)
  };
}

function extractWeeklyData_(doc, file, warnings) {
  const title = (file && file.getName()) || doc.title || '';
  const docId = (file && file.getId()) || doc.documentId || '';
  const docUrl = docId ? 'https://docs.google.com/document/d/' + docId + '/edit' : '';
  const fullText = documentFullText_(doc);
  const tables = documentTables_(doc);

  const wMatch = title.match(/W(\d+)/i);
  const weekCode = wMatch ? ('W' + wMatch[1]) : 'Weekly';

  let target = null;
  for (let i = 0; i < tables.length; i++) {
    const t = tables[i];
    if (t.length > 1) {
      const headerText = t[0].map(function (c) { return c.text; }).join(' ').toLowerCase();
      if (headerText.indexOf('วัน') !== -1 || headerText.indexOf('ภาระงาน') !== -1 ||
          headerText.indexOf('am_vol') !== -1 || headerText.indexOf('am_work') !== -1) {
        target = t; break;
      }
    }
  }
  if (!target && tables.length) target = tables[0];

  const schedule = [];
  if (target) {
    const col = mapWeeklyColumns_(target[0].map(function (c) { return c.text; }));
    const cellAt = function (row, idx) { return idx >= 0 && idx < row.length ? cleanDocValue_(row[idx].text) : ''; };
    for (let r = 1; r < target.length; r++) {
      const row = target[r];
      if (row.length < 8) continue;
      const dayLabel = cellAt(row, col.day);
      const dm = dayLabel.match(/(\d{4}-\d{2}-\d{2})/);
      const iso = dm ? normalizeIsoDate_(dm[1], warnings, weekCode + '.date') : '';
      let isWeekend = false;
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        const dow = parseUtcYmd_(iso).getUTCDay();
        isWeekend = dow === 0 || dow === 6;
      } else {
        isWeekend = dayLabel.indexOf('สุดสัปดาห์') !== -1 || dayLabel.indexOf('เสาร์') !== -1 || dayLabel.indexOf('อาทิตย์') !== -1 || r >= 6;
      }

      let amWork = cellAt(row, col.am_work);
      if (!amWork || amWork === '-') amWork = isWeekend ? 'วันหยุดสุดสัปดาห์' : '-';
      let pmWork = cellAt(row, col.pm_work);
      if (!pmWork || pmWork === '-') pmWork = isWeekend ? 'วันหยุดสุดสัปดาห์' : '-';

      const otText = cellAt(row, col.overtime) || 'ไม่มี';
      let otVol = '-';
      if (otText !== 'ไม่มี' && otText !== '-') {
        const unitMatch = otText.match(/(\d+)\s*(?:ราย|เคส)/);
        if (unitMatch) {
          otVol = unitMatch[1];
        } else {
          const withoutTimes = otText.replace(/\b\d{1,2}[:.]\d{2}(?:\s*[-–—]\s*\d{1,2}[:.]\d{2})?/g, ' ');
          const bareNum = withoutTimes.match(/\b(\d+)\b/);
          otVol = bareNum ? bareNum[1] : '-';
        }
      }

      const hwPal = cellAt(row, col.hw_pal);
      const hwParts = hwPal ? hwPal.split('/').map(function (s) { return s.trim(); }) : [];
      const ctx = weekCode + '[' + (iso || r) + ']';

      const item = {
        date: iso,
        day_label: dayLabel,
        short_day: formatShortThaiDay_(dayLabel, iso),
        am_work: amWork,
        am_volume: normalizeVolume_(cellAt(row, col.am_vol), '-', warnings, ctx + '.am_volume'),
        pm_work: pmWork,
        pm_volume: normalizeVolume_(cellAt(row, col.pm_vol), '-', warnings, ctx + '.pm_volume'),
        overtime: otText,
        ot_volume: otVol,
        total: normalizeVolume_(cellAt(row, col.total), '-', warnings, ctx + '.total'),
        issue_action: cellAt(row, col.issue) || '-',
        doc_url: docUrl
      };
      if (hwParts.length) {
        item.home_ward = normalizeYesNo_(hwParts[0], 'N');
        item.palliative = normalizeYesNo_(hwParts[1], 'N');
      }
      schedule.push(item);
    }
  }

  if (!schedule.length && warnings) {
    warnings.push('ไม่พบตารางรายวันในไฟล์ Weekly: ' + title);
  }

  let rangeShort = '';
  const rangeMatch = fullText.match(/ระหว่างวันที่\s*([^)\n|]+)/) || fullText.match(/สัปดาห์ที่\s*\d+\s*\(([^)\n]+)\)/);
  if (rangeMatch) rangeShort = toShortThaiDateRange_(rangeMatch[1]);

  const meta = {
    week_code: weekCode,
    week_num: weekCode,
    doc_id: docId,
    doc_title: title,
    doc_url: docUrl,
    date_range: rangeShort,
    date_range_short: rangeShort,
    header_title: 'สัปดาห์นี้ (' + weekCode + (rangeShort ? ': ' + rangeShort : '') + ')'
  };

  let summary3x3 = null;
  if (/3\s*(?:Bottlenecks|ปัญหาคอขวด)/i.test(fullText) && /3\s*(?:Systems?\s*Wins|ผลงานการพัฒนาระบบ|ความก้าวหน้า)/i.test(fullText)) {
    summary3x3 = parse3x3FromText_(fullText, title, meta);
  }
  return { meta: meta, schedule: schedule, summary3x3: summary3x3 };
}

function parse3x3FromText_(text, docTitle, meta) {
  const findHeading = function (re, fromIdx) {
    const slice = text.substring(fromIdx || 0);
    const m = slice.match(re);
    if (!m) return null;
    const absStart = (fromIdx || 0) + m.index;
    return { start: absStart, bodyStart: absStart + m[0].length };
  };

  const bHead = findHeading(/^#{0,3}\s*3\s*(?:Bottlenecks|ปัญหาคอขวด)[^\n]*$/im, 0);
  const wHead = findHeading(/^#{0,3}\s*3\s*(?:Systems?\s*Wins|ผลงานการพัฒนาระบบ|ความก้าวหน้า)[^\n]*$/im, bHead ? bHead.bodyStart : 0);
  const aHead = findHeading(/^#{0,3}\s*3\s*(?:Next\s*Actions|สิ่งที่ต้องดำเนินการ|ก้าวถัดไป)[^\n]*$/im, wHead ? wHead.bodyStart : 0);
  const endHead = findHeading(/^เอกสารนี้จัดทำ/m, aHead ? aHead.bodyStart : 0);

  const parseRange = function (startObj, endObj) {
    if (!startObj) return [];
    const endIdx = endObj ? endObj.start : text.length;
    if (startObj.bodyStart >= endIdx) return [];
    const sub = text.substring(startObj.bodyStart, endIdx);
    const items = [];
    sub.split('\n').forEach(function (rawLine) {
      const line = rawLine.trim();
      if (!line || /^(?:#{1,3}\s*)?3\s*(?:Bottlenecks|Systems?\s*Wins|Next\s*Actions|ปัญหาคอขวด|ผลงาน|ความก้าวหน้า|สิ่งที่ต้องดำเนินการ|ก้าวถัดไป)/i.test(line)) return;
      const raw = line.replace(/^(\d+[.)]\s*|[-•✦▸]\s*)+/, '').trim();
      if (raw.length < 4 || raw === '-' || /^\(.*\)$/.test(raw) || raw.indexOf('รอประมวลผล') !== -1 || raw.indexOf('รอสรุป') !== -1) return;
      const colonIdx = raw.indexOf(':');
      if (colonIdx !== -1) {
        items.push({ title: raw.substring(0, colonIdx).replace(/\*/g, '').trim(), desc: raw.substring(colonIdx + 1).replace(/\*/g, '').trim() });
      } else if (raw.length >= 4) {
        items.push({ title: raw.replace(/\*/g, '').trim(), desc: '' });
      }
    });
    return items.slice(0, 3);
  };

  return {
    week_code: meta ? meta.week_code : '',
    doc_url: meta ? meta.doc_url : '',
    title: 'สรุปประเด็นสำคัญประจำสัปดาห์แบบ 3x3 (The 3x3 Core Summary)',
    subtitle: docTitle + ' • สังเคราะห์จาก Living Weekly File',
    bottlenecks: parseRange(bHead, wHead),
    wins: parseRange(wHead, aHead),
    actions: parseRange(aHead, endHead)
  };
}

/* ============================================================================
 * MERGE WITH BASE HISTORY & GUARDRAILS
 * ========================================================================== */

function readBaseJson_() {
  try {
    return JSON.parse(DriveApp.getFileById(BASE_JSON_FILE_ID).getBlob().getDataAsString('UTF-8'));
  } catch (e) {
    Logger.log('อ่าน 00_MASTER_DATA_BASE.json ไม่สำเร็จ: ' + e);
    return { config: {}, brief_log: [], note_inbox: [] };
  }
}

/** รวม base + live โดยใช้ key เดียวกัน (live ทับ base) แล้วเรียงตาม key */
function mergeByKey_(baseRows, liveRows, key) {
  const map = {};
  const order = [];
  const noKey = [];
  (baseRows || []).concat(liveRows || []).forEach(function (row) {
    const k = row && row[key];
    if (!k) { noKey.push(row); return; }
    if (!(k in map)) order.push(k);
    map[k] = row;
  });
  order.sort();
  return order.map(function (k) { return map[k]; }).concat(noKey);
}

/** คีย์เฉพาะสำหรับจับคู่ note_inbox เพื่อทำ upsert: ใช้ Drive/Docs File ID → URL → source_file|captured */
function noteMergeKey_(row) {
  if (!row) return '';
  const url = cleanDocValue_(row.doc_url);
  if (!isPlaceholder_(url)) {
    const driveMatch = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (driveMatch) return 'id:' + driveMatch[1];
    if (/^https?:\/\//i.test(url)) return 'url:' + url;
  }
  const fn = cleanDocValue_(row.source_file || row.file_name);
  const cap = cleanDocValue_(row.captured);
  return fn ? ('file:' + fn + (cap ? '|' + cap : '')) : '';
}

function inferDriveNoteOrigin_(name, mime) {
  const n = String(name || '');
  const m = String(mime || '');
  if (/notability/i.test(n)) return 'notability';
  if (/(?:^|[^a-zA-Z0-9])(?:cpg|guideline|protocol)(?:[^a-zA-Z0-9]|$)|แนวทางเวชปฏิบัติ/i.test(n)) return 'literature';
  if (/slide|lecture|ppt/i.test(n) || /presentation/i.test(m)) return 'lecture';
  if (/pdf/i.test(m) || /\.pdf$/i.test(n)) return 'pdf';
  return 'drive';
}

function scanReferenceDriveNotes_(deadlineMs, warnings) {
  let refRoot;
  try {
    refRoot = DriveApp.getFolderById(REFERENCE_FOLDER_ID);
  } catch (e) {
    return null;
  }
  if (!refRoot || typeof refRoot.getFolders !== 'function') return null;

  const notes = [];
  const sigPairs = [];
  const seenIds = Object.create(null);
  let catCount = 0;

  try {
    const catIter = refRoot.getFolders();
    const visitFolder = function (folder, catName, depth) {
      if (notes.length >= REF_SCAN_MAX_FILES || (deadlineMs && Date.now() >= deadlineMs)) return;
      if (typeof folder.getFiles === 'function') {
        const fIter = folder.getFiles();
        while (fIter.hasNext() && notes.length < REF_SCAN_MAX_FILES) {
          if (deadlineMs && Date.now() >= deadlineMs) break;
          const f = fIter.next();
          if (!f || (f.isTrashed && f.isTrashed())) continue;
          const mime = f.getMimeType ? String(f.getMimeType() || '') : '';
          if (mime === 'application/vnd.google-apps.folder') continue;
          const id = f.getId ? String(f.getId() || '') : '';
          if (!id || seenIds[id]) continue;
          seenIds[id] = true;
          const name = String(f.getName ? f.getName() : '').trim() || 'Untitled';
          const dt = (f.getDateCreated && f.getDateCreated()) || (f.getLastUpdated && f.getLastUpdated()) || new Date();
          const captured = Utilities.formatDate(dt, TZ, 'yyyy-MM-dd');
          notes.push({
            captured: captured,
            source_file: name,
            origin: inferDriveNoteOrigin_(name, mime),
            topic: '-',
            processed: 'Y',
            links_to: catName,
            doc_url: 'https://drive.google.com/file/d/' + id + '/view?usp=drivesdk',
            mime_type: mime,
            auto_indexed: true,
            in_reference: true
          });
          sigPairs.push(id + ':' + catName + ':' + name);
        }
      }
      if (depth < 1 && typeof folder.getFolders === 'function') {
        const subIter = folder.getFolders();
        while (subIter.hasNext() && notes.length < REF_SCAN_MAX_FILES) {
          if (deadlineMs && Date.now() >= deadlineMs) break;
          const sub = subIter.next();
          if (!sub || (sub.isTrashed && sub.isTrashed())) continue;
          const subName = String(sub.getName ? sub.getName() : '').trim();
          if (!subName || subName.charAt(0) === '.') continue;
          visitFolder(sub, catName, depth + 1);
        }
      }
    };

    while (catIter.hasNext() && notes.length < REF_SCAN_MAX_FILES) {
      if (deadlineMs && Date.now() >= deadlineMs) break;
      const catFolder = catIter.next();
      if (!catFolder || (catFolder.isTrashed && catFolder.isTrashed())) continue;
      const catName = String(catFolder.getName ? catFolder.getName() : '').trim();
      if (!catName || catName.charAt(0) === '.') continue;
      catCount++;
      visitFolder(catFolder, catName, 0);
    }
  } catch (e) {
    if (warnings) warnings.push('สแกนโฟลเดอร์ 05_Reference ไม่สำเร็จ: ' + truncate_(e && e.message || e, 100));
    return null;
  }

  sigPairs.sort();
  return {
    notes: notes,
    categories: catCount,
    sig: sha256Hex_(sigPairs.join('\n')).slice(0, 16)
  };
}

function scanInboxPending_(deadlineMs) {
  let inboxRoot;
  try {
    inboxRoot = DriveApp.getFolderById(INBOX_NOTES_FOLDER_ID);
  } catch (e) {
    return null;
  }
  if (!inboxRoot || typeof inboxRoot.getFiles !== 'function') return null;

  let count = 0;
  const sample = [];
  const ids = [];

  try {
    const walk = function (folder, relPath, depth) {
      if (count >= INBOX_SCAN_MAX_FILES || (deadlineMs && Date.now() >= deadlineMs)) return;
      if (typeof folder.getFiles === 'function') {
        const fIter = folder.getFiles();
        while (fIter.hasNext() && count < INBOX_SCAN_MAX_FILES) {
          if (deadlineMs && Date.now() >= deadlineMs) break;
          const f = fIter.next();
          if (!f || (f.isTrashed && f.isTrashed())) continue;
          const mime = f.getMimeType ? String(f.getMimeType() || '') : '';
          if (mime === 'application/vnd.google-apps.folder') continue;
          const id = f.getId ? String(f.getId() || '') : '';
          if (!id) continue;
          count++;
          ids.push(id);
          if (sample.length < 10) {
            sample.push({
              id: id,
              name: String(f.getName ? f.getName() : '').trim() || 'Untitled',
              folder: relPath,
              mime_type: mime,
              updated: fileUpdatedIso_(f),
              url: 'https://drive.google.com/file/d/' + id + '/view?usp=drivesdk'
            });
          }
        }
      }
      if (depth < 4 && typeof folder.getFolders === 'function') {
        const subIter = folder.getFolders();
        while (subIter.hasNext() && count < INBOX_SCAN_MAX_FILES) {
          if (deadlineMs && Date.now() >= deadlineMs) break;
          const sub = subIter.next();
          if (!sub || (sub.isTrashed && sub.isTrashed())) continue;
          const subName = String(sub.getName ? sub.getName() : '').trim();
          if (!subName || subName.charAt(0) === '.') continue;
          walk(sub, relPath ? (relPath + '/' + subName) : subName, depth + 1);
        }
      }
    };
    walk(inboxRoot, '', 0);
  } catch (e) {
    Logger.log('หมายเหตุ: สแกน 04_Inbox-Notes ไม่สำเร็จ: ' + e);
    return null;
  }

  ids.sort();
  return {
    count: count,
    scanned_at: nowBangkok_(),
    folder_url: 'https://drive.google.com/drive/folders/' + INBOX_NOTES_FOLDER_ID,
    sample: sample.slice(0, 10),
    sig: sha256Hex_(ids.join(',')).slice(0, 12)
  };
}

/** อัปเดตฟิลด์ของโน้ตที่มีอยู่แล้วด้วยค่าที่ไม่ว่าง/ไม่ใช่ placeholder จากแถวใหม่ */
function upsertNoteFields_(target, incoming) {
  const out = Object.assign({}, target);
  ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'].forEach(function (k) {
    if (incoming && !isPlaceholder_(incoming[k])) out[k] = incoming[k];
  });
  return out;
}

/** รวม note_inbox แบบ doc_url-keyed upsert: auto-ref + live (ล่าสุดก่อน) + remote + base (คงประวัติ base เดิมทั้งหมด) */
function mergeNotes_(baseNotes, liveNotes, remoteNotes, refDriveNotes) {
  const baseOut = (baseNotes || []).map(function (n) { return Object.assign({}, n); });
  const keyToBaseIdx = Object.create(null);
  baseOut.forEach(function (n, idx) {
    const k = noteMergeKey_(n);
    if (k && !(k in keyToBaseIdx)) keyToBaseIdx[k] = idx;
  });

  const hasRefScan = Array.isArray(refDriveNotes);
  const refMap = Object.create(null);
  if (hasRefScan) {
    refDriveNotes.forEach(function (rn) {
      const k = noteMergeKey_(rn);
      if (k && !(k in refMap)) refMap[k] = rn;
    });
  }

  const fromRemote = [];
  const keyToRemoteIdx = Object.create(null);
  (remoteNotes || []).forEach(function (r) {
    if (!r) return;
    const nr = normalizeNoteRow_(r);
    const k = noteMergeKey_(nr);
    if (hasRefScan && nr.auto_indexed === true && (!k || !(k in refMap))) return;
    if (k && ((k in keyToBaseIdx) || (k in keyToRemoteIdx))) return;
    if (k) keyToRemoteIdx[k] = fromRemote.length;
    fromRemote.push(nr);
  });

  const live = (liveNotes || []).map(function (n, i) { return { n: n, i: i }; });
  live.sort(function (a, b) {
    const ca = a.n.captured || '';
    const cb = b.n.captured || '';
    if (ca !== cb) return ca < cb ? 1 : -1;
    return b.i - a.i;
  });

  const fresh = [];
  const seenLive = Object.create(null);
  live.forEach(function (x) {
    const k = noteMergeKey_(x.n);
    if (k && (k in keyToBaseIdx)) {
      if (!seenLive[k]) {
        seenLive[k] = true;
        baseOut[keyToBaseIdx[k]] = upsertNoteFields_(baseOut[keyToBaseIdx[k]], x.n);
      }
      return;
    }
    if (k && (k in keyToRemoteIdx)) {
      if (!seenLive[k]) {
        seenLive[k] = true;
        fromRemote[keyToRemoteIdx[k]] = upsertNoteFields_(fromRemote[keyToRemoteIdx[k]], x.n);
      }
      return;
    }
    if (k) {
      if (seenLive[k]) return;
      seenLive[k] = true;
    }
    fresh.push(x.n);
  });

  const merged = fresh.concat(fromRemote, baseOut);
  if (!hasRefScan) return merged;

  const mergedByKey = Object.create(null);
  merged.forEach(function (item, idx) {
    const k = noteMergeKey_(item);
    if (k && !(k in mergedByKey)) mergedByKey[k] = idx;
  });

  const autoNew = [];
  const seenRef = Object.create(null);
  refDriveNotes.forEach(function (rn) {
    const k = noteMergeKey_(rn);
    if (!k || seenRef[k]) return;
    seenRef[k] = true;
    if (k in mergedByKey) {
      const existing = Object.assign({}, merged[mergedByKey[k]]);
      existing.links_to = rn.links_to;
      existing.processed = 'Y';
      if (rn.source_file) existing.source_file = rn.source_file;
      if (rn.mime_type) existing.mime_type = rn.mime_type;
      existing.in_reference = true;
      if (isPlaceholder_(existing.captured) && rn.captured) existing.captured = rn.captured;
      if (isPlaceholder_(existing.origin) && rn.origin) existing.origin = rn.origin;
      merged[mergedByKey[k]] = existing;
    } else {
      autoNew.push(Object.assign({}, rn, { auto_indexed: true, in_reference: true }));
    }
  });

  autoNew.sort(function (a, b) {
    const ca = a.captured || '';
    const cb = b.captured || '';
    if (ca !== cb) return ca < cb ? 1 : -1;
    return String(a.source_file || '').localeCompare(String(b.source_file || ''));
  });

  return autoNew.concat(merged);
}

function buildPayload_(base, live, weekly, remote, driveExtra) {
  const pick = function (liveRows, baseRows) { return (liveRows && liveRows.length) ? liveRows : (baseRows || []); };
  const refNotes = (driveExtra && Array.isArray(driveExtra.refNotes)) ? driveExtra.refNotes : null;
  const payload = {
    metadata: {
      title: '00_MASTER_DATA (Second Brain Master Database)',
      owner: 'นพ.ธนวิชญ์',
      last_updated: nowBangkok_(),
      schema_version: SCHEMA_VERSION,
      architecture: 'Private Google Drive + Authenticated Apps Script',
      links: {
        master_doc: 'https://docs.google.com/document/d/' + MASTER_DB_DOC_ID + '/edit',
        weekly_folder: 'https://drive.google.com/drive/folders/' + WEEKLY_FOLDER_ID,
        index_folder: 'https://drive.google.com/drive/folders/' + INDEX_FOLDER_ID,
        inbox_folder: 'https://drive.google.com/drive/folders/' + INBOX_NOTES_FOLDER_ID,
        reference_folder: 'https://drive.google.com/drive/folders/' + REFERENCE_FOLDER_ID
      }
    },
    config: base.config || {},
    brief_log: mergeByKey_(base.brief_log, live.brief_log, 'date'),
    project_board: pick(live.project_board, base.project_board),
    stock_master: pick(live.stock_master, base.stock_master),
    watchlist: pick(live.watchlist, base.watchlist),
    note_inbox: mergeNotes_(base.note_inbox, live.note_inbox_recent, remote && remote.note_inbox, refNotes),
    email_digest: live.email_digest || []
  };

  if (driveExtra && driveExtra.inboxPending) {
    payload.metadata.inbox_pending = {
      count: driveExtra.inboxPending.count,
      scanned_at: driveExtra.inboxPending.scanned_at,
      folder_url: driveExtra.inboxPending.folder_url,
      sample: driveExtra.inboxPending.sample
    };
  }

  if (weekly && weekly.meta) {
    payload.weekly_meta = weekly.meta;
    payload.weekly_doc_url = weekly.meta.doc_url || '';
  }
  if (weekly && weekly.schedule && weekly.schedule.length) payload.weekly_living_schedule = weekly.schedule;
  if (weekly && weekly.summary3x3) payload.weekly_summary_3x3 = weekly.summary3x3;

  // คีย์เดิม (w42_*) ยังคงไว้เพื่อความเข้ากันได้กับหน้าเว็บเวอร์ชันเก่า
  if (payload.weekly_doc_url) payload.w42_doc_url = payload.weekly_doc_url;
  if (payload.weekly_living_schedule) payload.w42_living_schedule = payload.weekly_living_schedule;
  if (payload.weekly_summary_3x3) payload.w42_summary_3x3 = payload.weekly_summary_3x3;
  return payload;
}

/** กัน Push ข้อมูลที่ผิดปกติ หรือตารางหลักลดฮวบผิดปกติ ขึ้นไปทับข้อมูลดีบน GitHub */
function validatePayload_(payload, live, opts, prevStatus, warnings) {
  const problems = [];
  if (!live.brief_log.length) problems.push('ไม่พบตาราง BRIEF_LOG ใน 00_MASTER_LOG_DB');
  if (!payload.project_board.length) problems.push('ไม่พบ PROJECT_BOARD');
  if (live.table_count < 3) problems.push('พบตารางที่รู้จักเพียง ' + live.table_count + ' ตาราง');

  if (!(opts && opts.skipGuardrail) && prevStatus && prevStatus.status === 'ok' && prevStatus.counts) {
    ['brief_log', 'project_board', 'stock_master', 'watchlist', 'note_inbox'].forEach(function (k) {
      const prevCount = Number(prevStatus.counts[k] || 0);
      const curCount = (payload[k] || []).length;
      if (prevCount >= 3 && curCount === 0) {
        problems.push('พบความผิดปกติ: ' + k + ' ลดฮวบจาก ' + prevCount + ' เหลือ 0 — ยกเลิกการ Push เพื่อป้องกันข้อมูลเสียหาย (หากตั้งใจลบจริงให้รัน forceSyncBypassGuardrail)');
      } else if (prevCount >= 10 && curCount < Math.floor(prevCount * 0.5)) {
        problems.push('พบความผิดปกติ: ' + k + ' ลดฮวบจาก ' + prevCount + ' เหลือ ' + curCount + ' — ยกเลิกการ Push เพื่อป้องกันข้อมูลเสียหาย (หากตั้งใจลบจริงให้รัน forceSyncBypassGuardrail)');
      }
    });
  }

  if (!payload.email_digest.length && warnings) {
    warnings.push('ไม่พบรายการอีเมลล่าสุดใน EMAIL_DIGEST (อาจยังไม่ได้รันสรุปอีเมลวันนี้)');
  }

  if (problems.length) throw new Error('ข้อมูลไม่ผ่านการตรวจสอบ: ' + problems.join('; '));
}

function countsOf_(p) {
  return {
    brief_log: p.brief_log.length,
    project_board: p.project_board.length,
    stock_master: p.stock_master.length,
    watchlist: p.watchlist.length,
    note_inbox: p.note_inbox.length,
    email_digest: p.email_digest.length,
    weekly_days: (p.weekly_living_schedule || []).length
  };
}

/* ============================================================================
 * LEVEL 2A: DEDICATED EMAIL DIGEST DOC
 * ========================================================================== */

/** สร้างเอกสาร 00_EMAIL_DIGEST_LATEST ในโฟลเดอร์ 00_Index (รันซ้ำได้ ไม่สร้างซ้ำ) */
function initEmailDigestDoc() {
  const props = PropertiesService.getScriptProperties();
  const existing = resolveEmailDigestFile_(props);
  if (existing) {
    const info = { created: false, id: existing.getId(), name: existing.getName(), url: existing.getUrl() };
    Logger.log('พบเอกสาร Email Digest อยู่แล้ว: ' + JSON.stringify(info));
    return info;
  }

  const doc = DocumentApp.create(EMAIL_DIGEST_DOC_NAME);
  const body = doc.getBody();
  body.clear();
  body.appendParagraph(EMAIL_DIGEST_DOC_NAME + ' — บันทึกสรุปอีเมลประจำวัน (เฉพาะรอบล่าสุด)').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph('เอกสารนี้ใช้เก็บตาราง EMAIL_DIGEST_LOG แบบเขียนทับรายวัน แยกจาก 00_MASTER_LOG_DB เพื่อป้องกันการแก้ไขพลาดกระทบฐานข้อมูลหลัก');
  body.appendTable([[
    'thread_id', 'date', 'time', 'digest_batch', 'category', 'sender', 'subject', 'summary', 'gmail_url'
  ]]);
  doc.saveAndClose();

  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(DriveApp.getFolderById(INDEX_FOLDER_ID));
  props.setProperty(PROP_EMAIL_DOC_ID, doc.getId());

  const out = { created: true, id: doc.getId(), name: EMAIL_DIGEST_DOC_NAME, url: doc.getUrl() };
  Logger.log('สร้างเอกสาร Email Digest ใหม่สำเร็จ: ' + JSON.stringify(out));
  Logger.log('นำ ID นี้ไปใส่ใน prompt สรุปอีเมลประจำวัน (prompts/06_daily_email_digest.txt): ' + out.id);
  return out;
}

/* ============================================================================
 * LEVEL 2B: AUTOMATIC MONDAY WEEKLY WORK DOC GENERATOR
 * ========================================================================== */

function parseUtcYmd_(ymd) {
  const p = String(ymd).split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
}

function formatUtcYmd_(dt) {
  return dt.getUTCFullYear() + '-' + pad2_(dt.getUTCMonth() + 1) + '-' + pad2_(dt.getUTCDate());
}

function addUtcDays_(dt, n) {
  return new Date(dt.getTime() + n * 86400000);
}

function getMondayOfWeek_(utcDate) {
  const day = utcDate.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addUtcDays_(utcDate, diff);
}

function getIsoWeekInfo_(mondayUtc) {
  const thu = addUtcDays_(mondayUtc, 3);
  const isoYear = thu.getUTCFullYear();
  const jan1 = new Date(Date.UTC(isoYear, 0, 1));
  const dayOfYear = Math.floor((thu.getTime() - jan1.getTime()) / 86400000);
  const weekNum = Math.floor(dayOfYear / 7) + 1;
  const weekCode = 'W' + pad2_(weekNum);
  const fri = addUtcDays_(mondayUtc, 4);
  const sun = addUtcDays_(mondayUtc, 6);
  const fridayIso = formatUtcYmd_(fri);

  const d1 = mondayUtc.getUTCDate();
  const m1 = mondayUtc.getUTCMonth();
  const y1 = mondayUtc.getUTCFullYear() + 543;
  const d2 = sun.getUTCDate();
  const m2 = sun.getUTCMonth();
  const y2 = sun.getUTCFullYear() + 543;

  let rangeThai;
  if (y1 === y2 && m1 === m2) {
    rangeThai = d1 + ' – ' + d2 + ' ' + THAI_MONTHS_FULL[m2] + ' ' + y2;
  } else if (y1 === y2) {
    rangeThai = d1 + ' ' + THAI_MONTHS_FULL[m1] + ' – ' + d2 + ' ' + THAI_MONTHS_FULL[m2] + ' ' + y2;
  } else {
    rangeThai = d1 + ' ' + THAI_MONTHS_FULL[m1] + ' ' + y1 + ' – ' + d2 + ' ' + THAI_MONTHS_FULL[m2] + ' ' + y2;
  }

  return {
    weekNum: weekNum,
    weekCode: weekCode,
    fridayIso: fridayIso,
    sundayIso: formatUtcYmd_(sun),
    fileName: fridayIso + '_SYS_Weekly-Work-' + weekCode,
    rangeThai: rangeThai
  };
}

function formatThaiFullDayLabel_(utcDate) {
  const iso = formatUtcYmd_(utcDate);
  const yBe = utcDate.getUTCFullYear() + 543;
  return THAI_DAYS_FULL[utcDate.getUTCDay()] + ' ' + utcDate.getUTCDate() + ' ' +
    THAI_MONTHS_SHORT[utcDate.getUTCMonth()] + ' ' + yBe + ' (' + iso + ')';
}

function readCalendarWeek_(mondayUtc) {
  const byDate = {};
  for (let i = 0; i < 7; i++) {
    byDate[formatUtcYmd_(addUtcDays_(mondayUtc, i))] = {
      holiday: '', leave: '', am: [], pm: [], ot: [], evening: [], home_ward: false, palliative: false
    };
  }
  if (typeof CalendarApp === 'undefined') return byDate;

  const monIso = formatUtcYmd_(mondayUtc);
  const nextMonIso = formatUtcYmd_(addUtcDays_(mondayUtc, 7));
  const start = new Date(monIso + 'T00:00:00+07:00');
  const end = new Date(nextMonIso + 'T00:00:00+07:00');

  CALENDAR_NAMES.forEach(function (calName) {
    try {
      const cals = CalendarApp.getCalendarsByName(calName);
      if (!cals || !cals.length) return;
      const events = cals[0].getEvents(start, end);
      events.forEach(function (ev) {
        const title = String(ev.getTitle() || '').trim();
        if (!title) return;
        if (ev.isAllDayEvent()) {
          const sDate = Utilities.formatDate(ev.getAllDayStartDate(), TZ, 'yyyy-MM-dd');
          const eDate = Utilities.formatDate(ev.getAllDayEndDate(), TZ, 'yyyy-MM-dd');
          Object.keys(byDate).forEach(function (d) {
            if (d >= sDate && d < eDate) {
              const slot = byDate[d];
              if (/หยุด|นักขัตฤกษ์|ชดเชย|รัฐธรรมนูญ|holiday/i.test(title)) slot.holiday = slot.holiday ? slot.holiday : title;
              else if (/^ลา\b|ลาพัก|ลาป่วย|ลากิจ|เดินทาง|leave/i.test(title)) slot.leave = slot.leave ? slot.leave : title;
              else if (/home\s*ward/i.test(title)) slot.home_ward = true;
              else if (/palliative/i.test(title)) slot.palliative = true;
              else slot.am.push(title);
            }
          });
        } else {
          const st = ev.getStartTime();
          const en = ev.getEndTime();
          const d = Utilities.formatDate(st, TZ, 'yyyy-MM-dd');
          const slot = byDate[d];
          if (!slot) return;
          const hh = Number(Utilities.formatDate(st, TZ, 'HH'));
          const hhmmStart = Utilities.formatDate(st, TZ, 'HH:mm');
          const hhmmEnd = Utilities.formatDate(en, TZ, 'HH:mm');
          if (/home\s*ward/i.test(title)) slot.home_ward = true;
          if (/palliative/i.test(title)) slot.palliative = true;
          if (/opd\s*นอกเวลา|เวรนอกเวลา|overtime/i.test(title) && hh >= 16) {
            slot.ot.push(title);
          } else if (hh < 12) {
            slot.am.push(title);
          } else if (hh < 17) {
            slot.pm.push(title);
          } else {
            slot.evening.push(title + ' (' + hhmmStart + '–' + hhmmEnd + ')');
          }
        }
      });
    } catch (e) {
      Logger.log('อ่าน Calendar "' + calName + '" ไม่สำเร็จ: ' + e);
    }
  });
  return byDate;
}

function normalizeDutyTitle_(headerName) {
  const h = String(headerName || '').trim();
  if (/^ลง\s*รพ\.?สต\.?$/i.test(h)) return 'รพ.สต.';
  if (/^PCU\s*รพ\.สท\.?$/i.test(h)) return 'PCU รพ.สท. (OPD Fammed)';
  return h;
}

/** อ่านตารางงานจาก Google Sheet (Priority 2) — รองรับสัปดาห์ที่ข้ามเดือน */
function readScheduleSheetWeek_(mondayUtc) {
  const byDate = {};
  for (let i = 0; i < 7; i++) {
    byDate[formatUtcYmd_(addUtcDays_(mondayUtc, i))] = {
      am: [], pm: [], leave: false, home_ward: false, palliative: false
    };
  }
  if (typeof SpreadsheetApp === 'undefined') return byDate;

  const props = (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties)
    ? PropertiesService.getScriptProperties()
    : null;
  const ssCache = {};
  const sheetMapCache = {};
  const gridCache = {};
  const missingLogged = {};

  for (let i = 0; i < 7; i++) {
    const dt = addUtcDays_(mondayUtc, i);
    const iso = formatUtcYmd_(dt);
    const beYear = dt.getUTCFullYear() + 543;
    const key = THAI_MONTHS_SHORT[dt.getUTCMonth()] + String(beYear).slice(-2);
    const propKey = 'SCHEDULE_SHEET_ID_' + beYear;
    const sheetId = (props && props.getProperty(propKey)) || SCHEDULE_SHEET_ID;

    if (!(sheetId in ssCache)) {
      try {
        const ss = SpreadsheetApp.openById(sheetId);
        ssCache[sheetId] = ss;
        const map = {};
        ss.getSheets().forEach(function (sh) {
          map[sh.getName().replace(/\s+/g, '')] = sh;
        });
        sheetMapCache[sheetId] = map;
      } catch (e) {
        Logger.log('เปิดชีตตารางงาน (' + sheetId + ') ไม่สำเร็จ: ' + e);
        ssCache[sheetId] = null;
        sheetMapCache[sheetId] = {};
      }
    }

    const sh = sheetMapCache[sheetId][key];
    if (!sh) {
      if (!missingLogged[key]) {
        missingLogged[key] = true;
        Logger.log('ไม่พบแท็บ "' + key + '" ในชีตตารางงาน (ตรวจสอบ ' + propKey + ')');
      }
      continue;
    }

    const gKey = sheetId + ':' + key;
    if (!gridCache[gKey]) gridCache[gKey] = parseScheduleGrid_(sh.getDataRange().getDisplayValues());
    const parsed = gridCache[gKey];
    const row = parsed.rowsByDay[dt.getUTCDate()];
    if (!row) continue;

    parsed.dutyCols.forEach(function (dc) {
      const cell = String(row[dc.col] || '').trim();
      if (!cell || cell.indexOf(DOCTOR_NAME_MATCH) === -1) return;
      const slot = byDate[iso];
      if (/ลา|เรียน/.test(dc.name)) { slot.leave = true; return; }
      if (/home\s*ward/i.test(dc.name)) { slot.home_ward = true; return; }
      if (/ipd\s*palliative/i.test(dc.name)) { slot.palliative = true; return; }
      const label = normalizeDutyTitle_(dc.name);
      if (dc.period === 'am') slot.am.push(label);
      else if (dc.period === 'pm') slot.pm.push(label);
      else slot.am.push(label);
    });
  }
  return byDate;
}

function parseScheduleGrid_(values) {
  let headerRow = -1;
  let dayCol = 1;
  for (let r = 0; r < Math.min(values.length, 10); r++) {
    for (let c = 0; c < Math.min(values[r].length, 4); c++) {
      if (String(values[r][c] || '').trim() === 'วัน') {
        headerRow = r;
        dayCol = c;
        break;
      }
    }
    if (headerRow !== -1) break;
  }
  if (headerRow === -1) return { dutyCols: [], rowsByDay: {} };

  const periodRow = headerRow > 0 ? values[headerRow - 1] : [];
  const headers = values[headerRow];
  const dutyCols = [];
  let curPeriod = 'am';
  for (let c = dayCol + 2; c < headers.length; c++) {
    const h = String(headers[c] || '').trim();
    if (/รายชื่อแพทย์|รวมทั้งหมด|วัน/.test(h)) break;
    const p = String(periodRow[c] || '').trim();
    if (/เช้า/.test(p)) curPeriod = 'am';
    else if (/บ่าย/.test(p)) curPeriod = 'pm';
    else if (/all\s*day/i.test(p)) curPeriod = 'all';
    if (!h) continue;
    dutyCols.push({ col: c, name: h, period: curPeriod });
  }

  const rowsByDay = {};
  for (let r = headerRow + 1; r < values.length; r++) {
    const rawDay = String(values[r][dayCol] || '').trim();
    if (!/^\d+(?:\.0+)?$/.test(rawDay)) continue;
    const dayNum = Math.floor(Number(rawDay));
    if (dayNum >= 1 && dayNum <= 31 && !(dayNum in rowsByDay)) rowsByDay[dayNum] = values[r];
  }
  return { dutyCols: dutyCols, rowsByDay: rowsByDay };
}

function buildWeeklyDocPlan_(mondayUtc, calWeek, sheetWeek) {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const dt = addUtcDays_(mondayUtc, i);
    const iso = formatUtcYmd_(dt);
    const isWeekend = (dt.getUTCDay() === 0 || dt.getUTCDay() === 6);
    const cal = (calWeek && calWeek[iso]) || { holiday: '', leave: '', am: [], pm: [], ot: [], evening: [], home_ward: false, palliative: false };
    const sh = (sheetWeek && sheetWeek[iso]) || { am: [], pm: [], leave: false, home_ward: false, palliative: false };

    const hw = Boolean(cal.home_ward || sh.home_ward);
    const pal = Boolean(cal.palliative || sh.palliative);
    const isHoliday = Boolean(cal.holiday);
    const isLeave = !isHoliday && Boolean(cal.leave || sh.leave);

    const amList = uniqueStrings_(cal.am.length ? cal.am : sh.am);
    const pmBase = uniqueStrings_(cal.pm.length ? cal.pm : sh.pm);
    const pmAll = pmBase.length ? pmBase : (isWeekend || isHoliday || isLeave ? [] : ['พัฒนางานระบบ']);
    const pmWithEve = uniqueStrings_(pmAll.concat(cal.evening || []));

    let amWork, pmWork, amVol, pmVol, issueAction;
    if (isHoliday) {
      amWork = cal.holiday;
      pmWork = cal.holiday;
      amVol = '-'; pmVol = '-';
      issueAction = '(รออัปเดต / วันหยุดนักขัตฤกษ์)';
    } else if (isLeave) {
      amWork = cal.leave || 'ลา';
      pmWork = cal.leave || 'ลา';
      amVol = '-'; pmVol = '-';
      issueAction = '(รออัปเดต / วันลา)';
    } else if (isWeekend && !amList.length && !hw && !pal) {
      amWork = 'วันหยุดสุดสัปดาห์';
      pmWork = 'วันหยุดสุดสัปดาห์';
      amVol = '-'; pmVol = '-';
      issueAction = '-';
    } else {
      amWork = amList.length ? amList.join(' / ') : (hw ? 'Home ward' : 'พัฒนางานระบบ');
      pmWork = pmWithEve.join(' / ') || (isWeekend ? 'วันหยุดสุดสัปดาห์' : 'พัฒนางานระบบ');
      amVol = '(รออัปเดต)';
      pmVol = (pmBase.length || !isWeekend) ? '(รออัปเดต)' : '-';
      issueAction = '(รออัปเดต)';
    }

    days.push({
      date: iso,
      day_label: formatThaiFullDayLabel_(dt),
      am_work: amWork,
      am_volume: amVol,
      pm_work: pmWork,
      pm_volume: pmVol,
      overtime: (cal.ot && cal.ot.length) ? cal.ot.join(' / ') : '-',
      total: '-',
      hw_pal: (hw ? 'Y' : 'N') + ' / ' + (pal ? 'Y' : 'N'),
      issue_action: issueAction
    });
  }
  return days;
}

function createWeeklyWorkDoc_(mondayUtc) {
  const info = getIsoWeekInfo_(mondayUtc);
  const q = "'" + WEEKLY_FOLDER_ID + "' in parents and trashed = false and " +
    "mimeType = 'application/vnd.google-apps.document' and title = '" + info.fileName + "'";
  const it = DriveApp.searchFiles(q);
  if (it.hasNext()) {
    const existing = it.next();
    const res = { created: false, id: existing.getId(), name: existing.getName(), url: existing.getUrl(), week_code: info.weekCode };
    Logger.log('พบไฟล์ Living Weekly อยู่แล้ว: ' + JSON.stringify(res));
    return res;
  }

  const calWeek = readCalendarWeek_(mondayUtc);
  const sheetWeek = readScheduleSheetWeek_(mondayUtc);
  const days = buildWeeklyDocPlan_(mondayUtc, calWeek, sheetWeek);

  const doc = DocumentApp.create(info.fileName);
  const body = doc.getBody();
  body.clear();
  body.appendParagraph(info.fileName).setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph('รายงานสรุปผลการปฏิบัติงานและการพัฒนาระบบปฐมภูมิประจำสัปดาห์ที่ ' + info.weekNum + ' (' + info.rangeThai + ')');

  body.appendParagraph('1. ข้อมูลภาระงานและสถิติผู้ป่วยประจำสัปดาห์ (Key Metrics)').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendListItem('ผู้ป่วยนอก / รพ.สต. ช่วงเช้า (am_volume สะสม): 0 ราย (รออัปเดต)');
  body.appendListItem('คลินิกเฉพาะทาง / บริการช่วงบ่าย (pm_volume สะสม): 0 ราย (รออัปเดต)');
  body.appendListItem('เวรตรวจนอกเวลา (ot_volume สะสม): 0 ราย (0.0%)');
  body.appendListItem('ยอดรวมผู้ป่วยสัปดาห์นี้: 0 ราย (รออัปเดต)');
  body.appendListItem('การดูแลผู้ป่วย Home Ward / Palliative: Home Ward: 0 เคส | Palliative: 0 เคส');
  body.appendListItem('จุดบริการและภารกิจหลักสัปดาห์นี้: (รอสรุปปิดสัปดาห์ที่ ' + info.weekNum + ')');

  body.appendParagraph('2. ตารางภาระงานและบันทึกประเด็นรายวัน (Daily Schedule & Clinical Log Table)').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  const tableData = [[
    'วัน / วันที่', 'งานเช้า (am_work)', 'ยอดเช้า (am_vol)', 'งานบ่าย (pm_work)', 'ยอดบ่าย (pm_vol)',
    'เวรนอกเวลา (overtime / ot_vol)', 'รวม (ราย)', 'Home Ward / Palliative', 'ปัญหาคอขวด (Issues) & การดำเนินการ (Actions)'
  ]];
  days.forEach(function (d) {
    tableData.push([d.day_label, d.am_work, d.am_volume, d.pm_work, d.pm_volume, d.overtime, d.total, d.hw_pal, d.issue_action]);
  });
  body.appendTable(tableData);

  body.appendParagraph('3. สรุปประเด็นสำคัญประจำสัปดาห์แบบ 3x3 (สรุปปิดสัปดาห์ที่ ' + info.weekNum + ')').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph('3 Bottlenecks (ปัญหาคอขวดและอุปสรรคหน้างาน)').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('1. (รอสรุปปิดสัปดาห์ที่ ' + info.weekNum + ')');
  body.appendParagraph('3 Systems Wins (ผลงานการพัฒนาระบบปฐมภูมิและความก้าวหน้า)').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('1. (รอสรุปปิดสัปดาห์ที่ ' + info.weekNum + ')');
  body.appendParagraph('3 Next Actions (สิ่งที่ต้องดำเนินการต่อในสัปดาห์ถัดไป)').setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph('1. (รอสรุปปิดสัปดาห์ที่ ' + info.weekNum + ')');
  doc.saveAndClose();

  DriveApp.getFileById(doc.getId()).moveTo(DriveApp.getFolderById(WEEKLY_FOLDER_ID));
  const out = { created: true, id: doc.getId(), name: info.fileName, url: doc.getUrl(), week_code: info.weekCode, days: days.length };
  Logger.log('สร้างไฟล์ Living Weekly สำเร็จ: ' + JSON.stringify(out));
  return out;
}

/** Trigger เช้าวันจันทร์: สร้างไฟล์ Living Weekly ของสัปดาห์ปัจจุบันล่วงหน้า (รันซ้ำได้ ไม่สร้างซ้ำ) */
function createCurrentWeekDoc() {
  const todayUtc = parseUtcYmd_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  return createWeeklyWorkDoc_(getMondayOfWeek_(todayUtc));
}

/** รันเอง: สร้างไฟล์ Living Weekly ของสัปดาห์ถัดไปล่วงหน้า (รันซ้ำได้ ไม่สร้างซ้ำ) */
function createNextWeekDoc() {
  const todayUtc = parseUtcYmd_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  return createWeeklyWorkDoc_(addUtcDays_(getMondayOfWeek_(todayUtc), 7));
}

/* ============================================================================
 * GITHUB
 * ========================================================================== */

function githubHeaders_() {
  const token = PropertiesService.getScriptProperties().getProperty(PROP_TOKEN);
  if (!token) throw new Error('ยังไม่ได้ตั้งค่า GITHUB_TOKEN ใน Script Properties');
  return {
    Authorization: 'Bearer ' + token.trim(),
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Google-Apps-Script-SecondBrain-Sync',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

/** UrlFetchApp + retry/backoff สำหรับ exception เครือข่าย (เช่น Address unavailable) และ HTTP 408/429/5xx */
function fetchWithRetry_(url, options, deadlineMs, maxAttempts) {
  maxAttempts = maxAttempts || 4;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let retryAfterMs = 0;
    try {
      const res = UrlFetchApp.fetch(url, options);
      const code = res.getResponseCode();
      if (RETRYABLE_HTTP.indexOf(code) === -1) return res;
      lastErr = new Error('HTTP ' + code + ': ' + truncate_(res.getContentText(), 200));
      if (res.getAllHeaders) {
        const hdrs = res.getAllHeaders() || {};
        Object.keys(hdrs).forEach(function (k) {
          if (k.toLowerCase() === 'retry-after') {
            const sec = Number(String(hdrs[k] || '').trim());
            if (isFinite(sec) && sec > 0) {
              retryAfterMs = Math.min(15000, Math.ceil(sec * 1000));
            }
          }
        });
      }
    } catch (e) {
      lastErr = e;
    }
    const waitMs = retryAfterMs > 0
      ? retryAfterMs
      : (Math.min(20000, 1000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 500));
    if (attempt === maxAttempts || Date.now() + waitMs > deadlineMs) break;
    Logger.log('Retry ' + attempt + '/' + (maxAttempts - 1) + ' ใน ' + waitMs + 'ms (' + options.method + ' ' + url + '): ' + lastErr);
    Utilities.sleep(waitMs);
  }
  throw lastErr || new Error('Request failed: ' + url);
}

/** ดึง 00_MASTER_DATA.json เดิมบน GitHub เพื่อทำ upsert merge (คืน null หากยังไม่มีไฟล์ 404) */
function readRemoteMasterJson_(deadlineMs) {
  const headers = githubHeaders_();
  headers.Accept = 'application/vnd.github.raw+json';
  const url = 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO +
    '/contents/' + GITHUB_FILE_PATH + '?ref=' + GITHUB_BRANCH;
  const res = fetchWithRetry_(url, { method: 'get', headers: headers, muteHttpExceptions: true }, deadlineMs);
  const code = res.getResponseCode();
  if (code === 404) return null;
  if (code === 401 || code === 403) {
    throw new Error('GITHUB_TOKEN ไม่ถูกต้องหรือไม่มีสิทธิ์อ่านไฟล์ (HTTP ' + code + ')');
  }
  if (code !== 200) {
    throw new Error('อ่าน remote ' + GITHUB_FILE_PATH + ' ไม่สำเร็จ (HTTP ' + code + '): ' + truncate_(res.getContentText(), 200));
  }
  try {
    return JSON.parse(res.getContentText());
  } catch (e) {
    throw new Error('remote ' + GITHUB_FILE_PATH + ' ไม่ใช่ JSON ที่ถูกต้อง: ' + truncate_(e && e.message || e, 200));
  }
}

/** ดึง SHA ของไฟล์จาก directory listing (ไม่ดาวน์โหลดเนื้อหาไฟล์ ~500KB) */
function getRemoteSha_(headers, deadlineMs) {
  const slash = GITHUB_FILE_PATH.lastIndexOf('/');
  const dir = slash === -1 ? '' : GITHUB_FILE_PATH.substring(0, slash);
  const name = GITHUB_FILE_PATH.substring(slash + 1);
  const url = 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + dir + '?ref=' + GITHUB_BRANCH;
  const res = fetchWithRetry_(url, { method: 'get', headers: headers, muteHttpExceptions: true }, deadlineMs);
  const code = res.getResponseCode();
  if (code === 401) throw new Error('GITHUB_TOKEN ไม่ถูกต้องหรือหมดอายุ (HTTP 401)');
  if (code !== 200) throw new Error('อ่านรายการไฟล์บน GitHub ไม่สำเร็จ (HTTP ' + code + '): ' + truncate_(res.getContentText(), 200));
  const list = JSON.parse(res.getContentText());
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) if (list[i].name === name) return list[i].sha;
  return null;
}

function pushPayloadToGitHub_(payload, deadlineMs) {
  const headers = githubHeaders_();
  const apiUrl = 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + GITHUB_FILE_PATH;
  const json = JSON.stringify(payload);
  const content = Utilities.base64Encode(json, Utilities.Charset.UTF_8);
  const bytes = Utilities.newBlob(json).getBytes().length;
  if (bytes > 50 * 1024 * 1024) throw new Error('00_MASTER_DATA.json ใหญ่เกินไป (' + bytes + ' bytes)');

  let sha = getRemoteSha_(headers, deadlineMs);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const body = {
      message: '⚡ Auto-sync from Google Docs (' + payload.metadata.last_updated + ') [skip ci]',
      content: content,
      branch: GITHUB_BRANCH
    };
    if (sha) body.sha = sha;
    const res = fetchWithRetry_(apiUrl, {
      method: 'put',
      headers: headers,
      contentType: 'application/json',
      payload: JSON.stringify(body),
      muteHttpExceptions: true
    }, deadlineMs);
    const code = res.getResponseCode();
    if (code === 200 || code === 201) {
      const out = JSON.parse(res.getContentText());
      return { commit: out.commit && out.commit.sha, bytes: bytes };
    }
    if ((code === 409 || code === 422) && attempt === 1) {
      Logger.log('SHA ไม่ตรง (HTTP ' + code + ') — ดึง SHA ใหม่แล้วลองอีกครั้ง');
      sha = getRemoteSha_(headers, deadlineMs);
      continue;
    }
    if (code === 401 || code === 403) {
      throw new Error('GitHub ปฏิเสธสิทธิ์ (HTTP ' + code + ') — ตรวจสอบ GITHUB_TOKEN (หมดอายุ? มีสิทธิ์ Contents: Read and write?): ' + truncate_(res.getContentText(), 200));
    }
    throw new Error('PUT GitHub ล้มเหลว (HTTP ' + code + '): ' + truncate_(res.getContentText(), 300));
  }
  throw new Error('PUT GitHub ล้มเหลวหลังรีเฟรช SHA');
}

/* ============================================================================
 * PRIVATE DRIVE LIVE JSON STORAGE (Owner-Only, Served via Authenticated Web App)
 * ========================================================================== */

function resolveLiveDataFile_(props) {
  props = props || PropertiesService.getScriptProperties();
  const cachedId = props.getProperty(PROP_LIVE_DATA_FILE_ID);
  if (cachedId) {
    try {
      const f = DriveApp.getFileById(cachedId);
      if (f && !f.isTrashed()) return f;
    } catch (e) {}
  }
  const q = "'" + INDEX_FOLDER_ID + "' in parents and title = '" + LIVE_DATA_FILE_NAME + "' and trashed = false";
  const it = DriveApp.searchFiles(q);
  if (it.hasNext()) {
    const f = it.next();
    props.setProperty(PROP_LIVE_DATA_FILE_ID, f.getId());
    return f;
  }
  return null;
}

function saveLiveMeta_(file, lastUpdated, props) {
  if (!file) return;
  props = props || PropertiesService.getScriptProperties();
  const meta = {
    file_id: file.getId(),
    file_updated: fileUpdatedIso_(file),
    last_updated: String(lastUpdated || '')
  };
  try { props.setProperty(PROP_LIVE_META, JSON.stringify(meta)); } catch (e) {}
}

function readLiveMeta_(file, props) {
  if (!file) return null;
  props = props || PropertiesService.getScriptProperties();
  const raw = props.getProperty(PROP_LIVE_META);
  if (!raw) return null;
  try {
    const meta = JSON.parse(raw);
    if (!meta || typeof meta !== 'object') return null;
    if (meta.file_id !== file.getId()) return null;
    const curUpdated = fileUpdatedIso_(file);
    if (!meta.file_updated || !curUpdated || meta.file_updated !== curUpdated) return null;
    return meta;
  } catch (e) {
    return null;
  }
}

function readDriveLiveMasterJson_(props) {
  props = props || PropertiesService.getScriptProperties();
  const file = resolveLiveDataFile_(props);
  if (!file) return null;
  try {
    const text = file.getBlob().getDataAsString('UTF-8');
    if (!text) return null;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    const lastUpdated = (parsed.metadata && parsed.metadata.last_updated) ? String(parsed.metadata.last_updated) : '';
    if (lastUpdated) saveLiveMeta_(file, lastUpdated, props);
    return parsed;
  } catch (e) {
    Logger.log('อ่าน ' + LIVE_DATA_FILE_NAME + ' จาก Private Drive ไม่สำเร็จ: ' + e);
    return null;
  }
}

function writeDriveLiveMasterJson_(payload, props) {
  props = props || PropertiesService.getScriptProperties();
  const json = JSON.stringify(payload);
  const bytes = Utilities.newBlob(json).getBytes().length;
  let file = resolveLiveDataFile_(props);
  if (file) {
    file.setContent(json);
  } else {
    const folder = DriveApp.getFolderById(INDEX_FOLDER_ID);
    file = folder.createFile(LIVE_DATA_FILE_NAME, json, 'application/json');
    props.setProperty(PROP_LIVE_DATA_FILE_ID, file.getId());
  }
  const lastUpdated = (payload && payload.metadata && payload.metadata.last_updated) ? String(payload.metadata.last_updated) : '';
  saveLiveMeta_(file, lastUpdated, props);
  return { target: 'private_drive', file_id: file.getId(), bytes: bytes };
}

function resolveNotionIndexFile_(props) {
  props = props || PropertiesService.getScriptProperties();
  const cachedId = props.getProperty(PROP_NOTION_INDEX_FILE_ID);
  if (cachedId) {
    try {
      const f = DriveApp.getFileById(cachedId);
      if (f && !f.isTrashed()) return f;
    } catch (e) {}
  }
  const q = "'" + INDEX_FOLDER_ID + "' in parents and title = '" + NOTION_INDEX_FILE_NAME + "' and trashed = false";
  const it = DriveApp.searchFiles(q);
  if (it.hasNext()) {
    const f = it.next();
    props.setProperty(PROP_NOTION_INDEX_FILE_ID, f.getId());
    return f;
  }
  return null;
}

function computeNotionItemsHash_(items) {
  return sha256Hex_(JSON.stringify(Array.isArray(items) ? items : []));
}

function saveNotionMeta_(file, generatedAt, count, itemsHash, props) {
  if (!file) return;
  props = props || PropertiesService.getScriptProperties();
  const meta = {
    file_id: file.getId(),
    file_updated: fileUpdatedIso_(file),
    generated_at: String(generatedAt || ''),
    count: Number(count || 0),
    items_hash: String(itemsHash || '')
  };
  try { props.setProperty(PROP_NOTION_META, JSON.stringify(meta)); } catch (e) {}
}

function readNotionMeta_(file, props) {
  if (!file) return null;
  props = props || PropertiesService.getScriptProperties();
  const raw = props.getProperty(PROP_NOTION_META);
  if (!raw) return null;
  try {
    const meta = JSON.parse(raw);
    if (!meta || typeof meta !== 'object') return null;
    if (meta.file_id !== file.getId()) return null;
    const curUpdated = fileUpdatedIso_(file);
    if (!meta.file_updated || !curUpdated || meta.file_updated !== curUpdated) return null;
    return meta;
  } catch (e) {
    return null;
  }
}

function readDriveNotionIndex_(props) {
  props = props || PropertiesService.getScriptProperties();
  const file = resolveNotionIndexFile_(props);
  if (!file) return null;
  try {
    const text = file.getBlob().getDataAsString('UTF-8');
    if (!text) return null;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) return null;
    const itemsHash = /^[0-9a-f]{64}$/i.test(String(parsed.items_hash || ''))
      ? String(parsed.items_hash).toLowerCase()
      : computeNotionItemsHash_(parsed.items);
    saveNotionMeta_(file, parsed.generated_at || '', parsed.items.length, itemsHash, props);
    return parsed;
  } catch (e) {
    Logger.log('อ่าน ' + NOTION_INDEX_FILE_NAME + ' จาก Private Drive ไม่สำเร็จ: ' + e);
    return null;
  }
}

function sanitizeNotionIndexItem_(item) {
  const it = (item && typeof item === 'object') ? item : {};
  return {
    id: String(it.id || '').trim(),
    title: String(it.title || '').trim() || 'Untitled',
    source: 'notion',
    collection: String(it.collection || '').trim(),
    category: String(it.category || '').trim(),
    sub_category: String(it.sub_category || '').trim(),
    tags: Array.isArray(it.tags) ? it.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean) : [],
    status: String(it.status || '').trim(),
    external_url: sanitizeHttpUrl_(it.external_url),
    notion_url: sanitizeHttpUrl_(it.notion_url, { httpsOnly: true }),
    last_edited_time: String(it.last_edited_time || '').trim(),
    authors: String(it.authors || '').trim(),
    type: String(it.type || '').trim(),
    priority: String(it.priority || '').trim()
  };
}

function prepareNotionIndexDoc_(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.items)) {
    throw new Error('ข้อมูล notion_index ไม่ถูกต้อง (ต้องมี array items)');
  }
  const seen = Object.create(null);
  const items = [];
  const byCollectionCounts = Object.create(null);
  payload.items.forEach(function (raw) {
    const clean = sanitizeNotionIndexItem_(raw);
    if (clean.id) {
      if (seen[clean.id]) return;
      seen[clean.id] = true;
    }
    items.push(clean);
    const rawCol = clean.collection || 'Other';
    const col = isDangerousKey_(rawCol) ? 'Other' : rawCol;
    byCollectionCounts[col] = (byCollectionCounts[col] || 0) + 1;
  });
  const byCollection = {};
  Object.keys(byCollectionCounts).forEach(function (k) {
    byCollection[k] = byCollectionCounts[k];
  });
  const computedHash = computeNotionItemsHash_(items);
  const generatedAt = String(payload.generated_at || '').trim() || nowBangkok_();
  const docObj = {
    generated_at: generatedAt,
    items_hash: computedHash,
    counts: {
      total: items.length,
      by_collection: byCollection
    },
    items: items
  };
  return { docObj: docObj, items: items, itemsHash: computedHash, generatedAt: generatedAt };
}

function writeDriveNotionIndex_(payload, props, precomputed) {
  props = props || PropertiesService.getScriptProperties();
  const prepared = precomputed || prepareNotionIndexDoc_(payload);
  const json = JSON.stringify(prepared.docObj);
  const bytes = Utilities.newBlob(json).getBytes().length;
  if (bytes > 50 * 1024 * 1024) {
    throw new Error(NOTION_INDEX_FILE_NAME + ' ใหญ่เกินไป (' + bytes + ' bytes)');
  }
  let file = resolveNotionIndexFile_(props);
  if (file) {
    file.setContent(json);
  } else {
    const folder = DriveApp.getFolderById(INDEX_FOLDER_ID);
    file = folder.createFile(NOTION_INDEX_FILE_NAME, json, 'application/json');
    props.setProperty(PROP_NOTION_INDEX_FILE_ID, file.getId());
  }
  saveNotionMeta_(file, prepared.generatedAt, prepared.items.length, prepared.itemsHash, props);
  return {
    target: 'private_drive',
    file_id: file.getId(),
    bytes: bytes,
    item_count: prepared.items.length,
    generated_at: prepared.generatedAt,
    items_hash: prepared.itemsHash
  };
}

function sanitizeNoteSummariesMap_(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  const entries = [];
  Object.keys(obj).forEach(function (rawKey) {
    const key = String(rawKey || '').trim();
    if (!key || key.length > 240 || isDangerousKey_(key)) return;
    const rawVal = obj[rawKey];
    let text = '';
    let ts = 0;
    if (typeof rawVal === 'string') {
      text = rawVal.trim().slice(0, 1000);
      ts = Date.now();
    } else if (rawVal && typeof rawVal === 'object') {
      text = String(rawVal.text == null ? (rawVal.summary == null ? '' : rawVal.summary) : rawVal.text).trim().slice(0, 1000);
      const nTs = Number(rawVal.ts || 0);
      ts = (isFinite(nTs) && nTs > 0) ? Math.floor(nTs) : 0;
    } else {
      return;
    }
    if (ts <= 0) return;
    entries.push({ key: key, text: text, ts: ts });
  });
  entries.sort(function (a, b) { return b.ts - a.ts; });
  entries.slice(0, 5000).forEach(function (e) {
    out[e.key] = { text: e.text, ts: e.ts };
  });
  return out;
}

function mergeNoteSummaries_(serverMap, clientMap) {
  const a = sanitizeNoteSummariesMap_(serverMap);
  const b = sanitizeNoteSummariesMap_(clientMap);
  const merged = {};
  const keys = Object.create(null);
  Object.keys(a).forEach(function (k) { keys[k] = true; });
  Object.keys(b).forEach(function (k) { keys[k] = true; });
  Object.keys(keys).forEach(function (k) {
    const ea = a[k];
    const eb = b[k];
    if (ea && !eb) { merged[k] = ea; return; }
    if (eb && !ea) { merged[k] = eb; return; }
    if (eb.ts > ea.ts) { merged[k] = eb; return; }
    if (ea.ts > eb.ts) { merged[k] = ea; return; }
    if (eb.text && !ea.text) { merged[k] = eb; return; }
    if (ea.text && !eb.text) { merged[k] = ea; return; }
    merged[k] = eb;
  });
  return sanitizeNoteSummariesMap_(merged);
}

function resolveNoteSummariesFile_(props) {
  props = props || PropertiesService.getScriptProperties();
  const cachedId = props.getProperty(PROP_NOTE_SUMMARIES_FILE_ID);
  if (cachedId) {
    try {
      const f = DriveApp.getFileById(cachedId);
      if (f && !f.isTrashed()) return f;
    } catch (e) {}
  }
  const q = "'" + INDEX_FOLDER_ID + "' in parents and title = '" + NOTE_SUMMARIES_FILE_NAME + "' and trashed = false";
  const it = DriveApp.searchFiles(q);
  if (it.hasNext()) {
    const f = it.next();
    props.setProperty(PROP_NOTE_SUMMARIES_FILE_ID, f.getId());
    return f;
  }
  return null;
}

function readDriveNoteSummaries_(props) {
  props = props || PropertiesService.getScriptProperties();
  const file = resolveNoteSummariesFile_(props);
  if (!file) return {};
  try {
    const text = file.getBlob().getDataAsString('UTF-8');
    if (!text) return {};
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return {};
    const rawMap = (parsed.summaries && typeof parsed.summaries === 'object') ? parsed.summaries : parsed;
    return sanitizeNoteSummariesMap_(rawMap);
  } catch (e) {
    Logger.log('อ่าน ' + NOTE_SUMMARIES_FILE_NAME + ' จาก Private Drive ไม่สำเร็จ: ' + e);
    return {};
  }
}

function writeDriveNoteSummaries_(mapObj, props) {
  props = props || PropertiesService.getScriptProperties();
  const clean = sanitizeNoteSummariesMap_(mapObj);
  const docObj = {
    updated_at: nowBangkok_(),
    count: Object.keys(clean).length,
    summaries: clean
  };
  const json = JSON.stringify(docObj);
  const bytes = Utilities.newBlob(json).getBytes().length;
  if (bytes > 50 * 1024 * 1024) {
    throw new Error(NOTE_SUMMARIES_FILE_NAME + ' ใหญ่เกินไป (' + bytes + ' bytes)');
  }
  let file = resolveNoteSummariesFile_(props);
  if (file) {
    file.setContent(json);
  } else {
    const folder = DriveApp.getFolderById(INDEX_FOLDER_ID);
    file = folder.createFile(NOTE_SUMMARIES_FILE_NAME, json, 'application/json');
    props.setProperty(PROP_NOTE_SUMMARIES_FILE_ID, file.getId());
  }
  return clean;
}

function deletePublicGitHubMasterJson_(deadlineMs) {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty(PROP_TOKEN)) {
    return { deleted: false, skipped: true, reason: 'ไม่มี GITHUB_TOKEN' };
  }
  const headers = githubHeaders_();
  const sha = getRemoteSha_(headers, deadlineMs);
  if (!sha) {
    return { deleted: false, skipped: true, reason: 'ไม่พบไฟล์ ' + GITHUB_FILE_PATH + ' บน GitHub แล้ว' };
  }
  const apiUrl = 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + GITHUB_FILE_PATH;
  const res = fetchWithRetry_(apiUrl, {
    method: 'delete',
    headers: headers,
    contentType: 'application/json',
    payload: JSON.stringify({
      message: 'chore(privacy): remove public 00_MASTER_DATA.json (moved to private Drive) [skip ci]',
      sha: sha,
      branch: GITHUB_BRANCH
    }),
    muteHttpExceptions: true
  }, deadlineMs);
  const code = res.getResponseCode();
  if (code === 200 || code === 204) {
    return { deleted: true, status: code };
  }
  if (code === 404) {
    return { deleted: false, skipped: true, status: 404 };
  }
  throw new Error('DELETE GitHub ล้มเหลว (HTTP ' + code + '): ' + truncate_(res.getContentText(), 200));
}

/* ============================================================================
 * LIVE ASSET PRICE ENGINE (Multi-Market Yahoo Finance + Failure Alerts)
 * ========================================================================== */

function round2_(n) {
  return Math.round(n * 100) / 100;
}

function cleanTickerKey_(raw) {
  return String(raw || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toUpperCase();
}

function parseJsonObjectSafe_(raw) {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw);
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  } catch (e) {
    return {};
  }
}

function getPriceSyncStatus_(props) {
  props = props || PropertiesService.getScriptProperties();
  const obj = parseJsonObjectSafe_(props.getProperty(PROP_PRICE_STATUS));
  return Object.keys(obj).length ? obj : null;
}

/** แปลง Ticker + Market เป็นรายการ symbol candidate สำหรับ Yahoo Finance */
function resolveYahooSymbolCandidates_(ticker, market, overrides) {
  const clean = cleanTickerKey_(ticker);
  if (!clean || clean === '-' || clean === 'N/A') return [];
  const out = [];
  const push = function (sym) {
    const s = String(sym || '').trim().toUpperCase();
    if (s && out.indexOf(s) === -1) out.push(s);
  };

  if (overrides && typeof overrides === 'object') {
    const ov = overrides[clean] || overrides[String(ticker || '').trim().toUpperCase()];
    if (ov) {
      if (Array.isArray(ov)) ov.forEach(push);
      else push(ov);
    }
  }

  // ถ้ามี suffix ตลาดอยู่แล้ว ให้ลองตามนั้นก่อน
  if (/\.(BK|HK|T|L|SI|AX|TO|DE|SW|PA|AS|KL|JK|NS|BO|SS|SZ)$|-USD$|=F$|=X$/i.test(clean)) {
    push(clean);
    return out;
  }

  // Commodity / FX aliases
  if (clean === 'GOLD' || clean === 'XAU' || clean === 'XAUUSD') { push('GC=F'); return out; }
  if (clean === 'SILVER' || clean === 'XAG' || clean === 'XAGUSD') { push('SI=F'); return out; }
  if (clean === 'USDTHB') { push('THB=X'); return out; }

  const m = String(market || '').trim().toUpperCase();
  if (/CRYPTO|COIN|BTC|DIGITAL/.test(m)) {
    push(clean + '-USD');
    push(clean);
    return out;
  }
  if (/^(SET|MAI|TH|THAI|THAILAND|DR)$/.test(m) || /\d{2}X?$/.test(clean) && !/^\d+$/.test(clean) && /SET|TH|DR/.test(m)) {
    push(clean + '.BK');
    push(clean);
    return out;
  }
  if (/^(HK|HKEX)$/.test(m)) {
    if (/^\d+$/.test(clean) && clean.length < 4) {
      push(('0000' + clean).slice(-4) + '.HK');
    }
    push(clean + '.HK');
    return out;
  }
  if (/^(JP|TSE|TYO)$/.test(m)) { push(clean + '.T'); push(clean); return out; }
  if (/^(UK|LSE|LON)$/.test(m)) { push(clean + '.L'); push(clean); return out; }
  if (/^(SG|SGX)$/.test(m)) { push(clean + '.SI'); push(clean); return out; }
  if (/^(US|NYSE|NASDAQ|AMEX|ARCA|BATS)$/.test(m)) {
    if (clean.indexOf('.') !== -1) push(clean.replace(/\./g, '-'));
    push(clean);
    return out;
  }

  // ETF หรือตลาดไม่ระบุ (รองรับทั้ง ETF สหรัฐฯ เช่น JEPQ/SCHD/VT และ ETF ไทย เช่น TDEX)
  if (clean.indexOf('.') !== -1) push(clean.replace(/\./g, '-'));
  push(clean);
  push(clean + '.BK');
  return out;
}

function parseYahooChartResponse_(code, text, sym) {
  if (code === 404) {
    return { ok: false, status: code, error: 'HTTP 404 (ไม่พบ ' + sym + ')' };
  }
  if (code !== 200) {
    return { ok: false, status: code, error: 'HTTP ' + code + ' (' + sym + ')' };
  }
  try {
    const json = JSON.parse(text);
    const result = json && json.chart && json.chart.result && json.chart.result[0];
    if (!result) {
      const apiErr = json && json.chart && json.chart.error && json.chart.error.description;
      return { ok: false, status: code, terminal: true, error: apiErr || ('ไม่มีข้อมูลราคา (' + sym + ')') };
    }
    const meta = result.meta || {};
    const quoteObj = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
    const closes = Array.isArray(quoteObj.close)
      ? quoteObj.close.filter(function (v) { return typeof v === 'number' && isFinite(v) && v > 0; })
      : [];
    const price = (typeof meta.regularMarketPrice === 'number' && isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0)
      ? meta.regularMarketPrice
      : (closes.length ? closes[closes.length - 1] : null);
    if (price === null || !isFinite(price) || price <= 0) {
      return { ok: false, status: code, error: 'ราคาที่ได้ไม่ถูกต้อง (' + sym + ')' };
    }
    let prevClose = (typeof meta.chartPreviousClose === 'number' && isFinite(meta.chartPreviousClose) && meta.chartPreviousClose > 0)
      ? meta.chartPreviousClose
      : ((typeof meta.previousClose === 'number' && isFinite(meta.previousClose) && meta.previousClose > 0)
        ? meta.previousClose
        : (closes.length >= 2 ? closes[closes.length - 2] : null));
    // ถ้าใช้ range=5d และมีปิดวันก่อนหน้าใน series ใช้ค่าปิดวันก่อนหน้าจะแม่นยำกว่า chartPreviousClose (ซึ่งมักเป็น 5 วันก่อน)
    if (closes.length >= 2) {
      const lastClose = closes[closes.length - 1];
      const prevSeries = closes[closes.length - 2];
      if (Math.abs(price - lastClose) / price < 0.001) {
        prevClose = prevSeries;
      } else {
        prevClose = lastClose;
      }
    }
    const chgPct = (prevClose && prevClose > 0) ? round2_(((price - prevClose) / prevClose) * 100) : null;
    return {
      ok: true,
      price: round2_(price),
      prev_close: prevClose ? round2_(prevClose) : null,
      chg_pct: chgPct,
      currency: meta.currency || '',
      symbol: sym,
      market_state: meta.marketState || '',
      fetched_at: nowBangkok_()
    };
  } catch (e) {
    return { ok: false, status: code, error: truncate_(String(e && e.message || e), 120) };
  }
}

function fetchYahooQuote_(candidates, deadlineMs) {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastErr = 'ไม่พบ symbol ที่รองรับ';
  if (!candidates || !candidates.length) {
    return { ok: false, tried: [], error: lastErr, fetched_at: nowBangkok_() };
  }

  for (let i = 0; i < candidates.length; i++) {
    const sym = candidates[i];
    for (let h = 0; h < hosts.length; h++) {
      if (deadlineMs && Date.now() > deadlineMs) {
        return { ok: false, tried: candidates, error: 'หมดเวลาที่กำหนดก่อนดึงราคาครบ', fetched_at: nowBangkok_() };
      }
      const url = 'https://' + hosts[h] + '/v8/finance/chart/' + encodeURIComponent(sym) + '?range=5d&interval=1d';
      try {
        const res = fetchWithRetry_(url, {
          method: 'get',
          muteHttpExceptions: true,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SecondBrainSync/' + SYNC_VERSION + ')' }
        }, deadlineMs || (Date.now() + 25000), 2);
        const parsed = parseYahooChartResponse_(res.getResponseCode(), res.getContentText(), sym);
        if (parsed.ok) return parsed;
        lastErr = parsed.error || lastErr;
        if (parsed.status === 404 || parsed.terminal) break;
      } catch (e) {
        lastErr = truncate_(String(e && e.message || e), 120);
      }
    }
  }
  return { ok: false, tried: candidates, error: lastErr, fetched_at: nowBangkok_() };
}

function resolvePriceCacheFile_(props) {
  props = props || PropertiesService.getScriptProperties();
  const cachedId = props.getProperty(PROP_PRICE_CACHE_FILE_ID);
  if (cachedId) {
    try {
      const f = DriveApp.getFileById(cachedId);
      if (f && !f.isTrashed()) return f;
    } catch (e) {}
  }
  const q = "'" + INDEX_FOLDER_ID + "' in parents and title = '" + PRICE_CACHE_FILE_NAME + "' and trashed = false";
  const it = DriveApp.searchFiles(q);
  if (it.hasNext()) {
    const f = it.next();
    props.setProperty(PROP_PRICE_CACHE_FILE_ID, f.getId());
    return f;
  }
  return null;
}

function loadPriceCache_(props) {
  props = props || PropertiesService.getScriptProperties();
  const raw = props.getProperty(PROP_PRICE_CACHE);
  if (raw === '__DRIVE__' || (!raw && props.getProperty(PROP_PRICE_CACHE_FILE_ID))) {
    const file = resolvePriceCacheFile_(props);
    if (!file) return {};
    try {
      return parseJsonObjectSafe_(file.getBlob().getDataAsString('UTF-8'));
    } catch (e) {
      Logger.log('อ่าน ' + PRICE_CACHE_FILE_NAME + ' จาก Private Drive ไม่สำเร็จ: ' + e);
      return {};
    }
  }
  return parseJsonObjectSafe_(raw);
}

function savePriceCache_(cache, props, warnings) {
  props = props || PropertiesService.getScriptProperties();
  const json = JSON.stringify(cache || {});
  if (utf8ByteLength_(json) <= PROP_VALUE_SOFT_LIMIT) {
    props.setProperty(PROP_PRICE_CACHE, json);
    return { target: 'properties', bytes: utf8ByteLength_(json) };
  }
  try {
    let file = resolvePriceCacheFile_(props);
    if (file) {
      file.setContent(json);
    } else {
      const folder = DriveApp.getFolderById(INDEX_FOLDER_ID);
      file = folder.createFile(PRICE_CACHE_FILE_NAME, json, 'application/json');
      props.setProperty(PROP_PRICE_CACHE_FILE_ID, file.getId());
    }
    props.setProperty(PROP_PRICE_CACHE, '__DRIVE__');
    return { target: 'drive', file_id: file.getId(), bytes: utf8ByteLength_(json) };
  } catch (e) {
    if (warnings) warnings.push('บันทึกแคชราคาลง Drive ไม่สำเร็จ: ' + truncate_(e && e.message || e, 80));
    return { target: 'error', error: String(e && e.message || e) };
  }
}

function attachPriceFields_(row, entry) {
  if (!row || !entry) return;
  if (typeof entry.price === 'number' && isFinite(entry.price) && entry.price > 0) {
    row.price_live = entry.price;
    row.price_live_chg_pct = (typeof entry.chg_pct === 'number' && isFinite(entry.chg_pct)) ? entry.chg_pct : null;
    row.price_live_currency = entry.currency || '';
    row.price_live_symbol = entry.symbol || '';
    row.price_live_at = entry.fetched_at || '';
  }
  row.price_live_status = entry.status || 'ok';
  if (entry.status === 'error') {
    row.price_live_stale = Boolean(entry.stale);
    row.price_live_error = entry.error || 'ดึงราคาไม่สำเร็จ';
    row.price_live_tried = Array.isArray(entry.tried) ? entry.tried : [];
  } else {
    row.price_live_stale = false;
    if ('price_live_error' in row) delete row.price_live_error;
  }
}

function syncAssetPrices_(payload, props, opts) {
  opts = opts || {};
  props = props || PropertiesService.getScriptProperties();
  const warnings = opts.warnings || [];
  const cache = loadPriceCache_(props);
  const overrides = parseJsonObjectSafe_(props.getProperty(PROP_PRICE_OVERRIDES));
  const refreshAll = Boolean(opts.refreshAll);
  const nowMs = Date.now();
  const deadlineMs = opts.deadlineMs || (nowMs + 120000);

  // รวมสินทรัพย์ไม่ซ้ำจากทั้ง stock_master และ watchlist
  const uniqueMap = Object.create(null);
  const uniqueList = [];
  const addRow = function (r) {
    if (!r || !r.ticker) return;
    const key = cleanTickerKey_(r.ticker);
    if (!key || key === '-' || key === 'N/A') return;
    if (!uniqueMap[key]) {
      uniqueMap[key] = { key: key, ticker: String(r.ticker).trim(), market: String(r.market || '').trim() };
      uniqueList.push(uniqueMap[key]);
    } else if (!uniqueMap[key].market && r.market) {
      uniqueMap[key].market = String(r.market).trim();
    }
  };
  (payload.stock_master || []).forEach(addRow);
  (payload.watchlist || []).forEach(addRow);

  const toFetch = [];
  const fetchMetaByKey = Object.create(null);
  for (let i = 0; i < uniqueList.length; i++) {
    const item = uniqueList[i];
    const existing = cache[item.key];
    const shouldFetch = refreshAll
      || !existing
      || (existing.status === 'error' && (!existing.failed_ms || (nowMs - existing.failed_ms) >= PRICE_FAILED_RETRY_MS));
    if (shouldFetch) {
      const candidates = resolveYahooSymbolCandidates_(item.ticker, item.market, overrides);
      const meta = { item: item, existing: existing, candidates: candidates };
      toFetch.push(meta);
      fetchMetaByKey[item.key] = meta;
    }
  }

  const batchQuotes = Object.create(null);
  if (typeof UrlFetchApp !== 'undefined' && typeof UrlFetchApp.fetchAll === 'function' && toFetch.length > 1) {
    const reqEntries = toFetch.filter(function (e) { return e.candidates && e.candidates.length > 0; });
    for (let start = 0; start < reqEntries.length; start += PRICE_FETCH_BATCH_SIZE) {
      if (Date.now() >= deadlineMs) break;
      const chunk = reqEntries.slice(start, start + PRICE_FETCH_BATCH_SIZE);
      const reqs = chunk.map(function (e) {
        return {
          url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(e.candidates[0]) + '?range=5d&interval=1d',
          method: 'get',
          muteHttpExceptions: true,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SecondBrainSync/' + SYNC_VERSION + ')' }
        };
      });
      try {
        const responses = UrlFetchApp.fetchAll(reqs);
        if (Array.isArray(responses)) {
          for (let j = 0; j < chunk.length && j < responses.length; j++) {
            const res = responses[j];
            if (!res) continue;
            const parsed = parseYahooChartResponse_(res.getResponseCode(), res.getContentText(), chunk[j].candidates[0]);
            if (parsed.ok) batchQuotes[chunk[j].item.key] = parsed;
          }
        }
      } catch (batchErr) {
        Logger.log('หมายเหตุ: ดึงราคาแบบ batch ไม่สำเร็จ จะสลับใช้ทีละตัว (' + truncate_(batchErr && batchErr.message || batchErr, 120) + ')');
      }
    }
  }

  let fetchedCount = 0;
  let lastUpdatedAt = '';
  const activeKeys = Object.create(null);

  for (let i = 0; i < uniqueList.length; i++) {
    const item = uniqueList[i];
    activeKeys[item.key] = true;
    const existing = cache[item.key];
    const fetchMeta = fetchMetaByKey[item.key];

    if (fetchMeta) {
      fetchedCount++;
      const q = batchQuotes[item.key] || fetchYahooQuote_(fetchMeta.candidates, deadlineMs);
      if (q.ok) {
        cache[item.key] = {
          status: 'ok',
          price: q.price,
          prev_close: q.prev_close,
          chg_pct: q.chg_pct,
          currency: q.currency,
          symbol: q.symbol,
          market_state: q.market_state,
          fetched_at: q.fetched_at,
          stale: false
        };
      } else {
        const hasPrevPrice = existing && typeof existing.price === 'number' && isFinite(existing.price) && existing.price > 0;
        cache[item.key] = {
          status: 'error',
          price: hasPrevPrice ? existing.price : null,
          prev_close: hasPrevPrice ? existing.prev_close : null,
          chg_pct: hasPrevPrice ? existing.chg_pct : null,
          currency: hasPrevPrice ? existing.currency : '',
          symbol: hasPrevPrice ? existing.symbol : '',
          fetched_at: hasPrevPrice ? existing.fetched_at : '',
          stale: hasPrevPrice,
          error: q.error,
          tried: q.tried,
          failed_at: q.fetched_at,
          failed_ms: nowMs
        };
      }
    }

    const cur = cache[item.key];
    if (cur && cur.fetched_at && cur.fetched_at > lastUpdatedAt) lastUpdatedAt = cur.fetched_at;
  }

  // ลบ ticker เก่าที่ไม่อยู่ในทั้ง stock_master และ watchlist แล้วเมื่อ refreshAll
  if (refreshAll) {
    Object.keys(cache).forEach(function (k) {
      if (!activeKeys[k]) delete cache[k];
    });
  }

  // แนบค่า price_live* กลับไปทุกแถวใน stock_master และ watchlist
  let okCount = 0;
  const failedItems = [];
  uniqueList.forEach(function (item) {
    const cur = cache[item.key];
    if (cur && cur.status === 'ok') {
      okCount++;
    } else if (cur && cur.status === 'error') {
      failedItems.push({
        ticker: item.ticker,
        market: item.market || '-',
        tried: cur.tried || [],
        error: cur.error || 'ดึงราคาไม่สำเร็จ',
        has_stale_price: Boolean(cur.stale)
      });
      warnings.push('PRICE_SYNC[' + item.ticker + ']: ดึงราคาไม่สำเร็จ (' + (cur.error || 'unknown') + ')' + (cur.stale ? ' — ใช้ราคาเดิมแทน' : ' — ใช้ราคาตอนวิเคราะห์แทน'));
    }
  });

  (payload.stock_master || []).forEach(function (r) {
    const k = cleanTickerKey_(r && r.ticker);
    if (k && cache[k]) attachPriceFields_(r, cache[k]);
  });
  (payload.watchlist || []).forEach(function (r) {
    const k = cleanTickerKey_(r && r.ticker);
    if (k && cache[k]) attachPriceFields_(r, cache[k]);
  });

  if (!lastUpdatedAt && fetchedCount > 0) lastUpdatedAt = nowBangkok_();

  const report = {
    status: failedItems.length === 0 ? 'ok' : (okCount > 0 ? 'partial' : 'error'),
    updated_at: lastUpdatedAt,
    schedule: 'ทุกวัน 04:00 น. (Asia/Bangkok)',
    total: uniqueList.length,
    ok: okCount,
    failed: failedItems.length,
    newly_fetched: fetchedCount,
    failed_items: failedItems
  };

  try {
    savePriceCache_(cache, props, warnings);
  } catch (e) {
    warnings.push('บันทึกแคชราคาไม่สำเร็จ: ' + truncate_(e.message || e, 80));
  }
  try {
    let statusJson = JSON.stringify(report);
    if (utf8ByteLength_(statusJson) > PROP_VALUE_SOFT_LIMIT) {
      const cappedReport = Object.assign({}, report, { failed_items: failedItems.slice(0, 20) });
      statusJson = JSON.stringify(cappedReport);
      while (utf8ByteLength_(statusJson) > PROP_VALUE_SOFT_LIMIT && cappedReport.failed_items.length > 0) {
        cappedReport.failed_items = cappedReport.failed_items.slice(0, Math.floor(cappedReport.failed_items.length / 2));
        statusJson = JSON.stringify(cappedReport);
      }
    }
    props.setProperty(PROP_PRICE_STATUS, statusJson);
  } catch (e) {}

  if (failedItems.length > 0 && (refreshAll || fetchedCount > 0)) {
    notifyPriceSyncFailure_(report, props);
  }
  return report;
}

function notifyPriceSyncFailure_(report, props) {
  if (!report || !report.failed_items || !report.failed_items.length) return;
  props = props || PropertiesService.getScriptProperties();

  const lines = [
    'Second Brain — แจ้งเตือนซิงก์ราคาสินทรัพย์ไม่สำเร็จ',
    'เวลา: ' + (report.updated_at || nowBangkok_()),
    'สำเร็จ: ' + report.ok + ' / ' + report.total + ' ตัว | ล้มเหลว: ' + report.failed + ' ตัว',
    '',
    'รายการที่ดึงราคาไม่สำเร็จ:'
  ];
  report.failed_items.forEach(function (f) {
    const triedTxt = (f.tried && f.tried.length) ? ' [ลองแล้ว: ' + f.tried.join(', ') + ']' : '';
    lines.push('- ' + f.ticker + ' (' + f.market + '): ' + f.error + triedTxt);
  });
  lines.push('');
  lines.push('คำแนะนำ: หากชื่อหุ้น/ตลาดไม่ตรงกับ Yahoo Finance สามารถตั้งค่า Script Property ชื่อ PRICE_SYMBOL_OVERRIDES เช่น {"GOLD":"GC=F","BTC":"BTC-USD"} ได้');
  const textBody = lines.join('\n');

  // Optional Webhook (เช่น Telegram/Discord/n8n proxy — ต้องเป็น https:// เท่านั้น)
  const webhook = props.getProperty(PROP_ALERT_WEBHOOK);
  const safeWebhook = sanitizeHttpUrl_(webhook, { httpsOnly: true });
  if (safeWebhook) {
    try {
      UrlFetchApp.fetch(safeWebhook, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ text: textBody, report: report }),
        muteHttpExceptions: true
      });
    } catch (e) {
      Logger.log('ส่ง Webhook แจ้งเตือนไม่สำเร็จ: ' + e);
    }
  }

  // Email alert (ค่าเริ่มต้นเปิดไว้; ปิดได้ด้วย DISABLE_PRICE_FAILURE_EMAIL=true)
  if (props.getProperty(PROP_DISABLE_FAILURE_EMAIL) !== 'true' && typeof MailApp !== 'undefined' && MailApp.sendEmail) {
    try {
      let recipient = props.getProperty(PROP_ALERT_EMAIL);
      if ((!recipient || !recipient.trim()) && typeof Session !== 'undefined' && Session.getEffectiveUser) {
        recipient = Session.getEffectiveUser().getEmail();
      }
      if (recipient && recipient.trim()) {
        MailApp.sendEmail(
          recipient.trim(),
          '[Second Brain] ⚠️ ซิงก์ราคาสินทรัพย์ไม่สำเร็จ (' + report.failed + ' ตัว)',
          textBody
        );
      }
    } catch (e) {
      Logger.log('ส่งอีเมลแจ้งเตือนไม่สำเร็จ: ' + e);
    }
  }
}

/* ============================================================================
 * TWO-WAY QUICK CAPTURE & CROSS-DEVICE MARKS (Web App doPost)
 * ========================================================================== */

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function findAllEditableTablesByHeaders_(body, requiredHeaders) {
  const tables = body.getTables();
  const out = [];
  for (let i = 0; i < tables.length; i++) {
    const tbl = tables[i];
    if (tbl.getNumRows() < 1) continue;
    const hdrRow = tbl.getRow(0);
    const hdrs = [];
    for (let c = 0; c < hdrRow.getNumCells(); c++) {
      hdrs.push(String(hdrRow.getCell(c).getText() || '').trim().toLowerCase());
    }
    const ok = requiredHeaders.every(function (req) {
      return hdrs.indexOf(req.toLowerCase()) !== -1;
    });
    if (ok) out.push({ table: tbl, headers: hdrs });
  }
  return out;
}

function findEditableTableByHeaders_(body, requiredHeaders) {
  const found = findAllEditableTablesByHeaders_(body, requiredHeaders);
  return found.length ? found[0] : null;
}

function formatWeeklyOvertimeCell_(otWork, otVol) {
  const w = String(otWork == null ? '' : otWork).trim();
  const otNum = Number(String(otVol == null ? '' : otVol).replace(/,/g, ''));
  const hasNum = isFinite(otNum) && otNum > 0;
  if (hasNum) {
    if (!isNonEmptyVal_(w) || w === 'ไม่มี') return 'OT (' + otNum + ' ราย)';
    if (/\d+\s*(?:ราย|เคส)/.test(w)) return w.replace(/(\d+)\s*(ราย|เคส)/, otNum + ' $2');
    return w + ' (' + otNum + ' ราย)';
  }
  return (isNonEmptyVal_(w) && w !== 'ไม่มี') ? w : 'ไม่มี';
}

function parseWeeklyOtNum_(cellText) {
  const otText = String(cellText == null ? '' : cellText).trim();
  if (!otText || otText === 'ไม่มี' || otText === '-') return 0;
  const unitMatch = otText.match(/(\d+)\s*(?:ราย|เคส)/);
  if (unitMatch) return Number(unitMatch[1]) || 0;
  const withoutTimes = otText.replace(/\b\d{1,2}[:.]\d{2}(?:\s*[-–—]\s*\d{1,2}[:.]\d{2})?/g, ' ');
  const bareNum = withoutTimes.match(/\b(\d+)\b/);
  return bareNum ? (Number(bareNum[1]) || 0) : 0;
}

function updateWeeklyDocRow_(dateStr, rowMap, replaceMode) {
  const weeklyFile = getLatestWeeklyFile_();
  if (!weeklyFile) return { updated: false, reason: 'no_weekly_file' };
  const doc = DocumentApp.openById(weeklyFile.getId());
  const tables = doc.getBody().getTables();
  if (!tables || !tables.length) return { updated: false, reason: 'no_table' };

  let target = null;
  let headerTexts = [];
  for (let i = 0; i < tables.length; i++) {
    const tbl = tables[i];
    if (tbl.getNumRows() < 2) continue;
    const hdrRow = tbl.getRow(0);
    const texts = [];
    for (let c = 0; c < hdrRow.getNumCells(); c++) {
      texts.push(String(hdrRow.getCell(c).getText() || ''));
    }
    const joined = texts.join(' ').toLowerCase();
    if (joined.indexOf('วัน') !== -1 || joined.indexOf('ภาระงาน') !== -1 ||
        joined.indexOf('am_vol') !== -1 || joined.indexOf('am_work') !== -1) {
      target = tbl;
      headerTexts = texts;
      break;
    }
  }
  if (!target) {
    target = tables[0];
    if (target.getNumRows() < 2) return { updated: false, reason: 'no_rows' };
    const hdrRow = target.getRow(0);
    for (let c = 0; c < hdrRow.getNumCells(); c++) {
      headerTexts.push(String(hdrRow.getCell(c).getText() || ''));
    }
  }

  const col = mapWeeklyColumns_(headerTexts);
  let matchRow = null;
  for (let r = 1; r < target.getNumRows(); r++) {
    const row = target.getRow(r);
    if (col.day >= row.getNumCells()) continue;
    const dayText = String(row.getCell(col.day).getText() || '');
    const m = dayText.match(/(\d{4}-\d{2}-\d{2})/);
    const iso = m ? normalizeIsoDate_(m[1], null, 'weekly_match') : normalizeIsoDate_(dayText, null, 'weekly_match');
    if (iso === dateStr) { matchRow = row; break; }
  }
  if (!matchRow) return { updated: false, reason: 'date_not_in_week' };

  const numCells = matchRow.getNumCells();
  const readCell = function (idx) { return (idx >= 0 && idx < numCells) ? String(matchRow.getCell(idx).getText() || '').trim() : ''; };
  const writeCell = function (idx, val) { if (idx >= 0 && idx < numCells) matchRow.getCell(idx).setText(String(val == null ? '' : val)); };
  const parseNum = function (v) {
    const n = Number(String(v == null ? '' : v).replace(/,/g, '').replace(/[^\d.\-]/g, ''));
    return isFinite(n) && n > 0 ? n : 0;
  };

  let amWork, pmWork, amVolRaw, pmVolRaw, otWork, otVolRaw, hw, pal, issueNote;
  if (replaceMode) {
    amWork = isNonEmptyVal_(rowMap.am_work) ? rowMap.am_work : '-';
    pmWork = isNonEmptyVal_(rowMap.pm_work) ? rowMap.pm_work : '-';
    amVolRaw = isNonEmptyVal_(rowMap.am_volume) ? rowMap.am_volume : '-';
    pmVolRaw = isNonEmptyVal_(rowMap.pm_volume) ? rowMap.pm_volume : '-';
    otWork = isNonEmptyVal_(rowMap.overtime) ? rowMap.overtime : 'ไม่มี';
    otVolRaw = isNonEmptyVal_(rowMap.ot_volume) ? rowMap.ot_volume : '-';
    hw = normalizeYesNo_(rowMap.home_ward, 'N');
    pal = normalizeYesNo_(rowMap.palliative, 'N');
    const parts = [rowMap.issue, rowMap.action].filter(isNonEmptyVal_);
    issueNote = parts.length ? parts.join(' • ') : '-';
  } else {
    amWork = isNonEmptyVal_(rowMap.am_work) ? rowMap.am_work : (readCell(col.am_work) || '-');
    pmWork = isNonEmptyVal_(rowMap.pm_work) ? rowMap.pm_work : (readCell(col.pm_work) || '-');
    amVolRaw = isNonEmptyVal_(rowMap.am_volume) ? rowMap.am_volume : (readCell(col.am_vol) || '-');
    pmVolRaw = isNonEmptyVal_(rowMap.pm_volume) ? rowMap.pm_volume : (readCell(col.pm_vol) || '-');
    const existingOtCell = readCell(col.overtime);
    otWork = isNonEmptyVal_(rowMap.overtime) ? rowMap.overtime : existingOtCell;
    otVolRaw = isNonEmptyVal_(rowMap.ot_volume) ? rowMap.ot_volume : String(parseWeeklyOtNum_(existingOtCell) || '-');
    const curHwPal = readCell(col.hw_pal).split('/').map(function (s) { return s.trim(); });
    hw = isNonEmptyVal_(rowMap.home_ward) ? normalizeYesNo_(rowMap.home_ward, 'N') : normalizeYesNo_(curHwPal[0], 'N');
    pal = isNonEmptyVal_(rowMap.palliative) ? normalizeYesNo_(rowMap.palliative, 'N') : normalizeYesNo_(curHwPal[1], 'N');
    const parts = [rowMap.issue, rowMap.action].filter(isNonEmptyVal_);
    issueNote = parts.length ? parts.join(' • ') : (readCell(col.issue) || '-');
  }

  const totalNum = parseNum(amVolRaw) + parseNum(pmVolRaw) + parseNum(otVolRaw);
  const otCellText = formatWeeklyOvertimeCell_(otWork, otVolRaw);

  writeCell(col.am_work, amWork);
  writeCell(col.am_vol, amVolRaw);
  writeCell(col.pm_work, pmWork);
  writeCell(col.pm_vol, pmVolRaw);
  writeCell(col.overtime, otCellText);
  writeCell(col.total, totalNum > 0 ? String(totalNum) : '-');
  if (col.hw_pal >= 0) writeCell(col.hw_pal, hw + ' / ' + pal);
  writeCell(col.issue, issueNote);

  doc.saveAndClose();
  return { updated: true, doc_id: weeklyFile.getId() };
}

function handleGmailSyncRead_(body) {
  const rawMode = String((body && body.mode) || 'mark_read').trim();
  const mode = (rawMode === 'mark_read' || rawMode === 'mark_unread' || rawMode === 'pull') ? rawMode : 'mark_read';
  const rawIds = Array.isArray(body && body.thread_ids) ? body.thread_ids : [];
  const seen = {};
  const ids = [];
  for (let i = 0; i < rawIds.length && ids.length < 100; i++) {
    const tid = String(rawIds[i] == null ? '' : rawIds[i]).trim();
    if (!tid || tid === '-' || seen[tid]) continue;
    seen[tid] = true;
    ids.push(tid);
  }

  if (typeof GmailApp === 'undefined') {
    return {
      ok: true,
      action: 'gmail_sync_read',
      mode: mode,
      gmail_synced: false,
      needs_gmail_auth: true,
      message: 'GmailApp ไม่พร้อมใช้งาน'
    };
  }

  const isAuthErr = function (err) {
    return /permission|authorization|scope|auth|denied|not have permission/i.test(String(err && err.message || err));
  };

  try {
    if (mode === 'pull') {
      const readIds = [];
      const unreadIds = [];
      let missing = 0;
      for (let i = 0; i < ids.length; i++) {
        const tid = ids[i];
        let th = null;
        try {
          th = GmailApp.getThreadById(tid);
        } catch (err) {
          if (isAuthErr(err)) throw err;
          th = null;
        }
        if (!th) { missing++; continue; }
        if (th.isUnread()) unreadIds.push(tid);
        else readIds.push(tid);
      }
      return {
        ok: true,
        action: 'gmail_sync_read',
        mode: 'pull',
        gmail_synced: true,
        read_ids: readIds,
        unread_ids: unreadIds,
        missing: missing
      };
    }

    const threads = [];
    let missing = 0;
    for (let i = 0; i < ids.length; i++) {
      const tid = ids[i];
      let th = null;
      try {
        th = GmailApp.getThreadById(tid);
      } catch (err) {
        if (isAuthErr(err)) throw err;
        th = null;
      }
      if (!th) { missing++; continue; }
      threads.push(th);
    }
    if (threads.length) {
      if (mode === 'mark_unread') GmailApp.markThreadsUnread(threads);
      else GmailApp.markThreadsRead(threads);
    }
    return {
      ok: true,
      action: 'gmail_sync_read',
      mode: mode,
      gmail_synced: true,
      requested: ids.length,
      updated: threads.length,
      missing: missing
    };
  } catch (err) {
    if (isAuthErr(err)) {
      return {
        ok: true,
        action: 'gmail_sync_read',
        mode: mode,
        gmail_synced: false,
        needs_gmail_auth: true,
        message: String(err && err.message || err)
      };
    }
    return {
      ok: false,
      action: 'gmail_sync_read',
      mode: mode,
      gmail_synced: false,
      error: String(err && err.message || err)
    };
  }
}

function appendExactRow_(tbl, values) {
  const newRow = tbl.appendTableRow();
  for (let i = 0; i < values.length; i++) {
    newRow.appendTableCell(String(values[i] == null ? '' : values[i]));
  }
  return newRow;
}

function setRowCellsMerge_(row, headers, dataMap, preserveExisting) {
  for (let c = 0; c < headers.length; c++) {
    const h = headers[c];
    if (!(h in dataMap)) continue;
    const incoming = String(dataMap[h] == null ? '' : dataMap[h]).trim();
    if (preserveExisting && (!incoming || incoming === '-')) continue;
    row.getCell(c).setText(incoming || '-');
  }
}

function isNonEmptyVal_(v) {
  const s = String(v == null ? '' : v).trim();
  return s !== '' && s !== '-';
}

function sanitizeMarkMap_(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  Object.keys(obj).forEach(function (k) {
    if (!k || k.length > 240 || isDangerousKey_(k)) return;
    const n = Number(obj[k]);
    if (isFinite(n) && n > 0) out[k] = n;
  });
  return out;
}

function capTombstones_(delObj) {
  const keys = Object.keys(delObj);
  if (keys.length <= MARKS_MAX_TOMBSTONES) return delObj;
  keys.sort(function (a, b) { return Number(delObj[b] || 0) - Number(delObj[a] || 0); });
  const capped = {};
  for (let i = 0; i < MARKS_MAX_TOMBSTONES; i++) {
    capped[keys[i]] = delObj[keys[i]];
  }
  return capped;
}

function trimOldestEntries_(mapObj, maxEntries) {
  const src = (mapObj && typeof mapObj === 'object') ? mapObj : {};
  const keys = Object.keys(src);
  const target = Math.max(0, Math.floor(Number(maxEntries || 0)));
  if (keys.length <= target) return src;
  if (target === 0) return {};
  keys.sort(function (a, b) { return Number(src[b] || 0) - Number(src[a] || 0); });
  const out = {};
  for (let i = 0; i < target; i++) out[keys[i]] = src[keys[i]];
  return out;
}

function mergeMarkMaps_(aVal, aDel, bVal, bDel, ttlMs) {
  const av = sanitizeMarkMap_(aVal);
  const ad = sanitizeMarkMap_(aDel);
  const bv = sanitizeMarkMap_(bVal);
  const bd = sanitizeMarkMap_(bDel);
  const now = Date.now();
  const keys = Object.create(null);
  Object.keys(av).forEach(function (k) { keys[k] = true; });
  Object.keys(ad).forEach(function (k) { keys[k] = true; });
  Object.keys(bv).forEach(function (k) { keys[k] = true; });
  Object.keys(bd).forEach(function (k) { keys[k] = true; });
  const val = {};
  const del = {};
  Object.keys(keys).forEach(function (k) {
    const setTs = Math.max(av[k] || 0, bv[k] || 0);
    const delTs = Math.max(ad[k] || 0, bd[k] || 0);
    if (setTs > delTs) {
      if (ttlMs > 0 && setTs > 1e11 && now - setTs > ttlMs) return;
      val[k] = setTs;
    } else if (delTs > 0) {
      if (delTs > 1e11 && now - delTs > MARKS_TTL_MS) return;
      del[k] = delTs;
    }
  });
  return { val: val, del: capTombstones_(del) };
}

function loadStoredMarks_(props) {
  props = props || PropertiesService.getScriptProperties();
  const existing = parseJsonObjectSafe_(props.getProperty(PROP_USER_MARKS));
  return {
    done: sanitizeMarkMap_(existing.done),
    done_del: sanitizeMarkMap_(existing.done_del),
    pins: sanitizeMarkMap_(existing.pins),
    pins_del: sanitizeMarkMap_(existing.pins_del),
    updated_at: existing.updated_at || ''
  };
}

function saveStoredMarks_(props, marks) {
  const saved = {
    done: sanitizeMarkMap_(marks.done),
    done_del: capTombstones_(sanitizeMarkMap_(marks.done_del)),
    pins: sanitizeMarkMap_(marks.pins),
    pins_del: capTombstones_(sanitizeMarkMap_(marks.pins_del)),
    updated_at: nowBangkok_()
  };
  while (utf8ByteLength_(JSON.stringify(saved)) > PROP_VALUE_SOFT_LIMIT) {
    const ddLen = Object.keys(saved.done_del).length;
    const pdLen = Object.keys(saved.pins_del).length;
    const dLen = Object.keys(saved.done).length;
    const pLen = Object.keys(saved.pins).length;
    if (ddLen > 0) {
      saved.done_del = trimOldestEntries_(saved.done_del, Math.floor(ddLen / 2));
    } else if (pdLen > 0) {
      saved.pins_del = trimOldestEntries_(saved.pins_del, Math.floor(pdLen / 2));
    } else if (dLen > 0) {
      const drop = Math.max(1, Math.ceil(dLen * 0.2));
      saved.done = trimOldestEntries_(saved.done, dLen - drop);
    } else if (pLen > 0) {
      const drop = Math.max(1, Math.ceil(pLen * 0.2));
      saved.pins = trimOldestEntries_(saved.pins, pLen - drop);
    } else {
      break;
    }
  }
  props.setProperty(PROP_USER_MARKS, JSON.stringify(saved));
  return saved;
}

function getSystemHealth_() {
  let gmailAuthReady = false;
  if (typeof GmailApp !== 'undefined' && GmailApp.getInboxUnreadCount) {
    try {
      GmailApp.getInboxUnreadCount();
      gmailAuthReady = true;
    } catch (e) {
      gmailAuthReady = false;
    }
  }
  const handlers = [];
  let triggerCheckOk = false;
  if (typeof ScriptApp !== 'undefined' && ScriptApp.getProjectTriggers) {
    try {
      ScriptApp.getProjectTriggers().forEach(function (t) {
        const fn = t && t.getHandlerFunction ? String(t.getHandlerFunction() || '') : '';
        if (fn && handlers.indexOf(fn) === -1) handlers.push(fn);
      });
      triggerCheckOk = true;
    } catch (e) {
      triggerCheckOk = false;
    }
  }
  return {
    gmail_auth_ready: gmailAuthReady,
    triggers: {
      ok: triggerCheckOk,
      total: handlers.length,
      handlers: handlers,
      has_sync: handlers.indexOf('checkAndSyncToGitHub') !== -1,
      has_weekly: handlers.indexOf('createCurrentWeekDoc') !== -1,
      has_price: handlers.indexOf('dailyPriceRefresh') !== -1
    }
  };
}

function format3x3LineItem_(item) {
  if (!item) return '';
  if (typeof item === 'string') return item.replace(/\r?\n/g, ' ').trim();
  if (typeof item === 'object') {
    const t = String(item.title || '').replace(/\r?\n/g, ' ').trim();
    const d = String(item.desc || '').replace(/\r?\n/g, ' ').trim();
    if (t && d) return t + ': ' + d;
    return t || d;
  }
  return String(item).trim();
}

function normalize3x3InputList_(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (let i = 0; i < arr.length && out.length < 3; i++) {
    const txt = format3x3LineItem_(arr[i]);
    if (txt && txt !== '-') out.push(txt);
  }
  return out;
}

function updateWeekly3x3InDoc_(bottlenecks, wins, actions) {
  const weeklyFile = getLatestWeeklyFile_();
  if (!weeklyFile) throw new Error('ไม่พบไฟล์ Living Weekly สัปดาห์ปัจจุบัน');
  const bList = normalize3x3InputList_(bottlenecks);
  const wList = normalize3x3InputList_(wins);
  const aList = normalize3x3InputList_(actions);

  const doc = DocumentApp.openById(weeklyFile.getId());
  const body = doc.getBody();
  const numChildren = body.getNumChildren();

  let startIdx = -1;
  let endIdx = numChildren;
  for (let i = 0; i < numChildren; i++) {
    const child = body.getChild(i);
    const txt = (child && child.getText ? String(child.getText() || '') : '').trim();
    if (startIdx === -1) {
      if (/^#{0,3}\s*3\s*(?:Bottlenecks|ปัญหาคอขวด)/i.test(txt)) {
        startIdx = i;
      }
    } else if (/^เอกสารนี้จัดทำ/.test(txt)) {
      endIdx = i;
      break;
    }
  }

  const pushGroup = function (specs, heading, items, placeholder) {
    specs.push({ text: heading, heading: true });
    if (items.length) {
      items.forEach(function (line, idx) {
        specs.push({ text: (idx + 1) + '. ' + line, heading: false });
      });
    } else {
      specs.push({ text: '1. ' + placeholder, heading: false });
    }
  };

  const specs = [];
  pushGroup(specs, '3 Bottlenecks (ปัญหาคอขวดและอุปสรรคหน้างาน)', bList, '(รอสรุปปิดสัปดาห์)');
  pushGroup(specs, '3 Systems Wins (ผลงานการพัฒนาระบบปฐมภูมิและความก้าวหน้า)', wList, '(รอสรุปปิดสัปดาห์)');
  pushGroup(specs, '3 Next Actions (สิ่งที่ต้องดำเนินการต่อในสัปดาห์ถัดไป)', aList, '(รอสรุปปิดสัปดาห์)');

  const h2 = (DocumentApp && DocumentApp.ParagraphHeading && DocumentApp.ParagraphHeading.HEADING2) || 'HEADING2';
  const h1 = (DocumentApp && DocumentApp.ParagraphHeading && DocumentApp.ParagraphHeading.HEADING1) || 'HEADING1';

  if (startIdx >= 0) {
    // Insert new paragraphs BEFORE removing old children so Google Docs never fails removing the final body element
    let insertPos = endIdx;
    for (let s = 0; s < specs.length; s++) {
      const p = (insertPos < body.getNumChildren() && body.insertParagraph)
        ? body.insertParagraph(insertPos, specs[s].text)
        : body.appendParagraph(specs[s].text);
      if (specs[s].heading && p && p.setHeading) p.setHeading(h2);
      insertPos++;
    }
    for (let r = endIdx - 1; r >= startIdx; r--) {
      body.removeChild(body.getChild(r));
    }
  } else {
    const topP = body.appendParagraph('3. สรุปประเด็นสำคัญประจำสัปดาห์แบบ 3x3');
    if (topP && topP.setHeading) topP.setHeading(h1);
    for (let s = 0; s < specs.length; s++) {
      const p = body.appendParagraph(specs[s].text);
      if (specs[s].heading && p && p.setHeading) p.setHeading(h2);
    }
  }

  doc.saveAndClose();
  return {
    doc_id: weeklyFile.getId(),
    doc_name: weeklyFile.getName(),
    bottlenecks: bList.length,
    wins: wList.length,
    actions: aList.length
  };
}

/**
 * Web App POST endpoint (รองรับ Content-Type: text/plain เพื่อเลี่ยง CORS preflight จาก GitHub Pages)
 * Actions: login | logout | set_credentials | ping | get_data | save_notion_index | capture_note | capture_clinic | capture_project | capture_weekly_3x3 | refresh_prices | sync_marks | gmail_sync_read
 */
function doPost(e) {
  let body;
  try {
    const raw = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    if (raw.length > MAX_DOPOST_BYTES) {
      return jsonOut_({ ok: false, error: 'ขนาดข้อมูลใหญ่เกินกำหนด' });
    }
    body = JSON.parse(raw);
  } catch (err) {
    return jsonOut_({ ok: false, error: 'รูปแบบ JSON ไม่ถูกต้อง: ' + String(err && err.message || err) });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonOut_({ ok: false, error: 'รูปแบบ JSON ต้องเป็น Object' });
  }

  const props = PropertiesService.getScriptProperties();
  const action = String((body && body.action) || '').trim();

  if (action === 'login') {
    const authLock = LockService.getScriptLock();
    if (!authLock.tryLock(LOCK_WAIT_MS)) {
      return jsonOut_({ ok: false, action: 'login', error: 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่ในอีกสักครู่' });
    }
    let sess = null;
    let authedUsername = '';
    try {
      const lockChk = checkAuthLockout_(props);
      if (!lockChk.ok) {
        return jsonOut_({ ok: false, action: 'login', error: lockChk.error, rate_limited: true });
      }
      const cred = loadAuthCred_(props);
      if (!cred) {
        return jsonOut_({
          ok: false,
          action: 'login',
          error: 'ยังไม่ได้ตั้งค่า Username / Password (เข้าสู่ระบบครั้งแรกด้วย CAPTURE_TOKEN เพื่อตั้งในเมนูความปลอดภัย หรือรัน setupOwnerLogin() ใน Apps Script)'
        });
      }
      const u = String(body.username || '').trim().toLowerCase();
      const p = String(body.password || '').trim();
      const userOk = constantTimeEqual_(u, String(cred.username || '').trim().toLowerCase());
      const passOk = constantTimeEqual_(hashPassword_(p, cred.salt, cred.iter), cred.hash);
      if (!userOk || !passOk) {
        const locked = recordAuthFailure_(props);
        return jsonOut_({
          ok: false,
          action: 'login',
          error: locked ? 'ใส่รหัสผิดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่' : 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
          rate_limited: locked
        });
      }
      if (Number(cred.iter || 0) < PASSWORD_HASH_ITER) {
        try {
          saveAuthCred_(cred.username, p, props);
        } catch (upErr) {
          Logger.log('หมายเหตุ: อัปเกรด hash รหัสผ่านไม่สำเร็จ: ' + upErr);
        }
      }
      clearAuthFailures_(props);
      sess = issueSession_(props, body.device_label || 'web');
      authedUsername = cred.username;
    } finally {
      // ปล่อย Lock ก่อนอ่าน Drive หรือเรียก runSync_() เพื่อป้องกัน deadlock!
      authLock.releaseLock();
    }
    const marks = loadStoredMarks_(props);
    let noteSummaries = {};
    try { noteSummaries = readDriveNoteSummaries_(props); } catch (e) {}
    let notionIndex = null;
    try { notionIndex = readDriveNotionIndex_(props); } catch (e) {}
    const notionUpdated = (notionIndex && notionIndex.generated_at) ? String(notionIndex.generated_at) : '';
    let data = readDriveLiveMasterJson_(props);
    if (!data) {
      try {
        runSync_({ force: true, trigger: 'first_login' });
        data = readDriveLiveMasterJson_(props);
      } catch (err) {
        return jsonOut_({
          ok: true,
          action: 'login',
          session_token: sess.token,
          expires_at: sess.expires_at,
          username: authedUsername,
          marks: marks,
          note_summaries: noteSummaries,
          notion_updated: notionUpdated,
          notion_index: notionIndex,
          data_error: String(err && err.message || err)
        });
      }
    }
    const lastUpdated = (data && data.metadata && data.metadata.last_updated) ? String(data.metadata.last_updated) : '';
    return jsonOut_({
      ok: true,
      action: 'login',
      session_token: sess.token,
      expires_at: sess.expires_at,
      username: authedUsername,
      last_updated: lastUpdated,
      notion_updated: notionUpdated,
      data: data,
      notion_index: notionIndex,
      marks: marks,
      note_summaries: noteSummaries
    });
  }

  const auth = verifyRequestAuth_(body && body.token, props);
  if (!auth.ok) {
    return jsonOut_({ ok: false, error: auth.error, rate_limited: Boolean(auth.rateLimited) });
  }

  if (action === 'ping') {
    const cred = loadAuthCred_(props);
    let notionSync = null;
    try {
      const notionFile = resolveNotionIndexFile_(props);
      if (notionFile) {
        const notionMeta = readNotionMeta_(notionFile, props);
        if (notionMeta && typeof notionMeta.count === 'number') {
          notionSync = { generated_at: notionMeta.generated_at || '', count: notionMeta.count };
        } else {
          const ni = readDriveNotionIndex_(props);
          if (ni && Array.isArray(ni.items)) {
            notionSync = { generated_at: ni.generated_at || '', count: ni.items.length };
          }
        }
      }
    } catch (e) {}
    return jsonOut_({
      ok: true,
      action: 'ping',
      version: SYNC_VERSION,
      server_time: nowBangkok_(),
      has_login: Boolean(cred),
      username: cred ? cred.username : '',
      auth_type: auth.authType,
      price_sync: getPriceSyncStatus_(props),
      notion_sync: notionSync,
      health: getSystemHealth_()
    });
  }

  if (action === 'logout') {
    const lLock = LockService.getScriptLock();
    if (!lLock.tryLock(LOCK_WAIT_MS)) {
      return jsonOut_({ ok: false, action: 'logout', error: 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่ในอีกสักครู่' });
    }
    try {
      const rev = revokeSession_(body.token, Boolean(body.all_devices), props);
      return jsonOut_({ ok: true, action: 'logout', all_devices: Boolean(body.all_devices), revoked: rev.revoked });
    } finally {
      lLock.releaseLock();
    }
  }

  if (action === 'set_credentials') {
    const cLock = LockService.getScriptLock();
    if (!cLock.tryLock(LOCK_WAIT_MS)) {
      return jsonOut_({ ok: false, action: 'set_credentials', error: 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่ในอีกสักครู่' });
    }
    try {
      const lockChk = checkAuthLockout_(props, PROP_PASS_CHANGE_FAILS);
      if (!lockChk.ok) {
        return jsonOut_({ ok: false, action: 'set_credentials', error: lockChk.error, rate_limited: true });
      }
      const existing = loadAuthCred_(props);
      if (existing && auth.authType !== 'capture_token') {
        const curPass = String(body.current_password || '').trim();
        const curOk = curPass && constantTimeEqual_(hashPassword_(curPass, existing.salt, existing.iter), existing.hash);
        if (!curOk) {
          const locked = recordAuthFailure_(props, PROP_PASS_CHANGE_FAILS);
          return jsonOut_({
            ok: false,
            action: 'set_credentials',
            error: locked ? 'ใส่รหัสผิดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่' : 'รหัสผ่านเดิมไม่ถูกต้อง',
            rate_limited: locked
          });
        }
      }
      const saved = saveAuthCred_(body.username || (existing ? existing.username : ''), body.new_password || body.password || '', props);
      const newSess = issueSession_(props, body.device_label || 'web');
      revokeOtherSessions_(newSess.id, props);
      clearAuthFailures_(props);
      clearAuthFailures_(props, PROP_PASS_CHANGE_FAILS);
      return jsonOut_({
        ok: true,
        action: 'set_credentials',
        username: saved.username,
        session_token: newSess.token,
        expires_at: newSess.expires_at
      });
    } catch (err) {
      return jsonOut_({ ok: false, action: 'set_credentials', error: String(err && err.message || err) });
    } finally {
      cLock.releaseLock();
    }
  }

  if (action === 'refresh_prices') {
    try {
      const res = runSync_({ force: true, refreshPrices: true, trigger: 'web_price' });
      return jsonOut_({ ok: true, action: 'refresh_prices', price_sync: res.price_sync, commit: res.commit, warnings: res.warnings || [] });
    } catch (err) {
      return jsonOut_({ ok: false, action: 'refresh_prices', error: String(err && err.message || err) });
    }
  }

  if (action === 'gmail_sync_read') {
    return jsonOut_(handleGmailSyncRead_(body));
  }

  if (action === 'save_note_summary') {
    const sLock = LockService.getScriptLock();
    if (!sLock.tryLock(LOCK_WAIT_MS)) {
      return jsonOut_({ ok: false, action: 'save_note_summary', error: 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่ในอีกสักครู่' });
    }
    try {
      let incoming = null;
      if (body.summaries && typeof body.summaries === 'object' && !Array.isArray(body.summaries)) {
        incoming = body.summaries;
      } else if (body.note_summaries && typeof body.note_summaries === 'object' && !Array.isArray(body.note_summaries)) {
        incoming = body.note_summaries;
      } else {
        const key = String(body.key || '').trim();
        if (!key || key.length > 240 || isDangerousKey_(key)) {
          return jsonOut_({ ok: false, action: 'save_note_summary', error: 'รหัสโน้ตไม่ถูกต้อง' });
        }
        const text = String(body.summary == null ? '' : body.summary).trim().slice(0, 1000);
        const tsNum = Number(body.ts || 0);
        const ts = (isFinite(tsNum) && tsNum > 0) ? Math.floor(tsNum) : Date.now();
        incoming = {};
        incoming[key] = { text: text, ts: ts };
      }
      const cur = readDriveNoteSummaries_(props);
      const merged = mergeNoteSummaries_(cur, incoming);
      if (resolveNoteSummariesFile_(props) && stableNoteSummariesSig_(merged) === stableNoteSummariesSig_(cur)) {
        return jsonOut_({ ok: true, action: 'save_note_summary', unchanged: true, note_summaries: cur });
      }
      const saved = writeDriveNoteSummaries_(merged, props);
      return jsonOut_({ ok: true, action: 'save_note_summary', unchanged: false, note_summaries: saved });
    } catch (err) {
      return jsonOut_({ ok: false, action: 'save_note_summary', error: String(err && err.message || err) });
    } finally {
      sLock.releaseLock();
    }
  }

  if (action === 'get_data') {
    let marks = loadStoredMarks_(props);
    if (body.marks && typeof body.marks === 'object') {
      const mLock = LockService.getScriptLock();
      if (mLock.tryLock(LOCK_WAIT_MS)) {
        try {
          const cur = loadStoredMarks_(props);
          const mergedDone = mergeMarkMaps_(cur.done, cur.done_del, body.marks.done, body.marks.done_del, MARKS_TTL_MS);
          const mergedPins = mergeMarkMaps_(cur.pins, cur.pins_del, body.marks.pins, body.marks.pins_del, 0);
          marks = saveStoredMarks_(props, {
            done: mergedDone.val,
            done_del: mergedDone.del,
            pins: mergedPins.val,
            pins_del: mergedPins.del
          });
        } finally {
          mLock.releaseLock();
        }
      }
    }
    let noteSummaries = {};
    if (body.note_summaries && typeof body.note_summaries === 'object' && !Array.isArray(body.note_summaries)) {
      const nLock = LockService.getScriptLock();
      if (nLock.tryLock(LOCK_WAIT_MS)) {
        try {
          const curSum = readDriveNoteSummaries_(props);
          const prevSig = stableNoteSummariesSig_(curSum);
          const mergedSum = mergeNoteSummaries_(curSum, body.note_summaries);
          if (stableNoteSummariesSig_(mergedSum) !== prevSig || !resolveNoteSummariesFile_(props)) {
            noteSummaries = writeDriveNoteSummaries_(mergedSum, props);
          } else {
            noteSummaries = curSum;
          }
        } catch (sumErr) {
          Logger.log('หมายเหตุ: ซิงก์ note_summaries ใน get_data ไม่สำเร็จ: ' + sumErr);
          try { noteSummaries = readDriveNoteSummaries_(props); } catch (e) {}
        } finally {
          nLock.releaseLock();
        }
      } else {
        try { noteSummaries = readDriveNoteSummaries_(props); } catch (e) {}
      }
    } else {
      try { noteSummaries = readDriveNoteSummaries_(props); } catch (e) {}
    }

    const liveFile = resolveLiveDataFile_(props);
    const liveMeta = readLiveMeta_(liveFile, props);
    let data = null;
    let lastUpdated = '';
    let masterUnchanged = false;
    if (body.known_updated && liveMeta && liveMeta.last_updated && liveMeta.last_updated === String(body.known_updated)) {
      lastUpdated = liveMeta.last_updated;
      masterUnchanged = true;
    } else {
      data = readDriveLiveMasterJson_(props);
      if (!data) {
        try {
          runSync_({ force: true, trigger: 'first_fetch' });
          data = readDriveLiveMasterJson_(props);
        } catch (err) {
          return jsonOut_({ ok: false, action: 'get_data', error: String(err && err.message || err) });
        }
      }
      if (!data) {
        return jsonOut_({ ok: false, action: 'get_data', error: 'ไม่พบข้อมูล ' + LIVE_DATA_FILE_NAME + ' ใน Private Drive' });
      }
      lastUpdated = (data.metadata && data.metadata.last_updated) ? String(data.metadata.last_updated) : '';
      masterUnchanged = Boolean(body.known_updated && lastUpdated && lastUpdated === String(body.known_updated));
    }

    let notionIndex = null;
    let notionUpdated = '';
    let notionUnchanged = false;
    const notionFile = resolveNotionIndexFile_(props);
    if (!notionFile) {
      notionUpdated = '';
      notionUnchanged = !body.known_notion_updated;
    } else if (masterUnchanged) {
      const notionMeta = readNotionMeta_(notionFile, props);
      if (notionMeta && notionMeta.generated_at && String(body.known_notion_updated || '') === notionMeta.generated_at) {
        notionUpdated = notionMeta.generated_at;
        notionUnchanged = true;
      } else {
        try { notionIndex = readDriveNotionIndex_(props); } catch (e) {}
        notionUpdated = (notionIndex && notionIndex.generated_at) ? String(notionIndex.generated_at) : '';
        notionUnchanged = Boolean(notionUpdated) && String(body.known_notion_updated || '') === notionUpdated;
      }
    } else {
      try { notionIndex = readDriveNotionIndex_(props); } catch (e) {}
      notionUpdated = (notionIndex && notionIndex.generated_at) ? String(notionIndex.generated_at) : '';
      notionUnchanged = Boolean(notionUpdated) && String(body.known_notion_updated || '') === notionUpdated;
    }

    if (masterUnchanged) {
      const resp = {
        ok: true,
        action: 'get_data',
        unchanged: true,
        last_updated: lastUpdated,
        notion_updated: notionUpdated,
        marks: marks,
        note_summaries: noteSummaries
      };
      if (!notionUnchanged) resp.notion_index = notionIndex;
      return jsonOut_(resp);
    }
    return jsonOut_({
      ok: true,
      action: 'get_data',
      unchanged: false,
      last_updated: lastUpdated,
      notion_updated: notionUpdated,
      data: data,
      notion_index: notionIndex,
      marks: marks,
      note_summaries: noteSummaries
    });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    return jsonOut_({ ok: false, error: 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่ในอีกสักครู่' });
  }

  let shouldSync = false;
  let result = null;
  try {
    if (action === 'sync_marks') {
      const cur = loadStoredMarks_(props);
      const mode = String(body.mode || 'merge');
      let saved;
      if (mode === 'pull') {
        saved = cur;
      } else if (mode === 'push') {
        saved = saveStoredMarks_(props, {
          done: body.done,
          done_del: body.done_del,
          pins: body.pins,
          pins_del: body.pins_del
        });
      } else {
        const mergedDone = mergeMarkMaps_(cur.done, cur.done_del, body.done, body.done_del, MARKS_TTL_MS);
        const mergedPins = mergeMarkMaps_(cur.pins, cur.pins_del, body.pins, body.pins_del, 0);
        saved = saveStoredMarks_(props, {
          done: mergedDone.val,
          done_del: mergedDone.del,
          pins: mergedPins.val,
          pins_del: mergedPins.del
        });
      }
      return jsonOut_({ ok: true, action: 'sync_marks', mode: mode, marks: saved });
    }

    if (action === 'save_notion_index') {
      const incoming = (body.notion_index && typeof body.notion_index === 'object') ? body.notion_index : body;
      if (!incoming || !Array.isArray(incoming.items)) {
        return jsonOut_({ ok: false, action: 'save_notion_index', error: 'ข้อมูล notion_index ไม่ถูกต้อง (ต้องมี array items)' });
      }
      if (incoming.items.length === 0 && !body.allow_empty) {
        const existing = readDriveNotionIndex_(props);
        if (existing && Array.isArray(existing.items) && existing.items.length > 0) {
          return jsonOut_({
            ok: false,
            action: 'save_notion_index',
            error: 'ปฏิเสธการเขียนทับด้วยรายการว่าง (ส่ง allow_empty: true หากตั้งใจล้าง)'
          });
        }
      }
      const prepared = prepareNotionIndexDoc_(incoming);
      const existingFile = resolveNotionIndexFile_(props);
      if (existingFile && !body.force) {
        const existingMeta = readNotionMeta_(existingFile, props);
        let existingHash = existingMeta ? String(existingMeta.items_hash || '') : '';
        let existingGen = existingMeta ? String(existingMeta.generated_at || '') : '';
        if (!existingHash) {
          const existingDoc = readDriveNotionIndex_(props);
          if (existingDoc && Array.isArray(existingDoc.items)) {
            existingHash = existingDoc.items_hash || computeNotionItemsHash_(existingDoc.items);
            existingGen = String(existingDoc.generated_at || '');
          }
        }
        if (existingHash && existingHash === prepared.itemsHash) {
          return jsonOut_({
            ok: true,
            action: 'save_notion_index',
            unchanged: true,
            saved: {
              target: 'private_drive',
              file_id: existingFile.getId(),
              bytes: 0,
              item_count: prepared.items.length,
              generated_at: existingGen || prepared.generatedAt,
              items_hash: prepared.itemsHash,
              unchanged: true
            }
          });
        }
      }
      const saved = writeDriveNotionIndex_(incoming, props, prepared);
      return jsonOut_({ ok: true, action: 'save_notion_index', unchanged: false, saved: saved });
    }

    const todayIso = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');

    if (action === 'capture_note') {
      const sourceFile = sanitizeDocCell_(body.source_file || body.title);
      const topic = sanitizeDocCell_(body.topic);
      const docUrl = sanitizeHttpUrl_(body.doc_url || body.url) || '-';
      if (!sourceFile && !topic && docUrl === '-') {
        return jsonOut_({ ok: false, error: 'กรุณาระบุชื่อเรื่อง หัวข้อ หรือลิงก์อย่างน้อย 1 ช่อง' });
      }
      const captured = normalizeIsoDate_(body.captured || todayIso, null, 'capture_note.captured') || todayIso;
      const origin = sanitizeDocCell_(body.origin || (docUrl !== '-' ? 'web' : 'quick'), 100) || 'quick';
      const processed = normalizeYesNo_(body.processed || 'N', 'N');
      const linksTo = sanitizeDocCell_(body.links_to || '-') || '-';
      const finalSource = sourceFile || (topic ? truncate_(topic, 60) : 'quick-note-' + todayIso);

      const doc = DocumentApp.openById(MASTER_DB_DOC_ID);
      const found = findEditableTableByHeaders_(doc.getBody(), ['captured', 'source_file']);
      if (!found) return jsonOut_({ ok: false, error: 'ไม่พบตาราง NOTE_INBOX ใน 00_MASTER_LOG_DB' });
      const rowMap = {
        captured: captured,
        source_file: finalSource,
        origin: origin,
        topic: topic || finalSource,
        processed: processed,
        links_to: linksTo,
        doc_url: docUrl
      };
      const vals = found.headers.map(function (h) { return rowMap[h] !== undefined ? rowMap[h] : '-'; });
      appendExactRow_(found.table, vals);
      doc.saveAndClose();
      shouldSync = body.sync !== false;
      result = { ok: true, action: 'capture_note', mode: 'appended', row: rowMap };
    } else if (action === 'capture_clinic') {
      const dateStr = normalizeIsoDate_(body.date || todayIso, null, 'capture_clinic.date') || todayIso;
      const replaceMode = Boolean(body.replace);
      const doc = DocumentApp.openById(MASTER_DB_DOC_ID);
      const tables = findAllEditableTablesByHeaders_(doc.getBody(), ['date', 'am_work']);
      if (!tables.length) return jsonOut_({ ok: false, error: 'ไม่พบตาราง BRIEF_LOG ใน 00_MASTER_LOG_DB' });

      const hasVolInput = function (v) { return v !== undefined && v !== null && String(v).trim() !== ''; };
      const cleanStr = function (v) { return sanitizeDocCell_(v); };

      const rowMap = replaceMode ? {
        date: dateStr,
        am_work: cleanStr(body.am_work) || '-',
        am_volume: hasVolInput(body.am_volume) ? normalizeVolume_(body.am_volume, '-') : '-',
        pm_work: cleanStr(body.pm_work) || '-',
        pm_volume: hasVolInput(body.pm_volume) ? normalizeVolume_(body.pm_volume, '-') : '-',
        overtime: cleanStr(body.overtime) || 'ไม่มี',
        ot_volume: hasVolInput(body.ot_volume) ? normalizeVolume_(body.ot_volume, '-') : '-',
        home_ward: normalizeYesNo_(body.home_ward, 'N'),
        palliative: normalizeYesNo_(body.palliative, 'N'),
        issue: cleanStr(body.issue) || '-',
        action: cleanStr(body.action_note !== undefined ? body.action_note : body.action_text) || '-',
        link_proj: cleanStr(body.link_proj) || '-'
      } : {
        date: dateStr,
        am_work: cleanStr(body.am_work),
        am_volume: hasVolInput(body.am_volume) ? normalizeVolume_(body.am_volume, '') : '',
        pm_work: cleanStr(body.pm_work),
        pm_volume: hasVolInput(body.pm_volume) ? normalizeVolume_(body.pm_volume, '') : '',
        overtime: cleanStr(body.overtime),
        ot_volume: hasVolInput(body.ot_volume) ? normalizeVolume_(body.ot_volume, '') : '',
        home_ward: body.home_ward ? normalizeYesNo_(body.home_ward, 'N') : '',
        palliative: body.palliative ? normalizeYesNo_(body.palliative, 'N') : '',
        issue: cleanStr(body.issue),
        action: cleanStr(body.action_note || body.action_text),
        link_proj: cleanStr(body.link_proj)
      };
      if (body.doc_url !== undefined && isNonEmptyVal_(body.doc_url)) {
        const safeUrl = sanitizeHttpUrl_(body.doc_url);
        if (safeUrl) rowMap.doc_url = safeUrl;
      }

      let matchTbl = null;
      let matchRow = null;
      for (let tIdx = 0; tIdx < tables.length; tIdx++) {
        const tblObj = tables[tIdx];
        const dateCol = tblObj.headers.indexOf('date');
        for (let r = 1; r < tblObj.table.getNumRows(); r++) {
          const cellDate = normalizeIsoDate_(tblObj.table.getRow(r).getCell(dateCol).getText(), null, 'match');
          if (cellDate === dateStr) {
            matchTbl = tblObj;
            matchRow = tblObj.table.getRow(r);
            break;
          }
        }
        if (matchRow) break;
      }

      let mode = 'appended';
      if (matchRow) {
        setRowCellsMerge_(matchRow, matchTbl.headers, rowMap, !replaceMode);
        mode = 'updated';
      } else {
        const targetTbl = tables[tables.length - 1];
        const vals = targetTbl.headers.map(function (h) {
          if (h === 'home_ward' || h === 'palliative') return rowMap[h] || 'N';
          return isNonEmptyVal_(rowMap[h]) ? rowMap[h] : '-';
        });
        appendExactRow_(targetTbl.table, vals);
      }
      doc.saveAndClose();

      let weeklyUpdated = false;
      try {
        const wkRes = updateWeeklyDocRow_(dateStr, rowMap, replaceMode);
        weeklyUpdated = Boolean(wkRes && wkRes.updated);
      } catch (wkErr) {
        Logger.log('หมายเหตุ: อัปเดตไฟล์ Weekly Doc ไม่สำเร็จ (' + String(wkErr && wkErr.message || wkErr) + ')');
      }

      shouldSync = body.sync !== false;
      result = { ok: true, action: 'capture_clinic', mode: mode, date: dateStr, weekly_updated: weeklyUpdated, row: rowMap };
    } else if (action === 'capture_project') {
      const projId = sanitizeDocCell_(body.proj_id, 60).toUpperCase();
      if (!projId) return jsonOut_({ ok: false, error: 'กรุณาระบุรหัสโครงการ (proj_id)' });
      const replaceMode = Boolean(body.replace);
      const doc = DocumentApp.openById(MASTER_DB_DOC_ID);
      const tables = findAllEditableTablesByHeaders_(doc.getBody(), ['proj_id', 'name']);
      if (!tables.length) return jsonOut_({ ok: false, error: 'ไม่พบตาราง PROJECT_BOARD ใน 00_MASTER_LOG_DB' });

      const cleanStr = function (v) { return sanitizeDocCell_(v); };
      const rawDomain = cleanStr(body.domain);
      const rawPhase = cleanStr(body.phase);
      const rawImpact = cleanStr(body.impact);
      const rawBlocker = cleanStr(body.blocker);
      const rawDue = cleanStr(body.due);

      const rowMap = replaceMode ? {
        proj_id: projId,
        name: cleanStr(body.name) || '-',
        domain: rawDomain ? normalizeProjectDomain_(rawDomain) : '-',
        phase: rawPhase ? normalizeProjectPhase_(rawPhase) : 'planning',
        stakeholder: cleanStr(body.stakeholder) || '-',
        blocker: normalizeProjectBlocker_(rawBlocker),
        next_action: cleanStr(body.next_action) || '-',
        due: rawDue && rawDue !== '-' ? (normalizeIsoDate_(rawDue, null, 'due') || '-') : '-',
        last_update: todayIso,
        impact: rawImpact ? normalizeProjectImpact_(rawImpact) : '-'
      } : {
        proj_id: projId,
        name: cleanStr(body.name),
        domain: rawDomain ? normalizeProjectDomain_(rawDomain) : '',
        phase: rawPhase ? normalizeProjectPhase_(rawPhase) : '',
        stakeholder: cleanStr(body.stakeholder),
        blocker: rawBlocker ? normalizeProjectBlocker_(rawBlocker) : '',
        next_action: cleanStr(body.next_action),
        due: rawDue ? normalizeIsoDate_(rawDue, null, 'due') : '',
        last_update: todayIso,
        impact: rawImpact ? normalizeProjectImpact_(rawImpact) : ''
      };
      if (body.doc_url !== undefined && isNonEmptyVal_(body.doc_url)) {
        const safeUrl = sanitizeHttpUrl_(body.doc_url);
        if (safeUrl) rowMap.doc_url = safeUrl;
      }

      let matchTbl = null;
      let matchRow = null;
      for (let tIdx = 0; tIdx < tables.length; tIdx++) {
        const tblObj = tables[tIdx];
        const idCol = tblObj.headers.indexOf('proj_id');
        for (let r = 1; r < tblObj.table.getNumRows(); r++) {
          const cellId = String(tblObj.table.getRow(r).getCell(idCol).getText() || '').trim().toUpperCase();
          if (cellId === projId) {
            matchTbl = tblObj;
            matchRow = tblObj.table.getRow(r);
            break;
          }
        }
        if (matchRow) break;
      }

      let mode = 'appended';
      if (matchRow) {
        setRowCellsMerge_(matchRow, matchTbl.headers, rowMap, !replaceMode);
        mode = 'updated';
      } else {
        const targetTbl = tables[tables.length - 1];
        const vals = targetTbl.headers.map(function (h) {
          if (h === 'phase') return rowMap[h] || 'planning';
          if (h === 'last_update') return todayIso;
          return isNonEmptyVal_(rowMap[h]) ? rowMap[h] : '-';
        });
        appendExactRow_(targetTbl.table, vals);
      }
      doc.saveAndClose();
      shouldSync = body.sync !== false;
      result = { ok: true, action: 'capture_project', mode: mode, proj_id: projId, row: rowMap };
    } else if (action === 'capture_weekly_3x3') {
      const updated = updateWeekly3x3InDoc_(body.bottlenecks, body.wins, body.actions);
      shouldSync = body.sync !== false;
      result = Object.assign({ ok: true, action: 'capture_weekly_3x3' }, updated);
    } else {
      return jsonOut_({ ok: false, error: 'ไม่รู้จัก action: ' + action });
    }
  } catch (err) {
    return jsonOut_({ ok: false, action: action, error: String(err && err.message || err) });
  } finally {
    // ปล่อย Lock ก่อนเรียก runSync_() เพื่อป้องกัน deadlock!
    lock.releaseLock();
  }

  if (shouldSync && result && result.ok) {
    try {
      const syncRes = runSync_({ force: true, trigger: action });
      result.synced = true;
      result.commit = syncRes.commit;
      result.warnings = syncRes.warnings || [];
    } catch (err) {
      result.synced = false;
      result.sync_error = String(err && err.message || err);
    }
  }
  return jsonOut_(result);
}

/* ============================================================================
 * MAINTENANCE / DIAGNOSTICS (รันเองจาก Editor)
 * ========================================================================== */

/** ลบ Trigger ของ checkAndSyncToGitHub ทั้งหมดแล้วสร้างใหม่ทุก 10 นาที */
function installSyncTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'checkAndSyncToGitHub') { ScriptApp.deleteTrigger(t); removed++; }
  });
  ScriptApp.newTrigger('checkAndSyncToGitHub').timeBased().everyMinutes(SYNC_INTERVAL_MINUTES).create();
  Logger.log('ลบ Sync Trigger เดิม ' + removed + ' ตัว และสร้างใหม่ทุก ' + SYNC_INTERVAL_MINUTES + ' นาที');
}

/** ลบ Trigger ของ createCurrentWeekDoc ทั้งหมดแล้วสร้างใหม่ทุกวันจันทร์ 06:00 น. */
function installWeeklyInitTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'createCurrentWeekDoc') { ScriptApp.deleteTrigger(t); removed++; }
  });
  ScriptApp.newTrigger('createCurrentWeekDoc').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(6).inTimezone(TZ).create();
  Logger.log('ลบ Weekly Init Trigger เดิม ' + removed + ' ตัว และสร้างใหม่ทุกวันจันทร์ 06:00 น. (' + TZ + ')');
}

/** ลบ Trigger ของ dailyPriceRefresh ทั้งหมดแล้วสร้างใหม่ทุกวันเวลา 04:00 น. (Asia/Bangkok) */
function installPriceRefreshTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyPriceRefresh') { ScriptApp.deleteTrigger(t); removed++; }
  });
  ScriptApp.newTrigger('dailyPriceRefresh').timeBased().everyDays(1).atHour(PRICE_REFRESH_HOUR_BKK).inTimezone(TZ).create();
  Logger.log('ลบ Price Refresh Trigger เดิม ' + removed + ' ตัว และสร้างใหม่ทุกวันเวลา 04:00 น. (' + TZ + ')');
}

/** ติดตั้ง Trigger ทั้งหมด (Sync ทุก 10 นาที + Weekly ทุกจันทร์ 06:00 + ราคาสินทรัพย์ทุกวัน 04:00) */
function installAllTriggers() {
  installSyncTrigger();
  installWeeklyInitTrigger();
  installPriceRefreshTrigger();
}

/** แสดง Trigger ทั้งหมดของโปรเจกต์ */
function listSyncTriggers() {
  const ts = ScriptApp.getProjectTriggers();
  ts.forEach(function (t) {
    Logger.log(t.getHandlerFunction() + ' | ' + t.getEventType() + ' | id=' + t.getUniqueId());
  });
  Logger.log('รวม ' + ts.length + ' Trigger');
}

/** จับเวลาทุกขั้นตอนโดยไม่ Push — ใช้ยืนยันว่าคอขวดหายไปแล้วและดู warnings */
function diagnoseSync() {
  const t0 = Date.now();
  const warnings = [];
  const props = PropertiesService.getScriptProperties();
  const syncTarget = String(props.getProperty(PROP_SYNC_TARGET) || 'private_drive').trim();
  const lap = function (label, t) { Logger.log(label + ': ' + (Date.now() - t) + ' ms'); return Date.now(); };
  let t = Date.now();
  const weeklyFile = getLatestWeeklyFile_();
  t = lap('ค้นหาไฟล์ Weekly ล่าสุด (' + (weeklyFile ? weeklyFile.getName() : 'ไม่พบ') + ')', t);
  const emailFile = resolveEmailDigestFile_(props);
  t = lap('ค้นหาไฟล์ Email Digest (' + (emailFile ? emailFile.getName() : 'ใช้ Section 7 ใน Master DB') + ')', t);
  const masterDoc = readDocument_(MASTER_DB_DOC_ID, Date.now() + 60 * 1000);
  t = lap('อ่าน 00_MASTER_LOG_DB ด้วย Docs API', t);
  const weeklyDoc = weeklyFile ? readDocument_(weeklyFile.getId(), Date.now() + 60 * 1000) : null;
  t = lap('อ่านไฟล์ Weekly ด้วย Docs API', t);
  const emailDoc = emailFile ? readDocument_(emailFile.getId(), Date.now() + 60 * 1000) : null;
  if (emailDoc) t = lap('อ่านไฟล์ Email Digest ด้วย Docs API', t);
  const base = readBaseJson_();
  t = lap('อ่าน 00_MASTER_DATA_BASE.json', t);
  let remote = null;
  if (syncTarget === 'github_legacy') {
    try {
      remote = readRemoteMasterJson_(Date.now() + 30 * 1000);
      t = lap('อ่าน remote 00_MASTER_DATA.json จาก GitHub', t);
    } catch (e) {
      Logger.log('หมายเหตุ: ข้ามการอ่าน remote 00_MASTER_DATA.json (' + truncate_(e && e.message || e, 120) + ')');
    }
  } else {
    try {
      remote = readDriveLiveMasterJson_(props);
      t = lap('อ่าน ' + LIVE_DATA_FILE_NAME + ' จาก Private Drive', t);
    } catch (e) {
      Logger.log('หมายเหตุ: ข้ามการอ่าน ' + LIVE_DATA_FILE_NAME + ' (' + truncate_(e && e.message || e, 120) + ')');
    }
  }
  const live = extractMasterData_(masterDoc, warnings);
  if (emailDoc) {
    const dedicated = extractEmailDigestFromDoc_(emailDoc, warnings);
    if (dedicated.length) live.email_digest = dedicated;
  }
  const weekly = weeklyDoc ? extractWeeklyData_(weeklyDoc, weeklyFile, warnings) : { meta: null, schedule: [], summary3x3: null };
  const payload = buildPayload_(base, live, weekly, remote);
  lap('Parse + Merge', t);
  let notionCount = 0;
  let noteSumCount = 0;
  try {
    const ni = readDriveNotionIndex_(props);
    notionCount = (ni && Array.isArray(ni.items)) ? ni.items.length : 0;
  } catch (e) {}
  try {
    const ns = readDriveNoteSummaries_(props);
    noteSumCount = ns ? Object.keys(ns).length : 0;
  } catch (e) {}
  Logger.log('โหมดซิงก์: ' + syncTarget + ' | ตารางที่รู้จัก: ' + live.table_count + ' | live brief_log: ' + live.brief_log.length + ' | counts: ' + JSON.stringify(countsOf_(payload)));
  Logger.log('Notion Index: ' + notionCount + ' รายการ | Note Summaries: ' + noteSumCount + ' รายการ');
  Logger.log('สัปดาห์: ' + JSON.stringify(payload.weekly_meta || null));
  if (warnings.length) Logger.log('Warnings: ' + JSON.stringify(uniqueStrings_(warnings)));
  Logger.log('ขนาด JSON: ' + JSON.stringify(payload, null, 2).length + ' ตัวอักษร | รวม ' + (Date.now() - t0) + ' ms');
}

/** ตรวจ GITHUB_TOKEN: สิทธิ์ push และวันหมดอายุ (Fine-grained PAT จะมี header แจ้งวันหมดอายุ) */
function testGitHubToken() {
  const res = UrlFetchApp.fetch('https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO, {
    method: 'get', headers: githubHeaders_(), muteHttpExceptions: true
  });
  const headers = res.getAllHeaders();
  let expiry = '';
  Object.keys(headers).forEach(function (k) {
    if (k.toLowerCase() === 'github-authentication-token-expiration') expiry = headers[k];
  });
  Logger.log('HTTP ' + res.getResponseCode());
  if (res.getResponseCode() === 200) {
    const repo = JSON.parse(res.getContentText());
    Logger.log('สิทธิ์: ' + JSON.stringify(repo.permissions || {}));
  } else {
    Logger.log(truncate_(res.getContentText(), 300));
  }
  Logger.log('Token หมดอายุ: ' + (expiry || 'ไม่ระบุ (classic token แบบไม่หมดอายุ หรือไม่ส่ง header)'));
}

/** ล้าง signature เพื่อให้รอบถัดไปซิงก์แน่นอน */
function resetSyncSignature() {
  PropertiesService.getScriptProperties().deleteProperty(PROP_SIGNATURE);
  Logger.log('ล้าง LAST_SYNCED_SIGNATURE แล้ว');
}

/* ============================================================================
 * UTILS
 * ========================================================================== */

function uniqueStrings_(arr) {
  const seen = Object.create(null);
  const out = [];
  (arr || []).forEach(function (s) {
    const k = String(s || '').trim();
    if (!k || seen[k]) return;
    seen[k] = true;
    out.push(k);
  });
  return out;
}

function isDangerousKey_(key) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function utf8ByteLength_(str) {
  return Utilities.newBlob(String(str == null ? '' : str)).getBytes().length;
}

function sanitizeHttpUrl_(raw, opts) {
  opts = opts || {};
  const s = String(raw == null ? '' : raw).trim();
  if (!s || /[\s\u0000-\u001f\u007f]/.test(s)) return '';
  const schemeRe = opts.httpsOnly ? /^https:\/\//i : /^https?:\/\//i;
  if (!schemeRe.test(s)) return '';
  if (opts.hostRe) {
    const m = s.match(/^https?:\/\/([^\/?#]+)/i);
    if (!m || !opts.hostRe.test(m[1])) return '';
  }
  return s;
}

function sanitizeDocCell_(val, maxLen) {
  const cleaned = String(val == null ? '' : val).replace(/[\r\n]+/g, ' ').trim();
  const limit = Number(maxLen) > 0 ? Number(maxLen) : 2000;
  return cleaned.length > limit ? cleaned.substring(0, limit) : cleaned;
}

function stableNoteSummariesSig_(mapObj) {
  const src = (mapObj && typeof mapObj === 'object') ? mapObj : {};
  const rows = Object.keys(src).sort().map(function (k) {
    const entry = src[k] || {};
    return [k, String(entry.text == null ? '' : entry.text), Number(entry.ts || 0)];
  });
  return JSON.stringify(rows);
}

function fileUpdatedIso_(file) {
  try {
    return (file && file.getLastUpdated) ? file.getLastUpdated().toISOString() : '';
  } catch (e) {
    return '';
  }
}

function nowBangkok_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function truncate_(s, n) {
  s = String(s || '');
  return s.length > n ? s.substring(0, n) + '…' : s;
}
