/**
 * ============================================================================
 * SECOND BRAIN AUTO-SYNC & GITHUB PUSH PIPELINE (v6.0 - Fast Docs API + Resilient Push)
 * อ่าน 00_MASTER_LOG_DB + ไฟล์ Living Weekly ล่าสุด → รวมกับประวัติใน 00_MASTER_DATA_BASE.json
 * → Push ขึ้น GitHub (00_MASTER_DATA.json) เพื่อให้ GitHub Pages แสดงผล
 *
 * สิ่งที่เปลี่ยนจาก v4.x / v5.x:
 *  1) อ่าน Google Docs ด้วย Docs API เพียง 1 request ต่อเอกสาร (เดิมเรียก DocumentApp ทีละเซลล์
 *     หลายพันครั้ง ซึ่งเป็นสาเหตุหลักของ "Exceeded maximum execution time")
 *  2) ลิงก์ในเซลล์ (doc_url ฯลฯ) ได้มาพร้อม response เดียวกัน ไม่ต้องเรียก getLinkUrl() ทีละตัว
 *  3) Retry + Exponential Backoff สำหรับ GitHub API (แก้ "Address unavailable" / 5xx ชั่วคราว)
 *  4) ดึง SHA จาก directory listing (เล็กมาก) แทนการ GET ไฟล์ JSON ทั้งก้อน ~500KB
 *  5) LockService กันการรันซ้อน (Trigger ซ้ำ / กดซิงก์จากหน้าเว็บพร้อมกัน)
 *  6) Time budget: หยุดก่อนชนเพดาน 6 นาที และบันทึกสาเหตุ
 *  7) บันทึก LAST_SYNCED_SIGNATURE เฉพาะเมื่อ Push สำเร็จ + เก็บ LAST_SYNC_STATUS ไว้ตรวจสอบ
 *  8) ตารางที่ถูกแตกเป็นหลายตาราง (เช่น BRIEF_LOG) จะถูกรวมกันอัตโนมัติ ไม่เขียนทับกัน
 *  9) ตาราง Weekly อ่านคอลัมน์ตามชื่อหัวตาราง (เดิมใช้ index ตายตัว ทำให้ issue_action ได้ค่า "N / N")
 *
 * การติดตั้ง (ทำครั้งเดียว) — ดูรายละเอียดใน SYNC_SETUP.md
 *  - Services (+) → เพิ่ม "Google Docs API" (identifier: Docs)  หรือใช้ appsscript.json ใน repo
 *  - Script Properties: GITHUB_TOKEN (Fine-grained PAT, Contents: Read and write เฉพาะ repo นี้)
 *  - รัน installSyncTrigger() 1 ครั้ง เพื่อล้าง Trigger ซ้ำและตั้ง Trigger ใหม่ทุก 10 นาที
 *  - รัน diagnoseSync() เพื่อดูเวลาที่ใช้ในแต่ละขั้น (ไม่ Push)
 * ============================================================================
 */

const SYNC_VERSION = '6.0.0';
const SCHEMA_VERSION = '6.0-AutoSync-PWA';

const MASTER_DB_DOC_ID = '1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8'; // 00_MASTER_LOG_DB
const WEEKLY_FOLDER_ID = '1D-oCpEx6JXGSpf2qEpx-x4BBvibJgoTN';          // โฟลเดอร์ weekly_work
const BASE_JSON_FILE_ID = '1fpujdTavBLtKX3zHFTVKi7xWLxlAs9B4';         // 00_MASTER_DATA_BASE.json (ประวัติ ก.ย.–ต.ค. + โน้ต 726 รายการ)

const GITHUB_OWNER = 'thanawit1995';
const GITHUB_REPO = 'second_brain';
const GITHUB_BRANCH = 'main';
const GITHUB_FILE_PATH = '00_MASTER_DATA.json';

