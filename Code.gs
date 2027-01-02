/**
 * Second Brain — Apps Script v7.0.0 (Firebase Firestore One-Way Bridge)
 *
 * Strictly zero hardcoded personal IDs/names/calendars/tokens.
 * Configure everything once via Script Properties using setupFirebaseConfig({...}).
 *
 * Responsibilities (one-way sync into Firebase Firestore):
 *   1. Schedule: Google Calendar + Schedule Sheet -> clinic_logs/{YYYY-MM-DD}
 *      (strict updateMask on 10 schedule fields only; never touches user volumes/notes)
 *   2. Mail: Gmail inbox snippets (last 7d, max 80) -> emails/{thread_id}
 *      (applies gmail_sync_pending mark_read/mark_unread back to Gmail; never overwrites custom_category)
 *   3. Reference: 05_Reference Drive folder -> reference_index/meta + chunk_0..N
 *   4. Gemini-synced tables: 00_MASTER_LOG_DB (project_board, stock_master, watchlist)
 *      + Yahoo Finance prices -> gemini_synced/latest
 *   5. Notion webhook: doPost accepts ONLY action === 'save_notion_index' authenticated
 *      by dedicated NOTION_SYNC_TOKEN -> notion_index/meta + chunk_0..N.
 *   6. doGet is permanently disabled (client reads directly from Firestore with Firebase Auth).
 */

const SYNC_VERSION = '7.0.0';
const SCHEMA_VERSION = '7.0-Firebase-Private';
const TZ = 'Asia/Bangkok';

const SYNC_INTERVAL_MINUTES = 10;
const REF_SCAN_INTERVAL_MS = 20 * 60 * 1000;
const REF_SCAN_MAX_FILES = 5000;
const REF_CHUNK_SIZE = 350;
const NOTION_CHUNK_SIZE = 300;
const GMAIL_MAX_THREADS = 80;
const PRICE_REFRESH_HOUR_BKK = 4;
const PRICE_FAILED_RETRY_MS = 30 * 60 * 1000;
const PRICE_FETCH_BATCH_SIZE = 8;
const SOFT_TIME_LIMIT_MS = 4.5 * 60 * 1000;
const HARD_DEADLINE_MS = 5.3 * 60 * 1000;
const LOCK_WAIT_MS = 10 * 1000;
const MAX_DOPOST_BYTES = 15 * 1024 * 1024;
const PROP_VALUE_SOFT_LIMIT = 8000;
const RETRYABLE_HTTP = [408, 429, 500, 502, 503, 504];

const AUTH_MAX_FAILS = 10;
const AUTH_LOCKOUT_MS = 15 * 60 * 1000;
const MARKS_TTL_MS = 60 * 24 * 3600 * 1000;
const MARKS_MAX_TOMBSTONES = 300;

const SCHEDULE_MASK_FIELDS = [
  'date', 'day_label', 'week_code', 'am_work', 'pm_work', 'overtime',
  'schedule_hw', 'schedule_pal', 'schedule_locked', 'schedule_synced_at'
];

const EMAIL_MASK_FIELDS = [
  'thread_id', 'date', 'time', 'timestamp_ms', 'sender', 'subject',
  'snippet', 'is_unread', 'gmail_sync_pending', 'gmail_url', 'updated_at'
];

const PROP_PRICE_CACHE = 'ASSET_PRICE_CACHE_V1';
const PROP_PRICE_STATUS = 'ASSET_PRICE_STATUS_V1';
const PROP_PRICE_OVERRIDES = 'PRICE_SYMBOL_OVERRIDES';
const PROP_REF_SCAN_META = 'REF_SCAN_META_V1';
const PROP_LAST_SYNC_REQUESTS = 'LAST_SYNC_REQUESTS_V1';
const PROP_NOTION_HASH = 'NOTION_ITEMS_HASH_V1';
const PROP_NOTION_FAILS = 'NOTION_AUTH_FAIL_TRACKER';

const CONFIG_KEYS = [
  'FIREBASE_PROJECT_ID',
  'FIREBASE_DATABASE_ID',
  'MASTER_DB_DOC_ID',
  'REFERENCE_FOLDER_ID',
  'SCHEDULE_SHEET_ID',
  'SYS_ROLLING_DOC_ID',
  'STOCK_ROLLING_DOC_ID',
  'WEEKLY_FOLDER_ID',
  'INDEX_FOLDER_ID',
  'BASE_JSON_FILE_ID',
  'DOCTOR_NAME_MATCH',
  'CALENDAR_NAMES_JSON',
  'OWNER_DISPLAY_NAME',
  'WORKSPACE_LABEL',
  'NOTION_SYNC_TOKEN'
];

const DOCS_CELL_FIELDS = 'paragraph/elements(textRun(content,textStyle/link/url),richLink/richLinkProperties(title,uri))';
const DOCS_FIELDS = 'title,body/content(' + DOCS_CELL_FIELDS + ',table/tableRows/tableCells/content(' + DOCS_CELL_FIELDS + '))';

const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const THAI_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const THAI_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

/* ==================== PUBLIC ENTRY POINTS ==================== */

function setupFirebaseConfig(cfg) {
  const props = PropertiesService.getScriptProperties();
  const input = (cfg && typeof cfg === 'object') ? cfg : {};
  const updated = [];
  CONFIG_KEYS.forEach(function (k) {
    if (Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined && input[k] !== null) {
      const raw = (k === 'CALENDAR_NAMES_JSON' && Array.isArray(input[k]))
        ? JSON.stringify(input[k])
        : String(input[k]).trim();
      if (raw !== '') {
        props.setProperty(k, raw);
        updated.push(k);
      }
    }
  });
  if (!props.getProperty('FIREBASE_DATABASE_ID')) {
    props.setProperty('FIREBASE_DATABASE_ID', 'second-brain-db');
    updated.push('FIREBASE_DATABASE_ID');
  }
  if (!props.getProperty('WORKSPACE_LABEL')) {
    props.setProperty('WORKSPACE_LABEL', 'Personal Workspace');
    updated.push('WORKSPACE_LABEL');
  }
  let generatedToken = false;
  if (!props.getProperty('NOTION_SYNC_TOKEN')) {
    props.setProperty('NOTION_SYNC_TOKEN', generateSecureToken_('nt'));
    updated.push('NOTION_SYNC_TOKEN');
    generatedToken = true;
  }
  const tok = String(props.getProperty('NOTION_SYNC_TOKEN') || '');
  const masked = tok.length > 10 ? (tok.slice(0, 6) + '...' + tok.slice(-4)) : '(set)';
  Logger.log('setupFirebaseConfig updated: ' + updated.join(', '));
  Logger.log('NOTION_SYNC_TOKEN (masked): ' + masked + (generatedToken ? ' [newly generated]' : ''));
  return { ok: true, updated: updated, notion_token_masked: masked, generated_token: generatedToken };
}

function getConfig_(props) {
  props = props || PropertiesService.getScriptProperties();
  const rawCals = props.getProperty('CALENDAR_NAMES_JSON') || '[]';
  let calendarNames = [];
  try {
    const parsed = JSON.parse(rawCals);
    if (Array.isArray(parsed)) {
      calendarNames = parsed.map(function (c) { return String(c || '').trim(); }).filter(Boolean);
    }
  } catch (e) {
    calendarNames = String(rawCals).split(',').map(function (c) { return c.trim(); }).filter(Boolean);
  }
  return {
    projectId: String(props.getProperty('FIREBASE_PROJECT_ID') || '').trim(),
    databaseId: String(props.getProperty('FIREBASE_DATABASE_ID') || 'second-brain-db').trim(),
    masterDbDocId: String(props.getProperty('MASTER_DB_DOC_ID') || '').trim(),
    referenceFolderId: String(props.getProperty('REFERENCE_FOLDER_ID') || '').trim(),
    scheduleSheetId: String(props.getProperty('SCHEDULE_SHEET_ID') || '').trim(),
    sysRollingDocId: String(props.getProperty('SYS_ROLLING_DOC_ID') || '').trim(),
    stockRollingDocId: String(props.getProperty('STOCK_ROLLING_DOC_ID') || '').trim(),
    weeklyFolderId: String(props.getProperty('WEEKLY_FOLDER_ID') || '').trim(),
    indexFolderId: String(props.getProperty('INDEX_FOLDER_ID') || '').trim(),
    baseJsonFileId: String(props.getProperty('BASE_JSON_FILE_ID') || '').trim(),
    doctorNameMatch: String(props.getProperty('DOCTOR_NAME_MATCH') || '').trim(),
    calendarNames: calendarNames,
    ownerDisplayName: String(props.getProperty('OWNER_DISPLAY_NAME') || '').trim(),
    workspaceLabel: String(props.getProperty('WORKSPACE_LABEL') || 'Personal Workspace').trim() || 'Personal Workspace',
    notionSyncToken: String(props.getProperty('NOTION_SYNC_TOKEN') || '').trim()
  };
}

