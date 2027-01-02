const TAB_ORDER = ['today', 'clinic', 'system', 'stock', 'mail', 'watchlist', 'note'];
function parseHashTab() {
  try {
    const rawH = String(window.location.hash || '').replace(/^#/, '').trim();
    const h = rawH.split('?')[0].trim().toLowerCase();
    if (TAB_ORDER.includes(h)) return h;
    const sp = new URLSearchParams(window.location.search || '');
    const t = String(sp.get('tab') || '').trim().toLowerCase();
    if (TAB_ORDER.includes(t)) return t;
  } catch (e) {}
  return null;
}

function parseDeepLinkAction(hashStr) {
  try {
    const raw = String(hashStr != null ? hashStr : (window.location.hash || '')).replace(/^#/, '');
    const qIdx = raw.indexOf('?');
    if (qIdx === -1) return null;
    const tab = raw.slice(0, qIdx).trim().toLowerCase();
    const sp = new URLSearchParams(raw.slice(qIdx + 1));
    if (tab === 'clinic') {
      if (sp.get('ot_none') === '1') return { type: 'clinic_ot_none', date: sp.get('date') || '' };
      if (sp.get('edit3x3') === '1') return { type: 'clinic_edit_3x3' };
      if (sp.get('log')) {
        return {
          type: 'clinic_log',
          date: sp.get('log') === 'today' ? '' : sp.get('log'),
          shift: String(sp.get('shift') || 'am').toLowerCase()
        };
      }
    }
  } catch (e) {}
  return null;
}

const APP_VERSION = '10.0.0';
const SB_DONE_KEY = 'sb_done_items_v1';
const SB_DONE_DEL_KEY = 'sb_done_del_v1';
const SB_PIN_KEY = 'sb_pinned_items_v1';
const SB_PIN_DEL_KEY = 'sb_pin_del_v1';
const SB_MARKS_DIRTY_KEY = 'sb_marks_dirty_v1';
const SB_NOTE_SUMMARIES_KEY = 'sb_note_summaries_v1';
const SB_NOTE_SUMMARIES_DIRTY_KEY = 'sb_note_summaries_dirty_v1';
const SB_NOTION_CACHE_KEY = 'sb_notion_index_cache_v1';
const SB_LOCAL_PIN_KEY = 'sb_local_pin_v1';
const SB_BIOMETRIC_KEY = 'sb_biometric_cred_v1';
const SB_PIN_UNLOCKED_KEY = 'sb_pin_unlocked_v1';
const SB_AUTOLOCK_MIN_KEY = 'sb_autolock_min_v1';
const SB_SYS_VIEW_KEY = 'sb_sys_view_v1';
const SB_MAIL_HIDE_READ_KEY = 'sb_mail_hide_read_v1';
const MEDICAL_SPECIALTY_ORDER = ['FAMMED', 'MED', 'Surgery', 'PED', 'OB/GYN', 'REHAB', 'PSYCHIATRIC', 'ER', 'Ortho', 'Investigation', 'Forensics'];
const MARKS_TTL_MS = 60 * 24 * 3600 * 1000;
const REDISC_SNOOZE_MS = 30 * 24 * 3600 * 1000;
const NBLM_RECENT_DAYS = 30;
const NOTEBOOKLM_URL = 'https://notebooklm.google.com/';
const MARKS_MAX_TOMBSTONES = 300;
let _bioAbortController = null;
let _bioSupportCached = null;
let doneMap = {};
let doneDelMap = {};
let pinMap = {};
let pinDelMap = {};
let marksDirty = false;
let marksMutSeq = 0;
let noteSummariesMap = {};
let noteSummariesDirty = false;
let noteSummariesMutSeq = 0;
let _marksSyncTimer = null;
let _marksSyncInFlight = false;
let _marksSyncPending = false;
let _queueFlushing = false;
let _noteSumSyncInFlight = false;
let _syncInFlight = false;
let _syncPendingManual = false;
let _syncDialogPingSeq = 0;
let _lastMarksPullAt = 0;
let _lastActivityAt = Date.now();
let _autoLockTimer = null;
let _cachedAutoLockMins = null;
let _outfitsPreloaded = false;
let _appUnlocked = false;
let _pairingActive = false;
let todayShowDone = false;
let mailHideRead = false;
let clinicPeriod = 'all';
let _swReg = null;
let _swReloading = false;
let _confirmResolver = null;
let cmdScope = 'all';
let cmdActiveIdx = 0;
let cmdCurrentItems = [];
let _suppressPopOnce = false;
let _activeOverlay = null;
let clinicAnalyticsView = 'heatmap';
let selectedHeatmapDate = '';
let systemViewMode = 'list';
let noteRediscoverySeed = 0;
let projectBacklinksCache = null;

let DB = {};
let NOTION_INDEX = { generated_at: '', counts: { total: 0, by_collection: {} }, items: [] };
let MAIL_RULES = [];
let _fbClinicLogs = [];
let _fbWeeklySummaries = [];
let _fbEmails = [];
let _fbGeminiDoc = null;
let _fbRefIndex = { generated_at: '', categories: 0, counts: { total: 0, by_collection: {} }, items: [] };
let _fbUserSignedIn = false;
let _pendingDeepLink = null;
let activeTab = parseHashTab() || 'today';
let viewMode = 'auto';
let expandAllWeekly = false;
let lastSyncSource = 'unknown';
let lastDataStamp = '';
let renderedMode = null;
const dirtyTabs = new Set(TAB_ORDER);
const filterTimers = {};
const SWIPE_GAP = 14;
let tabTransition = null;
let drag = null;
let swipeDragActive = false;
const TH_COLLATOR = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });
const BKK_DATE_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
const BKK_TIME_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
const BKK_WEEKDAY_FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short' });
const BKK_WEEKDAY_TH = { Sun: 'อา.', Mon: 'จ.', Tue: 'อ.', Wed: 'พ.', Thu: 'พฤ.', Fri: 'ศ.', Sat: 'ส.' };
const THAI_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

const state = {
  clinic: { chip: '', page: 1, pageSize: 15, sortKey: 'date', sortDir: 'desc' },
  system: { chip: '', sortKey: 'proj_id', sortDir: 'asc' },
  stock: { chip: '', tag: '', sortKey: 'date_reviewed', sortDir: 'desc' },
  mail: { chip: '', sortKey: 'time', sortDir: 'desc' },
  watchlist: { chip: '', sortKey: 'score', sortDir: 'desc' },
  note: { chip: '', source: '', collection: '', medCat: '', dest: '', page: 1, pageSize: 25, sortKey: 'captured', sortDir: 'desc' }
};

function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(u) {
  const s = String(u || '').trim();
  if (!s || /[\s\u0000-\u001f\u007f]/.test(s)) return '';
  if (typeof URL === 'function') {
    try {
      const parsed = new URL(s);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
      return '';
    } catch (e) {
      return '';
    }
  }
  return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : '';
}

function safeGoogleUrl(u) {
  const clean = safeUrl(u);
  if (!clean) return '';
  if (typeof URL === 'function') {
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'https:') return '';
      const h = parsed.hostname.toLowerCase();
      return (h === 'docs.google.com' || h === 'drive.google.com') ? parsed.href : '';
    } catch (e) {
      return '';
    }
  }
  return /^https:\/\/(?:docs|drive)\.google\.com\//i.test(clean) ? clean : '';
}

function safeGmailUrl(u) {
  const clean = safeUrl(u);
  if (!clean) return '';
  if (typeof URL === 'function') {
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'https:') return '';
      return parsed.hostname.toLowerCase() === 'mail.google.com' ? parsed.href : '';
    } catch (e) {
      return '';
    }
  }
  return /^https:\/\/mail\.google\.com\//i.test(clean) ? clean : '';
}

function hasMeaningfulVal(v) {
  if (v === null || v === undefined) return false;
  const s = String(v).trim();
  if (!s || s === '-') return false;
  return !/^\(.*รอ(อัปเดต|สรุป|ประมวลผล).*\)$/.test(s);
}

function firstVal() {
  for (let i = 0; i < arguments.length; i++) {
    if (hasMeaningfulVal(arguments[i])) return arguments[i];
  }
  return '';
}

function isEmptyPlaceholder(v) {
  const s = String(v === null || v === undefined ? '' : v).trim();
  return !s || s === '-' || /^ไม่มี$/i.test(s) || /^none$/i.test(s) || /^n\/a$/i.test(s);
}

function getTodayBangkokIso() {
  return BKK_DATE_FMT.format(new Date());
}

function getBangkokIsoFromTs(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  try { return BKK_DATE_FMT.format(new Date(n)); } catch (e) { return ''; }
}

function getIsoWeekCodeForDate(isoDate) {
  const s = String(isoDate || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const dow = dt.getUTCDay();
  const diffToMon = dow === 0 ? -6 : (1 - dow);
  const mon = new Date(dt.getTime());
  mon.setUTCDate(mon.getUTCDate() + diffToMon);
  const thu = new Date(mon.getTime());
  thu.setUTCDate(thu.getUTCDate() + 3);
  const isoYear = thu.getUTCFullYear();
  const jan1 = new Date(Date.UTC(isoYear, 0, 1));
  const dayOfYear = Math.floor((thu.getTime() - jan1.getTime()) / 86400000);
  const weekNum = Math.floor(dayOfYear / 7) + 1;
  return 'W' + String(weekNum).padStart(2, '0');
}

function getCurrentIsoWeekCode(todayIso) {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || '')) ? String(todayIso) : getTodayBangkokIso();
  return getIsoWeekCodeForDate(iso);
}

function dataStampOf(db) {
  if (!db || typeof db !== 'object') return '';
  const meta = db.metadata || {};
  const counts = meta.sync?.counts || {
    b: (db.brief_log || []).length,
    p: (db.project_board || []).length,
    s: (db.stock_master || []).length,
    w: (db.watchlist || []).length,
    n: (db.note_inbox || []).length,
    e: findMailListFrom(db).length,
    wk: (db.weekly_living_schedule || []).length
  };
  return (meta.last_updated || '') + '|' + JSON.stringify(counts);
}

/* Client-side defensive normalization + precomputed lowercase _q search strings */
function normalizeDbClient(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const db = Object.assign({}, raw);

  if (Array.isArray(raw.brief_log)) {
    db.brief_log = raw.brief_log.map(r => {
      const o = Object.assign({}, r);
      o._q = [o.date, o.am_work, o.pm_work, o.overtime, o.issue, o.action, o.link_proj].join(' ').toLowerCase();
      return o;
    });
  }
  if (Array.isArray(raw.project_board)) {
    db.project_board = raw.project_board.map(p => {
      const o = Object.assign({}, p);
      o._q = [o.proj_id, o.name, o.domain, o.phase, o.stakeholder, o.blocker, o.next_action].join(' ').toLowerCase();
      return o;
    });
  }
  if (Array.isArray(raw.stock_master)) {
    db.stock_master = raw.stock_master.map(s => {
      const o = Object.assign({}, s);
      o._q = [o.ticker, o.name, o.market, o.sector, o.verdict, o.conviction, o.thesis_1line, o.catalyst, o.key_risk, o.tags].join(' ').toLowerCase();
      return o;
    });
  }
  if (Array.isArray(raw.watchlist)) {
    db.watchlist = raw.watchlist.map(w => {
      const o = Object.assign({}, w);
      const rawLevel = String(o.level || '').trim();
      if (/^(?:deep_dived|pending_deep_dive|passed|dropped)$/i.test(rawLevel)) {
        if (rawLevel.toLowerCase() === 'deep_dived' && (!o.status || /^pending/i.test(o.status))) {
          o.status = 'deep_dived';
        }
        const sc = num(o.score);
        o.level = sc >= 85 ? 'High' : (sc >= 75 ? 'Medium' : 'Low');
      }
      o._q = [o.ticker, o.market, o.criteria_summary, o.level, o.status].join(' ').toLowerCase();
      return o;
    });
  }
  if (Array.isArray(raw.note_inbox)) {
    db.note_inbox = raw.note_inbox.map(n => {
      const o = Object.assign({}, n);
      const captured = String(o.captured || '').trim();
      const sourceFile = String(o.source_file || '').trim();
      const origin = String(o.origin || '').trim();
      const topic = String(o.topic || '').trim();
      const processed = String(o.processed || '').trim();
      const linksTo = String(o.links_to || '').trim();
      const docUrl = String(o.doc_url || '').trim();
      const hasDocUrl = /^https?:\/\//i.test(docUrl);
      const linksIsUrl = /^https?:\/\//i.test(linksTo);
      const topicIsFlag = /^(?:y|n|yes|no|ใช่|ไม่)$/i.test(topic);
      if (!hasDocUrl && linksIsUrl && !/^\d{4}-\d{2}-\d{2}/.test(captured) && (/\.(?:pdf|docx?|pptx?|xlsx?|txt|md|png|jpe?g)$/i.test(captured) || /^0\d_|\/.*\/|Revised Knowledge/i.test(sourceFile))) {
        o.doc_url = linksTo;
        o.links_to = sourceFile;
        o.source_file = captured || sourceFile;
        o.topic = topicIsFlag ? origin : (topic || origin);
        o.processed = topicIsFlag ? (/^(?:y|yes|ใช่)$/i.test(topic) ? 'Y' : 'N') : (String(processed).toUpperCase() === 'Y' ? 'Y' : 'N');
        o.origin = 'drive';
        o.captured = /^\d{4}-\d{2}-\d{2}/.test(docUrl) ? docUrl : '';
      } else if (!hasDocUrl && linksIsUrl && topicIsFlag) {
        o.doc_url = linksTo;
        o.links_to = processed;
        o.processed = /^(?:y|yes|ใช่)$/i.test(topic) ? 'Y' : 'N';
        o.topic = origin;
        o.origin = /lecture|slide/i.test(origin) ? 'lecture' : (/notability/i.test(origin) ? 'notability' : 'other');
      }
      o._q = [o.source_file, o.topic, o.links_to, o.captured].filter(Boolean).join(' ').toLowerCase();
      return o;
    });
  }
  const mailKey = findMailKeyFrom(db);
  if (mailKey && Array.isArray(db[mailKey])) {
    db[mailKey] = db[mailKey].map(m => {
      const o = Object.assign({}, m);
      o._q = [o.sender, o.subject, o.summary, o.category, o.date].join(' ').toLowerCase();
      return o;
    });
  }
  return db;
}

