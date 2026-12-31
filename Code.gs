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

const SYNC_VERSION = '6.2.0';
const SCHEMA_VERSION = '6.1-AutoSync-PWA';

const MASTER_DB_DOC_ID = '1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8'; // 00_MASTER_LOG_DB
const INDEX_FOLDER_ID = '13VZbYJjdb71lYcL4Qdgs7pMDNN_PdK6W';           // โฟลเดอร์ 00_Index
const WEEKLY_FOLDER_ID = '1D-oCpEx6JXGSpf2qEpx-x4BBvibJgoTN';          // โฟลเดอร์ weekly_work
const BASE_JSON_FILE_ID = '1fpujdTavBLtKX3zHFTVKi7xWLxlAs9B4';         // 00_MASTER_DATA_BASE.json
const SCHEDULE_SHEET_ID = '1RaR4JBKmPKo4ga9eV1FVLxng34YQOr8ICvWXJnNqCw4'; // ตารางงาน FM Sukhothai 2569
const EMAIL_DIGEST_DOC_NAME = '00_EMAIL_DIGEST_LATEST';
const DOCTOR_NAME_MATCH = 'ธนวิชญ์';
const CALENDAR_NAMES = ['JOB', 'Pealpeal-JOB'];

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
const PROP_EMAIL_DOC_ID = 'EMAIL_DIGEST_DOC_ID';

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