const SYNC_INTERVAL_MINUTES = 10;            // ค่าที่ ScriptApp รองรับ: 1, 5, 10, 15, 30
const SOFT_TIME_LIMIT_MS = 4.5 * 60 * 1000;  // ห้ามเริ่ม Push หลังเวลานี้
const HARD_DEADLINE_MS = 5.3 * 60 * 1000;    // ห้าม retry/sleep เลยเวลานี้ (GAS ตัดที่ 6 นาที)
const LOCK_WAIT_MS = 10 * 1000;
const RETRYABLE_HTTP = [408, 429, 500, 502, 503, 504];
const TZ = 'Asia/Bangkok';

const PROP_SIGNATURE = 'LAST_SYNCED_SIGNATURE';
const PROP_STATUS = 'LAST_SYNC_STATUS';
const PROP_TOKEN = 'GITHUB_TOKEN';

const DOCS_CELL_FIELDS = 'paragraph/elements(textRun(content,textStyle/link/url),richLink/richLinkProperties(title,uri))';
const DOCS_FIELDS = 'title,body/content(' + DOCS_CELL_FIELDS + ',table/tableRows/tableCells/content(' +
  DOCS_CELL_FIELDS + ',table/tableRows/tableCells/content(' + DOCS_CELL_FIELDS + ')))';

/* ============================================================================
 * ENTRY POINTS
 * ========================================================================== */

/** Time-driven trigger: ซิงก์เฉพาะเมื่อเอกสารต้นทางมีการเปลี่ยนแปลง */
function checkAndSyncToGitHub() {
  return runSync_({ force: false, trigger: 'time' });
}

/** รันเองจาก Editor: บังคับซิงก์ทันทีแม้ signature ไม่เปลี่ยน */
function forceSyncNow() {
  return runSync_({ force: true, trigger: 'manual' });
}

/** ชื่อเดิม (เผื่อมี Trigger/ปุ่มที่ยังอ้างอิงอยู่) */
function pushUpdatedJsonToGitHub() {
  return forceSyncNow();
}

/**
 * Web App endpoint (ถ้า Deploy เป็น Web App)
 *  - GET ?action=status (ค่าเริ่มต้น) → สถานะการซิงก์ล่าสุด (เร็ว ไม่อ่านเอกสาร)
 *  - GET ?force=1                    → สั่งซิงก์ทันที แล้วคืนสถานะ
 * หมายเหตุ: เวอร์ชันเดิมสร้าง payload ทั้งก้อนทุกครั้งที่มีคนเรียก ซึ่งช้าและไปแย่งเวลา/โควตากับ Trigger
 */