function normalizeNotionIndex(raw) {
  const empty = { generated_at: '', counts: { total: 0, by_collection: {} }, items: [] };
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return empty;
  const byCol = {};
  const items = raw.items.map(it => {
    const o = Object.assign({}, it);
    o.id = String(o.id || '').trim();
    o.title = String(o.title || '').trim() || 'Untitled';
    o.source = 'notion';
    o._src = 'notion';
    o.collection = String(o.collection || '').trim();
    o.category = String(o.category || '').trim();
    o.sub_category = String(o.sub_category || '').trim();
    o.tags = Array.isArray(o.tags) ? o.tags.map(t => String(t || '').trim()).filter(Boolean) : [];
    o.status = String(o.status || '').trim();
    o.external_url = safeUrl(o.external_url);
    o.notion_url = safeUrl(o.notion_url);
    o.last_edited_time = String(o.last_edited_time || '').trim();
    o.captured = o.last_edited_time ? o.last_edited_time.slice(0, 10) : '';
    o.authors = String(o.authors || '').trim();
    o.type = String(o.type || '').trim();
    o.priority = String(o.priority || '').trim();
    o._q = [
      o.title, o.collection, o.category, o.sub_category,
      ...o.tags, o.status, o.authors, o.type, o.priority, 'notion', o.captured
    ].filter(Boolean).join(' ').toLowerCase();
    const col = o.collection || 'Other';
    byCol[col] = (byCol[col] || 0) + 1;
    return o;
  });
  return {
    generated_at: String(raw.generated_at || '').trim(),
    counts: { total: items.length, by_collection: byCol },
    items
  };
}

let _unifiedNotesCache = null;
let _uCacheDriveRef = null;
let _uCacheDriveLen = -1;
let _uCacheNotionRef = null;
let _uCacheNotionItemsRef = null;
let _uCacheNotionLen = -1;
let _uCacheSumRef = null;
let _uCacheSumSeq = -1;
let _uCacheSumKeyCount = -1;

function invalidateUnifiedNotesCache() {
  _unifiedNotesCache = null;
}

function getUnifiedNotes() {
  const notionItems = (NOTION_INDEX && Array.isArray(NOTION_INDEX.items)) ? NOTION_INDEX.items : [];
  const driveItems = Array.isArray(DB.note_inbox) ? DB.note_inbox : [];
  const sumKeyCount = noteSummariesMap ? Object.keys(noteSummariesMap).length : 0;
  if (
    _unifiedNotesCache !== null &&
    _uCacheDriveRef === DB.note_inbox &&
    _uCacheDriveLen === driveItems.length &&
    _uCacheNotionRef === NOTION_INDEX &&
    _uCacheNotionItemsRef === (NOTION_INDEX ? NOTION_INDEX.items : null) &&
    _uCacheNotionLen === notionItems.length &&
    _uCacheSumRef === noteSummariesMap &&
    _uCacheSumSeq === noteSummariesMutSeq &&
    _uCacheSumKeyCount === sumKeyCount
  ) {
    return _unifiedNotesCache;
  }
  const out = [];

  notionItems.forEach(it => {
    const pinKey = getPinKey('note', it);
    const subParts = [];
    if (it.sub_category) subParts.push(it.sub_category);
    if (it.authors) subParts.push('โดย ' + it.authors);
    if (it.type && it.collection === 'Resource') subParts.push(it.type);
    const excludeTags = new Set(
      [it.category, it.sub_category, it.collection]
        .map(v => String(v || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const extraTags = (Array.isArray(it.tags) ? it.tags : []).filter(t => {
      const low = String(t || '').trim().toLowerCase();
      return low && !excludeTags.has(low);
    });
    const baseSummary = subParts.join(' • ') || extraTags.join(', ');
    const customSummary = getNoteSummary(pinKey);
    const displaySummary = customSummary || baseSummary;
    const destLabel = [it.collection, it.category].filter(Boolean).join(' / ');
    const qStr = [it._q || '', customSummary ? customSummary.toLowerCase() : ''].filter(Boolean).join(' ');
    out.push({
      _src: 'notion',
      source: 'notion',
      id: it.id,
      pinKey,
      title: it.title || 'Untitled',
      source_file: it.title || 'Untitled',
      subtitle: displaySummary,
      topic: displaySummary,
      custom_summary: customSummary,
      base_summary: baseSummary,
      captured: it.captured || '',
      last_edited_time: it.last_edited_time || '',
      collection: it.collection || 'Notion',
      category: it.category || it.collection || '',
      sub_category: it.sub_category || '',
      origin: it.collection || 'Notion',
      processed: '',
      status: it.status || '',
      tags: Array.isArray(it.tags) ? it.tags : [],
      url: safeUrl(it.notion_url),
      external_url: safeUrl(it.external_url),
      authors: it.authors || '',
      type: it.type || '',
      priority: it.priority || '',
      links_to: destLabel || it.category || it.collection || '',
      _q: qStr,
      _raw: it
    });
  });

  driveItems.forEach(n => {
    const pinKey = getPinKey('note', n);
    const title = n.source_file || 'Note';
    const rawDest = String(n.links_to || '').trim();
    const dest = (/^https?:\/\//i.test(rawDest) || isEmptyPlaceholder(rawDest)) ? '' : rawDest;
    const baseSummary = isEmptyPlaceholder(n.topic) ? '' : String(n.topic).trim();
    const customSummary = getNoteSummary(pinKey);
    const displaySummary = customSummary || baseSummary;
    const url = safeUrl(n.doc_url) || safeUrl(n.links_to);
    const qStr = [
      n._q || [title, baseSummary, dest, n.captured].filter(Boolean).join(' ').toLowerCase(),
      customSummary ? customSummary.toLowerCase() : '',
      'drive'
    ].filter(Boolean).join(' ');
    out.push({
      _src: 'drive',
      source: 'drive',
      id: '',
      pinKey,
      title,
      source_file: title,
      subtitle: displaySummary,
      topic: displaySummary,
      custom_summary: customSummary,
      base_summary: baseSummary,
      captured: n.captured || '',
      last_edited_time: n.captured || '',
      collection: 'Drive Inbox',
      category: dest,
      sub_category: '',
      origin: n.origin || 'drive',
      processed: n.processed || '',
      status: n.processed || '',
      tags: [],
      url,
      external_url: '',
      authors: '',
      type: '',
      priority: '',
      links_to: dest,
      mime_type: n.mime_type || '',
      auto_indexed: Boolean(n.auto_indexed),
      in_reference: Boolean(n.in_reference),
      _q: qStr,
      _raw: n
    });
  });

  _unifiedNotesCache = out;
  _uCacheDriveRef = DB.note_inbox;
  _uCacheDriveLen = driveItems.length;
  _uCacheNotionRef = NOTION_INDEX;
  _uCacheNotionItemsRef = NOTION_INDEX ? NOTION_INDEX.items : null;
  _uCacheNotionLen = notionItems.length;
  _uCacheSumRef = noteSummariesMap;
  _uCacheSumSeq = noteSummariesMutSeq;
  _uCacheSumKeyCount = sumKeyCount;
  return out;
}

function renderProjTags(str) {
  const parts = String(str || '').split(/[,;]+/).map(s => s.trim()).filter(s => s && s !== '-');
  if (!parts.length) return '';
  return '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + parts.map(p =>
    `<button type="button" class="tag tag-blue proj-jump-btn" data-jump-proj="${esc(p)}" title="ดูโครงการ ${esc(p)} ในแท็บระบบ">${esc(p)}</button>`
  ).join('') + '</div>';
}

function shortMailCat(cat) {
  const c = String(cat || '').trim();
  if (/แอปพลิเคชันและข่าวสาร/i.test(c)) return 'แอป & ข่าวสาร';
  if (/ธนาคารและช้อปปิ้ง/i.test(c)) return 'ธนาคาร & ช้อปปิ้ง';
  if (/ความปลอดภัย/i.test(c)) return 'ความปลอดภัย';
  if (/โฆษณาและโปรโมชั่น/i.test(c)) return 'โปรโมชั่น';
  if (/ต้องดำเนินการ|action/i.test(c)) return 'ต้องดำเนินการ';
  if (/ปฏิทิน/i.test(c)) return 'ปฏิทิน';
  return c || 'อื่นๆ';
}

function categorizeEmailByRules(mail, rules) {
  if (!mail || typeof mail !== 'object') return 'อื่นๆ';
  const override = String(mail.custom_category || '').trim();
  if (override) return override;
  const ruleList = Array.isArray(rules) ? rules : (Array.isArray(MAIL_RULES) ? MAIL_RULES : []);
  const sorted = ruleList
    .filter(r => r && r.enabled !== false && Array.isArray(r.keywords) && r.keywords.length > 0 && r.category)
    .slice()
    .sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));
  const sender = String(mail.sender || '').toLowerCase();
  const subject = String(mail.subject || '').toLowerCase();
  const snippet = String(mail.snippet || mail.summary || '').toLowerCase();
  const anyText = [sender, subject, snippet].join(' ');
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const fld = String(r.field || 'any').toLowerCase();
    const hay = fld === 'sender' ? sender : (fld === 'subject' ? subject : (fld === 'snippet' ? snippet : anyText));
    if (!hay) continue;
    for (let j = 0; j < r.keywords.length; j++) {
      const kw = String(r.keywords[j] || '').trim().toLowerCase();
      if (kw && hay.includes(kw)) {
        return String(r.category).trim();
      }
    }
  }
  return String(mail.category || '').trim() || 'อื่นๆ';
}

function formatDayLabel(label) {
  const s = String(label || '').trim();
  if (!s) return '-';
  return s.replace(/\s*\(\d{4}-\d{2}-\d{2}(?:\s*[—–-]\s*([^)]*))?\)/g, (_, extra) => {
    return extra && extra.trim() ? ' (' + extra.trim() + ')' : '';
  }).trim();
}

function format3x3Item(i) {
  if (!i) return '';
  if (typeof i === 'string') return esc(i);
  if (typeof i === 'object') {
    const t = i.title ? esc(i.title) : '';
    const d = i.desc ? esc(i.desc) : '';
    return d ? (t ? `<b>${t}:</b> ${d}` : d) : t;
  }
  return esc(i);
}

function hideToastNow() {
  const t = document.getElementById('toast');
  if (!t) return;
  clearTimeout(window._toastTimer);
  clearTimeout(window._toastHideTimer);
  t.classList.remove('is-visible');
  if (typeof t.hidePopover === 'function') {
    window._toastHideTimer = setTimeout(() => {
      try { if (t.matches(':popover-open')) t.hidePopover(); } catch (e) {}
    }, 280);
  }
}