function checkAndSyncToFirebase() {
  return runFirebaseSync_({ force: false });
}

function syncNow() {
  return runFirebaseSync_({ force: true, forceRefScan: true });
}

function dailyPriceRefresh() {
  return runFirebaseSync_({ force: true, refreshPrices: true });
}

function installAllTriggers() {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    const fn = t.getHandlerFunction();
    if (fn === 'checkAndSyncToFirebase' || fn === 'dailyPriceRefresh') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('checkAndSyncToFirebase').timeBased().everyMinutes(SYNC_INTERVAL_MINUTES).create();
  ScriptApp.newTrigger('dailyPriceRefresh').timeBased().atHour(PRICE_REFRESH_HOUR_BKK).everyDays(1).inTimezone(TZ).create();
  Logger.log('Installed triggers: checkAndSyncToFirebase (' + SYNC_INTERVAL_MINUTES + 'm), dailyPriceRefresh (04:00 BKK)');
  return listSyncTriggers();
}

function listSyncTriggers() {
  const list = ScriptApp.getProjectTriggers().map(function (t) {
    return { handler: t.getHandlerFunction(), type: String(t.getEventType()) };
  });
  Logger.log(JSON.stringify(list));
  return list;
}

/* ==================== MAIN ORCHESTRATOR ==================== */

function runFirebaseSync_(opts) {
  opts = opts || {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    Logger.log('Sync skipped: lock busy');
    return { ok: false, skipped: true, reason: 'lock_busy' };
  }
  const startMs = Date.now();
  const softDeadline = startMs + SOFT_TIME_LIMIT_MS;
  const hardDeadline = startMs + HARD_DEADLINE_MS;
  const warnings = [];
  const report = { ok: true, version: SYNC_VERSION, warnings: warnings, steps: {} };

  try {
    const props = PropertiesService.getScriptProperties();
    const cfg = getConfig_(props);
    if (!cfg.projectId) {
      throw new Error('Missing FIREBASE_PROJECT_ID (run setupFirebaseConfig first)');
    }

    // Check manual sync_requests doc from client UI
    let forceGmail = Boolean(opts.force);
    let forcePrices = Boolean(opts.refreshPrices);
    try {
      const reqDoc = fsGetDoc_(cfg, 'user_state/sync_requests', softDeadline);
      const lastHandled = parseJsonObjectSafe_(props.getProperty(PROP_LAST_SYNC_REQUESTS));
      if (reqDoc) {
        if (reqDoc.gmail_pull_at && reqDoc.gmail_pull_at !== lastHandled.gmail_pull_at) {
          forceGmail = true;
          lastHandled.gmail_pull_at = String(reqDoc.gmail_pull_at);
        }
        if (reqDoc.refresh_prices_at && reqDoc.refresh_prices_at !== lastHandled.refresh_prices_at) {
          forcePrices = true;
          lastHandled.refresh_prices_at = String(reqDoc.refresh_prices_at);
        }
        props.setProperty(PROP_LAST_SYNC_REQUESTS, JSON.stringify(lastHandled));
      }
    } catch (e) {
      warnings.push('อ่าน sync_requests ไม่สำเร็จ: ' + truncate_(e && e.message || e, 80));
    }

    // 1. Schedule (Google Calendar + Schedule Sheet -> clinic_logs)
    try {
      report.steps.schedule = syncScheduleToFirestore_(cfg, props, hardDeadline, warnings);
    } catch (e) {
      warnings.push('schedule sync error: ' + truncate_(e && e.message || e, 120));
      report.steps.schedule = { ok: false, error: String(e && e.message || e) };
    }

    // 2. Gmail snippets (pending read/unread + last 7d inbox)
    try {
      if (Date.now() < softDeadline || forceGmail) {
        report.steps.gmail = syncGmailSnippetsToFirestore_(cfg, props, hardDeadline, warnings);
      }
    } catch (e) {
      warnings.push('gmail sync error: ' + truncate_(e && e.message || e, 120));
      report.steps.gmail = { ok: false, error: String(e && e.message || e) };
    }

    // 3. 05_Reference Drive index (throttled 20 min)
    try {
      if (Date.now() < softDeadline) {
        report.steps.reference = syncReferenceDriveToFirestore_(cfg, props, { force: Boolean(opts.forceRefScan || opts.force) }, softDeadline, warnings);
      }
    } catch (e) {
      warnings.push('reference sync error: ' + truncate_(e && e.message || e, 120));
      report.steps.reference = { ok: false, error: String(e && e.message || e) };
    }

    // 4. Gemini-synced Docs (project_board, stock_master, watchlist + Yahoo prices)
    try {
      if (Date.now() < softDeadline) {
        report.steps.gemini = syncGeminiDocsToFirestore_(cfg, props, { refreshPrices: forcePrices }, hardDeadline, warnings);
      }
    } catch (e) {
      warnings.push('gemini sync error: ' + truncate_(e && e.message || e, 120));
      report.steps.gemini = { ok: false, error: String(e && e.message || e) };
    }

    report.elapsed_ms = Date.now() - startMs;
    Logger.log('Firebase sync complete: ' + JSON.stringify(report));
    return report;
  } finally {
    lock.releaseLock();
  }
}

/* ==================== FIRESTORE REST API v1 HELPERS ==================== */

function fsBaseUrl_(cfg) {
  const pid = encodeURIComponent(cfg.projectId);
  const dbId = encodeURIComponent(cfg.databaseId || 'second-brain-db');
  return 'https://firestore.googleapis.com/v1/projects/' + pid + '/databases/' + dbId + '/documents';
}

function fsHeaders_(cfg) {
  return {
    Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
    'X-Goog-User-Project': cfg.projectId,
    'Content-Type': 'application/json'
  };
}

function toFsValue_(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!isFinite(val)) return { nullValue: null };
    if (Math.floor(val) === val && Math.abs(val) <= 9007199254740991) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFsValue_) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    Object.keys(val).forEach(function (k) {
      if (isDangerousKey_(k) || val[k] === undefined) return;
      fields[k] = toFsValue_(val[k]);
    });
    return { mapValue: { fields: fields } };
  }
  return { stringValue: String(val) };
}

function fromFsValue_(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('stringValue' in fv) return String(fv.stringValue);
  if ('timestampValue' in fv) return String(fv.timestampValue);
  if ('arrayValue' in fv) {
    const vals = fv.arrayValue && Array.isArray(fv.arrayValue.values) ? fv.arrayValue.values : [];
    return vals.map(fromFsValue_);
  }
  if ('mapValue' in fv) {
    const out = {};
    const fields = (fv.mapValue && fv.mapValue.fields) || {};
    Object.keys(fields).forEach(function (k) {
      if (isDangerousKey_(k)) return;
      out[k] = fromFsValue_(fields[k]);
    });
    return out;
  }
  return null;
}

function toFsDoc_(obj) {
  const fields = {};
  Object.keys(obj || {}).forEach(function (k) {
    if (isDangerousKey_(k) || obj[k] === undefined) return;
    fields[k] = toFsValue_(obj[k]);
  });
  return { fields: fields };
}

function fromFsDoc_(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const out = {};
  const fields = doc.fields || {};
  Object.keys(fields).forEach(function (k) {
    if (isDangerousKey_(k)) return;
    out[k] = fromFsValue_(fields[k]);
  });
  if (doc.name) {
    const parts = String(doc.name).split('/');
    out._id = parts[parts.length - 1];
  }
  return out;
}