/** Time-driven trigger: ซิงก์เฉพาะเมื่อเอกสารต้นทางมีการเปลี่ยนแปลง */
function checkAndSyncToGitHub() {
  return runSync_({ force: false, trigger: 'time' });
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

/**
 * Web App endpoint (ถ้า Deploy เป็น Web App)
 *  - GET ?action=status (ค่าเริ่มต้น) → สถานะการซิงก์ล่าสุด (เร็ว ไม่อ่านเอกสาร)
 *  - GET ?force=1                    → สั่งซิงก์ทันที แล้วคืนสถานะ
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
    mark('drive_lookup_ms', t);

    signature = [
      SYNC_VERSION,
      masterUpdated,
      weeklyFile ? weeklyFile.getName() + ':' + weeklyFile.getLastUpdated().toISOString() : 'no-weekly',
      emailFile ? emailFile.getId() + ':' + emailFile.getLastUpdated().toISOString() : 'email-in-master',
      'base:' + baseUpdated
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

    t = Date.now();
    const remote = readRemoteMasterJson_(started + HARD_DEADLINE_MS);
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
    const payload = buildPayload_(base, live, weekly, remote);
    validatePayload_(payload, live, opts, prevStatus, warnings);
    mark('parse_merge_ms', t);

    const uniqueWarnings = uniqueStrings_(warnings).slice(0, 20);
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
      warnings: uniqueWarnings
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
      email_source: emailSource,
      commit: push.commit,
      bytes: push.bytes,
      counts: payload.metadata.sync.counts,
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

/** แปลงวันที่ให้เป็น YYYY-MM-DD (ค.ศ.) รองรับ พ.ศ. 25xx, D/M/YYYY, และข้อความที่ครอบ ISO */
function normalizeIsoDate_(raw, warnings, ctx) {
  const s = cleanDocValue_(raw);
  if (!s) return '';

  const isoExact = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoExact) {
    let y = Number(isoExact[1]);
    const m = Number(isoExact[2]);
    const d = Number(isoExact[3]);
    if (y >= 2400) {
      y -= 543;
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
    if (y >= 2400) y -= 543;
    const fixed = y + '-' + pad2_(dmy[2]) + '-' + pad2_(dmy[1]);
    if (warnings) warnings.push((ctx || 'วันที่') + ': แปลงรูปแบบ "' + s + '" → "' + fixed + '"');
    return fixed;
  }

  const embedded = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (embedded) {
    const fixed = normalizeIsoDate_(embedded[1], warnings, ctx);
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
    const fallbackUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://mail.google.com/mail/u/0/#inbox';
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
      const isWeekend = dayLabel.indexOf('สุดสัปดาห์') !== -1 || dayLabel.indexOf('เสาร์') !== -1 || dayLabel.indexOf('อาทิตย์') !== -1 || r >= 6;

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

/** อัปเดตฟิลด์ของโน้ตที่มีอยู่แล้วด้วยค่าที่ไม่ว่าง/ไม่ใช่ placeholder จากแถวใหม่ */
function upsertNoteFields_(target, incoming) {
  const out = Object.assign({}, target);
  ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'].forEach(function (k) {
    if (incoming && !isPlaceholder_(incoming[k])) out[k] = incoming[k];
  });
  return out;
}

/** รวม note_inbox แบบ doc_url-keyed upsert: live (ล่าสุดก่อน) + remote + base (คงประวัติ base เดิมทั้งหมด) */
function mergeNotes_(baseNotes, liveNotes, remoteNotes) {
  const baseOut = (baseNotes || []).map(function (n) { return Object.assign({}, n); });
  const keyToBaseIdx = {};
  baseOut.forEach(function (n, idx) {
    const k = noteMergeKey_(n);
    if (k && !(k in keyToBaseIdx)) keyToBaseIdx[k] = idx;
  });

  const fromRemote = [];
  const keyToRemoteIdx = {};
  (remoteNotes || []).forEach(function (r) {
    if (!r) return;
    const nr = normalizeNoteRow_(r);
    const k = noteMergeKey_(nr);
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
  const seenLive = {};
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

  return fresh.concat(fromRemote, baseOut);
}

function buildPayload_(base, live, weekly, remote) {
  const pick = function (liveRows, baseRows) { return (liveRows && liveRows.length) ? liveRows : (baseRows || []); };
  const payload = {
    metadata: {
      title: '00_MASTER_DATA (Second Brain Master Database)',
      owner: 'นพ.ธนวิชญ์',
      last_updated: nowBangkok_(),
      schema_version: SCHEMA_VERSION,
      architecture: 'GitHub-Native Static JSON + Base & Remote Upsert Merge (Docs API)'
    },
    config: base.config || {},
    brief_log: mergeByKey_(base.brief_log, live.brief_log, 'date'),
    project_board: pick(live.project_board, base.project_board),
    stock_master: pick(live.stock_master, base.stock_master),
    watchlist: pick(live.watchlist, base.watchlist),
    note_inbox: mergeNotes_(base.note_inbox, live.note_inbox_recent, remote && remote.note_inbox),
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
  ScriptApp.newTrigger('createCurrentWeekDoc').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(6).create();
  Logger.log('ลบ Weekly Init Trigger เดิม ' + removed + ' ตัว และสร้างใหม่ทุกวันจันทร์ 06:00 น.');
}

/** ติดตั้ง Trigger ทั้งหมด (Sync ทุก 10 นาที + สร้างไฟล์ Weekly ทุกเช้าวันจันทร์) */
function installAllTriggers() {
  installSyncTrigger();
  installWeeklyInitTrigger();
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
  const lap = function (label, t) { Logger.log(label + ': ' + (Date.now() - t) + ' ms'); return Date.now(); };
  let t = Date.now();
  const weeklyFile = getLatestWeeklyFile_();
  t = lap('ค้นหาไฟล์ Weekly ล่าสุด (' + (weeklyFile ? weeklyFile.getName() : 'ไม่พบ') + ')', t);
  const emailFile = resolveEmailDigestFile_();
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
  try {
    remote = readRemoteMasterJson_(Date.now() + 30 * 1000);
    t = lap('อ่าน remote 00_MASTER_DATA.json จาก GitHub', t);
  } catch (e) {
    Logger.log('หมายเหตุ: ข้ามการอ่าน remote 00_MASTER_DATA.json (' + truncate_(e && e.message || e, 120) + ')');
  }
  const live = extractMasterData_(masterDoc, warnings);
  if (emailDoc) {
    const dedicated = extractEmailDigestFromDoc_(emailDoc, warnings);
    if (dedicated.length) live.email_digest = dedicated;
  }
  const weekly = weeklyDoc ? extractWeeklyData_(weeklyDoc, weeklyFile, warnings) : { meta: null, schedule: [], summary3x3: null };
  const payload = buildPayload_(base, live, weekly, remote);
  lap('Parse + Merge', t);
  Logger.log('ตารางที่รู้จัก: ' + live.table_count + ' | live brief_log: ' + live.brief_log.length + ' | counts: ' + JSON.stringify(countsOf_(payload)));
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
  const seen = {};
  const out = [];
  (arr || []).forEach(function (s) {
    const k = String(s || '').trim();
    if (!k || seen[k]) return;
    seen[k] = true;
    out.push(k);
  });
  return out;
}

function nowBangkok_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function truncate_(s, n) {
  s = String(s || '');
  return s.length > n ? s.substring(0, n) + '…' : s;
}