function showToast(msg, durationMs = 2800, actionOpts = null) {
  const t = document.getElementById('toast');
  if (!t) return;
  const seq = (window._toastSeq || 0) + 1;
  window._toastSeq = seq;
  clearTimeout(window._toastTimer);
  clearTimeout(window._toastHideTimer);
  t.textContent = '';
  if (actionOpts && actionOpts.label && typeof actionOpts.onClick === 'function') {
    t.classList.add('has-action');
    const span = document.createElement('span');
    span.className = 'toast-msg';
    span.textContent = String(msg);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-act-btn';
    btn.textContent = String(actionOpts.label);
    btn.addEventListener('click', () => {
      hideToastNow();
      actionOpts.onClick();
    });
    t.appendChild(span);
    t.appendChild(btn);
  } else {
    t.classList.remove('has-action');
    t.textContent = String(msg);
  }
  if (typeof t.showPopover === 'function') {
    try {
      if (t.matches(':popover-open')) t.hidePopover();
      t.showPopover();
    } catch (e) {}
    requestAnimationFrame(() => {
      if (window._toastSeq === seq) t.classList.add('is-visible');
    });
  } else {
    t.classList.add('is-visible');
  }
  try {
    if (typeof document.ariaNotify === 'function') {
      document.ariaNotify(actionOpts && actionOpts.label ? `${String(msg)} (มีปุ่มดำเนินการ)` : String(msg));
    }
  } catch (e) {}
  const scheduleDismiss = delay => {
    window._toastTimer = setTimeout(() => {
      if (window._toastSeq !== seq) return;
      if (typeof t.contains === 'function' && document.activeElement && t.contains(document.activeElement)) {
        scheduleDismiss(1200);
        return;
      }
      t.classList.remove('is-visible');
      if (typeof t.hidePopover === 'function') {
        window._toastHideTimer = setTimeout(() => {
          if (window._toastSeq !== seq) return;
          try { if (t.matches(':popover-open')) t.hidePopover(); } catch (e) {}
        }, 280);
      }
    }, delay);
  };
  scheduleDismiss(durationMs);
}

const TAB_META = {
  today:     { title: 'Today',     webp: 'assets/avatar.webp',           png: 'assets/avatar.png' },
  clinic:    { title: 'Clinic',    webp: 'assets/avatar-clinic.webp',    png: 'assets/avatar-clinic.png' },
  system:    { title: 'System',    webp: 'assets/avatar-system.webp',    png: 'assets/avatar-system.png' },
  stock:     { title: 'Stock',     webp: 'assets/avatar-stock.webp',     png: 'assets/avatar-stock.png' },
  mail:      { title: 'Mail',      webp: 'assets/avatar-mail.webp',      png: 'assets/avatar-mail.png' },
  watchlist: { title: 'Watchlist', webp: 'assets/avatar-watchlist.webp', png: 'assets/avatar-watchlist.png' },
  note:      { title: 'Notes',     webp: 'assets/avatar-note.webp',      png: 'assets/avatar-note.png' }
};

/* ==================== HISTORY / BACK BUTTON HELPERS ==================== */
function pushOverlayHistory(name) {
  _activeOverlay = name;
  try {
    if (window.history && window.history.pushState) {
      window.history.pushState({ tab: activeTab, overlay: name }, '', '#' + activeTab);
    }
  } catch (e) {}
}

function clearOverlayHistory(name, opts = {}) {
  if (_activeOverlay === name) _activeOverlay = null;
  if (opts.fromHistory || opts.skipHistoryBack) return;
  try {
    if (window.history && window.history.state && window.history.state.overlay === name) {
      _suppressPopOnce = true;
      window.history.back();
    }
  } catch (e) {
    _suppressPopOnce = false;
  }
}

/* ==================== LOCAL CHECKOFF & PIN STORE (LWW + Tombstones) ==================== */
function sanitizeMarkObj(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  Object.keys(obj).forEach(k => {
    const n = Number(obj[k]);
    if (k && Number.isFinite(n) && n > 0) out[k] = n;
  });
  return out;
}

function capClientTombstones(delObj) {
  const keys = Object.keys(delObj);
  if (keys.length <= MARKS_MAX_TOMBSTONES) return delObj;
  keys.sort((a, b) => Number(delObj[b] || 0) - Number(delObj[a] || 0));
  const capped = {};
  for (let i = 0; i < MARKS_MAX_TOMBSTONES; i++) capped[keys[i]] = delObj[keys[i]];
  return capped;
}