function fsEncodeDocPath_(docPath) {
  return String(docPath || '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

function fsGetDoc_(cfg, docPath, deadlineMs) {
  const url = fsBaseUrl_(cfg) + '/' + fsEncodeDocPath_(docPath);
  const res = fetchWithRetry_(url, {
    method: 'get',
    muteHttpExceptions: true,
    headers: fsHeaders_(cfg)
  }, deadlineMs, 2);
  const code = res.getResponseCode();
  if (code === 404) return null;
  if (code < 200 || code >= 300) {
    throw new Error('Firestore GET ' + docPath + ' HTTP ' + code + ': ' + truncate_(res.getContentText(), 200));
  }
  return fromFsDoc_(JSON.parse(res.getContentText()));
}

function fsListDocs_(cfg, collectionId, pageSize, deadlineMs) {
  const docs = [];
  let pageToken = '';
  const size = Math.max(1, Math.min(300, Number(pageSize) || 100));
  do {
    let url = fsBaseUrl_(cfg) + '/' + encodeURIComponent(collectionId) + '?pageSize=' + size;
    if (pageToken) url += '&pageToken=' + encodeURIComponent(pageToken);
    const res = fetchWithRetry_(url, {
      method: 'get',
      muteHttpExceptions: true,
      headers: fsHeaders_(cfg)
    }, deadlineMs, 2);
    const code = res.getResponseCode();
    if (code === 404) return [];
    if (code < 200 || code >= 300) {
      throw new Error('Firestore LIST ' + collectionId + ' HTTP ' + code + ': ' + truncate_(res.getContentText(), 200));
    }
    const body = JSON.parse(res.getContentText() || '{}');
    if (Array.isArray(body.documents)) {
      body.documents.forEach(function (d) { docs.push(fromFsDoc_(d)); });
    }
    pageToken = body.nextPageToken || '';
  } while (pageToken && (!deadlineMs || Date.now() < deadlineMs));
  return docs;
}

function fsPatchDoc_(cfg, docPath, fieldsObj, maskFieldPaths, deadlineMs) {
  let url = fsBaseUrl_(cfg) + '/' + fsEncodeDocPath_(docPath);
  if (Array.isArray(maskFieldPaths) && maskFieldPaths.length) {
    const qs = maskFieldPaths.map(function (fp) {
      return 'updateMask.fieldPaths=' + encodeURIComponent(fp);
    }).join('&');
    url += '?' + qs;
  }
  const res = fetchWithRetry_(url, {
    method: 'patch',
    muteHttpExceptions: true,
    headers: fsHeaders_(cfg),
    payload: JSON.stringify(toFsDoc_(fieldsObj))
  }, deadlineMs, 3);
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Firestore PATCH ' + docPath + ' HTTP ' + code + ': ' + truncate_(res.getContentText(), 240));
  }
  return fromFsDoc_(JSON.parse(res.getContentText() || '{}'));
}

function fsDeleteDoc_(cfg, docPath, deadlineMs) {
  const url = fsBaseUrl_(cfg) + '/' + fsEncodeDocPath_(docPath);
  const res = fetchWithRetry_(url, {
    method: 'delete',
    muteHttpExceptions: true,
    headers: fsHeaders_(cfg)
  }, deadlineMs, 2);
  const code = res.getResponseCode();
  if (code === 404) return false;
  if (code < 200 || code >= 300) {
    throw new Error('Firestore DELETE ' + docPath + ' HTTP ' + code + ': ' + truncate_(res.getContentText(), 200));
  }
  return true;
}

function writeChunkedIndexToFs_(cfg, collectionId, metaObj, items, chunkSize, deadlineMs) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(50, Number(chunkSize) || 300);
  const prevMeta = fsGetDoc_(cfg, collectionId + '/meta', deadlineMs);
  const prevChunks = Number(prevMeta && prevMeta.chunk_count || 0);
  const chunkCount = Math.ceil(list.length / size);

  for (let i = 0; i < chunkCount; i++) {
    const slice = list.slice(i * size, (i + 1) * size);
    fsPatchDoc_(cfg, collectionId + '/chunk_' + i, {
      chunk_index: i,
      items: slice
    }, null, deadlineMs);
  }

  const metaDoc = Object.assign({}, metaObj || {}, {
    total: list.length,
    chunk_count: chunkCount,
    updated_at: new Date().toISOString()
  });
  fsPatchDoc_(cfg, collectionId + '/meta', metaDoc, null, deadlineMs);

  // Clean up any stale trailing chunks from a previous larger index
  let deletedChunks = 0;
  for (let j = chunkCount; j < prevChunks; j++) {
    if (fsDeleteDoc_(cfg, collectionId + '/chunk_' + j, deadlineMs)) deletedChunks++;
  }
  return { total: list.length, chunk_count: chunkCount, deleted_chunks: deletedChunks };
}

/* ==================== 1. SCHEDULE SYNC (READ-ONLY FIELDS ONLY) ==================== */

function syncScheduleToFirestore_(cfg, props, deadlineMs, warnings) {
  const nowBkk = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const todayUtc = parseUtcYmd_(nowBkk);
  const thisMon = getMondayOfWeek_(todayUtc);
  const nextMon = addUtcDays_(thisMon, 7);
  const weeks = [thisMon, nextMon];
  const syncedAt = new Date().toISOString();
  let written = 0;

  weeks.forEach(function (mondayUtc) {
    if (deadlineMs && Date.now() >= deadlineMs) return;
    const wkInfo = getIsoWeekInfo_(mondayUtc);
    const calWeek = readCalendarWeek_(mondayUtc, cfg);
    const sheetWeek = readScheduleSheetWeek_(mondayUtc, cfg, props);
    const days = buildWeeklyDocPlan_(mondayUtc, calWeek, sheetWeek);

    days.forEach(function (d) {
      if (deadlineMs && Date.now() >= deadlineMs) return;
      const hwPal = String(d.hw_pal || 'N / N').split('/');
      const hwFlag = String(hwPal[0] || '').trim().toUpperCase() === 'Y' ? 'Y' : 'N';
      const palFlag = String(hwPal[1] || '').trim().toUpperCase() === 'Y' ? 'Y' : 'N';
      const payload = {
        date: d.date,
        day_label: truncate_(d.day_label, 100),
        week_code: truncate_(wkInfo.weekCode, 16),
        am_work: truncate_(d.am_work || '-', 300),
        pm_work: truncate_(d.pm_work || '-', 300),
        overtime: truncate_(d.overtime || '-', 300),
        schedule_hw: hwFlag,
        schedule_pal: palFlag,
        schedule_locked: true,
        schedule_synced_at: syncedAt
      };
      // CRITICAL: updateMask strictly limits writes to the 10 read-only schedule fields.
      fsPatchDoc_(cfg, 'clinic_logs/' + d.date, payload, SCHEDULE_MASK_FIELDS, deadlineMs);
      written++;
    });
  });

  if (warnings && !cfg.scheduleSheetId) {
    warnings.push('SCHEDULE_SHEET_ID ยังไม่ได้ตั้งค่า — ซิงก์เฉพาะ Google Calendar');
  }
  return { ok: true, days_synced: written, synced_at: syncedAt };
}

/* ==================== 2. GMAIL SNIPPETS SYNC ==================== */