function doGet(e) {
  const p = (e && e.parameter) || {};
  let body;
  if (p.force === '1' || p.nocache) {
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
  const mark = function (name, t0) { timings[name] = Date.now() - t0; };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    Logger.log('มีการซิงก์อื่นกำลังทำงานอยู่ — ข้ามรอบนี้');
    return { status: 'skipped_locked', at: nowBangkok_() };
  }

  const props = PropertiesService.getScriptProperties();
  let signature = '';
  try {
    let t = Date.now();
    const masterFile = DriveApp.getFileById(MASTER_DB_DOC_ID);
    const masterUpdated = masterFile.getLastUpdated().toISOString();
    const weeklyFile = getLatestWeeklyFile_();
    mark('drive_lookup_ms', t);

    signature = [
      SYNC_VERSION,
      masterUpdated,
      weeklyFile ? weeklyFile.getName() + ':' + weeklyFile.getLastUpdated().toISOString() : 'no-weekly'
    ].join('|');

    if (!opts.force && props.getProperty(PROP_SIGNATURE) === signature) {
      Logger.log('ไม่มีการแก้ไขใหม่ (' + signature + ')');
      return { status: 'unchanged', at: nowBangkok_(), signature: signature };
    }

    t = Date.now();
    const masterDoc = readDocument_(MASTER_DB_DOC_ID, started + HARD_DEADLINE_MS);
    mark('read_master_doc_ms', t);

    t = Date.now();
    const weeklyDoc = weeklyFile ? readDocument_(weeklyFile.getId(), started + HARD_DEADLINE_MS) : null;
    mark('read_weekly_doc_ms', t);

    t = Date.now();
    const base = readBaseJson_();
    mark('read_base_json_ms', t);

    t = Date.now();
    const live = extractMasterData_(masterDoc);
    const weekly = weeklyDoc ? extractWeeklyData_(weeklyDoc, weeklyFile) : { meta: null, schedule: [], summary3x3: null };
    const payload = buildPayload_(base, live, weekly);
    validatePayload_(payload, live);
    mark('parse_merge_ms', t);

    payload.metadata.sync = {
      status: 'ok',
      code_version: SYNC_VERSION,
      trigger: opts.trigger,
      synced_at: nowBangkok_(),
      build_ms: Date.now() - started,
      source: {
        master_doc_updated: masterUpdated,
        weekly_doc: weeklyFile ? weeklyFile.getName() : '',
        weekly_doc_updated: weeklyFile ? weeklyFile.getLastUpdated().toISOString() : ''
      },
      counts: countsOf_(payload)
    };

    assertTimeBudget_(started, SOFT_TIME_LIMIT_MS, 'ก่อน Push ขึ้น GitHub');

    t = Date.now();
    const push = pushPayloadToGitHub_(payload, started + HARD_DEADLINE_MS);
    mark('github_push_ms', t);

    const status = {
      status: 'ok',
      at: nowBangkok_(),
      trigger: opts.trigger,
      duration_ms: Date.now() - started,
      timings: timings,
      commit: push.commit,
      bytes: push.bytes,
      counts: payload.metadata.sync.counts,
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
      signature: signature
    };
    props.setProperty(PROP_STATUS, JSON.stringify(status));
    Logger.log('ซิงก์ล้มเหลว: ' + JSON.stringify(status));
    throw err; // ให้ Apps Script ส่งอีเมลแจ้งเตือนความล้มเหลวตามปกติ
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
  // Fallback: เรียก Docs REST API ตรง (ต้องมี scope documents.readonly ใน appsscript.json)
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
 * MASTER DB PARSER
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
  const md = raw.match(/\((https?:\/\/[^\s)]+)\)/);
  if (md) return md[1];
  const plain = raw.match(/(https?:\/\/[^\s\]]+)/);
  if (plain) return plain[1];
  if (cell.links.length) return cell.links[0];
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

function extractMasterData_(doc) {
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
    // ต่อท้ายแทนการเขียนทับ — รองรับกรณีตารางถูกแตกเป็นหลายส่วนใน Google Docs
    out[kind] = out[kind].concat(parsed);
  });

  if (out.email_digest.length) {
    const batches = out.email_digest.map(function (e) { return e.digest_batch || e.date || ''; }).filter(Boolean).sort();
    const latest = batches.length ? batches[batches.length - 1] : '';
    let digest = out.email_digest;
    if (latest) digest = digest.filter(function (e) { return (e.digest_batch || e.date) === latest; });
    out.email_digest = digest.map(function (e) {
      return {
        thread_id: e.thread_id || '',
        date: e.date || '',
        time: e.time || '',
        digest_batch: e.digest_batch || e.date || '',
        category: e.category || 'ทั่วไป',
        sender: e.sender || '-',
        subject: e.subject || '-',
        summary: e.summary || '-',
        gmail_url: e.thread_id ? ('https://mail.google.com/mail/u/0/#all/' + e.thread_id) : (e.gmail_url || 'https://mail.google.com/mail/u/0/#inbox')
      };
    });
  }
  return out;
}

/* ============================================================================
 * WEEKLY FILE
 * ========================================================================== */

function getLatestWeeklyFile_() {
  const q = "'" + WEEKLY_FOLDER_ID + "' in parents and trashed = false and " +
    "mimeType = 'application/vnd.google-apps.document' and title contains 'Weekly-Work'";
  const it = DriveApp.searchFiles(q);
  let latest = null;
  let latestName = '';
  while (it.hasNext()) {
    const f = it.next();
    const name = f.getName();
    if (/^\d{4}-\d{2}-\d{2}.*Weekly-Work/i.test(name) && name > latestName) {
      latestName = name;
      latest = f;
    }
  }
  return latest;
}