function mergeMarkMaps(aVal, aDel, bVal, bDel, ttlMs) {
  const av = sanitizeMarkObj(aVal);
  const ad = sanitizeMarkObj(aDel);
  const bv = sanitizeMarkObj(bVal);
  const bd = sanitizeMarkObj(bDel);
  const now = Date.now();
  const keys = new Set([...Object.keys(av), ...Object.keys(ad), ...Object.keys(bv), ...Object.keys(bd)]);
  const val = {};
  const del = {};
  keys.forEach(k => {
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
  return { val, del: capClientTombstones(del) };
}

function pruneMapByTtl(mapObj, ttlMs) {
  const cleaned = sanitizeMarkObj(mapObj);
  const cutoff = Date.now() - ttlMs;
  let pruned = false;
  Object.keys(cleaned).forEach(k => {
    if (cleaned[k] > 1e11 && cleaned[k] < cutoff) {
      delete cleaned[k];
      pruned = true;
    }
  });
  return { map: cleaned, pruned };
}

function loadLocalMarks() {
  try {
    const rawDone = localStorage.getItem(SB_DONE_KEY);
    const r1 = pruneMapByTtl(rawDone ? JSON.parse(rawDone) : {}, MARKS_TTL_MS);
    doneMap = r1.map;
    if (r1.pruned) localStorage.setItem(SB_DONE_KEY, JSON.stringify(doneMap));
  } catch (e) { doneMap = {}; }
  try {
    const rawDoneDel = localStorage.getItem(SB_DONE_DEL_KEY);
    const r2 = pruneMapByTtl(rawDoneDel ? JSON.parse(rawDoneDel) : {}, MARKS_TTL_MS);
    doneDelMap = capClientTombstones(r2.map);
    if (r2.pruned) localStorage.setItem(SB_DONE_DEL_KEY, JSON.stringify(doneDelMap));
  } catch (e) { doneDelMap = {}; }
  try {
    const rawPin = localStorage.getItem(SB_PIN_KEY);
    pinMap = sanitizeMarkObj(rawPin ? JSON.parse(rawPin) : {});
  } catch (e) { pinMap = {}; }
  try {
    const rawPinDel = localStorage.getItem(SB_PIN_DEL_KEY);
    const r3 = pruneMapByTtl(rawPinDel ? JSON.parse(rawPinDel) : {}, MARKS_TTL_MS);
    pinDelMap = capClientTombstones(r3.map);
    if (r3.pruned) localStorage.setItem(SB_PIN_DEL_KEY, JSON.stringify(pinDelMap));
  } catch (e) { pinDelMap = {}; }
  try {
    marksDirty = localStorage.getItem(SB_MARKS_DIRTY_KEY) === '1';
  } catch (e) { marksDirty = false; }
  loadLocalNoteSummaries();
}

function sanitizeNoteSummariesClient(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  Object.keys(obj).forEach(rawKey => {
    const key = String(rawKey || '').trim();
    if (!key || key.length > 240) return;
    const rawVal = obj[rawKey];
    let text = '';
    let ts = 0;
    if (typeof rawVal === 'string') {
      text = rawVal.trim().slice(0, 1000);
      ts = Date.now();
    } else if (rawVal && typeof rawVal === 'object') {
      text = String(rawVal.text == null ? (rawVal.summary == null ? '' : rawVal.summary) : rawVal.text).trim().slice(0, 1000);
      const nTs = Number(rawVal.ts || 0);
      ts = (Number.isFinite(nTs) && nTs > 0) ? Math.floor(nTs) : 0;
    } else {
      return;
    }
    if (ts <= 0) return;
    out[key] = { text, ts };
  });
  return out;
}

function loadLocalNoteSummaries() {
  try {
    const raw = localStorage.getItem(SB_NOTE_SUMMARIES_KEY);
    noteSummariesMap = sanitizeNoteSummariesClient(raw ? JSON.parse(raw) : {});
  } catch (e) { noteSummariesMap = {}; }
  try {
    noteSummariesDirty = localStorage.getItem(SB_NOTE_SUMMARIES_DIRTY_KEY) === '1';
  } catch (e) { noteSummariesDirty = false; }
  invalidateUnifiedNotesCache();
}

function saveLocalNoteSummaries() {
  try {
    localStorage.setItem(SB_NOTE_SUMMARIES_KEY, JSON.stringify(noteSummariesMap));
    if (noteSummariesDirty) localStorage.setItem(SB_NOTE_SUMMARIES_DIRTY_KEY, '1');
    else localStorage.removeItem(SB_NOTE_SUMMARIES_DIRTY_KEY);
  } catch (e) {}
}

function getNoteSummary(pinKey) {
  if (!pinKey) return '';
  const entry = noteSummariesMap[String(pinKey)];
  return entry && typeof entry.text === 'string' ? entry.text.trim() : '';
}

function setLocalNoteSummary(pinKey, text, ts = Date.now()) {
  const key = String(pinKey || '').trim();
  if (!key || key.length > 240) return false;
  const cleanText = String(text == null ? '' : text).trim().slice(0, 1000);
  const cleanTs = (Number.isFinite(Number(ts)) && Number(ts) > 0) ? Math.floor(Number(ts)) : Date.now();
  noteSummariesMap[key] = { text: cleanText, ts: cleanTs };
  noteSummariesDirty = true;
  noteSummariesMutSeq++;
  invalidateUnifiedNotesCache();
  saveLocalNoteSummaries();
  projectBacklinksCache = null;
  dirtyTabs.add('note');
  dirtyTabs.add('today');
  ensureTabRendered(activeTab);
  scheduleIdleTabPrewarm();
  return true;
}

function mergeNoteSummaryMaps(aMap, bMap) {
  const a = sanitizeNoteSummariesClient(aMap);
  const b = sanitizeNoteSummariesClient(bMap);
  const out = {};
  const keys = Object.assign({}, a, b);
  Object.keys(keys).forEach(k => {
    const ea = a[k];
    const eb = b[k];
    if (ea && !eb) { out[k] = ea; return; }
    if (eb && !ea) { out[k] = eb; return; }
    if (eb.ts > ea.ts) { out[k] = eb; return; }
    if (ea.ts > eb.ts) { out[k] = ea; return; }
    if (eb.text && !ea.text) { out[k] = eb; return; }
    if (ea.text && !eb.text) { out[k] = ea; return; }
    out[k] = eb;
  });
  return out;
}

function applyMergedCloudNoteSummaries(cloudMap) {
  if (!cloudMap || typeof cloudMap !== 'object') return false;
  const prevSig = JSON.stringify(noteSummariesMap);
  noteSummariesMap = mergeNoteSummaryMaps(noteSummariesMap, cloudMap);
  const nextSig = JSON.stringify(noteSummariesMap);
  const changed = prevSig !== nextSig;
  if (changed) {
    invalidateUnifiedNotesCache();
    saveLocalNoteSummaries();
    projectBacklinksCache = null;
    if (_appUnlocked) {
      dirtyTabs.add('note');
      dirtyTabs.add('today');
      ensureTabRendered(activeTab);
      scheduleIdleTabPrewarm();
    }
  }
  return changed;
}

function saveLocalMarks() {
  try {
    localStorage.setItem(SB_DONE_KEY, JSON.stringify(doneMap));
    localStorage.setItem(SB_DONE_DEL_KEY, JSON.stringify(capClientTombstones(doneDelMap)));
    localStorage.setItem(SB_PIN_KEY, JSON.stringify(pinMap));
    localStorage.setItem(SB_PIN_DEL_KEY, JSON.stringify(capClientTombstones(pinDelMap)));
    if (marksDirty) localStorage.setItem(SB_MARKS_DIRTY_KEY, '1');
    else localStorage.removeItem(SB_MARKS_DIRTY_KEY);
  } catch (e) {}
}

function saveDoneMap() { saveLocalMarks(); }
function savePinMap() { saveLocalMarks(); }

function buildMarksPayload() {
  return {
    done: doneMap,
    done_del: capClientTombstones(doneDelMap),
    pins: pinMap,
    pins_del: capClientTombstones(pinDelMap)
  };
}

function applyMergedCloudMarks(cloudMarks) {
  if (!cloudMarks || typeof cloudMarks !== 'object') return false;
  const prevSig = JSON.stringify({ d: doneMap, dd: doneDelMap, p: pinMap, pd: pinDelMap });
  const mDone = mergeMarkMaps(doneMap, doneDelMap, cloudMarks.done, cloudMarks.done_del, MARKS_TTL_MS);
  const mPins = mergeMarkMaps(pinMap, pinDelMap, cloudMarks.pins, cloudMarks.pins_del, 0);
  doneMap = mDone.val;
  doneDelMap = mDone.del;
  pinMap = mPins.val;
  pinDelMap = mPins.del;
  saveLocalMarks();
  const nextSig = JSON.stringify({ d: doneMap, dd: doneDelMap, p: pinMap, pd: pinDelMap });
  const changed = prevSig !== nextSig;
  if (changed && _appUnlocked) {
    updateTabCounts();
    TAB_ORDER.forEach(t => dirtyTabs.add(t));
    ensureTabRendered(activeTab);
    scheduleIdleTabPrewarm();
  }
  return changed;
}

function scheduleAutoMarksSync() {
  if (!_appUnlocked || !isCaptureConfigured()) return;
  if (_marksSyncTimer) clearTimeout(_marksSyncTimer);
  _marksSyncTimer = setTimeout(() => {
    _marksSyncTimer = null;
    syncMarksWithCloud('merge', { silent: true });
  }, 400);
}

function getMailDoneKey(m) {
  return 'mail:' + (m.thread_id || [m.date || '', m.sender || '', m.subject || ''].join('|'));
}

function get3x3DoneKey(weekCode, item, idx) {
  const txt = typeof item === 'string' ? item : (item?.title || item?.desc || '');
  return 'act:' + (weekCode || 'cur') + ':' + idx + ':' + String(txt).slice(0, 32);
}

function getPinKey(tab, item) {
  if (!item) return '';
  if (tab === 'system') return 'system:' + (item.proj_id || item.name || '');
  if (tab === 'stock') return 'stock:' + (item.ticker || item.name || '');
  if (tab === 'watchlist') return 'watchlist:' + (item.ticker || '');
  if (tab === 'note') {
    if (item._src === 'notion' || item.source === 'notion') {
      return 'note:notion:' + String(item.id || item.title || item.source_file || '');
    }
    return 'note:' + (item.source_file || item.title || '') + '|' + (item.captured || '');
  }
  return tab + ':' + String(item.id || '');
}

function isDone(key) {
  return !!doneMap[key];
}

function isPinned(key) {
  return !!pinMap[key];
}

function toggleDone(key, label) {
  if (!key) return;
  const now = Date.now();
  const next = !doneMap[key];
  if (next) {
    doneMap[key] = now;
    delete doneDelMap[key];
  } else {
    delete doneMap[key];
    doneDelMap[key] = now;
  }
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  updateTabCounts();
  TAB_ORDER.forEach(t => { if (t === 'today' || t === 'mail' || t === 'clinic') dirtyTabs.add(t); });
  if (activeTab === 'today') ensureTabRendered('today');
  else if (activeTab === 'mail') ensureTabRendered('mail');
  else if (activeTab === 'clinic') ensureTabRendered('clinic');
  scheduleIdleTabPrewarm();
  showToast(next ? `✅ ทำเครื่องหมายจัดการแล้ว${label ? ': ' + label.slice(0, 28) : ''}` : '↩️ ยกเลิกเครื่องหมายจัดการแล้ว', 2000);
  if (key.startsWith('mail:') && navigator.onLine) {
    const mailItem = findMailList().find(m => getMailDoneKey(m) === key);
    const tid = String(mailItem && mailItem.thread_id || '').trim();
    if (tid && tid !== '-' && typeof window !== 'undefined' && window.SBFirebase && typeof window.SBFirebase.updateEmailState === 'function' && _fbUserSignedIn) {
      window.SBFirebase.updateEmailState(tid, {
        is_unread: !next,
        gmail_sync_pending: next ? 'mark_read' : 'mark_unread'
      }).catch(() => {});
    }
  }
}

function togglePin(key, label) {
  if (!key) return;
  const now = Date.now();
  const next = !pinMap[key];
  if (next) {
    pinMap[key] = now;
    delete pinDelMap[key];
  } else {
    delete pinMap[key];
    pinDelMap[key] = now;
  }
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  updateTabCounts();
  const tab = key.split(':')[0];
  dirtyTabs.add('today');
  if (TAB_ORDER.includes(tab)) dirtyTabs.add(tab);
  ensureTabRendered(activeTab);
  scheduleIdleTabPrewarm();
  showToast(next ? `⭐ ปักหมุดแล้ว${label ? ': ' + label.slice(0, 28) : ''}` : 'ถอนหมุดเรียบร้อย', 2000);
}

function getRediscDoneKey(noteOrKey) {
  if (!noteOrKey) return '';
  if (typeof noteOrKey === 'string') {
    return noteOrKey.startsWith('redisc:') ? noteOrKey : 'redisc:' + noteOrKey;
  }
  const pk = noteOrKey.pinKey || getPinKey('note', noteOrKey);
  return pk ? (pk.startsWith('redisc:') ? pk : 'redisc:' + pk) : '';
}

function isNoteSnoozed(noteOrKey, now = Date.now()) {
  const rKey = getRediscDoneKey(noteOrKey);
  if (!rKey) return false;
  const ts = Number(doneMap[rKey] || 0);
  return ts > 0 && (now - ts) < REDISC_SNOOZE_MS;
}

function getSnoozedRediscCount(notes, now = Date.now()) {
  if (Array.isArray(notes) && notes.length) {
    return notes.reduce((c, n) => c + (isNoteSnoozed(n, now) ? 1 : 0), 0);
  }
  return Object.keys(doneMap).reduce((c, k) => {
    if (!k.startsWith('redisc:')) return c;
    const ts = Number(doneMap[k] || 0);
    return c + (ts > 0 && (now - ts) < REDISC_SNOOZE_MS ? 1 : 0);
  }, 0);
}

function toggleRediscoveryReview(pKey, label) {
  if (isNoteSnoozed(pKey)) undoSnoozeRediscoveryNote(pKey);
  else snoozeRediscoveryNote(pKey, label);
}

function snoozeRediscoveryNote(pKey, label) {
  const rKey = getRediscDoneKey(pKey);
  if (!rKey) return;
  const now = Date.now();
  doneMap[rKey] = now;
  delete doneDelMap[rKey];
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  if (typeof renderNoteRediscovery === 'function') renderNoteRediscovery();
  const shortLbl = label ? `: ${String(label).slice(0, 26)}` : '';
  showToast(`✓ ทบทวนแล้ว (พรุ่งนี้จะสุ่มรายการใหม่แทน)${shortLbl}`, 4200, {
    label: '↩️ เลิกทำ',
    onClick: () => undoSnoozeRediscoveryNote(pKey)
  });
}

function undoSnoozeRediscoveryNote(pKey) {
  const rKey = getRediscDoneKey(pKey);
  if (!rKey) return;
  delete doneMap[rKey];
  doneDelMap[rKey] = Date.now();
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  if (typeof renderNoteRediscovery === 'function') renderNoteRediscovery();
  showToast('↩️ ยกเลิกสถานะทบทวนแล้ว', 2000);
}

async function clearAllRediscoverySnoozes() {
  const keys = Object.keys(doneMap).filter(k => k.startsWith('redisc:'));
  if (!keys.length) return;
  const ok = await openConfirmDialog({
    title: 'ล้างสถานะทบทวนแล้วทั้งหมด',
    message: `ต้องการล้างสถานะ "ทบทวนแล้ว" ของโน้ต ${keys.length} รายการ เพื่อให้นำกลับมาสุ่มใน Daily Rediscovery หรือไม่?`,
    confirmLabel: 'ล้างทั้งหมด',
    danger: false
  });
  if (!ok) return;
  const now = Date.now();
  keys.forEach(k => {
    delete doneMap[k];
    doneDelMap[k] = now;
  });
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  if (typeof renderNoteRediscovery === 'function') renderNoteRediscovery();
  showToast(`↺ นำโน้ต ${keys.length} รายการกลับมาสุ่มใหม่แล้ว`, 2200);
}

function isDrivePdfNote(n) {
  if (!n || n._src !== 'drive') return false;
  const dest = String(n.links_to || '').trim();
  if (!dest || isEmptyPlaceholder(dest) || dest.toLowerCase() === '99_archive') return false;
  const mime = String(n.mime_type || (n._raw && n._raw.mime_type) || '');
  const title = String(n.title || n.source_file || '');
  return /pdf/i.test(mime) || /\.pdf$/i.test(title);
}

function isRecentIsoDate(iso, days = NBLM_RECENT_DAYS) {
  const s = String(iso || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const today = getTodayBangkokIso();
  const tParts = today.split('-').map(Number);
  const dParts = s.split('-').map(Number);
  const tMs = Date.UTC(tParts[0], tParts[1] - 1, tParts[2]);
  const dMs = Date.UTC(dParts[0], dParts[1] - 1, dParts[2]);
  const diffDays = (tMs - dMs) / 86400000;
  return diffDays <= days;
}

function getNblmDoneKey(noteOrKey) {
  if (!noteOrKey) return '';
  if (typeof noteOrKey === 'string') {
    return noteOrKey.startsWith('nblm:') ? noteOrKey : 'nblm:' + noteOrKey;
  }
  const pk = noteOrKey.pinKey || getPinKey('note', noteOrKey);
  return pk ? (pk.startsWith('nblm:') ? pk : 'nblm:' + pk) : '';
}

function isNblmSynced(noteOrKey) {
  const key = getNblmDoneKey(noteOrKey);
  return Boolean(key && doneMap[key]);
}

function isNblmPending(n) {
  return isDrivePdfNote(n) && isRecentIsoDate(n.captured, NBLM_RECENT_DAYS) && !isNblmSynced(n);
}

function getNblmPendingNotes(notes) {
  return (Array.isArray(notes) ? notes : getUnifiedNotes()).filter(isNblmPending);
}

function toggleNblmSynced(pKey, label) {
  const key = getNblmDoneKey(pKey);
  if (!key) return;
  const now = Date.now();
  const next = !doneMap[key];
  if (next) {
    doneMap[key] = now;
    delete doneDelMap[key];
  } else {
    delete doneMap[key];
    doneDelMap[key] = now;
  }
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  dirtyTabs.add('note');
  if (typeof renderNote === 'function') renderNote();
  if (typeof _currentDetailCtx !== 'undefined' && _currentDetailCtx && _currentDetailCtx.type === 'note' && _currentDetailCtx.key === pKey && typeof openDetailDialog === 'function') {
    openDetailDialog('note', pKey, { skipOpen: true });
  }
  const shortLbl = label ? `: ${String(label).slice(0, 26)}` : '';
  showToast(next ? `🧠 บันทึกว่าเข้า NotebookLM แล้ว${shortLbl}` : `↩️ ยกเลิกสถานะ NotebookLM${shortLbl}`, 2400);
}

function markNblmSyncedBulk(notes) {
  const list = (Array.isArray(notes) ? notes : []).filter(Boolean);
  if (!list.length) return;
  const now = Date.now();
  let changed = 0;
  list.forEach(n => {
    const key = getNblmDoneKey(n);
    if (!key || doneMap[key]) return;
    doneMap[key] = now;
    delete doneDelMap[key];
    changed++;
  });
  if (!changed) return;
  marksDirty = true;
  marksMutSeq++;
  saveLocalMarks();
  scheduleAutoMarksSync();
  dirtyTabs.add('note');
  if (typeof renderNote === 'function') renderNote();
  showToast(`🧠 มาร์คเข้า NotebookLM แล้ว ${changed} ไฟล์`, 2600);
}

function floatPinned(rows, tab) {
  return rows.slice().sort((a, b) => {
    const pa = isPinned(getPinKey(tab, a)) ? 1 : 0;
    const pb = isPinned(getPinKey(tab, b)) ? 1 : 0;
    return pb - pa;
  });
}

function countPinnedIn(tab, items) {
  return items.reduce((c, it) => c + (isPinned(getPinKey(tab, it)) ? 1 : 0), 0);
}

const SWIPE_EASE = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
let bgSlideActive = false;
let bgPeerTab = null;
let bgCurEl = null;
let bgPeerEl = null;

function getBgLayers() {
  if (!bgCurEl) bgCurEl = document.getElementById('bg-current');
  if (!bgPeerEl) bgPeerEl = document.getElementById('bg-peer');
  return [bgCurEl, bgPeerEl];
}

function setBgCurrent(tabId) {
  const safeTab = TAB_META[tabId] ? tabId : 'today';
  const [bgCur, bgPeer] = getBgLayers();
  if (bgCur) {
    bgCur.style.transition = '';
    bgCur.style.transform = '';
    bgCur.style.background = `var(--tab-bg-${safeTab})`;
  }
  if (bgPeer) {
    bgPeer.style.display = 'none';
    bgPeer.style.transition = '';
    bgPeer.style.transform = '';
  }
  bgPeerTab = null;
  bgSlideActive = false;
}

function resetBgEdge() {
  const [bgCur, bgPeer] = getBgLayers();
  if (bgCur) {
    bgCur.style.transition = 'none';
    bgCur.style.transform = 'translate3d(0, 0, 0)';
  }
  if (bgPeer) {
    bgPeer.style.display = 'none';
    bgPeer.style.transition = '';
    bgPeer.style.transform = '';
  }
  bgPeerTab = null;
}

function updateBgDrag(clampedDx, stageWidth, dir, targetTab, cachedVw) {
  const [bgCur, bgPeer] = getBgLayers();
  if (!bgCur || !bgPeer || !TAB_META[targetTab]) return;
  bgSlideActive = true;
  const vw = cachedVw || window.innerWidth || stageWidth || 1;
  const bgDx = (clampedDx / (stageWidth || 1)) * vw;
  if (bgPeerTab !== targetTab) {
    bgPeer.style.background = `var(--tab-bg-${targetTab})`;
    bgPeerTab = targetTab;
  }
  bgPeer.style.display = 'block';
  bgCur.style.transition = 'none';
  bgPeer.style.transition = 'none';
  bgCur.style.transform = `translate3d(${bgDx.toFixed(2)}px, 0, 0)`;
  bgPeer.style.transform = `translate3d(${(bgDx + dir * vw).toFixed(2)}px, 0, 0)`;
}

function primeBgSlide(fromTab, targetTab, dir) {
  const [bgCur, bgPeer] = getBgLayers();
  if (!bgCur || !bgPeer || !TAB_META[targetTab]) return;
  const vw = window.innerWidth || 1;
  bgSlideActive = true;
  bgCur.style.background = `var(--tab-bg-${TAB_META[fromTab] ? fromTab : 'clinic'})`;
  bgCur.style.transition = 'none';
  bgCur.style.transform = 'translate3d(0, 0, 0)';
  bgPeer.style.background = `var(--tab-bg-${targetTab})`;
  bgPeerTab = targetTab;
  bgPeer.style.display = 'block';
  bgPeer.style.transition = 'none';
  bgPeer.style.transform = `translate3d(${(dir * vw).toFixed(2)}px, 0, 0)`;
  void bgPeer.offsetWidth;
}

function animateBgSlide(dir, durationMs, commit) {
  const [bgCur, bgPeer] = getBgLayers();
  if (!bgCur || !bgPeer) return;
  const vw = window.innerWidth || 1;
  bgCur.style.transition = `transform ${durationMs}ms ${SWIPE_EASE}`;
  bgPeer.style.transition = `transform ${durationMs}ms ${SWIPE_EASE}`;
  if (commit) {
    bgCur.style.transform = `translate3d(${(-dir * vw).toFixed(2)}px, 0, 0)`;
    bgPeer.style.transform = 'translate3d(0, 0, 0)';
  } else {
    bgCur.style.transform = 'translate3d(0, 0, 0)';
    bgPeer.style.transform = `translate3d(${(dir * vw).toFixed(2)}px, 0, 0)`;
  }
}

function triggerMascotOutfitSwap(mascotBtn) {
  if (!mascotBtn || prefersReducedMotion()) return;
  clearTimeout(mascotBtn._swapTimer);
  if (mascotBtn._swapRaf) cancelAnimationFrame(mascotBtn._swapRaf);
  mascotBtn.classList.remove('is-swapping');
  mascotBtn._swapRaf = requestAnimationFrame(() => {
    mascotBtn._swapRaf = 0;
    mascotBtn.classList.add('is-swapping');
    mascotBtn._swapTimer = setTimeout(() => mascotBtn.classList.remove('is-swapping'), 520);
  });
}

function previewHeaderForTab(tabId) {
  const meta = TAB_META[tabId] || TAB_META.clinic;
  const titleEl = document.getElementById('page-title-text');
  if (titleEl && titleEl.textContent !== meta.title) {
    titleEl.textContent = meta.title;
  }
  const cntSrc = document.getElementById('cnt-' + tabId);
  const ptCnt = document.getElementById('page-title-count');
  if (ptCnt && cntSrc) {
    ptCnt.textContent = cntSrc.textContent;
    ptCnt.classList.toggle('has-urgent', cntSrc.classList.contains('has-urgent'));
  }

  document.querySelectorAll('#page-dots .page-dot').forEach(dot => {
    const sel = dot.getAttribute('data-dot-tab') === tabId;
    dot.classList.toggle('active', sel);
    dot.setAttribute('aria-selected', sel ? 'true' : 'false');
    dot.setAttribute('tabindex', sel ? '0' : '-1');
  });
  const srcWebp = document.getElementById('mascot-src-webp');
  const img = document.getElementById('mascot-img');
  if (srcWebp && srcWebp.getAttribute('srcset') !== meta.webp) {
    srcWebp.setAttribute('srcset', meta.webp);
    if (img) img.setAttribute('src', meta.png);
    triggerMascotOutfitSwap(document.getElementById('hero-mascot'));
  }
}

function applyTabTheme(tabId, dir = 0, animate = true) {
  const meta = TAB_META[tabId] || TAB_META.clinic;
  if (document.body && document.body.dataset) {
    document.body.dataset.themeTab = tabId;
  }
  if (!bgSlideActive) {
    setBgCurrent(tabId);
  }
  const titleEl = document.getElementById('page-title-text');
  if (titleEl) {
    const titleChanged = titleEl.textContent !== meta.title;
    titleEl.textContent = meta.title;
    if (titleChanged && animate && dir !== 0 && !prefersReducedMotion()) {
      titleEl.classList.remove('is-sliding-next', 'is-sliding-prev');
      void titleEl.offsetWidth;
      titleEl.classList.add(dir > 0 ? 'is-sliding-next' : 'is-sliding-prev');
    }
  }
  const cntSrc = document.getElementById('cnt-' + tabId);
  const ptCnt = document.getElementById('page-title-count');
  if (ptCnt && cntSrc) {
    ptCnt.textContent = cntSrc.textContent;
    ptCnt.classList.toggle('has-urgent', cntSrc.classList.contains('has-urgent'));
  }

  document.querySelectorAll('#page-dots .page-dot').forEach(dot => {
    const sel = dot.getAttribute('data-dot-tab') === tabId;
    dot.classList.toggle('active', sel);
    dot.setAttribute('aria-selected', sel ? 'true' : 'false');
    dot.setAttribute('tabindex', sel ? '0' : '-1');
  });
  document.querySelectorAll('#page-picker-menu .picker-item').forEach(item => {
    item.classList.toggle('active', item.getAttribute('data-picker-tab') === tabId);
  });

  const srcWebp = document.getElementById('mascot-src-webp');
  const img = document.getElementById('mascot-img');
  const mascotBtn = document.getElementById('hero-mascot');
  const curWebp = srcWebp ? srcWebp.getAttribute('srcset') : '';
  if (curWebp !== meta.webp) {
    if (srcWebp) srcWebp.setAttribute('srcset', meta.webp);
    if (img) img.setAttribute('src', meta.png);
    if (animate) triggerMascotOutfitSwap(mascotBtn);
  }
}

function togglePagePicker() {
  const menu = document.getElementById('page-picker-menu');
  const btn = document.getElementById('page-title-btn');
  if (!menu) return;
  const open = !menu.classList.contains('is-open');
  if (open) {
    closeMascotPopup({ skipHistoryBack: true });
    pushOverlayHistory('picker');
  } else {
    clearOverlayHistory('picker');
  }
  menu.classList.toggle('is-open', open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function closePagePicker(opts = {}) {
  const menu = document.getElementById('page-picker-menu');
  const btn = document.getElementById('page-title-btn');
  const wasOpen = !!(menu && menu.classList.contains('is-open'));
  if (menu) menu.classList.remove('is-open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  if (wasOpen) clearOverlayHistory('picker', opts);
}

function cheerMascot() {
  const el = document.getElementById('hero-mascot');
  if (el && !prefersReducedMotion()) {
    el.classList.remove('is-cheering');
    void el.offsetWidth;
    el.classList.add('is-cheering');
    clearTimeout(el._cheerTimer);
    el._cheerTimer = setTimeout(() => el.classList.remove('is-cheering'), 680);
  }
}

function openMascotPopup() {
  const popup = document.getElementById('mascot-popup');
  const btn = document.getElementById('hero-mascot');
  if (!popup) return;
  const wasOpen = popup.classList.contains('is-open');
  closePagePicker({ skipHistoryBack: true });
  popup.classList.add('is-open');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  if (!wasOpen) pushOverlayHistory('mascot');
}

function closeMascotPopup(opts = {}) {
  const popup = document.getElementById('mascot-popup');
  const btn = document.getElementById('hero-mascot');
  const wasOpen = !!(popup && popup.classList.contains('is-open'));
  if (popup) popup.classList.remove('is-open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  if (wasOpen) clearOverlayHistory('mascot', opts);
}

function toggleMascotPopup() {
  cheerMascot();
  const popup = document.getElementById('mascot-popup');
  if (!popup) return;
  if (popup.classList.contains('is-open')) closeMascotPopup();
  else openMascotPopup();
}

function parseBangkokDate(str) {
  const s = String(str || '').trim();
  if (!s || s === '-') return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?$/);
  const iso = m ? (m[1] + 'T' + (m[2] || '00:00:00') + '+07:00') : s;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function formatSyncAge(dt) {
  if (!dt) return { label: '', hoursOld: null };
  const diffMs = Date.now() - dt.getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  const hoursOld = diffMs / 3600000;
  if (mins < 2) return { label: 'ไม่กี่นาทีที่แล้ว', hoursOld };
  if (mins < 60) return { label: `${mins} นาทีที่แล้ว`, hoursOld };
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return { label: `${hrs} ชม.ที่แล้ว`, hoursOld };
  const days = Math.floor(hrs / 24);
  return { label: `${days} วันที่แล้ว`, hoursOld };
}

function renderSyncStatus() {
  const el = document.getElementById('header-sub');
  const dot = document.getElementById('mascot-status-dot');
  const meta = DB.metadata || {};
  const lastUpdated = meta.last_updated || '-';
  const dt = parseBangkokDate(lastUpdated);
  const age = formatSyncAge(dt);
  const warnings = Array.isArray(meta.sync?.warnings) ? meta.sync.warnings : [];
  const warnSuffix = warnings.length ? ` • ⚠️ ${warnings.length} เตือน` : '';
  if (dot) dot.classList.remove('status-stale', 'status-offline', 'status-warn');
  if (el) el.classList.remove('sync-fresh', 'sync-stale', 'sync-offline');
  if (lastSyncSource === 'cache') {
    if (el) {
      el.classList.add('sync-offline');
      el.textContent = `📦 แคชออฟไลน์: ${lastUpdated}${warnSuffix}`;
    }
    if (dot) dot.classList.add('status-offline');
  } else if (lastSyncSource === 'import') {
    if (el) {
      el.classList.add('sync-fresh');
      el.textContent = `📤 นำเข้า: ${lastUpdated}${warnSuffix}`;
    }
    if (dot && warnings.length) dot.classList.add('status-warn');
  } else if (age.hoursOld !== null && age.hoursOld >= 24) {
    if (el) {
      el.classList.add('sync-stale');
      el.textContent = `⚠️ อัปเดต: ${lastUpdated} (ค้าง ${age.label})${warnSuffix}`;
    }
    if (dot) dot.classList.add('status-stale');
  } else {
    if (el) {
      el.classList.add('sync-fresh');
      el.textContent = `🔄 อัปเดต: ${lastUpdated}${age.label ? ' (' + age.label + ')' : ''}${warnSuffix}`;
    }
    if (dot && warnings.length) dot.classList.add('status-warn');
  }
}

/* ==================== DARK MODE TOGGLE (LIGHT / DARK / SYSTEM) ==================== */
function getSystemScheme() {
  return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
}

function getThemePreference() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const val = meta ? String(meta.content || '').trim().toLowerCase() : '';
  if (val === 'dark' || val === 'light') return val;
  try {
    const saved = localStorage.getItem('color-scheme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch (e) {}
  return 'system';
}

function getEffectiveScheme() {
  const pref = getThemePreference();
  if (pref === 'dark' || pref === 'light') return pref;
  return getSystemScheme();
}

function syncThemeUi() {
  const pref = getThemePreference();
  const eff = getEffectiveScheme();
  const btn = document.getElementById('theme-btn');
  if (btn) {
    btn.setAttribute('aria-label', eff === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด');
    btn.title = eff === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด';
  }
  const seg = document.getElementById('theme-seg');
  if (seg && typeof seg.querySelectorAll === 'function') {
    seg.querySelectorAll('[data-theme-opt]').forEach(el => {
      const opt = el.getAttribute('data-theme-opt');
      const active = opt === pref;
      el.setAttribute('aria-checked', active ? 'true' : 'false');
      if (el.classList) el.classList.toggle('is-active', active);
    });
  }
  const hint = document.getElementById('mp-theme-hint');
  if (hint) {
    if (pref === 'system') hint.textContent = eff === 'dark' ? 'ตามระบบ (มืด)' : 'ตามระบบ (สว่าง)';
    else if (pref === 'dark') hint.textContent = 'มืดตลอด';
    else hint.textContent = 'สว่างตลอด';
  }
}

function syncThemeBtnAria() {
  syncThemeUi();
}

function setThemePreference(mode, opts = {}) {
  const target = (mode === 'light' || mode === 'dark') ? mode : 'system';
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (!prefersReducedMotion() && !opts.silent) {
    const root = document.documentElement;
    if (root && root.classList) {
      root.classList.add('theme-transitioning');
      clearTimeout(window._themeFadeTimer);
      window._themeFadeTimer = setTimeout(() => root.classList.remove('theme-transitioning'), 350);
    }
  }
  if (target === 'system') {
    if (meta) meta.content = 'light dark';
    try { localStorage.removeItem('color-scheme'); } catch (e) {}
  } else {
    if (meta) meta.content = target;
    try { localStorage.setItem('color-scheme', target); } catch (e) {}
  }
  syncThemeUi();
  if (opts.toast) {
    const eff = getEffectiveScheme();
    const label = target === 'system'
      ? `💻 ใช้ธีมตามระบบเครื่อง (${eff === 'dark' ? 'มืด' : 'สว่าง'})`
      : (target === 'dark' ? '🌙 เปลี่ยนเป็นโหมดมืดแล้ว' : '☀️ เปลี่ยนเป็นโหมดสว่างแล้ว');
    showToast(label, 2000);
  }
}

function toggleTheme() {
  const sys = getSystemScheme();
  const target = getEffectiveScheme() === 'dark' ? 'light' : 'dark';
  setThemePreference(target === sys ? 'system' : target, { toast: true });
}

function initThemeToggle() {
  syncThemeUi();
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', syncThemeUi);
  }
  window.addEventListener('storage', e => {
    if (e.key === 'color-scheme') {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = (e.newValue === 'light' || e.newValue === 'dark') ? e.newValue : 'light dark';
      syncThemeUi();
    }
  });
}

/* ==================== SYNC DIAGNOSTICS DIALOG ==================== */
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS || !CSS.supports || !CSS.supports('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  try {
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
  } catch (e) {
    supportsDisplayTransition = false;
  }
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return !!(window.CSS && CSS.supports && CSS.supports('overlay', 'auto') && canTransitionDisplay());
}

let _kbAssistInitialized = false;

function isEditableFormControl(el) {
  if (!el || !el.tagName) return false;
  const tag = String(el.tagName).toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.getAttribute && el.getAttribute('contenteditable') === 'true') return true;
  if (tag === 'INPUT') {
    const t = String(el.getAttribute ? (el.getAttribute('type') || el.type || 'text') : (el.type || 'text')).toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'hidden', 'range', 'color'].includes(t);
  }
  return false;
}

function scrollFocusedControlIntoDialog(el) {
  if (!el || typeof el.scrollIntoView !== 'function' || typeof el.closest !== 'function') return;
  if (!el.closest('dialog[open]') && !el.closest('#auth-gate:not(.is-hidden)')) return;
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch (e) {}
}

function syncKeyboardViewportState() {
  if (typeof window === 'undefined' || !document || !document.documentElement) return false;
  const root = document.documentElement;
  const vv = window.visualViewport;
  const winH = Number(window.innerHeight) || 0;
  const vvH = (vv && Number.isFinite(vv.height) && vv.height > 0) ? Math.round(vv.height) : winH;
  const vvTop = (vv && Number.isFinite(vv.offsetTop)) ? Math.max(0, Math.round(vv.offsetTop)) : 0;
  const kbInset = (vv && winH > 0) ? Math.max(0, Math.round(winH - vv.height - vvTop)) : 0;

  if (root.style && typeof root.style.setProperty === 'function') {
    if (vvH > 0) root.style.setProperty('--vvh', `${vvH}px`);
    root.style.setProperty('--vv-top', `${vvTop}px`);
    root.style.setProperty('--kb-inset', `${kbInset}px`);
  }

  const active = document.activeElement;
  const inModal = !!(active && typeof active.closest === 'function' && (active.closest('dialog[open]') || active.closest('#auth-gate:not(.is-hidden)')));
  const inEditableModal = inModal && isEditableFormControl(active);
  const isCoarseOrSmall = Boolean(
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    (window.innerWidth > 0 && window.innerWidth <= 767)
  );
  const kbOpen = kbInset > 100 || (inEditableModal && isCoarseOrSmall);
  if (root.classList && typeof root.classList.toggle === 'function') {
    root.classList.toggle('kb-open', kbOpen);
  }
  if (kbOpen && inEditableModal) {
    scrollFocusedControlIntoDialog(active);
  }
  return kbOpen;
}

let _kbViewportRaf = 0;
let _kbFocusTimer1 = null;
let _kbFocusTimer2 = null;
let _kbBlurTimer = null;

function scheduleKeyboardViewportSync() {
  if (_kbViewportRaf) return;
  if (typeof requestAnimationFrame === 'function') {
    _kbViewportRaf = requestAnimationFrame(() => {
      _kbViewportRaf = 0;
      syncKeyboardViewportState();
    });
  } else {
    syncKeyboardViewportState();
  }
}

function initKeyboardViewportAssist() {
  if (_kbAssistInitialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  _kbAssistInitialized = true;
  syncKeyboardViewportState();
  if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
    window.visualViewport.addEventListener('resize', scheduleKeyboardViewportSync);
    window.visualViewport.addEventListener('scroll', scheduleKeyboardViewportSync);
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('resize', scheduleKeyboardViewportSync);
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('focusin', () => {
      if (_kbFocusTimer1) clearTimeout(_kbFocusTimer1);
      if (_kbFocusTimer2) clearTimeout(_kbFocusTimer2);
      if (_kbBlurTimer) { clearTimeout(_kbBlurTimer); _kbBlurTimer = null; }
      syncKeyboardViewportState();
      _kbFocusTimer1 = setTimeout(() => { _kbFocusTimer1 = null; syncKeyboardViewportState(); }, 120);
      _kbFocusTimer2 = setTimeout(() => { _kbFocusTimer2 = null; syncKeyboardViewportState(); }, 320);
    });
    document.addEventListener('focusout', () => {
      if (_kbBlurTimer) clearTimeout(_kbBlurTimer);
      _kbBlurTimer = setTimeout(() => { _kbBlurTimer = null; syncKeyboardViewportState(); }, 120);
    });
  }
}

async function closeAnimatedDialog(dialog, overlayName, opts = {}) {
  if (!dialog || dialog._closing || (!dialog.open && !opts.alreadyClosed)) return;
  if (!opts.alreadyClosed && !supportsTopLayerExit()) {
    dialog._closing = true;
    dialog.setAttribute('data-closing', '');
    void dialog.offsetWidth;
    try {
      const anims = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : [];
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map(a => a.finished)),
          new Promise(r => setTimeout(r, 360))
        ]);
      }
    } catch (e) {}
    dialog._closing = false;
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  if (dialog.open) {
    dialog._closingViaApp = true;
    dialog.close();
  }
  syncKeyboardViewportState();
  if (overlayName) clearOverlayHistory(overlayName, opts);
}

function openAnimatedDialog(dialog, overlayName) {
  if (!dialog) return;
  const wasOpen = !!dialog.open;
  dialog._closing = false;
  dialog._closingViaApp = false;
  dialog.removeAttribute('data-closing');
  if (!wasOpen) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    if (overlayName) pushOverlayHistory(overlayName);
  }
  syncKeyboardViewportState();
}

/* ==================== ADAPTIVE POPUP SELECTS (v9.24.3) ==================== */
let _activeAdaptiveSelect = null;
let _adaptiveSelectsInit = false;

function getSelectLabel(selectEl) {
  if (!selectEl) return 'เลือกตัวเลือก';
  const aria = selectEl.getAttribute && selectEl.getAttribute('aria-label');
  if (aria && String(aria).trim()) return String(aria).trim();
  if (selectEl.id && typeof document.querySelector === 'function') {
    const safeId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
      ? CSS.escape(selectEl.id)
      : String(selectEl.id).replace(/(["\\])/g, '\\$1');
    const lbl = document.querySelector(`label[for="${safeId}"]`);
    if (lbl && lbl.textContent && lbl.textContent.trim()) return lbl.textContent.trim();
  }
  if (typeof selectEl.closest === 'function') {
    const fieldLbl = selectEl.closest('label.cap-field');
    const span = fieldLbl && typeof fieldLbl.querySelector === 'function' ? fieldLbl.querySelector('span') : null;
    if (span && span.textContent && span.textContent.trim()) return span.textContent.trim();
  }
  return 'เลือกตัวเลือก';
}

function getAdaptiveSelectTrigger(selectEl) {
  if (!selectEl) return null;
  if (selectEl._apTrigger) return selectEl._apTrigger;
  const p = selectEl.parentNode;
  if (p && typeof p.querySelector === 'function') return p.querySelector('.ap-select-btn');
  return null;
}

function syncAdaptiveSelect(target) {
  const selectEl = typeof target === 'string' ? document.getElementById(target) : target;
  if (!selectEl) return;
  const btn = getAdaptiveSelectTrigger(selectEl);
  if (!btn) return;
  const opts = Array.from(selectEl.options || []);
  const selOpt = opts.find(o => o.value === selectEl.value) || opts[selectEl.selectedIndex] || opts[0];
  const txt = selOpt ? String(selOpt.textContent || selOpt.label || selOpt.value || '').trim() : '';
  const txtEl = typeof btn.querySelector === 'function' ? btn.querySelector('.ap-select-text') : null;
  if (txtEl) txtEl.textContent = txt || '—';
  btn.disabled = Boolean(selectEl.disabled);
  const label = getSelectLabel(selectEl);
  if (typeof btn.setAttribute === 'function') {
    btn.setAttribute('aria-label', txt ? `${label}: ${txt}` : label);
  }
}

function syncAllAdaptiveSelects(root) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return;
  scope.querySelectorAll('select').forEach(s => syncAdaptiveSelect(s));
}

function enhanceAdaptiveSelect(selectEl) {
  if (!selectEl) return;
  if (selectEl.dataset && selectEl.dataset.apEnhanced === '1') {
    syncAdaptiveSelect(selectEl);
    return;
  }
  if (typeof document.createElement !== 'function' || !selectEl.parentNode || typeof selectEl.parentNode.insertBefore !== 'function') {
    return;
  }
  if (!selectEl.dataset) selectEl.dataset = {};
  selectEl.dataset.apEnhanced = '1';

  const wrap = document.createElement('div');
  wrap.className = 'ap-select-wrap';
  if (selectEl.classList && selectEl.classList.contains('sort-select')) wrap.classList.add('is-sort');
  if (selectEl.classList && selectEl.classList.contains('period-select')) wrap.classList.add('is-period');
  if (typeof selectEl.closest === 'function') {
    if (selectEl.closest('.cap-field')) wrap.classList.add('is-field');
    if (selectEl.closest('.priv-row')) wrap.classList.add('is-priv');
  }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ap-select-btn';
  if (selectEl.classList && selectEl.classList.contains('sort-select')) btn.classList.add('is-sort');
  if (selectEl.classList && selectEl.classList.contains('period-select')) btn.classList.add('is-period');
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'select-popup-list');

  const txtSpan = document.createElement('span');
  txtSpan.className = 'ap-select-text';
  const chevSpan = document.createElement('span');
  chevSpan.className = 'ap-select-chev';
  chevSpan.setAttribute('aria-hidden', 'true');
  chevSpan.textContent = '▾';
  btn.appendChild(txtSpan);
  btn.appendChild(chevSpan);

  selectEl.parentNode.insertBefore(wrap, selectEl);
  wrap.appendChild(selectEl);
  wrap.appendChild(btn);

  if (selectEl.classList) selectEl.classList.add('ap-native-select');
  selectEl.tabIndex = -1;
  selectEl.setAttribute('aria-hidden', 'true');
  selectEl._apTrigger = btn;

  btn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    if (selectEl.disabled) return;
    openAdaptiveSelectPopup(selectEl, btn);
  });
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!selectEl.disabled) openAdaptiveSelectPopup(selectEl, btn);
    }
  });
  selectEl.addEventListener('change', () => syncAdaptiveSelect(selectEl));

  if (typeof MutationObserver === 'function') {
    if (selectEl._apObserver && typeof selectEl._apObserver.disconnect === 'function') {
      selectEl._apObserver.disconnect();
    }
    const mo = new MutationObserver(() => syncAdaptiveSelect(selectEl));
    try {
      mo.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
      selectEl._apObserver = mo;
    } catch (e) {}
  }

  syncAdaptiveSelect(selectEl);
}