function syncGmailSnippetsToFirestore_(cfg, props, deadlineMs, warnings) {
  if (typeof GmailApp === 'undefined') {
    return { ok: false, skipped: true, reason: 'no_gmail_app' };
  }

  // Step A: Push pending read/unread marks from Firestore back to Gmail
  let appliedMarks = 0;
  const existingDocs = fsListDocs_(cfg, 'emails', 150, deadlineMs);
  const existingById = Object.create(null);
  existingDocs.forEach(function (doc) {
    if (doc && doc.thread_id) existingById[String(doc.thread_id).trim()] = doc;
  });
  existingDocs.forEach(function (doc) {
    if (!doc || !doc.thread_id || !doc.gmail_sync_pending) return;
    if (deadlineMs && Date.now() >= deadlineMs) return;
    const tid = String(doc.thread_id).trim();
    const pending = String(doc.gmail_sync_pending).trim();
    if (pending !== 'mark_read' && pending !== 'mark_unread') return;
    try {
      const th = GmailApp.getThreadById(tid);
      if (th) {
        if (pending === 'mark_read') th.markRead();
        else th.markUnread();
        appliedMarks++;
      }
      const nextUnread = pending === 'mark_unread';
      fsPatchDoc_(cfg, 'emails/' + tid, {
        gmail_sync_pending: '',
        is_unread: nextUnread,
        updated_at: new Date().toISOString()
      }, ['gmail_sync_pending', 'is_unread', 'updated_at'], deadlineMs);
      if (existingById[tid]) {
        existingById[tid].gmail_sync_pending = '';
        existingById[tid].is_unread = nextUnread;
      }
    } catch (e) {
      if (warnings) warnings.push('อัปเดตสถานะ Gmail thread ไม่สำเร็จ: ' + truncate_(e && e.message || e, 80));
    }
  });

  // Step B: Pull latest inbox snippets (7 days, max 80 threads); skip unchanged threads to prevent Firestore flicker
  const threads = GmailApp.search('newer_than:7d in:inbox', 0, GMAIL_MAX_THREADS) || [];
  let pulled = 0;
  let skipped = 0;
  threads.forEach(function (th) {
    if (deadlineMs && Date.now() >= deadlineMs) return;
    const tid = truncate_(th.getId ? String(th.getId() || '').trim() : '', 128);
    if (!tid) return;
    const msgs = th.getMessages ? th.getMessages() : [];
    const last = msgs.length ? msgs[msgs.length - 1] : null;
    if (!last) return;
    const dt = last.getDate ? last.getDate() : new Date();
    const tsMs = Math.floor(dt.getTime());
    const isUnread = Boolean(th.isUnread && th.isUnread());
    const sender = truncate_(last.getFrom ? String(last.getFrom() || '').trim() : '', 300);
    const subject = truncate_(last.getSubject ? String(last.getSubject() || '').trim() : '', 500);
    const prev = existingById[tid];
    if (prev && Number(prev.timestamp_ms || 0) === tsMs && Boolean(prev.is_unread) === isUnread &&
        String(prev.subject || '') === subject && String(prev.sender || '') === sender &&
        !String(prev.gmail_sync_pending || '').trim()) {
      skipped++;
      return;
    }
    const plain = last.getPlainBody ? String(last.getPlainBody() || '') : '';
    const cleaned = plain
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\[\s*\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const snippet = truncate_(cleaned, 220);
    const gmailUrl = truncate_('https://mail.google.com/mail/u/0/#all/' + encodeURIComponent(tid), 500);

    const payload = {
      thread_id: tid,
      date: Utilities.formatDate(dt, TZ, 'yyyy-MM-dd'),
      time: Utilities.formatDate(dt, TZ, 'HH:mm'),
      timestamp_ms: tsMs,
      sender: sender,
      subject: subject,
      snippet: snippet,
      is_unread: isUnread,
      gmail_sync_pending: '',
      gmail_url: gmailUrl,
      updated_at: new Date().toISOString()
    };
    // CRITICAL: updateMask excludes custom_category so user overrides persist!
    fsPatchDoc_(cfg, 'emails/' + tid, payload, EMAIL_MASK_FIELDS, deadlineMs);
    pulled++;
  });

  return { ok: true, applied_marks: appliedMarks, pulled: pulled, skipped: skipped };
}

/* ==================== 3. 05_REFERENCE DRIVE INDEX ==================== */

function syncReferenceDriveToFirestore_(cfg, props, opts, deadlineMs, warnings) {
  if (!cfg.referenceFolderId) {
    return { ok: false, skipped: true, reason: 'missing_reference_folder_id' };
  }
  const metaPrev = parseJsonObjectSafe_(props.getProperty(PROP_REF_SCAN_META));
  const nowMs = Date.now();
  if (!opts.force && metaPrev.last_scan_ms && (nowMs - Number(metaPrev.last_scan_ms)) < REF_SCAN_INTERVAL_MS) {
    return { ok: true, skipped: true, reason: 'throttled' };
  }
  const scan = scanReferenceDriveNotes_(cfg.referenceFolderId, deadlineMs, warnings);
  if (!scan) return { ok: false, skipped: true, reason: 'scan_failed' };

  const generatedAt = new Date().toISOString();
  const fsMeta = {
    generated_at: generatedAt,
    categories: scan.categories,
    sig: scan.sig
  };
  const writeRes = writeChunkedIndexToFs_(cfg, 'reference_index', fsMeta, scan.notes, REF_CHUNK_SIZE, deadlineMs);
  props.setProperty(PROP_REF_SCAN_META, JSON.stringify({
    last_scan_ms: nowMs,
    sig: scan.sig,
    count: scan.notes.length
  }));
  return { ok: true, count: writeRes.total, chunks: writeRes.chunk_count, deleted_chunks: writeRes.deleted_chunks };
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

function scanReferenceDriveNotes_(folderId, deadlineMs, warnings) {
  let refRoot;
  try {
    refRoot = DriveApp.getFolderById(folderId);
  } catch (e) {
    if (warnings) warnings.push('เปิดโฟลเดอร์ 05_Reference ไม่สำเร็จ: ' + truncate_(e && e.message || e, 80));
    return null;
  }
  if (!refRoot || typeof refRoot.getFolders !== 'function') return null;

  const notes = [];
  const sigPairs = [];
  const seenIds = Object.create(null);
  let catCount = 0;

  try {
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
          const name = truncate_(String(f.getName ? f.getName() : '').trim() || 'Untitled', 240);
          const dt = (f.getDateCreated && f.getDateCreated()) || (f.getLastUpdated && f.getLastUpdated()) || new Date();
          notes.push({
            captured: Utilities.formatDate(dt, TZ, 'yyyy-MM-dd'),
            title: name,
            source_file: name,
            origin: inferDriveNoteOrigin_(name, mime),
            topic: '',
            processed: 'Y',
            links_to: truncate_(catName, 120),
            url: 'https://drive.google.com/file/d/' + id + '/view?usp=drivesdk',
            mime: truncate_(mime, 120)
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

    const catIter = refRoot.getFolders();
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

/* ==================== 4. GEMINI-SYNCED DOCS (PROJECT / STOCK / WATCHLIST) ==================== */

function syncGeminiDocsToFirestore_(cfg, props, opts, deadlineMs, warnings) {
  if (!cfg.masterDbDocId) {
    return { ok: false, skipped: true, reason: 'missing_master_db_doc_id' };
  }
  const doc = docsGetWithRetry_(cfg.masterDbDocId, deadlineMs);
  const extracted = extractMasterData_(doc, warnings);
  const payload = {
    project_board: extracted.project_board || [],
    stock_master: extracted.stock_master || [],
    watchlist: extracted.watchlist || []
  };

  const priceReport = syncAssetPrices_(payload, cfg, props, {
    refreshAll: Boolean(opts && opts.refreshPrices),
    deadlineMs: deadlineMs,
    warnings: warnings
  });

  const links = {};
  if (cfg.masterDbDocId) links.master_doc = 'https://docs.google.com/document/d/' + cfg.masterDbDocId + '/edit';
  if (cfg.referenceFolderId) links.reference_folder = 'https://drive.google.com/drive/folders/' + cfg.referenceFolderId;
  if (cfg.weeklyFolderId) links.weekly_folder = 'https://drive.google.com/drive/folders/' + cfg.weeklyFolderId;
  if (cfg.sysRollingDocId) links.sys_rolling_doc = 'https://docs.google.com/document/d/' + cfg.sysRollingDocId + '/edit';
  if (cfg.stockRollingDocId) links.stock_rolling_doc = 'https://docs.google.com/document/d/' + cfg.stockRollingDocId + '/edit';

  const nowIso = new Date().toISOString();
  const docBody = {
    project_board: payload.project_board,
    stock_master: payload.stock_master,
    watchlist: payload.watchlist,
    price_sync: priceReport,
    metadata: {
      owner: cfg.ownerDisplayName || '',
      workspace_label: cfg.workspaceLabel,
      last_updated: nowBangkok_(),
      sync_version: SYNC_VERSION,
      schema_version: SCHEMA_VERSION,
      links: links
    },
    updated_at: nowIso
  };
  fsPatchDoc_(cfg, 'gemini_synced/latest', docBody, null, deadlineMs);
  return {
    ok: true,
    projects: payload.project_board.length,
    stocks: payload.stock_master.length,
    watchlist: payload.watchlist.length,
    prices: priceReport
  };
}

function docsGetWithRetry_(docId, deadlineMs) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return Docs.Documents.get(docId, { fields: DOCS_FIELDS });
    } catch (e) {
      lastErr = e;
      const msg = String(e && e.message || e);
      if (/403|404|not found|permission/i.test(msg) || attempt >= 3) throw e;
      if (deadlineMs && Date.now() >= deadlineMs) throw e;
      Utilities.sleep(400 * Math.pow(2, attempt - 1));
    }
  }
  throw lastErr;
}

function documentTables_(doc) {
  const out = [];
  const content = (doc && doc.body && Array.isArray(doc.body.content)) ? doc.body.content : [];
  content.forEach(function (el) {
    if (!el || !el.table || !Array.isArray(el.table.tableRows)) return;
    const matrix = el.table.tableRows.map(function (row) {
      const cells = Array.isArray(row.tableCells) ? row.tableCells : [];
      return cells.map(function (cell) {
        const texts = [];
        const links = [];
        (cell.content || []).forEach(function (cEl) {
          const elems = (cEl.paragraph && Array.isArray(cEl.paragraph.elements)) ? cEl.paragraph.elements : [];
          elems.forEach(function (pe) {
            if (pe.richLink && pe.richLink.richLinkProperties) {
              const rp = pe.richLink.richLinkProperties;
              if (rp.uri) links.push(rp.uri);
              texts.push(rp.title || rp.uri || '');
            } else if (pe.textRun) {
              texts.push(pe.textRun.content || '');
              const uri = pe.textRun.textStyle && pe.textRun.textStyle.link && pe.textRun.textStyle.link.url;
              if (uri) links.push(uri);
            }
          });
        });
        return { text: texts.join('').replace(/\n+$/g, '').trim(), links: links };
      });
    });
    out.push(matrix);
  });
  return out;
}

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
  if ('proj_id' in sample || 'project_id' in sample) return 'project_board';
  if ('verdict' in sample && 'ticker' in sample) return 'stock_master';
  if ('criteria_summary' in sample || 'watchlist_status' in sample || ('ticker' in sample && 'score' in sample)) return 'watchlist';
  return null;
}

function extractMasterData_(doc, warnings) {
  const out = { project_board: [], stock_master: [], watchlist: [] };
  documentTables_(doc).forEach(function (matrix) {
    const parsed = parseTable_(matrix);
    if (!parsed.length) return;
    const kind = classifyTable_(parsed[0]);
    if (!kind) return;
    out[kind] = out[kind].concat(parsed);
  });
  out.project_board = dedupeProjectBoard_(out.project_board.map(function (r) {
    return normalizeProjectRow_(r, warnings);
  }));
  out.watchlist = out.watchlist.map(function (w) {
    return normalizeWatchlistRow_(w, warnings);
  });
  return out;
}

function normalizeProjectRow_(row, warnings) {
  const out = Object.assign({}, row);
  if (!out.proj_id && out.project_id) out.proj_id = out.project_id;
  out.proj_id = cleanDocValue_(out.proj_id).toUpperCase();
  if (out.due) out.due = normalizeIsoDate_(out.due, warnings, 'PROJECT.due');
  if (out.last_update) out.last_update = normalizeIsoDate_(out.last_update, warnings, 'PROJECT.last_update');
  return out;
}

function dedupeProjectBoard_(rows) {
  const map = {};
  const order = [];
  (rows || []).forEach(function (r) {
    const id = String(r && r.proj_id || '').trim().toUpperCase();
    if (!id) return;
    if (!(id in map)) {
      map[id] = Object.assign({}, r);
      order.push(id);
    } else {
      Object.keys(r).forEach(function (k) {
        if (r[k] !== '' && r[k] !== '-' && r[k] !== undefined) map[id][k] = r[k];
      });
    }
  });
  return order.map(function (id) { return map[id]; });
}

function normalizeWatchlistRow_(row, warnings) {
  const out = Object.assign({}, row);
  if (out.date_screened) out.date_screened = normalizeIsoDate_(out.date_screened, warnings, 'WATCHLIST.date_screened');
  if (out.score !== undefined) out.score = normalizeVolume_(out.score, '-', warnings, 'WATCHLIST.score');
  return out;
}

/* ==================== SCHEDULE PARSING HELPERS ==================== */

function parseUtcYmd_(ymd) {
  const p = String(ymd).split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
}

function formatUtcYmd_(dt) {
  return dt.getUTCFullYear() + '-' + pad2_(dt.getUTCMonth() + 1) + '-' + pad2_(dt.getUTCDate());
}

function addUtcDays_(dt, n) {
  const out = new Date(dt.getTime());
  out.setUTCDate(out.getUTCDate() + n);
  return out;
}

function getMondayOfWeek_(utcDate) {
  const dow = utcDate.getUTCDay();
  const diff = dow === 0 ? -6 : (1 - dow);
  return addUtcDays_(utcDate, diff);
}

function getIsoWeekInfo_(mondayUtc) {
  const thu = addUtcDays_(mondayUtc, 3);
  const isoYear = thu.getUTCFullYear();
  const jan1 = new Date(Date.UTC(isoYear, 0, 1));
  const dayOfYear = Math.floor((thu.getTime() - jan1.getTime()) / 86400000);
  const weekNum = Math.floor(dayOfYear / 7) + 1;
  const weekCode = 'W' + pad2_(weekNum);
  const sun = addUtcDays_(mondayUtc, 6);
  const d1 = mondayUtc.getUTCDate(), m1 = mondayUtc.getUTCMonth(), y1 = mondayUtc.getUTCFullYear() + 543;
  const d2 = sun.getUTCDate(), m2 = sun.getUTCMonth(), y2 = sun.getUTCFullYear() + 543;
  let rangeThai;
  if (y1 === y2 && m1 === m2) rangeThai = d1 + ' – ' + d2 + ' ' + THAI_MONTHS_FULL[m2] + ' ' + y2;
  else if (y1 === y2) rangeThai = d1 + ' ' + THAI_MONTHS_FULL[m1] + ' – ' + d2 + ' ' + THAI_MONTHS_FULL[m2] + ' ' + y2;
  else rangeThai = d1 + ' ' + THAI_MONTHS_FULL[m1] + ' ' + y1 + ' – ' + d2 + ' ' + THAI_MONTHS_FULL[m2] + ' ' + y2;
  return { weekNum: weekNum, weekCode: weekCode, rangeThai: rangeThai };
}

function formatThaiFullDayLabel_(utcDate) {
  const iso = formatUtcYmd_(utcDate);
  const yBe = utcDate.getUTCFullYear() + 543;
  return THAI_DAYS_FULL[utcDate.getUTCDay()] + ' ' + utcDate.getUTCDate() + ' ' +
    THAI_MONTHS_SHORT[utcDate.getUTCMonth()] + ' ' + yBe + ' (' + iso + ')';
}

function readCalendarWeek_(mondayUtc, cfg) {
  const byDate = {};
  for (let i = 0; i < 7; i++) {
    byDate[formatUtcYmd_(addUtcDays_(mondayUtc, i))] = {
      holiday: '', leave: '', am: [], pm: [], ot: [], evening: [], home_ward: false, palliative: false
    };
  }
  if (typeof CalendarApp === 'undefined' || !cfg.calendarNames || !cfg.calendarNames.length) return byDate;

  const monIso = formatUtcYmd_(mondayUtc);
  const nextMonIso = formatUtcYmd_(addUtcDays_(mondayUtc, 7));
  const start = new Date(monIso + 'T00:00:00+07:00');
  const end = new Date(nextMonIso + 'T00:00:00+07:00');

  cfg.calendarNames.forEach(function (calName) {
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
              if (/หยุด|นักขัตฤกษ์|ชดเชย|รัฐธรรมนูญ|holiday/i.test(title)) slot.holiday = slot.holiday || title;
              else if (/^ลา\b|ลาพัก|ลาป่วย|ลากิจ|เดินทาง|leave/i.test(title)) slot.leave = slot.leave || title;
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
          if (/opd\s*นอกเวลา|เวรนอกเวลา|overtime/i.test(title) && hh >= 16) slot.ot.push(title);
          else if (hh < 12) slot.am.push(title);
          else if (hh < 17) slot.pm.push(title);
          else slot.evening.push(title + ' (' + hhmmStart + '–' + hhmmEnd + ')');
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

function readScheduleSheetWeek_(mondayUtc, cfg, props) {
  const byDate = {};
  for (let i = 0; i < 7; i++) {
    byDate[formatUtcYmd_(addUtcDays_(mondayUtc, i))] = {
      am: [], pm: [], leave: false, home_ward: false, palliative: false
    };
  }
  if (typeof SpreadsheetApp === 'undefined' || !cfg.doctorNameMatch) return byDate;

  const ssCache = {};
  const sheetMapCache = {};
  const gridCache = {};

  for (let i = 0; i < 7; i++) {
    const dt = addUtcDays_(mondayUtc, i);
    const iso = formatUtcYmd_(dt);
    const beYear = dt.getUTCFullYear() + 543;
    const key = THAI_MONTHS_SHORT[dt.getUTCMonth()] + String(beYear).slice(-2);
    const propKey = 'SCHEDULE_SHEET_ID_' + beYear;
    const sheetId = (props && props.getProperty(propKey)) || cfg.scheduleSheetId;
    if (!sheetId) continue;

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
        Logger.log('เปิดชีตตารางงานไม่สำเร็จ: ' + e);
        ssCache[sheetId] = null;
        sheetMapCache[sheetId] = {};
      }
    }

    const sh = sheetMapCache[sheetId][key];
    if (!sh) continue;
    const gKey = sheetId + ':' + key;
    if (!gridCache[gKey]) gridCache[gKey] = parseScheduleGrid_(sh.getDataRange().getDisplayValues());
    const parsed = gridCache[gKey];
    const row = parsed.rowsByDay[dt.getUTCDate()];
    if (!row) continue;

    parsed.dutyCols.forEach(function (dc) {
      const cell = String(row[dc.col] || '').trim();
      if (!cell || cell.indexOf(cfg.doctorNameMatch) === -1) return;
      const slot = byDate[iso];
      if (/ลา|เรียน/.test(dc.name)) { slot.leave = true; return; }
      if (/home\s*ward/i.test(dc.name)) { slot.home_ward = true; return; }
      if (/ipd\s*palliative/i.test(dc.name)) { slot.palliative = true; return; }
      const label = normalizeDutyTitle_(dc.name);
      if (dc.period === 'pm') slot.pm.push(label);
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

    let amWork, pmWork;
    if (isHoliday) { amWork = cal.holiday; pmWork = cal.holiday; }
    else if (isLeave) { amWork = cal.leave || 'ลา'; pmWork = cal.leave || 'ลา'; }
    else if (isWeekend && !amList.length && !hw && !pal) { amWork = 'วันหยุดสุดสัปดาห์'; pmWork = 'วันหยุดสุดสัปดาห์'; }
    else {
      amWork = amList.length ? amList.join(' / ') : (hw ? 'Home ward' : 'พัฒนางานระบบ');
      pmWork = pmWithEve.join(' / ') || (isWeekend ? 'วันหยุดสุดสัปดาห์' : 'พัฒนางานระบบ');
    }
    days.push({
      date: iso,
      day_label: formatThaiFullDayLabel_(dt),
      am_work: amWork,
      pm_work: pmWork,
      overtime: (cal.ot && cal.ot.length) ? cal.ot.join(' / ') : '-',
      hw_pal: (hw ? 'Y' : 'N') + ' / ' + (pal ? 'Y' : 'N')
    });
  }
  return days;
}

/* ==================== YAHOO FINANCE PRICES ==================== */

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
    if (ov) { if (Array.isArray(ov)) ov.forEach(push); else push(ov); }
  }
  if (/\.(BK|HK|T|L|SI|AX|TO|DE|SW|PA|AS|KL|JK|NS|BO|SS|SZ)$|-USD$|=F$|=X$/i.test(clean)) {
    push(clean); return out;
  }
  if (clean === 'GOLD' || clean === 'XAU' || clean === 'XAUUSD') { push('GC=F'); return out; }
  if (clean === 'SILVER' || clean === 'XAG' || clean === 'XAGUSD') { push('SI=F'); return out; }
  if (clean === 'USDTHB') { push('THB=X'); return out; }
  const m = String(market || '').trim().toUpperCase();
  if (/CRYPTO|COIN|BTC|DIGITAL/.test(m)) { push(clean + '-USD'); push(clean); return out; }
  if (/^(SET|MAI|TH|THAI|THAILAND|DR)$/.test(m)) { push(clean + '.BK'); push(clean); return out; }
  if (/^(HK|HKEX)$/.test(m)) {
    if (/^\d+$/.test(clean) && clean.length < 4) push(('0000' + clean).slice(-4) + '.HK');
    push(clean + '.HK'); return out;
  }
  if (/^(JP|TSE|TYO)$/.test(m)) { push(clean + '.T'); push(clean); return out; }
  if (/^(UK|LSE|LON)$/.test(m)) { push(clean + '.L'); push(clean); return out; }
  if (/^(SG|SGX)$/.test(m)) { push(clean + '.SI'); push(clean); return out; }
  if (/^(US|NYSE|NASDAQ|AMEX|ARCA|BATS)$/.test(m)) {
    if (clean.indexOf('.') !== -1) push(clean.replace(/\./g, '-'));
    push(clean); return out;
  }
  if (clean.indexOf('.') !== -1) push(clean.replace(/\./g, '-'));
  push(clean);
  push(clean + '.BK');
  return out;
}

function parseYahooChartResponse_(code, text, sym) {
  if (code === 404) return { ok: false, status: code, error: 'HTTP 404 (ไม่พบ ' + sym + ')' };
  if (code !== 200) return { ok: false, status: code, error: 'HTTP ' + code + ' (' + sym + ')' };
  try {
    const json = JSON.parse(text);
    const result = json && json.chart && json.chart.result && json.chart.result[0];
    if (!result) return { ok: false, status: code, terminal: true, error: 'ไม่มีข้อมูลราคา (' + sym + ')' };
    const meta = result.meta || {};
    const quoteObj = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
    const closes = Array.isArray(quoteObj.close) ? quoteObj.close.filter(function (v) { return typeof v === 'number' && isFinite(v) && v > 0; }) : [];
    const price = (typeof meta.regularMarketPrice === 'number' && isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0)
      ? meta.regularMarketPrice
      : (closes.length ? closes[closes.length - 1] : null);
    if (price === null || !isFinite(price) || price <= 0) return { ok: false, status: code, error: 'ราคาที่ได้ไม่ถูกต้อง (' + sym + ')' };
    let prevClose = (typeof meta.chartPreviousClose === 'number' && isFinite(meta.chartPreviousClose) && meta.chartPreviousClose > 0)
      ? meta.chartPreviousClose
      : (closes.length >= 2 ? closes[closes.length - 2] : null);
    if (closes.length >= 2) {
      const lastClose = closes[closes.length - 1];
      prevClose = (Math.abs(price - lastClose) / price < 0.001) ? closes[closes.length - 2] : lastClose;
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
  for (let i = 0; i < (candidates || []).length; i++) {
    const sym = candidates[i];
    for (let h = 0; h < hosts.length; h++) {
      if (deadlineMs && Date.now() > deadlineMs) {
        return { ok: false, tried: candidates, error: 'หมดเวลาที่กำหนด', fetched_at: nowBangkok_() };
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
  return { ok: false, tried: candidates || [], error: lastErr, fetched_at: nowBangkok_() };
}

function loadPriceCache_(cfg, props, deadlineMs) {
  const raw = props.getProperty(PROP_PRICE_CACHE);
  if (raw === '__FS__') {
    const doc = fsGetDoc_(cfg, 'internal_cache/price_cache', deadlineMs);
    return (doc && doc.cache && typeof doc.cache === 'object') ? doc.cache : {};
  }
  return parseJsonObjectSafe_(raw);
}

function savePriceCache_(cache, cfg, props, deadlineMs) {
  const json = JSON.stringify(cache || {});
  if (utf8ByteLength_(json) <= PROP_VALUE_SOFT_LIMIT) {
    props.setProperty(PROP_PRICE_CACHE, json);
    return;
  }
  fsPatchDoc_(cfg, 'internal_cache/price_cache', {
    cache: cache,
    updated_at: new Date().toISOString()
  }, null, deadlineMs);
  props.setProperty(PROP_PRICE_CACHE, '__FS__');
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
  }
}

function syncAssetPrices_(payload, cfg, props, opts) {
  opts = opts || {};
  const cache = loadPriceCache_(cfg, props, opts.deadlineMs);
  const overrides = parseJsonObjectSafe_(props.getProperty(PROP_PRICE_OVERRIDES));
  const refreshAll = Boolean(opts.refreshAll);
  const nowMs = Date.now();
  const seen = Object.create(null);
  const assets = [];
  ['stock_master', 'watchlist'].forEach(function (k) {
    (payload[k] || []).forEach(function (row) {
      const tk = cleanTickerKey_(row && row.ticker);
      if (!tk || tk === '-' || tk === 'N/A' || seen[tk]) return;
      seen[tk] = true;
      assets.push({ ticker: tk, market: row.market || '' });
    });
  });

  const failedItems = [];
  let fetched = 0;
  assets.forEach(function (a) {
    if (opts.deadlineMs && Date.now() > opts.deadlineMs) return;
    const prev = cache[a.ticker];
    const shouldFetch = refreshAll || !prev || (prev.status === 'error' && (!prev.last_attempt_ms || (nowMs - prev.last_attempt_ms) >= PRICE_FAILED_RETRY_MS));
    if (!shouldFetch) {
      if (prev && prev.status === 'error') failedItems.push({ ticker: a.ticker, market: a.market, error: prev.error, tried: prev.tried || [] });
      return;
    }
    const cands = resolveYahooSymbolCandidates_(a.ticker, a.market, overrides);
    const q = fetchYahooQuote_(cands, opts.deadlineMs);
    fetched++;
    if (q.ok) {
      cache[a.ticker] = {
        status: 'ok',
        price: q.price,
        chg_pct: q.chg_pct,
        currency: q.currency,
        symbol: q.symbol,
        fetched_at: q.fetched_at,
        last_attempt_ms: nowMs
      };
    } else {
      cache[a.ticker] = {
        status: 'error',
        stale: Boolean(prev && prev.price > 0),
        price: prev ? prev.price : null,
        chg_pct: prev ? prev.chg_pct : null,
        currency: prev ? prev.currency : '',
        symbol: prev ? prev.symbol : '',
        fetched_at: prev ? prev.fetched_at : q.fetched_at,
        error: q.error,
        tried: q.tried || [],
        last_attempt_ms: nowMs
      };
      failedItems.push({ ticker: a.ticker, market: a.market, error: q.error, tried: q.tried || [] });
    }
  });

  if (fetched > 0) savePriceCache_(cache, cfg, props, opts.deadlineMs);
  ['stock_master', 'watchlist'].forEach(function (k) {
    (payload[k] || []).forEach(function (row) {
      const tk = cleanTickerKey_(row && row.ticker);
      if (tk && cache[tk]) attachPriceFields_(row, cache[tk]);
    });
  });

  const report = {
    last_refresh_at: nowBangkok_(),
    total_assets: assets.length,
    fetched: fetched,
    failed_count: failedItems.length,
    failed_items: failedItems
  };
  props.setProperty(PROP_PRICE_STATUS, JSON.stringify(report));
  return report;
}

/* ==================== ONE-TIME LEGACY MIGRATION ==================== */

function migrateLegacyDataToFirestore() {
  const props = PropertiesService.getScriptProperties();
  const cfg = getConfig_(props);
  if (!cfg.projectId) throw new Error('Missing FIREBASE_PROJECT_ID');
  const deadlineMs = Date.now() + HARD_DEADLINE_MS;
  const stats = { clinic_logs: 0, weekly_summaries: 0, note_summaries: 0, marks_migrated: false };

  // 1. Read legacy master JSON (prefer LIVE file in INDEX_FOLDER_ID, else BASE_JSON_FILE_ID)
  let legacy = null;
  if (cfg.indexFolderId) {
    const it = DriveApp.searchFiles("'" + cfg.indexFolderId + "' in parents and title = '00_MASTER_DATA_LIVE.json' and trashed = false");
    if (it.hasNext()) {
      legacy = parseJsonObjectSafe_(it.next().getBlob().getDataAsString('UTF-8'));
    }
  }
  if ((!legacy || !Object.keys(legacy).length) && cfg.baseJsonFileId) {
    const f = DriveApp.getFileById(cfg.baseJsonFileId);
    legacy = parseJsonObjectSafe_(f.getBlob().getDataAsString('UTF-8'));
  }

  if (legacy) {
    const nowIso = new Date().toISOString();
    (legacy.brief_log || []).forEach(function (r) {
      const date = String(r && r.date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      fsPatchDoc_(cfg, 'clinic_logs/' + date, {
        date: date,
        am_work: truncate_(r.am_work || '-', 300),
        pm_work: truncate_(r.pm_work || '-', 300),
        overtime: truncate_(r.overtime || '-', 300),
        am_volume: truncate_(String(r.am_volume ?? r.am_vol ?? ''), 20),
        pm_volume: truncate_(String(r.pm_volume ?? r.pm_vol ?? ''), 20),
        ot_volume: truncate_(String(r.ot_volume ?? r.ot_vol ?? ''), 20),
        home_ward: String(r.home_ward || '').toUpperCase() === 'Y' ? 'Y' : 'N',
        palliative: String(r.palliative || '').toUpperCase() === 'Y' ? 'Y' : 'N',
        issue: truncate_(String(r.issue || ''), 2000),
        action: truncate_(String(r.action || ''), 2000),
        link_proj: truncate_(String(r.link_proj || ''), 200),
        schedule_locked: false,
        updated_at: nowIso
      }, null, deadlineMs);
      stats.clinic_logs++;
    });

    const w3 = legacy.weekly_summary_3x3 || legacy.w42_summary_3x3;
    if (w3 && typeof w3 === 'object') {
      const wkCode = String(w3.week_code || w3.week || (legacy.weekly_meta && legacy.weekly_meta.week_code) || getIsoWeekInfo_(getMondayOfWeek_(parseUtcYmd_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')))).weekCode).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
      if (wkCode) {
        fsPatchDoc_(cfg, 'weekly_summaries/' + wkCode, {
          week_code: wkCode,
          range_thai: truncate_(String(w3.range_thai || (legacy.weekly_meta && legacy.weekly_meta.range_thai) || ''), 100),
          bottlenecks: Array.isArray(w3.bottlenecks) ? w3.bottlenecks.slice(0, 10) : [],
          systems_wins: Array.isArray(w3.systems_wins || w3.wins) ? (w3.systems_wins || w3.wins).slice(0, 10) : [],
          next_actions: Array.isArray(w3.next_actions || w3.actions) ? (w3.next_actions || w3.actions).slice(0, 10) : [],
          updated_at: nowIso
        }, null, deadlineMs);
        stats.weekly_summaries++;
      }
    }
  }

  // 2. Marks
  const rawMarks = props.getProperty('USER_MARKS_JSON');
  if (rawMarks) {
    const marks = parseJsonObjectSafe_(rawMarks);
    if (marks && typeof marks === 'object') {
      fsPatchDoc_(cfg, 'user_state/marks', {
        done: marks.done || {},
        done_del: marks.done_del || {},
        pins: marks.pins || {},
        pins_del: marks.pins_del || {},
        updated_at: new Date().toISOString()
      }, null, deadlineMs);
      stats.marks_migrated = true;
    }
  }

  // 3. Note summaries from Drive
  if (cfg.indexFolderId) {
    const it = DriveApp.searchFiles("'" + cfg.indexFolderId + "' in parents and title = 'NOTE_SUMMARIES_LIVE.json' and trashed = false");
    if (it.hasNext()) {
      const sums = parseJsonObjectSafe_(it.next().getBlob().getDataAsString('UTF-8'));
      const nowIso = new Date().toISOString();
      Object.keys(sums || {}).forEach(function (k) {
        if (isDangerousKey_(k)) return;
        const entry = sums[k];
        const text = typeof entry === 'string' ? entry : String(entry && entry.text || '');
        const ts = Number(entry && entry.ts || Date.now());
        if (!text.trim()) return;
        const docId = String(k).trim().slice(0, 200).replace(/[/\\?#%\s.]+/g, '_').replace(/^_+/, 'k_') || 'k_note';
        fsPatchDoc_(cfg, 'note_summaries/' + docId, {
          key: truncate_(k, 240),
          text: truncate_(text.trim(), 1000),
          ts: Math.max(0, Math.floor(ts)),
          updated_at: nowIso
        }, null, deadlineMs);
        stats.note_summaries++;
      });
    }
  }

  Logger.log('Legacy migration done: ' + JSON.stringify(stats));
  return { ok: true, stats: stats };
}

/* ==================== WEB APP ENDPOINTS (LOCKED DOWN) ==================== */

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonOut_({ ok: false, error: 'GET disabled (use Firebase Auth)' });
}

function doPost(e) {
  const raw = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  if (!raw) return jsonOut_({ ok: false, error: 'Empty body' });
  if (utf8ByteLength_(raw) > MAX_DOPOST_BYTES) return jsonOut_({ ok: false, error: 'Payload too large' });

  let body;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Invalid JSON' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonOut_({ ok: false, error: 'Invalid payload object' });
  }
  if (String(body.action || '') !== 'save_notion_index') {
    return jsonOut_({ ok: false, error: 'Unsupported action' });
  }

  const props = PropertiesService.getScriptProperties();
  const cfg = getConfig_(props);
  if (!cfg.notionSyncToken) {
    return jsonOut_({ ok: false, error: 'NOTION_SYNC_TOKEN not configured' });
  }
  if (!cfg.projectId) {
    return jsonOut_({ ok: false, error: 'FIREBASE_PROJECT_ID not configured' });
  }

  const lockOut = checkAuthLockout_(props, PROP_NOTION_FAILS);
  if (lockOut.locked) {
    return jsonOut_({ ok: false, error: 'Too many failed attempts; locked temporarily' });
  }

  const provided = String(body.token || '');
  if (!constantTimeEqual_(provided, cfg.notionSyncToken)) {
    recordAuthFailure_(props, PROP_NOTION_FAILS);
    return jsonOut_({ ok: false, error: 'Unauthorized' });
  }
  clearAuthFailures_(props, PROP_NOTION_FAILS);

  const notionPayload = body.notion_index;
  if (!notionPayload || typeof notionPayload !== 'object' || !Array.isArray(notionPayload.items)) {
    return jsonOut_({ ok: false, error: 'Invalid notion_index payload' });
  }
  const items = notionPayload.items.map(sanitizeNotionIndexItem_).filter(Boolean);
  if (!items.length) {
    return jsonOut_({ ok: false, error: 'Refusing to overwrite notion_index with empty list' });
  }

  const itemsHash = String(notionPayload.items_hash || sha256Hex_(JSON.stringify(items)));
  const prevHash = String(props.getProperty(PROP_NOTION_HASH) || '');
  const generatedAt = String(notionPayload.generated_at || new Date().toISOString());

  if (prevHash && prevHash === itemsHash) {
    return jsonOut_({
      ok: true,
      unchanged: true,
      saved: { item_count: items.length, generated_at: generatedAt, bytes: 0 }
    });
  }

  const byCol = {};
  items.forEach(function (it) {
    const c = it.collection || 'Other';
    byCol[c] = (byCol[c] || 0) + 1;
  });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    return jsonOut_({ ok: false, error: 'กำลังทำงานอื่นอยู่ (locked)' });
  }
  try {
    const writeRes = writeChunkedIndexToFs_(cfg, 'notion_index', {
      generated_at: generatedAt,
      items_hash: itemsHash,
      counts: { total: items.length, by_collection: byCol }
    }, items, NOTION_CHUNK_SIZE, Date.now() + 90000);
    props.setProperty(PROP_NOTION_HASH, itemsHash);
    return jsonOut_({
      ok: true,
      saved: {
        item_count: writeRes.total,
        chunk_count: writeRes.chunk_count,
        deleted_chunks: writeRes.deleted_chunks,
        generated_at: generatedAt,
        bytes: utf8ByteLength_(JSON.stringify(items))
      }
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: truncate_(String(err && err.message || err), 200) });
  } finally {
    lock.releaseLock();
  }
}

function sanitizeNotionIndexItem_(item) {
  if (!item || typeof item !== 'object') return null;
  const tags = Array.isArray(item.tags) ? item.tags.slice(0, 20).map(function (t) { return truncate_(String(t || ''), 80); }).filter(Boolean) : [];
  return {
    id: truncate_(String(item.id || ''), 80),
    title: truncate_(String(item.title || 'Untitled'), 240),
    source: 'notion',
    collection: truncate_(String(item.collection || ''), 80),
    category: truncate_(String(item.category || ''), 120),
    sub_category: truncate_(String(item.sub_category || ''), 120),
    tags: tags,
    status: truncate_(String(item.status || ''), 60),
    external_url: sanitizeHttpUrl_(item.external_url) || '',
    notion_url: sanitizeHttpUrl_(item.notion_url) || '',
    last_edited_time: truncate_(String(item.last_edited_time || ''), 40),
    authors: truncate_(String(item.authors || ''), 200),
    type: truncate_(String(item.type || ''), 60),
    priority: truncate_(String(item.priority || ''), 60)
  };
}

/* ==================== AUTH / HTTP / UTILITY HELPERS ==================== */

function sha256Hex_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text || ''), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function generateSecureToken_(prefix) {
  const p = prefix ? (prefix + '_') : '';
  return p + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
}

function constantTimeEqual_(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1.length !== s2.length || s1.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) diff |= (s1.charCodeAt(i) ^ s2.charCodeAt(i));
  return diff === 0;
}

function checkAuthLockout_(props, propKey) {
  const tracker = parseJsonObjectSafe_(props.getProperty(propKey));
  if (tracker.until && Date.now() < Number(tracker.until)) {
    return { locked: true, until: Number(tracker.until) };
  }
  return { locked: false };
}

function recordAuthFailure_(props, propKey) {
  const tracker = parseJsonObjectSafe_(props.getProperty(propKey));
  const count = (Number(tracker.count) || 0) + 1;
  const next = { count: count, until: count >= AUTH_MAX_FAILS ? (Date.now() + AUTH_LOCKOUT_MS) : 0 };
  props.setProperty(propKey, JSON.stringify(next));
  return next;
}

function clearAuthFailures_(props, propKey) {
  props.deleteProperty(propKey);
}

function fetchWithRetry_(url, options, deadlineMs, maxAttempts) {
  const tries = Math.max(1, Number(maxAttempts) || 2);
  let lastErr = null;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = UrlFetchApp.fetch(url, options);
      const code = res.getResponseCode();
      if (RETRYABLE_HTTP.indexOf(code) !== -1 && i < tries && (!deadlineMs || Date.now() < deadlineMs)) {
        Utilities.sleep(300 * Math.pow(2, i - 1));
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      if (i >= tries || (deadlineMs && Date.now() >= deadlineMs)) throw e;
      Utilities.sleep(300 * Math.pow(2, i - 1));
    }
  }
  throw lastErr;
}

function isDangerousKey_(key) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function utf8ByteLength_(str) {
  return Utilities.newBlob(String(str || ''), 'text/plain', 'x').getBytes().length;
}

function sanitizeHttpUrl_(raw) {
  const s = String(raw || '').trim();
  if (!/^https?:\/\//i.test(s)) return '';
  return truncate_(s, 500);
}

function parseJsonObjectSafe_(raw) {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function cleanDocValue_(str) {
  return String(str || '').replace(/\u00a0/g, ' ').trim();
}

function cleanTickerKey_(raw) {
  return String(raw || '').replace(/[*`\s]+/g, '').trim().toUpperCase();
}

function round2_(n) {
  return Math.round(Number(n) * 100) / 100;
}

function pad2_(n) {
  return n < 10 ? ('0' + n) : String(n);
}

function truncate_(s, n) {
  const str = String(s === undefined || s === null ? '' : s);
  return str.length > n ? str.slice(0, n) : str;
}

function uniqueStrings_(arr) {
  const seen = Object.create(null);
  const out = [];
  (arr || []).forEach(function (v) {
    const s = String(v || '').trim();
    if (s && !seen[s]) { seen[s] = true; out.push(s); }
  });
  return out;
}

function normalizeIsoDate_(raw, warnings, ctx) {
  const s = cleanDocValue_(raw);
  if (!s || s === '-') return s;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + '-' + iso[2] + '-' + iso[3];
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    let y = Number(dmy[3]);
    if (y >= 2400) y -= 543;
    return y + '-' + pad2_(Number(dmy[2])) + '-' + pad2_(Number(dmy[1]));
  }
  if (warnings && ctx) warnings.push(ctx + ': วันที่ไม่ตรงรูปแบบ "' + truncate_(s, 40) + '"');
  return s;
}

function normalizeVolume_(raw, emptyFallback) {
  const s = cleanDocValue_(raw);
  if (!s || s === '-' || /รออัปเดต/.test(s)) return emptyFallback;
  const m = s.match(/\d+(?:\.\d+)?/);
  return m ? m[0] : s;
}

function nowBangkok_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
}