function cleanDocValue_(str) {
  if (!str) return '';
  return String(str).replace(/\*\*/g, '').replace(/\\-/g, '-').replace(/\\_/g, '_').trim();
}

function formatShortThaiDay_(label, isoDate) {
  const dayNames = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const monthNames = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  if (isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const p = isoDate.split('-').map(Number);
    const dt = new Date(p[0], p[1] - 1, p[2]);
    return dayNames[dt.getDay()] + ' ' + p[2] + ' ' + monthNames[p[1] - 1];
  }
  return label;
}

function toShortThaiDateRange_(rangeStr) {
  if (!rangeStr) return '';
  return rangeStr.replace(/^ระหว่างวันที่\s*/, '')
    .replace(/มกราคม/g, 'ม.ค.').replace(/กุมภาพันธ์/g, 'ก.พ.').replace(/มีนาคม/g, 'มี.ค.')
    .replace(/เมษายน/g, 'เม.ย.').replace(/พฤษภาคม/g, 'พ.ค.').replace(/มิถุนายน/g, 'มิ.ย.')
    .replace(/กรกฎาคม/g, 'ก.ค.').replace(/สิงหาคม/g, 'ส.ค.').replace(/กันยายน/g, 'ก.ย.')
    .replace(/ตุลาคม/g, 'ต.ค.').replace(/พฤศจิกายน/g, 'พ.ย.').replace(/ธันวาคม/g, 'ธ.ค.')
    .replace(/\s*25\d\d/g, '').replace(/\\/g, '').trim();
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

function extractWeeklyData_(doc, file) {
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
      const iso = dm ? dm[1] : '';
      const isWeekend = dayLabel.indexOf('วันหยุด') !== -1 || dayLabel.indexOf('เสาร์') !== -1 || dayLabel.indexOf('อาทิตย์') !== -1 || r >= 6;

      let amWork = cellAt(row, col.am_work);
      if (!amWork || amWork === '-') amWork = isWeekend ? 'วันหยุดสุดสัปดาห์' : '-';
      let pmWork = cellAt(row, col.pm_work);
      if (!pmWork || pmWork === '-') pmWork = isWeekend ? 'วันหยุดสุดสัปดาห์' : '-';
      const otText = cellAt(row, col.overtime) || 'ไม่มี';
      const hwPal = cellAt(row, col.hw_pal);
      const hwParts = hwPal ? hwPal.split('/').map(function (s) { return s.trim(); }) : [];

      const item = {
        date: iso,
        day_label: dayLabel,
        short_day: formatShortThaiDay_(dayLabel, iso),
        am_work: amWork,
        am_volume: cellAt(row, col.am_vol) || '-',
        pm_work: pmWork,
        pm_volume: cellAt(row, col.pm_vol) || '-',
        overtime: otText,
        ot_volume: (otText === 'ไม่มี' || otText === '-') ? '-' : otText,
        total: cellAt(row, col.total) || '-',
        issue_action: cellAt(row, col.issue) || '-',
        doc_url: docUrl
      };
      if (hwParts.length) {
        item.home_ward = hwParts[0] || '';
        item.palliative = hwParts[1] || '';
      }
      schedule.push(item);
    }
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
  if (fullText.indexOf('3 Bottlenecks') !== -1 && fullText.indexOf('3 Systems Wins') !== -1) {
    summary3x3 = parse3x3FromText_(fullText, title, meta);
  }
  return { meta: meta, schedule: schedule, summary3x3: summary3x3 };
}