function disconnectAdaptiveSelectObserversIn(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
  rootEl.querySelectorAll('select').forEach(sel => {
    if (sel._apObserver && typeof sel._apObserver.disconnect === 'function') {
      try { sel._apObserver.disconnect(); } catch (e) {}
    }
    sel._apObserver = null;
  });
}

function enhanceAdaptiveSelectsIn(root) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return;
  scope.querySelectorAll('select').forEach(s => enhanceAdaptiveSelect(s));
}

function positionAdaptiveSelectPopup(dlg, triggerBtn, optCount) {
  if (!dlg || !triggerBtn) return;
  const vw = Number(window.innerWidth) || 375;
  const vh = Number(window.innerHeight) || 667;
  const isCoarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const isMobileSheet = vw < 768 || (isCoarse && vw < 900);

  if (isMobileSheet) {
    if (!dlg.dataset) dlg.dataset = {};
    dlg.dataset.mode = 'sheet';
    if (dlg.style) {
      dlg.style.top = '';
      dlg.style.left = '';
      dlg.style.width = '';
      dlg.style.maxHeight = '';
    }
    return;
  }

  if (!dlg.dataset) dlg.dataset = {};
  dlg.dataset.mode = 'anchored';
  const rect = typeof triggerBtn.getBoundingClientRect === 'function'
    ? triggerBtn.getBoundingClientRect()
    : { left: 16, top: 80, bottom: 112, width: 200 };
  const popW = Math.min(Math.max(Math.round(rect.width || 200), 210), Math.min(360, vw - 24));
  const estH = Math.min(360, (optCount * 38) + (optCount >= 9 ? 58 : 20));
  const spaceBelow = Math.max(120, vh - rect.bottom - 12);
  const spaceAbove = Math.max(120, rect.top - 12);
  const openAbove = spaceBelow < Math.min(estH, 220) && spaceAbove > spaceBelow;
  const maxH = Math.min(360, openAbove ? spaceAbove : spaceBelow);
  const top = openAbove
    ? Math.max(12, Math.round(rect.top - Math.min(estH, maxH) - 6))
    : Math.max(12, Math.round(rect.bottom + 6));
  const left = Math.max(12, Math.min(Math.round(rect.left), vw - popW - 12));

  if (dlg.style) {
    dlg.style.top = `${top}px`;
    dlg.style.left = `${left}px`;
    dlg.style.width = `${popW}px`;
    dlg.style.maxHeight = `${maxH}px`;
  }
}

function renderAdaptiveSelectOptions(filterText = '') {
  const listEl = document.getElementById('select-popup-list');
  if (!listEl || !_activeAdaptiveSelect) return;
  const { selectEl } = _activeAdaptiveSelect;
  const q = String(filterText || '').trim().toLowerCase();
  const opts = Array.from(selectEl.options || []).filter(o => !o.hidden);
  const shown = q ? opts.filter(o => String(o.textContent || o.label || o.value || '').toLowerCase().includes(q)) : opts;

  if (!shown.length) {
    listEl.innerHTML = '<div class="ap-empty">ไม่พบตัวเลือกที่ตรงคำค้นหา</div>';
    return;
  }

  listEl.innerHTML = shown.map(o => {
    const val = String(o.value ?? '');
    const lbl = String(o.textContent || o.label || val).trim();
    const isSel = val === String(selectEl.value ?? '');
    const isDis = Boolean(o.disabled);
    return `<button type="button" class="ap-opt${isSel ? ' is-selected' : ''}" role="option" aria-selected="${isSel ? 'true' : 'false'}"${isDis ? ' disabled' : ''} data-ap-val="${esc(val)}"><span class="ap-opt-lbl">${esc(lbl)}</span><span class="ap-opt-chk" aria-hidden="true">${isSel ? '✓' : ''}</span></button>`;
  }).join('');
}