function parse3x3FromText_(text, docTitle, meta) {
  const parseSection = function (startKeyword, endKeyword) {
    const startIdx = text.indexOf(startKeyword);
    if (startIdx === -1) return [];
    const endIdx = endKeyword ? text.indexOf(endKeyword, startIdx) : text.length;
    const firstNewline = text.indexOf('\n', startIdx);
    if (firstNewline === -1 || (endIdx !== -1 && firstNewline >= endIdx)) return [];
    const sub = endIdx !== -1 ? text.substring(firstNewline + 1, endIdx) : text.substring(firstNewline + 1);
    const items = [];
    sub.split('\n').forEach(function (rawLine) {
      const line = rawLine.trim();
      if (!line || line.indexOf('3 Bottlenecks') !== -1 || line.indexOf('3 Systems Wins') !== -1 || line.indexOf('3 Next Actions') !== -1) return;
      const raw = line.replace(/^(\d+[.)]\s*|[-•✦▸]\s*)+/, '').trim();
      if (raw.length < 8 || /^\(.*\)$/.test(raw) || raw.indexOf('รอประมวลผล') !== -1 || raw.indexOf('รอสรุป') !== -1) return;
      const colonIdx = raw.indexOf(':');
      if (colonIdx !== -1) {
        items.push({ title: raw.substring(0, colonIdx).replace(/\*/g, '').trim(), desc: raw.substring(colonIdx + 1).replace(/\*/g, '').trim() });
      } else if (raw.length > 15) {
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
    bottlenecks: parseSection('3 Bottlenecks', '3 Systems Wins'),
    wins: parseSection('3 Systems Wins', '3 Next Actions'),
    actions: parseSection('3 Next Actions', 'เอกสารนี้จัดทำ')
  };
}

/* ============================================================================
 * MERGE WITH BASE HISTORY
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

/** โน้ตใหม่จาก live (ล่าสุดก่อน) + ประวัติจาก base — ตัดเฉพาะโน้ต live ที่ซ้ำกับ base/กันเอง (base คงเดิมทุกแถว) */
function mergeNotes_(baseNotes, liveNotes) {
  const keyOf = function (n) { return n && (n.source_file || n.file_name); };
  const seen = {};
  (baseNotes || []).forEach(function (n) { const k = keyOf(n); if (k) seen[k] = true; });
  const live = (liveNotes || []).map(function (n, i) { return { n: n, i: i }; });
  live.sort(function (a, b) {
    const ca = a.n.captured || '';
    const cb = b.n.captured || '';
    if (ca !== cb) return ca < cb ? 1 : -1;
    return b.i - a.i;
  });
  const fresh = [];
  live.forEach(function (x) {
    const k = keyOf(x.n);
    if (k) {
      if (seen[k]) return;
      seen[k] = true;
    }
    fresh.push(x.n);
  });
  return fresh.concat(baseNotes || []);
}

function buildPayload_(base, live, weekly) {
  const pick = function (liveRows, baseRows) { return (liveRows && liveRows.length) ? liveRows : (baseRows || []); };
  const payload = {
    metadata: {
      title: '00_MASTER_DATA (Second Brain Master Database)',
      owner: 'นพ.ธนวิชญ์',
      last_updated: nowBangkok_(),
      schema_version: SCHEMA_VERSION,
      architecture: 'GitHub-Native Static JSON + Base History Merge (Docs API)'
    },
    config: base.config || {},
    brief_log: mergeByKey_(base.brief_log, live.brief_log, 'date'),
    project_board: pick(live.project_board, base.project_board),
    stock_master: pick(live.stock_master, base.stock_master),
    watchlist: pick(live.watchlist, base.watchlist),
    note_inbox: mergeNotes_(base.note_inbox, live.note_inbox_recent),
    email_digest: live.email_digest || []
  };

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

/** กัน Push ข้อมูลที่ผิดปกติ (เช่น parse ไม่เจอตาราง) ขึ้นไปทับข้อมูลดีบน GitHub */
function validatePayload_(payload, live) {
  const problems = [];
  if (!live.brief_log.length) problems.push('ไม่พบตาราง BRIEF_LOG ใน 00_MASTER_LOG_DB');
  if (!payload.project_board.length) problems.push('ไม่พบ PROJECT_BOARD');
  if (live.table_count < 3) problems.push('พบตารางที่รู้จักเพียง ' + live.table_count + ' ตาราง');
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
    try {
      const res = UrlFetchApp.fetch(url, options);
      const code = res.getResponseCode();
      if (RETRYABLE_HTTP.indexOf(code) === -1) return res;
      lastErr = new Error('HTTP ' + code + ': ' + truncate_(res.getContentText(), 200));
    } catch (e) {
      lastErr = e;
    }
    const waitMs = Math.min(20000, 1000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 500);
    if (attempt === maxAttempts || Date.now() + waitMs > deadlineMs) break;
    Logger.log('Retry ' + attempt + '/' + (maxAttempts - 1) + ' ใน ' + waitMs + 'ms (' + options.method + ' ' + url + '): ' + lastErr);
    Utilities.sleep(waitMs);
  }
  throw lastErr || new Error('Request failed: ' + url);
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
  return null; // ไฟล์ยังไม่มี → สร้างใหม่
}

function pushPayloadToGitHub_(payload, deadlineMs) {
  const headers = githubHeaders_();
  const apiUrl = 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/' + GITHUB_FILE_PATH;
  const json = JSON.stringify(payload, null, 2);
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
 * MAINTENANCE / DIAGNOSTICS (รันเองจาก Editor)
 * ========================================================================== */

/** ลบ Trigger ของ checkAndSyncToGitHub ทั้งหมด (กันซ้ำซ้อน) แล้วสร้างใหม่ 1 ตัว */
function installSyncTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'checkAndSyncToGitHub') { ScriptApp.deleteTrigger(t); removed++; }
  });
  ScriptApp.newTrigger('checkAndSyncToGitHub').timeBased().everyMinutes(SYNC_INTERVAL_MINUTES).create();
  Logger.log('ลบ Trigger เดิม ' + removed + ' ตัว และสร้างใหม่ทุก ' + SYNC_INTERVAL_MINUTES + ' นาที');
}