function openAdaptiveSelectPopup(selectEl, triggerBtn) {
  const dlg = document.getElementById('select-popup-dialog');
  const titleEl = document.getElementById('select-popup-title');
  const searchWrap = document.getElementById('select-popup-search-wrap');
  const searchInp = document.getElementById('select-popup-search');
  if (!dlg || !selectEl) return;

  const opts = Array.from(selectEl.options || []).filter(o => !o.hidden);
  _activeAdaptiveSelect = { selectEl, triggerBtn: triggerBtn || getAdaptiveSelectTrigger(selectEl) };
  if (titleEl) titleEl.textContent = getSelectLabel(selectEl);
  if (searchWrap) searchWrap.classList.toggle('is-hidden', opts.length < 9);
  if (searchInp) searchInp.value = '';

  renderAdaptiveSelectOptions('');
  positionAdaptiveSelectPopup(dlg, _activeAdaptiveSelect.triggerBtn, opts.length);
  openAnimatedDialog(dlg, 'select-popup');

  if (_activeAdaptiveSelect.triggerBtn && typeof _activeAdaptiveSelect.triggerBtn.setAttribute === 'function') {
    _activeAdaptiveSelect.triggerBtn.setAttribute('aria-expanded', 'true');
  }

  setTimeout(() => {
    const listEl = document.getElementById('select-popup-list');
    const selBtn = listEl && typeof listEl.querySelector === 'function'
      ? (listEl.querySelector('.ap-opt.is-selected') || listEl.querySelector('.ap-opt:not([disabled])'))
      : null;
    if (selBtn) {
      if (typeof selBtn.scrollIntoView === 'function') selBtn.scrollIntoView({ block: 'nearest' });
      if (dlg.dataset?.mode === 'anchored' && typeof selBtn.focus === 'function') selBtn.focus();
    }
  }, 30);
}

function selectAdaptiveOption(val) {
  if (!_activeAdaptiveSelect) return;
  const { selectEl, triggerBtn } = _activeAdaptiveSelect;
  const nextVal = String(val ?? '');
  const changed = String(selectEl.value ?? '') !== nextVal;
  selectEl.value = nextVal;
  syncAdaptiveSelect(selectEl);
  closeAdaptiveSelectPopup();
  if (changed && typeof selectEl.dispatchEvent === 'function' && typeof Event === 'function') {
    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (triggerBtn && typeof triggerBtn.focus === 'function') {
    setTimeout(() => triggerBtn.focus(), 20);
  }
}

function closeAdaptiveSelectPopup(opts = {}) {
  const dlg = document.getElementById('select-popup-dialog');
  if (_activeAdaptiveSelect && _activeAdaptiveSelect.triggerBtn && typeof _activeAdaptiveSelect.triggerBtn.setAttribute === 'function') {
    _activeAdaptiveSelect.triggerBtn.setAttribute('aria-expanded', 'false');
  }
  _activeAdaptiveSelect = null;
  if (dlg && (dlg.open || opts.alreadyClosed)) return closeAnimatedDialog(dlg, 'select-popup', opts);
}

function initAdaptiveSelects() {
  if (_adaptiveSelectsInit || typeof document === 'undefined') return;
  _adaptiveSelectsInit = true;
  const dlg = document.getElementById('select-popup-dialog');
  const listEl = document.getElementById('select-popup-list');
  const searchInp = document.getElementById('select-popup-search');

  if (dlg) initDialogDismiss(dlg, opts => closeAdaptiveSelectPopup(opts));
  if (listEl) {
    listEl.addEventListener('click', e => {
      const optBtn = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-ap-val]') : null;
      if (!optBtn || optBtn.disabled) return;
      selectAdaptiveOption(optBtn.getAttribute('data-ap-val'));
    });
    listEl.addEventListener('keydown', e => {
      const items = Array.from(listEl.querySelectorAll('.ap-opt:not([disabled])'));
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(idx + 1 + items.length) % items.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      }
    });
  }
  if (searchInp) {
    searchInp.addEventListener('input', () => renderAdaptiveSelectOptions(searchInp.value));
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    let _apResizeRaf = 0;
    const onApResize = () => {
      _apResizeRaf = 0;
      if (dlg && dlg.open && _activeAdaptiveSelect) {
        const opts = Array.from(_activeAdaptiveSelect.selectEl.options || []).filter(o => !o.hidden);
        positionAdaptiveSelectPopup(dlg, _activeAdaptiveSelect.triggerBtn, opts.length);
      }
    };
    window.addEventListener('resize', () => {
      if (typeof requestAnimationFrame === 'function') {
        if (!_apResizeRaf) _apResizeRaf = requestAnimationFrame(onApResize);
      } else {
        onApResize();
      }
    });
  }
  enhanceAdaptiveSelectsIn(document);
}

function initDialogDismiss(dialog, closeFn) {
  if (!dialog) return;
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    closeFn();
  });
  dialog.addEventListener('close', () => {
    if (dialog._closingViaApp) {
      dialog._closingViaApp = false;
      return;
    }
    closeFn({ alreadyClosed: true });
  });
  // Mandatory fallback for browsers without <dialog closedby="any"> support (e.g. Safari)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = rect.top <= event.clientY && event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX && event.clientX <= rect.left + rect.width;
      if (!inside) closeFn();
    });
  }
}

function closeSyncDialog(opts = {}) {
  return closeAnimatedDialog(document.getElementById('sync-dialog'), 'sync', opts);
}

function initSyncDialog() {
  initDialogDismiss(document.getElementById('sync-dialog'), opts => closeSyncDialog(opts));
}

function openSyncDialog() {
  const dialog = document.getElementById('sync-dialog');
  const body = document.getElementById('sync-dialog-body');
  if (!dialog || !body) return;
  const meta = DB.metadata || {};
  const sync = meta.sync || {};
  const src = sync.source || {};
  const counts = sync.counts || {
    brief_log: (DB.brief_log || []).length,
    project_board: (DB.project_board || []).length,
    stock_master: (DB.stock_master || []).length,
    watchlist: (DB.watchlist || []).length,
    note_inbox: (DB.note_inbox || []).length,
    email_digest: findMailList().length,
    weekly_days: findWeeklySchedule().length
  };
  const warnings = Array.isArray(sync.warnings) ? sync.warnings : [];
  const priceSync = sync.price_sync || null;
  const age = formatSyncAge(parseBangkokDate(meta.last_updated));
  const sourceLabel = _fbUserSignedIn ? 'Cloud Firestore (Real-time)' : (lastSyncSource === 'import' ? 'ไฟล์ที่นำเข้า (Manual Import)' : 'กำลังโหลด');
  const priceFailed = priceSync && Array.isArray(priceSync.failed_items) ? priceSync.failed_items : [];
  const pOk = priceSync ? (Number(priceSync.ok) || 0) : 0;
  const pTotal = priceSync ? (Number(priceSync.total) || 0) : 0;
  const pFailed = priceSync ? (Number(priceSync.failed) || 0) : 0;
  const cBrief = Number(counts.brief_log) || (DB.brief_log || []).length;
  const cProj = Number(counts.project_board) || (DB.project_board || []).length;
  const cStock = Number(counts.stock_master) || (DB.stock_master || []).length;
  const cWatch = Number(counts.watchlist) || (DB.watchlist || []).length;
  const cMail = Number(counts.email_digest) || (typeof findMailList === 'function' ? findMailList().length : 0);
  const cNote = Number(counts.note_inbox) || (DB.note_inbox || []).length;
  const cNotion = (NOTION_INDEX && Array.isArray(NOTION_INDEX.items)) ? NOTION_INDEX.items.length : 0;

  const priceBlock = priceSync
    ? `<div class="${priceFailed.length ? 'dlg-warn-box' : 'dlg-ok-box'}">
        <div style="font-weight:800;margin-bottom:4px;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <span>${priceFailed.length ? `⚠️ ราคาสินทรัพย์ (สำเร็จ ${pOk}/${pTotal}, พลาด ${pFailed})` : `📈 ราคาสินทรัพย์ (ซิงก์ครบ ${pOk}/${pTotal} ตัว)`}</span>
          ${_fbUserSignedIn ? `<button type="button" class="btn-sm" data-refresh-prices="1">🔄 ขอรอบอัปเดต</button>` : ''}
        </div>
        <div style="font-size:0.74rem;opacity:0.9;">อัปเดตล่าสุด: ${esc(priceSync.updated_at || '-')} • ตารางอัตโนมัติ: ${esc(priceSync.schedule || 'ทุกวัน 04:00 น. (Asia/Bangkok)')}</div>
        ${priceFailed.length ? `<ul class="dlg-warn-list" style="margin-top:5px;">${priceFailed.map(f => `<li><b>${esc(f.ticker)}</b> (${esc(f.market || '-')}): ${esc(f.error || 'ดึงไม่สำเร็จ')}${Array.isArray(f.tried) && f.tried.length ? ` [ลอง: ${esc(f.tried.join(', '))}]` : ''}</li>`).join('')}</ul>` : ''}
      </div>`
    : `<div class="dlg-ok-box" style="background:var(--surface-soft);border-color:var(--border);color:var(--text-body);">
        <div style="font-weight:700;">📈 ราคาสินทรัพย์ (ตั้งเวลาอัตโนมัติ 04:00 น.)</div>
        <div style="font-size:0.74rem;color:var(--muted);margin-top:2px;">ซิงก์ทางเดียวจาก Apps Script เข้า Firestore <code>gemini_synced/latest</code> ทุกวันเวลา 04:00 น.</div>
      </div>`;

  body.innerHTML = `
    <dl class="dlg-kv">
      <dt>แหล่งข้อมูล</dt><dd>${esc(sourceLabel)}</dd>
      <dt>อัปเดตล่าสุด</dt><dd>${esc(meta.last_updated || '-')}${age.label ? ` (${esc(age.label)})` : ''}</dd>
      <dt>สถาปัตยกรรม</dt><dd>Firebase Auth + Cloud Firestore (Hybrid)</dd>
      <dt>Sync Engine</dt><dd>${sync.code_version ? `v${esc(sync.code_version)}` : 'v7.0.0'} ${sync.trigger ? `(${esc(sync.trigger)})` : ''}</dd>
      <dt>แหล่งอีเมล</dt><dd>Gmail Snippet + กฎในแอป (${MAIL_RULES.length} กฎ)</dd>
      <dt>ตารางเวร</dt><dd>Google Calendar / Sheet (อ่านอย่างเดียว)</dd>
      <dt>05_Reference</dt><dd>${_fbRefIndex && _fbRefIndex.generated_at ? `${esc(_fbRefIndex.generated_at)} (${cNote})` : `${cNote} ไฟล์`}</dd>
      <dt>Notion Index</dt><dd>${NOTION_INDEX && NOTION_INDEX.generated_at ? `${esc(NOTION_INDEX.generated_at)} (${cNotion})` : 'ยังไม่ซิงก์'}</dd>
    </dl>
    <div>
      <div style="font-weight:700;margin-bottom:6px;color:var(--text-body);">จำนวนข้อมูลใน Firestore</div>
      <div class="dlg-counts">
        <div class="dlg-cnt-cell"><strong>${cBrief}</strong><span>Clinic Logs</span></div>
        <div class="dlg-cnt-cell"><strong>${cProj}</strong><span>Projects</span></div>
        <div class="dlg-cnt-cell"><strong>${cStock}</strong><span>Stocks</span></div>
        <div class="dlg-cnt-cell"><strong>${cWatch}</strong><span>Watchlist</span></div>
        <div class="dlg-cnt-cell"><strong>${cMail}</strong><span>Emails</span></div>
        <div class="dlg-cnt-cell"><strong>${cNote}</strong><span>05_Ref</span></div>
        <div class="dlg-cnt-cell"><strong>${cNotion}</strong><span>Notion</span></div>
      </div>
    </div>
    ${priceBlock}
    <div class="sync-health-box" id="sync-health-box">
      <div style="font-weight:800;">🛡️ สถานะความเป็นส่วนตัว</div>
      <div class="sync-health-grid">
        <span class="sync-health-pill is-ok">✅ Firebase Auth (เจ้าของคนเดียว)</span>
        <span class="sync-health-pill is-ok">✅ Gmail Snippet ไม่ส่ง AI</span>
        <span class="sync-health-pill is-ok">✅ ตัด Inbox Triage ออกแล้ว</span>
        <span class="sync-health-pill is-ok">✅ ไม่เก็บข้อมูลดิบใน localStorage</span>
      </div>
    </div>
    ${warnings.length
      ? `<div class="dlg-warn-box"><div style="font-weight:800;margin-bottom:4px;">⚠️ คำเตือนจากระบบซิงก์ (${warnings.length})</div><ul class="dlg-warn-list">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`
      : `<div class="dlg-ok-box">✅ ไม่พบคำเตือนจากการซิงก์รอบล่าสุด</div>`
    }
  `;
  openAnimatedDialog(dialog, 'sync');
}

/* ==================== v9.22.0: CONFIRM / PIN DIALOGS, QUEUE UI & SW UPDATE ==================== */
function openConfirmDialog(opts = {}) {
  const dlg = document.getElementById('confirm-dialog');
  if (!dlg) return Promise.resolve(false);
  if (_confirmResolver) {
    const prev = _confirmResolver;
    _confirmResolver = null;
    prev(false);
  }
  const titleEl = document.getElementById('confirm-dialog-title');
  const msgEl = document.getElementById('confirm-dialog-msg');
  const okEl = document.getElementById('confirm-dialog-ok');
  const cancelEl = document.getElementById('confirm-dialog-cancel');
  if (titleEl) titleEl.textContent = opts.title || 'ยืนยันการดำเนินการ';
  if (msgEl) msgEl.textContent = opts.message || '';
  if (okEl) {
    okEl.textContent = opts.confirmLabel || 'ยืนยัน';
    okEl.className = opts.danger === false ? 'btn-sm primary' : 'btn-sm danger';
  }
  if (cancelEl) cancelEl.textContent = opts.cancelLabel || 'ยกเลิก';
  return new Promise(resolve => {
    _confirmResolver = resolve;
    openAnimatedDialog(dlg, 'confirm');
    setTimeout(() => { if (cancelEl) cancelEl.focus(); }, 40);
  });
}

function resolveConfirmDialog(accepted) {
  const dlg = document.getElementById('confirm-dialog');
  const res = _confirmResolver;
  _confirmResolver = null;
  if (dlg && dlg.open) closeAnimatedDialog(dlg, 'confirm');
  if (res) res(Boolean(accepted));
}

function closeConfirmDialog(opts = {}) {
  const res = _confirmResolver;
  _confirmResolver = null;
  closeAnimatedDialog(document.getElementById('confirm-dialog'), 'confirm', opts);
  if (res) res(false);
}

function initConfirmDialog() {
  initDialogDismiss(document.getElementById('confirm-dialog'), opts => closeConfirmDialog(opts));
}

function setPinDialogStatus(type, msg) {
  const el = document.getElementById('pin-dialog-status');
  if (!el) return;
  if (!msg) { el.className = 'cap-status'; el.textContent = ''; return; }
  el.className = 'cap-status is-show is-' + type;
  el.textContent = msg;
}

function openPinDialog() {
  const dlg = document.getElementById('pin-dialog');
  if (!dlg) return;
  const p1 = document.getElementById('pin-input-1');
  const p2 = document.getElementById('pin-input-2');
  if (p1) p1.value = '';
  if (p2) p2.value = '';
  setPinDialogStatus('', '');
  openAnimatedDialog(dlg, 'pin');
  setTimeout(() => { if (p1) p1.focus(); }, 60);
}

function closePinDialog(opts = {}) {
  return closeAnimatedDialog(document.getElementById('pin-dialog'), 'pin', opts);
}

async function submitPinDialog() {
  const p1 = String(document.getElementById('pin-input-1')?.value || '').trim();
  const p2 = String(document.getElementById('pin-input-2')?.value || '').trim();
  if (!/^\d{4,8}$/.test(p1)) {
    setPinDialogStatus('err', '⚠️ กรุณาใช้ตัวเลข 4–8 หลักเท่านั้น');
    return;
  }
  if (p1 !== p2) {
    setPinDialogStatus('err', '❌ รหัส PIN ทั้งสองครั้งไม่ตรงกัน');
    return;
  }
  const btn = document.getElementById('pin-save-btn');
  if (btn) btn.disabled = true;
  try {
    const salt = new Uint8Array(16);
    window.crypto.getRandomValues(salt);
    const iter = 100000;
    const hash = await derivePinHash(p1, salt, iter);
    localStorage.setItem(SB_LOCAL_PIN_KEY, JSON.stringify({ salt: bytesToB64(salt), hash, iter }));
    sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1');
    closePinDialog();
    refreshPrivacySettingsUi();
    applyPrivateMetadataUi();
    showToast('🔑 ตั้งรหัส PIN เรียบร้อยแล้ว', 2400);
  } catch (err) {
    setPinDialogStatus('err', `❌ ตั้งรหัส PIN ไม่สำเร็จ: ${err.message}`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function initPinDialog() {
  initDialogDismiss(document.getElementById('pin-dialog'), opts => closePinDialog(opts));
  const form = document.getElementById('pin-dialog-form');
  if (form) {
    form.addEventListener('submit', e => {
      e.preventDefault();
      submitPinDialog();
    });
  }
}

function updateOfflineQueueUi() {
  const n = Array.isArray(captureQueue) ? captureQueue.length : 0;
  const row = document.getElementById('mp-queue-row');
  const cnt = document.getElementById('mp-queue-count');
  const dot = document.getElementById('mascot-status-dot');
  if (row) row.classList.toggle('is-hidden', n <= 0);
  if (cnt) cnt.textContent = String(n);
  if (dot) dot.classList.toggle('has-queue', n > 0);
}

function applySwUpdate(worker) {
  if (!worker) {
    window.location.reload();
    return;
  }
  try {
    worker.postMessage({ type: 'SKIP_WAITING' });
  } catch (e) {
    window.location.reload();
  }
}

function promptSwUpdateAvailable(worker) {
  showToast('✨ มีเวอร์ชันใหม่พร้อมใช้งาน', 12000, {
    label: 'รีโหลดเลย',
    onClick: () => applySwUpdate(worker)
  });
}

function initSwUpdateMonitor() {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (_swReloading) return;
    _swReloading = true;
    window.location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then(reg => {
    _swReg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) {
      promptSwUpdateAvailable(reg.waiting);
    }
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          promptSwUpdateAvailable(installing);
        }
      });
    });
  }).catch(() => {});
}

async function checkAppUpdate(opts = {}) {
  const silent = Boolean(opts && opts.silent);
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker) {
    if (!silent) showToast('เบราว์เซอร์นี้ไม่รองรับการอัปเดตอัตโนมัติ — ลองรีเฟรชหน้าเว็บ', 2600);
    return false;
  }
  try {
    const reg = _swReg || await navigator.serviceWorker.getRegistration('./sw.js');
    if (!reg) {
      if (!silent) window.location.reload();
      return false;
    }
    await reg.update();
    if (reg.waiting) {
      promptSwUpdateAvailable(reg.waiting);
      return true;
    }
    if (reg.installing) {
      const installing = reg.installing;
      if (!silent) showToast('⏳ พบเวอร์ชันใหม่ กำลังดาวน์โหลด...', 2600);
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          promptSwUpdateAvailable(installing);
        }
      });
      return true;
    }
    if (!silent) showToast(`✓ ใช้งานเวอร์ชันล่าสุดแล้ว (v${APP_VERSION})`, 2400);
    return false;
  } catch (err) {
    if (!silent) showToast(`⚠️ เช็กอัปเดตไม่สำเร็จ: ${err.message}`, 2600);
    return false;
  }
}

/* ==================== CLINIC PERIOD FILTER HELPERS ==================== */
function getClinicPeriodRange(period, todayIso) {
  const p = String(period || 'all');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || '')) ? String(todayIso) : getTodayBangkokIso();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const pad = n => (n < 10 ? '0' + n : String(n));
  if (p === 'month') {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay)}`, label: 'เดือนนี้' };
  }
  if (p === 'quarter') {
    const qStartM = Math.floor((m - 1) / 3) * 3 + 1;
    const qEndM = qStartM + 2;
    const lastDay = new Date(Date.UTC(y, qEndM, 0)).getUTCDate();
    return { start: `${y}-${pad(qStartM)}-01`, end: `${y}-${pad(qEndM)}-${pad(lastDay)}`, label: 'ไตรมาสนี้' };
  }
  if (p === 'fy') {
    // ปีงบประมาณไทย: 1 ต.ค. – 30 ก.ย.
    const fyStartY = m >= 10 ? y : (y - 1);
    const fyEndY = fyStartY + 1;
    return { start: `${fyStartY}-10-01`, end: `${fyEndY}-09-30`, label: `ปีงบฯ ${fyEndY + 543}` };
  }
  return { start: '', end: '', label: 'ทั้งหมด' };
}

function isDateInClinicPeriod(isoDate, period, todayIso) {
  if (!period || period === 'all') return true;
  const s = String(isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const range = getClinicPeriodRange(period, todayIso);
  if (!range.start || !range.end) return true;
  return s >= range.start && s <= range.end;
}

function clinicPeriodLabel(period, todayIso) {
  return getClinicPeriodRange(period, todayIso).label;
}