/** แสดง Trigger ทั้งหมดของโปรเจกต์ */
function listSyncTriggers() {
  const ts = ScriptApp.getProjectTriggers();
  ts.forEach(function (t) {
    Logger.log(t.getHandlerFunction() + ' | ' + t.getEventType() + ' | id=' + t.getUniqueId());
  });
  Logger.log('รวม ' + ts.length + ' Trigger');
}

/** จับเวลาทุกขั้นตอนโดยไม่ Push — ใช้ยืนยันว่าคอขวดหายไปแล้ว */
function diagnoseSync() {
  const t0 = Date.now();
  const lap = function (label, t) { Logger.log(label + ': ' + (Date.now() - t) + ' ms'); return Date.now(); };
  let t = Date.now();
  const weeklyFile = getLatestWeeklyFile_();
  t = lap('ค้นหาไฟล์ Weekly ล่าสุด (' + (weeklyFile ? weeklyFile.getName() : 'ไม่พบ') + ')', t);
  const masterDoc = readDocument_(MASTER_DB_DOC_ID, Date.now() + 60 * 1000);
  t = lap('อ่าน 00_MASTER_LOG_DB ด้วย Docs API', t);
  const weeklyDoc = weeklyFile ? readDocument_(weeklyFile.getId(), Date.now() + 60 * 1000) : null;
  t = lap('อ่านไฟล์ Weekly ด้วย Docs API', t);
  const base = readBaseJson_();
  t = lap('อ่าน 00_MASTER_DATA_BASE.json', t);
  const live = extractMasterData_(masterDoc);
  const weekly = weeklyDoc ? extractWeeklyData_(weeklyDoc, weeklyFile) : { meta: null, schedule: [], summary3x3: null };
  const payload = buildPayload_(base, live, weekly);
  lap('Parse + Merge', t);
  Logger.log('ตารางที่รู้จัก: ' + live.table_count + ' | live brief_log: ' + live.brief_log.length + ' | counts: ' + JSON.stringify(countsOf_(payload)));
  Logger.log('สัปดาห์: ' + JSON.stringify(payload.weekly_meta || null));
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

function nowBangkok_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function truncate_(s, n) {
  s = String(s || '');
  return s.length > n ? s.substring(0, n) + '…' : s;
}
