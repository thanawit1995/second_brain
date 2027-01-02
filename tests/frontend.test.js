/**
 * Offline unit tests for Second Brain PWA frontend modules (js/core.js, js/views.js).
 * Zero external dependencies — run with: node tests/frontend.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const coreSrc = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
const authEditSrc = fs.readFileSync(path.join(ROOT, 'js/auth-edit.js'), 'utf8');
const viewsSrc = fs.readFileSync(path.join(ROOT, 'js/views.js'), 'utf8');

function makeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: i => Array.from(map.keys())[i] || null,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

function makeElement(id = '') {
  const attrs = {};
  const classes = new Set();
  return {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    disabled: false,
    open: false,
    children: [],
    dataset: {},
    classList: {
      add: (...cs) => cs.forEach(c => classes.add(c)),
      remove: (...cs) => cs.forEach(c => classes.delete(c)),
      toggle: (c, force) => {
        const should = force === undefined ? !classes.has(c) : Boolean(force);
        if (should) classes.add(c); else classes.delete(c);
        return should;
      },
      contains: c => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    hasAttribute: k => (k in attrs),
    removeAttribute: k => { delete attrs[k]; },
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    appendChild: ch => ch,
    focus: () => {},
    select: () => {},
    showModal: function () { this.open = true; },
    close: function () { this.open = false; },
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 40 })
  };
}

function loadFrontendEnv() {
  const els = new Map();
  const getEl = id => {
    if (!els.has(id)) els.set(id, makeElement(id));
    return els.get(id);
  };
  const localStorage = makeStorage();
  const sessionStorage = makeStorage();

  const document = {
    documentElement: makeElement('html'),
    body: makeElement('body'),
    visibilityState: 'visible',
    activeElement: null,
    getElementById: getEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: tag => makeElement(tag),
    createTextNode: txt => ({ textContent: txt }),
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    console,
    Intl,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Set,
    Map,
    Error,
    Promise,
    URLSearchParams,
    URL,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: cb => cb(),
    localStorage,
    sessionStorage,
    document,
    navigator: {
      onLine: true,
      userAgent: 'node-test',
      serviceWorker: undefined
    },
    history: {
      replaceState: () => {},
      pushState: () => {}
    },
    location: {
      origin: 'https://example.github.io',
      pathname: '/second_brain/',
      hash: '',
      search: ''
    },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    HTMLDialogElement: { prototype: {} },
    TextEncoder,
    TextDecoder,
    AbortController,
    crypto: require('crypto').webcrypto,
    isSecureContext: true,
    btoa: str => Buffer.from(str, 'binary').toString('base64'),
    atob: b64 => Buffer.from(b64, 'base64').toString('binary'),
    fetch: () => Promise.resolve({ ok: false, status: 500 }),
    Image: function () { return { decode: () => Promise.resolve() }; },
    renderPriceBannerHtml: () => {},
    syncMarksWithCloud: () => {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};

  vm.createContext(sandbox);
  vm.runInContext(coreSrc, sandbox, { filename: 'js/core.js' });
  vm.runInContext(authEditSrc, sandbox, { filename: 'js/auth-edit.js' });
  vm.runInContext(viewsSrc, sandbox, { filename: 'js/views.js' });
  return { sandbox, els, getEl, localStorage, sessionStorage };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('computeStockValuation: computes live upside, entry zone status, and stale/fallback flags', () => {
  const { sandbox } = loadFrontendEnv();
  const vIn = sandbox.computeStockValuation({
    price_then: '100',
    price_live: 95,
    price_live_stale: false,
    fair_value: '110-130',
    entry_zone: '90-100'
  });
  assert.ok(vIn);
  assert.strictEqual(vIn.isLive, true);
  assert.strictEqual(vIn.entryStatus, 'in');
  assert.strictEqual(vIn.isStale, false);
  assert.ok(Math.abs(vIn.upsidePct - ((120 - 95) / 95) * 100) < 0.01);
  assert.ok(Math.abs(vIn.vsThenPct - (-5)) < 0.01);

  const vBelow = sandbox.computeStockValuation({
    price_then: '50',
    fair_value: '80',
    entry_zone: '55-65'
  });
  assert.strictEqual(vBelow.isLive, false);
  assert.strictEqual(vBelow.entryStatus, 'below');

  const vAbove = sandbox.computeStockValuation({
    price_live: 150,
    fair_value: '120',
    entry_zone: '90-100'
  });
  assert.strictEqual(vAbove.entryStatus, 'above');
  assert.ok(vAbove.upsidePct < 0);

  assert.strictEqual(sandbox.computeStockValuation({}), null);
});

test('resolveWeeklyRow: prefers weekly values, falls back to brief_log, and sums total volume', () => {
  const { sandbox } = loadFrontendEnv();
  const briefMap = {
    '2026-12-11': {
      date: '2026-12-11',
      am_work: 'OPD',
      am_volume: '20',
      pm_work: 'PCU',
      pm_volume: '15',
      overtime: 'ER',
      ot_volume: '5',
      home_ward: 'Y',
      palliative: 'N',
      issue: 'คิวแน่น',
      action: 'เพิ่มแพทย์'
    }
  };
  const resolved = sandbox.resolveWeeklyRow({ date: '2026-12-11', am_volume: '25' }, briefMap);
  assert.strictEqual(resolved.amVol, 25);
  assert.strictEqual(resolved.pmVol, 15);
  assert.strictEqual(resolved.otVol, 5);
  assert.strictEqual(resolved.total, 45);
  assert.strictEqual(resolved.amWork, 'OPD');
  assert.strictEqual(resolved.pmWork, 'PCU');
  assert.strictEqual(resolved.hw, true);
  assert.strictEqual(resolved.pal, false);
  assert.strictEqual(resolved.note, 'คิวแน่น • เพิ่มแพทย์');
});

test('mergeMarkMaps: resolves LWW check, uncheck tombstone, re-check, and expires old items', () => {
  const { sandbox } = loadFrontendEnv();
  const now = Date.now();
  const merged = sandbox.mergeMarkMaps(
    { a: now - 5000, b: now - 2000, c: now - 10000, old: now - 90 * 24 * 3600 * 1000 },
    { d: now - 1000 },
    { c: now - 500 },
    { a: now - 3000, b: now - 4000 },
    60 * 24 * 3600 * 1000
  );
  assert.strictEqual('a' in merged.val, false, 'newer delete tombstone wins over older set');
  assert.strictEqual(merged.del.a, now - 3000);
  assert.strictEqual(merged.val.b, now - 2000, 'newer set wins over older delete');
  assert.strictEqual(merged.val.c, now - 500, 'newer re-check timestamp kept');
  assert.strictEqual(merged.del.d, now - 1000);
  assert.strictEqual('old' in merged.val, false, 'expired entry pruned');
});

test('getClinicPeriodRange / isDateInClinicPeriod: enforces month, quarter, and Thai fiscal year Oct 1–Sep 30 boundaries', () => {
  const { sandbox } = loadFrontendEnv();
  // Before Oct 1 -> FY2569 (2025-10-01 .. 2026-09-30)
  const fyBefore = sandbox.getClinicPeriodRange('fy', '2026-09-30');
  assert.strictEqual(fyBefore.start, '2025-10-01');
  assert.strictEqual(fyBefore.end, '2026-09-30');
  assert.strictEqual(fyBefore.label, 'ปีงบฯ 2569');
  assert.strictEqual(sandbox.isDateInClinicPeriod('2025-09-30', 'fy', '2026-09-30'), false);
  assert.strictEqual(sandbox.isDateInClinicPeriod('2025-10-01', 'fy', '2026-09-30'), true);
  assert.strictEqual(sandbox.isDateInClinicPeriod('2026-09-30', 'fy', '2026-09-30'), true);

  // On Oct 1 -> rolls over to FY2570 (2026-10-01 .. 2027-09-30)
  const fyStart = sandbox.getClinicPeriodRange('fy', '2026-10-01');
  assert.strictEqual(fyStart.start, '2026-10-01');
  assert.strictEqual(fyStart.end, '2027-09-30');
  assert.strictEqual(fyStart.label, 'ปีงบฯ 2570');
  assert.strictEqual(sandbox.isDateInClinicPeriod('2026-09-30', 'fy', '2026-10-01'), false);
  assert.strictEqual(sandbox.isDateInClinicPeriod('2026-10-01', 'fy', '2026-10-01'), true);

  // Month & Quarter
  const q1 = sandbox.getClinicPeriodRange('quarter', '2026-02-15');
  assert.strictEqual(q1.start, '2026-01-01');
  assert.strictEqual(q1.end, '2026-03-31');
  assert.strictEqual(sandbox.isDateInClinicPeriod('2026-04-01', 'quarter', '2026-02-15'), false);

  const febLeap = sandbox.getClinicPeriodRange('month', '2024-02-10');
  assert.strictEqual(febLeap.end, '2024-02-29');
  assert.strictEqual(sandbox.isDateInClinicPeriod('2020-01-01', 'all', '2026-10-01'), true);
});

test('getFilteredMailList: honors mailHideRead toggle, __UNREAD__/__DONE__ chips, category, and search', () => {
  const { sandbox, getEl } = loadFrontendEnv();
  const mails = [
    { thread_id: 't1', subject: 'ด่วนมาก HA', sender: 'qa@hosp.th', category: 'ต้องดำเนินการ', date: '2026-12-10', time: '09:00', summary: 'ส่งรายงาน' },
    { thread_id: 't2', subject: 'สรุปประชุม', sender: 'team@hosp.th', category: 'ต้องดำเนินการ', date: '2026-12-10', time: '10:00', summary: 'อ่านแล้ว' },
    { thread_id: 't3', subject: 'โปรโมชั่น', sender: 'news@shop.th', category: 'โฆษณาและโปรโมชั่น', date: '2026-12-10', time: '08:00', summary: 'ลดราคา' }
  ];
  vm.runInContext(`
    DB = normalizeDbClient(${JSON.stringify({ email_digest: mails })});
    doneMap = {};
    doneMap[getMailDoneKey(DB.email_digest[1])] = Date.now();
    mailHideRead = false;
    state.mail.chip = '';
  `, sandbox);

  assert.strictEqual(sandbox.getFilteredMailList().filtered.length, 3);

  vm.runInContext('mailHideRead = true;', sandbox);
  assert.strictEqual(sandbox.getFilteredMailList().filtered.length, 2);

  // __DONE__ chip still shows read items even when mailHideRead is on
  vm.runInContext("state.mail.chip = '__DONE__';", sandbox);
  const doneOnly = sandbox.getFilteredMailList().filtered;
  assert.strictEqual(doneOnly.length, 1);
  assert.strictEqual(doneOnly[0].thread_id, 't2');

  // Category + search + hideRead
  vm.runInContext("state.mail.chip = 'ต้องดำเนินการ';", sandbox);
  getEl('mail-search').value = 'ha';
  const searched = sandbox.getFilteredMailList().filtered;
  assert.strictEqual(searched.length, 1);
  assert.strictEqual(searched[0].thread_id, 't1');
});

test('normalizeDbClient: repairs shifted note_inbox and watchlist rows and builds _q search tokens', () => {
  const { sandbox } = loadFrontendEnv();
  const db = sandbox.normalizeDbClient({
    brief_log: [{ date: '2026-12-11', am_work: 'OPD', issue: 'คิวยาว' }],
    watchlist: [{ ticker: 'AAPL', market: 'US', score: '88', level: 'deep_dived', status: 'pending_deep_dive' }],
    note_inbox: [{
      source_file: 'lecture.md',
      doc_url: '-',
      links_to: 'https://docs.google.com/document/d/abc/edit',
      topic: 'Y',
      origin: 'Lecture Note',
      processed: 'HA-001'
    }]
  });
  assert.ok(db.brief_log[0]._q.includes('opd'));
  assert.strictEqual(db.watchlist[0].status, 'deep_dived');
  assert.strictEqual(db.watchlist[0].level, 'High');
  assert.strictEqual(db.note_inbox[0].doc_url, 'https://docs.google.com/document/d/abc/edit');
  assert.strictEqual(db.note_inbox[0].processed, 'Y');
  assert.strictEqual(db.note_inbox[0].links_to, 'HA-001');
  assert.strictEqual(db.note_inbox[0].origin, 'lecture');
});

test('format3x3Item: formats object and string safely with HTML escaping', () => {
  const { sandbox } = loadFrontendEnv();
  assert.strictEqual(
    sandbox.format3x3Item({ title: 'A<B>', desc: 'C & D' }),
    '<b>A&lt;B&gt;:</b> C &amp; D'
  );
  assert.strictEqual(sandbox.format3x3Item({ title: 'อย่างเดียว', desc: '' }), 'อย่างเดียว');
  assert.strictEqual(sandbox.format3x3Item('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
  assert.strictEqual(sandbox.format3x3Item(null), '');
});

test('applyGmailReadPull: marks read_ids, unmarks unread_ids with tombstones, and ignores missing thread IDs', () => {
  const { sandbox } = loadFrontendEnv();
  const mails = [
    { thread_id: 't1', subject: 'A' },
    { thread_id: 't2', subject: 'B' },
    { thread_id: 't3', subject: 'C' },
    { thread_id: 't4', subject: 'D' }
  ];
  const ts = 1700000000000;
  vm.runInContext(`
    doneMap = { 'mail:t2': ${ts - 5000}, 'mail:t3': ${ts - 5000} };
    doneDelMap = { 'mail:t1': ${ts - 5000} };
  `, sandbox);
  const res = sandbox.applyGmailReadPull(mails, ['t1', 'unknown-read'], ['t2', 'unknown-unread'], ts);
  assert.strictEqual(res.markedRead, 1);
  assert.strictEqual(res.markedUnread, 1);
  assert.strictEqual(res.changed, 2);

  const state = vm.runInContext('({ doneMap, doneDelMap })', sandbox);
  assert.strictEqual(state.doneMap['mail:t1'], ts, 't1 marked read');
  assert.strictEqual('mail:t1' in state.doneDelMap, false, 't1 delete tombstone cleared');
  assert.strictEqual('mail:t2' in state.doneMap, false, 't2 marked unread');
  assert.strictEqual(state.doneDelMap['mail:t2'], ts, 't2 delete tombstone written for LWW sync');
  assert.strictEqual(state.doneMap['mail:t3'], ts - 5000, 't3 untouched');
  assert.strictEqual('mail:t4' in state.doneMap, false, 't4 untouched');
  assert.strictEqual('mail:t4' in state.doneDelMap, false, 't4 untouched');
});

test('normalizeNotionIndex / getUnifiedNotes / getPinKey: merges Notion + Drive with distinct pin keys and _q tokens', () => {
  const { sandbox } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-20', source_file: 'old-notability.pdf', origin: 'notability', topic: 'Old summary', processed: 'N', links_to: 'Fammed knowledge', doc_url: 'https://drive.google.com/file/d/1/view' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        {
          id: 'med-1',
          title: 'Hypertension Guideline',
          source: 'notion',
          collection: 'Medical knowledge',
          category: 'MED',
          sub_category: 'Cardiology',
          tags: ['MED', 'Cardiology'],
          status: '',
          external_url: '',
          notion_url: 'https://www.notion.so/med1',
          last_edited_time: '2026-12-28T10:00:00.000Z'
        },
        {
          id: 'res-bad',
          title: 'Bad URL',
          collection: 'Resource',
          category: 'Finance',
          notion_url: 'javascript:alert(1)',
          external_url: 'javascript:alert(2)',
          last_edited_time: '2026-12-27T00:00:00.000Z'
        }
      ]
    });
  `, sandbox);
  const unified = vm.runInContext('getUnifiedNotes()', sandbox);
  assert.strictEqual(unified.length, 3);
  const med = unified.find(n => n.id === 'med-1');
  const bad = unified.find(n => n.id === 'res-bad');
  const drv = unified.find(n => n._src === 'drive');

  assert.strictEqual(med.captured, '2026-12-28');
  assert.strictEqual(med.pinKey, 'note:notion:med-1');
  assert.ok(med._q.includes('hypertension') && med._q.includes('cardiology') && med._q.includes('notion'));
  assert.strictEqual(bad.url, '', 'javascript: notion_url must be sanitized');
  assert.strictEqual(bad.external_url, '', 'javascript: external_url must be sanitized');
  assert.strictEqual(drv.pinKey, 'note:old-notability.pdf|2026-12-20');
  assert.ok(drv._q.includes('drive'));
});

test('Notes unified filters & shifted Drive PDF repair: source, destination, resetFilters, and clean tap-to-open cards', () => {
  const { sandbox, getEl } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-01', source_file: 'drive-file.pdf', origin: 'notability', topic: 'Old summary', processed: 'Y', links_to: 'ENT', doc_url: 'https://drive.google.com/d' },
        {
          captured: 'Neonatal Resuscitation Check List.pdf',
          source_file: '04_Inbox-Notes/Revised Knowledge/GP knowledge/Advice & Procedure',
          origin: 'Neonatal resuscitation performance checklist (NRP 2025)',
          topic: 'N',
          processed: 'Y',
          links_to: 'https://drive.google.com/file/d/nrp123/view',
          doc_url: ''
        }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        { id: 'm1', title: 'FAMMED Core Note', collection: 'Medical knowledge', category: 'FAMMED', sub_category: 'Core FAMMED', notion_url: 'https://www.notion.so/m1', last_edited_time: '2026-12-28T00:00:00Z' },
        { id: 'b1', title: 'Atomic Habits', collection: 'Book Tracker', category: 'Self', authors: 'James Clear', notion_url: 'https://www.notion.so/b1', last_edited_time: '2026-12-26T00:00:00Z' }
      ]
    });
  `, sandbox);

  // Pattern A shifted Drive PDF row is repaired into clean filename, summary, destination, and URL
  const repaired = JSON.parse(JSON.stringify(vm.runInContext('DB.note_inbox[1]', sandbox)));
  assert.strictEqual(repaired.source_file, 'Neonatal Resuscitation Check List.pdf');
  assert.strictEqual(repaired.links_to, '04_Inbox-Notes/Revised Knowledge/GP knowledge/Advice & Procedure');
  assert.strictEqual(repaired.topic, 'Neonatal resuscitation performance checklist (NRP 2025)');
  assert.strictEqual(repaired.doc_url, 'https://drive.google.com/file/d/nrp123/view');

  vm.runInContext(`
    document.body.classList.remove('mode-mobile');
    document.getElementById('note-search').value = '';
    setNoteSource('notion');
  `, sandbox);
  let html = getEl('note-tbody').innerHTML;
  assert.ok(html.includes('FAMMED Core Note') && !html.includes('drive-file.pdf'));
  assert.ok(!html.includes('📄 เปิด') && !html.includes('📓 Notion</a>'), 'desktop table must not render redundant open buttons');

  // Destination filter works across Notion & Drive
  vm.runInContext(`setNoteSource(''); setNoteDest('04_Inbox-Notes/Revised Knowledge/GP knowledge/Advice & Procedure');`, sandbox);
  html = getEl('note-tbody').innerHTML;
  assert.ok(html.includes('Neonatal Resuscitation Check List.pdf') && !html.includes('FAMMED Core Note'));

  // Mobile card renders 3 clean fields + data-card-detail-type="note", no open button
  vm.runInContext(`document.body.classList.add('mode-mobile'); renderNoteList();`, sandbox);
  const mobHtml = getEl('note-mobile').innerHTML;
  assert.ok(mobHtml.includes('data-card-detail-type="note"'));
  assert.ok(mobHtml.includes('Neonatal Resuscitation Check List.pdf'));
  assert.ok(mobHtml.includes('Neonatal resuscitation performance checklist (NRP 2025)'));
  assert.ok(mobHtml.includes('04_Inbox-Notes/Revised Knowledge/GP knowledge/Advice &amp; Procedure'));
  assert.ok(!mobHtml.includes('📄 เปิด') && !mobHtml.includes('📓 เปิดใน Notion'), 'mobile card must not render open button');

  vm.runInContext(`document.body.classList.remove('mode-mobile'); resetFilters('note');`, sandbox);
  const st = vm.runInContext('state.note', sandbox);
  assert.strictEqual(st.source, '');
  assert.strictEqual(st.dest, '');
  html = getEl('note-tbody').innerHTML;
  assert.ok(html.includes('drive-file.pdf') && html.includes('FAMMED Core Note'));
});

test('renderNoteRediscovery: picks 2 Notion + 1 Drive deterministically, shuffles, and falls back when single-source', () => {
  const { sandbox, getEl } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-01', source_file: 'Drive Note 1', origin: 'notability', topic: 'Old note', processed: 'Y', links_to: 'others' },
        { captured: '2026-12-02', source_file: 'Drive Note 2', origin: 'notability', topic: 'Old note 2', processed: 'Y', links_to: 'ENT' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        { id: 'm1', title: 'Med Knowledge Card', collection: 'Medical knowledge', category: 'FAMMED', notion_url: 'https://www.notion.so/m1', last_edited_time: '2026-12-28T00:00:00Z' },
        { id: 'b1', title: 'Book Tracker Card', collection: 'Book Tracker', category: 'Focus', authors: 'Cal Newport', notion_url: 'https://www.notion.so/b1', last_edited_time: '2026-12-27T00:00:00Z' },
        { id: 'r1', title: 'Active Resource Card', collection: 'Resource', category: 'Article', notion_url: 'https://www.notion.so/r1', last_edited_time: '2026-12-26T00:00:00Z' }
      ]
    });
    renderNoteRediscovery();
  `, sandbox);
  const first = getEl('note-rediscovery-body').innerHTML;
  const notionMatches = first.match(/tag-notion/g) || [];
  const driveMatches = first.match(/tag-drive/g) || [];
  assert.strictEqual(notionMatches.length, 2, 'must show 2 Notion cards');
  assert.strictEqual(driveMatches.length, 1, 'must show 1 Drive card');
  assert.ok(first.includes('data-card-detail-type="note" data-card-detail-key="note:notion:'));

  // Deterministic on repeat call
  vm.runInContext('renderNoteRediscovery();', sandbox);
  assert.strictEqual(getEl('note-rediscovery-body').innerHTML, first);

  // Shuffle increments seed
  vm.runInContext('shuffleDailyNotes();', sandbox);
  assert.strictEqual(vm.runInContext('noteRediscoverySeed', sandbox), 1);
  assert.ok(getEl('note-redisc-sub').textContent.includes('รอบที่ 1'));

  // Single-source fallback: Notion only → 3 Notion cards
  vm.runInContext(`DB = normalizeDbClient({ note_inbox: [] }); renderNoteRediscovery();`, sandbox);
  const notionOnly = getEl('note-rediscovery-body').innerHTML;
  assert.strictEqual((notionOnly.match(/tag-notion/g) || []).length, 3);
  assert.strictEqual((notionOnly.match(/tag-drive/g) || []).length, 0);

  // Single-source fallback: Drive only → up to 3 Drive cards (2 available)
  vm.runInContext(`
    NOTION_INDEX = normalizeNotionIndex({ items: [] });
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-01', source_file: 'D1', origin: 'notability', topic: 'T1', processed: 'Y', links_to: 'A' },
        { captured: '2026-12-02', source_file: 'D2', origin: 'notability', topic: 'T2', processed: 'Y', links_to: 'B' }
      ]
    });
    renderNoteRediscovery();
  `, sandbox);
  const driveOnly = getEl('note-rediscovery-body').innerHTML;
  assert.strictEqual((driveOnly.match(/tag-notion/g) || []).length, 0);
  assert.strictEqual((driveOnly.match(/tag-drive/g) || []).length, 2);
});

test('searchCommandPalette and resolvePinnedItems: include Notion items with source/category badges', () => {
  const { sandbox } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-20', source_file: 'drive-cardio.pdf', origin: 'lecture', topic: 'Heart failure', processed: 'Y', links_to: 'MED' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        { id: 'med-hf', title: 'Heart Failure Protocol', collection: 'Medical knowledge', category: 'MED', sub_category: 'Cardiology', tags: ['MED', 'Cardiology'], notion_url: 'https://www.notion.so/medhf', last_edited_time: '2026-12-28T00:00:00Z' }
      ]
    });
    pinMap = { 'note:notion:med-hf': 1700000001000 };
  `, sandbox);
  const pinned = sandbox.resolvePinnedItems();
  assert.strictEqual(pinned.length, 1);
  assert.strictEqual(pinned[0].ico, '📓');
  assert.strictEqual(pinned[0].title, 'Heart Failure Protocol');
  assert.strictEqual(pinned[0].url, 'https://www.notion.so/medhf');

  const res = sandbox.searchCommandPalette('heart', 'note');
  assert.strictEqual(res.groups.length, 1);
  assert.strictEqual(res.groups[0].items.length, 2);
  const notionHit = res.groups[0].items.find(it => it.title === 'Heart Failure Protocol');
  const driveHit = res.groups[0].items.find(it => it.title === 'drive-cardio.pdf');
  assert.strictEqual(notionHit.badge, 'Notion • MED');
  assert.strictEqual(driveHit.badge, 'Drive • lecture');
});

test('Quick Capture Notes removed & Adaptive Popup Select works on desktop anchored and mobile sheet modes', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const manifestJson = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');
  assert.ok(!indexHtml.includes('openEditNoteDialog'), 'index.html must not call openEditNoteDialog');
  assert.ok(!indexHtml.includes('id="edit-pane-note"'), 'index.html must not contain #edit-pane-note');
  assert.ok(!indexHtml.includes('id="note-collection-chips"'), 'index.html must not contain #note-collection-chips');
  assert.ok(!indexHtml.includes('id="note-med-chips"'), 'index.html must not contain #note-med-chips');
  assert.ok(!indexHtml.includes('id="note-chips"'), 'index.html must not contain #note-chips');
  assert.ok(indexHtml.includes('id="select-popup-dialog"'), 'index.html must contain #select-popup-dialog');
  assert.ok(!manifestJson.includes('share_target'), 'manifest.json must not contain share_target');
  assert.ok(!manifestJson.includes('quick_capture=note'), 'manifest.json must not contain quick capture note shortcut');

  const { sandbox, getEl } = loadFrontendEnv();
  // Wire minimal DOM methods needed by enhanceAdaptiveSelect & openAdaptiveSelectPopup
  vm.runInContext(`
    var _origCreate = document.createElement;
    function makeMockNode(tag, id) {
      const n = _origCreate(tag);
      n.id = id || '';
      n.tagName = tag.toUpperCase();
      n.children = [];
      n.options = [];
      n.selectedIndex = 0;
      n.parentNode = null;
      n.listeners = {};
      n.addEventListener = function(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); };
      n.dispatchEvent = function(ev) { (this.listeners[ev.type] || []).forEach(fn => fn(ev)); return true; };
      n.insertBefore = function(newNode, ref) {
        newNode.parentNode = this;
        const i = this.children.indexOf(ref);
        if (i >= 0) this.children.splice(i, 0, newNode);
        else this.children.push(newNode);
        return newNode;
      };
      n.appendChild = function(ch) {
        ch.parentNode = this;
        this.children.push(ch);
        return ch;
      };
      n.querySelector = function(sel) {
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          for (const ch of this.children) {
            const clsStr = String(ch.className || '');
            if ((ch.classList && ch.classList.contains(cls)) || clsStr.split(/\\s+/).includes(cls)) return ch;
            const nested = ch.querySelector ? ch.querySelector(sel) : null;
            if (nested) return nested;
          }
        }
        return null;
      };
      return n;
    }
    document.createElement = tag => makeMockNode(tag);
    var _parent = makeMockNode('div', 'wrap-host');
    var _sel = makeMockNode('select', 'demo-sel');
    _sel.setAttribute('aria-label', 'เลือกช่วงเวลา');
    _sel.options = [
      { value: 'all', textContent: 'ทั้งหมด', hidden: false, disabled: false },
      { value: 'month', textContent: 'เดือนนี้', hidden: false, disabled: false }
    ];
    _sel.value = 'all';
    _parent.appendChild(_sel);
    globalThis._demoSel = _sel;
    globalThis._demoChanged = 0;
    _sel.addEventListener('change', () => { globalThis._demoChanged++; });
    document.createElement = _origCreate;
    globalThis._makeMockNode = makeMockNode;
  `, sandbox);

  // Override createElement only for enhanceAdaptiveSelect call so wrapper/spans support appendChild/querySelector
  vm.runInContext(`
    var _savedCreate = document.createElement;
    document.createElement = tag => _makeMockNode(tag);
    enhanceAdaptiveSelect(_demoSel);
    document.createElement = _savedCreate;
  `, sandbox);

  const trigText1 = vm.runInContext(`_demoSel._apTrigger.querySelector('.ap-select-text').textContent`, sandbox);
  assert.strictEqual(trigText1, 'ทั้งหมด');

  // Mobile (< 768px) -> sheet mode
  vm.runInContext(`
    window.innerWidth = 390;
    window.innerHeight = 844;
    openAdaptiveSelectPopup(_demoSel, _demoSel._apTrigger);
  `, sandbox);
  assert.strictEqual(getEl('select-popup-dialog').open, true);
  assert.strictEqual(vm.runInContext(`document.getElementById('select-popup-dialog').dataset.mode`, sandbox), 'sheet');
  assert.ok(getEl('select-popup-list').innerHTML.includes('data-ap-val="month"'));

  // Select 'month' -> updates select.value, trigger label, fires change event, closes dialog
  vm.runInContext(`globalThis.Event = function(type) { this.type = type; };`, sandbox);
  sandbox.selectAdaptiveOption('month');
  assert.strictEqual(vm.runInContext(`_demoSel.value`, sandbox), 'month');
  assert.strictEqual(vm.runInContext(`_demoChanged`, sandbox), 1);
  assert.strictEqual(vm.runInContext(`_demoSel._apTrigger.querySelector('.ap-select-text').textContent`, sandbox), 'เดือนนี้');
  await new Promise(r => setImmediate(r));
  assert.strictEqual(getEl('select-popup-dialog').open, false);

  // Desktop (>= 768px) -> anchored floating popup mode
  vm.runInContext(`
    window.innerWidth = 1280;
    window.innerHeight = 800;
    openAdaptiveSelectPopup(_demoSel, _demoSel._apTrigger);
  `, sandbox);
  assert.strictEqual(vm.runInContext(`document.getElementById('select-popup-dialog').dataset.mode`, sandbox), 'anchored');
  assert.ok(vm.runInContext(`document.getElementById('select-popup-dialog').style.top`, sandbox).endsWith('px'));
});

test('Daily Rediscovery 30-day snooze: filters active pool, keeps 2+1 balance, backfills oldest, and tombstones undo/clear', async () => {
  const { sandbox, getEl } = loadFrontendEnv();
  const now = Date.now();
  const dayMs = 24 * 3600 * 1000;
  vm.runInContext(`
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-01', source_file: 'Drive A', origin: 'notability', topic: 'TA', processed: 'Y', links_to: 'MED' },
        { captured: '2026-12-02', source_file: 'Drive B', origin: 'notability', topic: 'TB', processed: 'Y', links_to: 'ER' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        { id: 'n1', title: 'Notion 1', collection: 'Medical knowledge', category: 'FAMMED', notion_url: 'https://www.notion.so/n1' },
        { id: 'n2', title: 'Notion 2', collection: 'Book Tracker', category: 'Focus', notion_url: 'https://www.notion.so/n2' },
        { id: 'n3', title: 'Notion 3', collection: 'Resource', category: 'Article', notion_url: 'https://www.notion.so/n3' }
      ]
    });
  `, sandbox);

  // Same-day review keeps card visible in-place, dimmed with is-reviewed + active green check button
  sandbox.snoozeRediscoveryNote('note:notion:n1', 'Notion 1');
  assert.strictEqual(sandbox.isNoteSnoozed('note:notion:n1', now), true);
  assert.strictEqual(sandbox.isNoteSnoozed('note:notion:n1', now + 31 * dayMs), false);
  assert.strictEqual(getEl('note-redisc-snoozed-cnt').textContent, '1');
  assert.strictEqual(getEl('note-redisc-reset-btn').classList.contains('is-hidden'), false);
  assert.ok(getEl('note-redisc-sub').textContent.includes('ทบทวนแล้ว 1'));

  const htmlSameDay = getEl('note-rediscovery-body').innerHTML;
  assert.ok(htmlSameDay.includes('is-reviewed'), 'same-day reviewed card must stay dimmed with is-reviewed');
  assert.ok(htmlSameDay.includes('aria-pressed="true"'), 'reviewed card check button must show aria-pressed="true"');
  assert.ok(htmlSameDay.includes('✓ ทบทวนแล้ว'), 'reviewed card must display reviewed badge');
  assert.strictEqual((htmlSameDay.match(/tag-notion/g) || []).length, 2);
  assert.strictEqual((htmlSameDay.match(/tag-drive/g) || []).length, 1);

  // Toggle same-day review back off via toggleRediscoveryReview
  sandbox.toggleRediscoveryReview('note:notion:n1', 'Notion 1');
  assert.strictEqual(sandbox.isNoteSnoozed('note:notion:n1', now), false);
  assert.ok(vm.runInContext(`doneDelMap['redisc:note:notion:n1'] > 0`, sandbox));

  // Prior-day review (>1 Bangkok day ago) excludes card from active pool while preserving 2+1 balance
  vm.runInContext(`
    doneMap = { 'redisc:note:notion:n1': ${now - 2 * dayMs} };
    doneDelMap = {};
    renderNoteRediscovery();
  `, sandbox);
  const htmlPriorDay = getEl('note-rediscovery-body').innerHTML;
  assert.ok(!htmlPriorDay.includes('Notion 1'), 'prior-day reviewed card must be excluded while active pool has enough cards');
  assert.strictEqual((htmlPriorDay.match(/tag-notion/g) || []).length, 2);
  assert.strictEqual((htmlPriorDay.match(/tag-drive/g) || []).length, 1);

  // Snooze ALL remaining cards on prior days → oldest-first backfill ensures 3 cards still appear with badge
  vm.runInContext(`
    doneMap = {
      'redisc:note:notion:n1': ${now - 10 * dayMs},
      'redisc:note:notion:n2': ${now - 5 * dayMs},
      'redisc:note:notion:n3': ${now - 2 * dayMs},
      'redisc:note:Drive A|2026-12-01': ${now - 8 * dayMs},
      'redisc:note:Drive B|2026-12-02': ${now - 3 * dayMs}
    };
    renderNoteRediscovery();
  `, sandbox);
  const htmlBackfill = getEl('note-rediscovery-body').innerHTML;
  assert.strictEqual((htmlBackfill.match(/class="redisc-card/g) || []).length, 3);
  assert.ok(htmlBackfill.includes('Notion 1'), 'oldest snoozed Notion 1 must backfill first');
  assert.ok(htmlBackfill.includes('Drive A'), 'second oldest Drive A must backfill');
  assert.ok(htmlBackfill.includes('Notion 2'), 'third oldest Notion 2 must backfill');
  assert.strictEqual((htmlBackfill.match(/✓ ทบทวนแล้ว/g) || []).length, 3);

  // Undo creates tombstone
  sandbox.undoSnoozeRediscoveryNote('note:notion:n1');
  assert.strictEqual(sandbox.isNoteSnoozed('note:notion:n1', now), false);
  assert.ok(vm.runInContext(`doneDelMap['redisc:note:notion:n1'] > 0`, sandbox));

  // clearAllRediscoverySnoozes tombstones all remaining redisc: keys
  sandbox.openConfirmDialog = async () => true;
  await sandbox.clearAllRediscoverySnoozes();
  assert.strictEqual(sandbox.getSnoozedRediscCount(), 0);
  assert.strictEqual(getEl('note-redisc-reset-btn').classList.contains('is-hidden'), true);
  assert.ok(vm.runInContext(`doneDelMap['redisc:note:notion:n2'] > 0`, sandbox));
});

test('Biometric unlock: hasDeviceLock, derToP1363Signature, and WebCrypto ECDSA P-256 verification', async () => {
  const { sandbox, localStorage, sessionStorage } = loadFrontendEnv();
  const nodeCrypto = require('crypto');
  const subtle = nodeCrypto.webcrypto.subtle;

  // Biometric-only lock state
  assert.strictEqual(sandbox.hasDeviceLock(), false);
  assert.strictEqual(sandbox.isPinSessionUnlocked(), true);
  localStorage.setItem('sb_biometric_cred_v1', JSON.stringify({ id: 'cred-1', rawId: 'cred-1' }));
  assert.strictEqual(sandbox.hasBiometricLock(), true);
  assert.strictEqual(sandbox.hasDeviceLock(), true);
  assert.strictEqual(sandbox.isPinSessionUnlocked(), false);
  sessionStorage.setItem('sb_pin_unlocked_v1', '1');
  assert.strictEqual(sandbox.isPinSessionUnlocked(), true);

  // Generate real ECDSA P-256 keypair (Node webcrypto returns IEEE P1363 raw 64-byte sig)
  const keyPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spkiBuf = await subtle.exportKey('spki', keyPair.publicKey);
  const spkiB64 = Buffer.from(spkiBuf).toString('base64');

  // Helper to wrap 64-byte IEEE P1363 signature into ASN.1 DER like WebAuthn authenticators produce
  const p1363ToDer = sig64 => {
    const encInt = buf => {
      let i = 0;
      while (i < buf.length - 1 && buf[i] === 0) i++;
      let out = buf.subarray(i);
      if (out[0] & 0x80) out = Buffer.concat([Buffer.from([0x00]), out]);
      return Buffer.concat([Buffer.from([0x02, out.length]), out]);
    };
    const r = encInt(sig64.subarray(0, 32));
    const s = encInt(sig64.subarray(32, 64));
    const body = Buffer.concat([r, s]);
    return Buffer.concat([Buffer.from([0x30, body.length]), body]);
  };

  const challengeBytes = nodeCrypto.randomBytes(32);
  const challengeB64Url = sandbox.bytesToB64Url(new Uint8Array(challengeBytes));
  const origin = 'https://example.github.io';
  const rpIdHash = nodeCrypto.createHash('sha256').update('example.github.io').digest();
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: challengeB64Url, origin }));
  const authData = Buffer.alloc(37);
  rpIdHash.copy(authData, 0);
  authData[32] = 0x05; // UP | UV
  const cdHash = Buffer.from(await subtle.digest('SHA-256', clientDataJSON));
  const signedData = Buffer.concat([authData, cdHash]);
  const rawSig = Buffer.from(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, signedData));
  const derSig = p1363ToDer(rawSig);

  // derToP1363Signature round-trip matches exact rawSig
  const roundTripped = sandbox.derToP1363Signature(new Uint8Array(derSig), 32);
  assert.strictEqual(Buffer.from(roundTripped).toString('hex'), rawSig.toString('hex'));

  const stored = { id: 'cred-1', rawId: 'cred-1', spki: spkiB64, alg: -7, transports: ['internal'] };
  const validAssertion = {
    id: 'cred-1',
    rawId: Buffer.from('cred-1').buffer,
    response: {
      clientDataJSON: clientDataJSON.buffer.slice(clientDataJSON.byteOffset, clientDataJSON.byteOffset + clientDataJSON.byteLength),
      authenticatorData: authData.buffer.slice(authData.byteOffset, authData.byteOffset + authData.byteLength),
      signature: derSig.buffer.slice(derSig.byteOffset, derSig.byteOffset + derSig.byteLength)
    }
  };

  // Valid assertion passes
  const okRes = await sandbox.verifyBiometricAssertion(validAssertion, challengeB64Url, stored, origin);
  assert.strictEqual(okRes.ok, true);

  // Wrong challenge fails
  const badChal = await sandbox.verifyBiometricAssertion(validAssertion, 'different-challenge', stored, origin);
  assert.strictEqual(badChal.ok, false);

  // Wrong origin fails
  const badOrigin = await sandbox.verifyBiometricAssertion(validAssertion, challengeB64Url, stored, 'https://evil.example');
  assert.strictEqual(badOrigin.ok, false);

  // Wrong rpIdHash fails
  const badRpAuth = Buffer.from(authData);
  badRpAuth[0] ^= 0xff;
  const badRpAssertion = {
    id: 'cred-1',
    response: {
      clientDataJSON: validAssertion.response.clientDataJSON,
      authenticatorData: badRpAuth.buffer.slice(badRpAuth.byteOffset, badRpAuth.byteOffset + badRpAuth.byteLength),
      signature: validAssertion.response.signature
    }
  };
  const badRpRes = await sandbox.verifyBiometricAssertion(badRpAssertion, challengeB64Url, stored, origin);
  assert.strictEqual(badRpRes.ok, false);

  // Wrong credential ID fails
  const badId = await sandbox.verifyBiometricAssertion(Object.assign({}, validAssertion, { id: 'other-cred' }), challengeB64Url, stored, origin);
  assert.strictEqual(badId.ok, false);

  // Missing UV flag (UP only = 0x01) fails
  const noUvAuth = Buffer.from(authData);
  noUvAuth[32] = 0x01;
  const noUvAssertion = {
    id: 'cred-1',
    response: {
      clientDataJSON: validAssertion.response.clientDataJSON,
      authenticatorData: noUvAuth.buffer.slice(noUvAuth.byteOffset, noUvAuth.byteOffset + noUvAuth.byteLength),
      signature: validAssertion.response.signature
    }
  };
  const noUvRes = await sandbox.verifyBiometricAssertion(noUvAssertion, challengeB64Url, stored, origin);
  assert.strictEqual(noUvRes.ok, false);

  // Tampered signature fails
  const badSig = Buffer.from(derSig);
  badSig[badSig.length - 1] ^= 0xff;
  const badSigAssertion = {
    id: 'cred-1',
    response: {
      clientDataJSON: validAssertion.response.clientDataJSON,
      authenticatorData: validAssertion.response.authenticatorData,
      signature: badSig.buffer.slice(badSig.byteOffset, badSig.byteOffset + badSig.byteLength)
    }
  };
  const badSigRes = await sandbox.verifyBiometricAssertion(badSigAssertion, challengeB64Url, stored, origin);
  assert.strictEqual(badSigRes.ok, false);

  // RS256 (-257) valid and tampered signatures
  const rsaPair = await subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const rsaSpki = sandbox.bytesToB64(new Uint8Array(await subtle.exportKey('spki', rsaPair.publicKey)));
  const rsaSig = Buffer.from(await subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, rsaPair.privateKey, signedData));
  const rsaStored = { id: 'cred-rsa', rawId: 'cred-rsa', spki: rsaSpki, alg: -257 };
  const rsaAssertion = {
    id: 'cred-rsa',
    response: {
      clientDataJSON: validAssertion.response.clientDataJSON,
      authenticatorData: validAssertion.response.authenticatorData,
      signature: rsaSig.buffer.slice(rsaSig.byteOffset, rsaSig.byteOffset + rsaSig.byteLength)
    }
  };
  assert.strictEqual((await sandbox.verifyBiometricAssertion(rsaAssertion, challengeB64Url, rsaStored, origin)).ok, true);
  const badRsaSig = Buffer.from(rsaSig);
  badRsaSig[0] ^= 0xff;
  const badRsaAssertion = {
    id: 'cred-rsa',
    response: {
      clientDataJSON: validAssertion.response.clientDataJSON,
      authenticatorData: validAssertion.response.authenticatorData,
      signature: badRsaSig.buffer.slice(badRsaSig.byteOffset, badRsaSig.byteOffset + badRsaSig.byteLength)
    }
  };
  assert.strictEqual((await sandbox.verifyBiometricAssertion(badRsaAssertion, challengeB64Url, rsaStored, origin)).ok, false);

  // Unsupported algorithm fails closed when SPKI is present
  const unsupRes = await sandbox.verifyBiometricAssertion(validAssertion, challengeB64Url, { id: 'cred-1', rawId: 'cred-1', spki: spkiB64, alg: -999 }, origin);
  assert.strictEqual(unsupRes.ok, false);

  // Fallback without SPKI still passes when challenge, origin, rpIdHash, and UP/UV are valid
  const fallbackRes = await sandbox.verifyBiometricAssertion(validAssertion, challengeB64Url, { id: 'cred-1', rawId: 'cred-1', spki: '', alg: -7 }, origin);
  assert.strictEqual(fallbackRes.ok, true);
});

test('resolveDesktopShortcut: handles Ctrl/Alt/bare 1-7, Thai keyboard codes, Alt+R, and lock/edit guards', () => {
  const { sandbox } = loadFrontendEnv();
  const res = (e, ctx) => {
    const out = sandbox.resolveDesktopShortcut(e, ctx);
    return out === null ? null : JSON.parse(JSON.stringify(out));
  };
  const openCtx = { unlocked: true, isEditable: false, anyDialogOpen: false, cmdOpen: false };
  const editCtx = { unlocked: true, isEditable: true, anyDialogOpen: false, cmdOpen: false };
  const dlgCtx = { unlocked: true, isEditable: false, anyDialogOpen: true, cmdOpen: false };
  const lockedCtx = { unlocked: false, isEditable: false, anyDialogOpen: false, cmdOpen: false };

  // Locked app ignores all shortcuts
  assert.strictEqual(res({ code: 'KeyK', key: 'k', ctrlKey: true }, lockedCtx), null);
  assert.strictEqual(res({ code: 'Digit1', key: '1', altKey: true }, lockedCtx), null);
  assert.strictEqual(res({ code: 'Digit1', key: '1', ctrlKey: true }, lockedCtx), null);
  assert.strictEqual(res({ code: 'Digit1', key: '1' }, lockedCtx), null);

  // Ctrl+1..7 & Alt+1..7 map to TAB_ORDER[0..6]
  const expectedTabs = ['today', 'clinic', 'system', 'stock', 'mail', 'watchlist', 'note'];
  expectedTabs.forEach((tab, idx) => {
    const n = idx + 1;
    assert.deepStrictEqual(res({ code: `Digit${n}`, key: String(n), ctrlKey: true }, openCtx), { type: 'tab', tab });
    assert.deepStrictEqual(res({ code: `Digit${n}`, key: String(n), altKey: true }, openCtx), { type: 'tab', tab });
    assert.deepStrictEqual(res({ code: `Digit${n}`, key: String(n) }, openCtx), { type: 'tab', tab });
  });

  // Thai Kedmanee layout via e.code
  assert.deepStrictEqual(res({ code: 'Digit3', key: '-', altKey: true }, openCtx), { type: 'tab', tab: 'system' });
  assert.deepStrictEqual(res({ code: 'KeyK', key: 'า', ctrlKey: true }, openCtx), { type: 'cmd_toggle' });
  assert.strictEqual(res({ code: 'KeyN', key: 'ื', altKey: true }, openCtx), null);
  assert.deepStrictEqual(res({ code: 'KeyR', key: 'พ', altKey: true }, openCtx), { type: 'sync_now' });

  // Bare 1-7 ignored while typing, Ctrl+K still works even when editing/dialog open
  assert.strictEqual(res({ code: 'Digit2', key: '2' }, editCtx), null);
  assert.strictEqual(res({ code: 'Digit2', key: '2', altKey: true }, dlgCtx), null);
  assert.deepStrictEqual(res({ code: 'KeyK', key: 'k', ctrlKey: true }, dlgCtx), { type: 'cmd_toggle' });
  assert.deepStrictEqual(res({ key: '/' }, openCtx), { type: 'cmd_open' });
  assert.strictEqual(res({ key: '/' }, editCtx), null);
});

test('Heatmap month labels, clean Today tap-to-detail, and Next Actions-only 3x3 editing', () => {
  const { sandbox, getEl } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      brief_log: [
        { date: '2026-11-30', am_work: 'OPD', am_volume: '20', pm_work: 'PCU', pm_volume: '10', overtime: 'ไม่มี', ot_volume: '0', home_ward: 'N', palliative: 'N' },
        { date: '2027-01-01', am_work: 'Holiday', am_volume: '0', pm_work: 'Holiday', pm_volume: '0', overtime: 'ไม่มี', ot_volume: '0', home_ward: 'N', palliative: 'N' }
      ],
      weekly_living_schedule: [
        { date: '2027-01-02', day_label: 'เสาร์ (2027-01-02)', am_work: 'Holiday', am_volume: '0', pm_work: '-', pm_volume: '0', overtime: 'ไม่มี', ot_volume: '0' }
      ],
      weekly_summary_3x3: {
        week: 'W53',
        bottlenecks: [{ title: 'Bot 1', desc: 'Details' }],
        wins: [{ title: 'Win 1', desc: 'Details' }],
        actions: [{ title: 'First Action', desc: 'Do something concrete' }]
      },
      metadata: {
        current_week_doc_url: 'https://docs.google.com/document/d/week-doc'
      },
      project_board: [
        { proj_id: 'HA-001', name: 'SAR PCT', phase: 'in-progress', due: '2026-11-01', blocker: 'Waiting', doc_url: 'https://docs.google.com/document/d/proj-doc' }
      ],
      stock_master: [
        { ticker: 'AAPL', market: 'US', review_next: '2026-12-01', verdict: 'buy', fair_value: '250', doc_url: 'https://docs.google.com/document/d/stock-doc' }
      ]
    });
    pinMap = { 'system:HA-001': 1700000001000 };
  `, sandbox);

  // Week 0 starts Mon 2026-11-30 (Nov), Week 1 starts Mon 2026-12-07 (Dec) → Nov stub cleared, Dec kept
  const hmHtml = vm.runInContext(`renderClinicHeatmap(DB.brief_log)`, sandbox);
  const monthsMatch = hmHtml.match(/<div class="hm-months">([\s\S]*?)<\/div>/);
  assert.ok(monthsMatch, 'heatmap must include .hm-months container');
  const spans = Array.from(monthsMatch[1].matchAll(/<span>(.*?)<\/span>/g)).map(m => m[1]);
  assert.strictEqual(spans[0], '', '1-week Nov stub at week 0 must be cleared when Dec starts at week 1');
  assert.strictEqual(spans[1], 'ธ.ค.', 'Dec label must appear cleanly at week 1');

  // Today renders clean tap-to-detail cards: no inline edit buttons, no Drive doc links, no removed subtitles
  vm.runInContext(`renderToday();`, sandbox);
  const todayHtml = getEl('today-content').innerHTML;
  assert.ok(!todayHtml.includes('data-edit-type='), 'Today must not render inline data-edit-type buttons');
  assert.ok(!todayHtml.includes('📄 เปิดไฟล์'), 'Today must not link to Weekly Drive doc');
  assert.ok(!todayHtml.includes('docs.google.com/document/d/'), 'Today must not render Drive doc links');
  assert.ok(!todayHtml.includes('รวมอีเมลเร่งด่วน'), 'Today Action Center subtitle must be removed');
  assert.ok(!todayHtml.includes('เข้าถึงโปรเจกต์ หุ้น และโน้ตสำคัญในแตะเดียว'), 'Today Pinned subtitle must be removed');
  assert.ok(todayHtml.includes('class="action-title is-rich"'), 'Today 3x3 action must use is-rich typography class');
  assert.ok(todayHtml.includes('data-card-detail-type="3x3_action" data-card-detail-key="0"'), 'Today 3x3 action must open detail dialog');
  assert.ok(todayHtml.includes('data-card-detail-type="clinic"'), 'Today schedule box must open clinic detail dialog');
  assert.ok(todayHtml.includes('data-card-detail-type="system" data-card-detail-key="HA-001"'), 'Today project row must open system detail dialog');
  assert.ok(todayHtml.includes('data-card-detail-type="stock"'), 'Today due stock row must open stock detail dialog');

  // Detail Dialog supports 3x3_action and shows Edit button without Drive link
  sandbox.openDetailDialog('3x3_action', '0');
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('detail-doc-link').classList.contains('is-hidden'), true);
  assert.ok(getEl('detail-dialog-title').textContent.includes('Next Action #1'));
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('First Action'));

  // Detail Dialog clinic branch falls back cleanly to weekly_living_schedule
  sandbox.openDetailDialog('clinic', '2027-01-02');
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), false);
  assert.ok(getEl('detail-dialog-title').textContent.includes('2027-01-02'));
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('Holiday'));

  // buildDirectEditPayload('3x3') updates Next Actions while preserving existing Bottlenecks and Wins
  getEl('edit-3x3-a0').value = 'Updated Action: New step';
  getEl('edit-3x3-a1').value = '';
  getEl('edit-3x3-a2').value = '';
  const payload = sandbox.buildDirectEditPayload('3x3');
  assert.strictEqual(payload.action, 'capture_weekly_3x3');
  assert.strictEqual(payload.bottlenecks.length, 1);
  assert.strictEqual(payload.bottlenecks[0], 'Bot 1: Details');
  assert.strictEqual(payload.wins.length, 1);
  assert.strictEqual(payload.wins[0], 'Win 1: Details');
  assert.strictEqual(payload.actions.length, 1);
  assert.strictEqual(payload.actions[0], 'Updated Action: New step');

  // applyOptimistic3x3Edit keeps bottlenecks and wins intact
  sandbox.applyOptimistic3x3Edit(payload);
  assert.strictEqual(vm.runInContext('DB.weekly_summary_3x3.bottlenecks[0].title', sandbox), 'Bot 1');
  assert.strictEqual(vm.runInContext('DB.weekly_summary_3x3.wins[0].title', sandbox), 'Win 1');
  assert.strictEqual(vm.runInContext('DB.weekly_summary_3x3.actions[0].title', sandbox), 'Updated Action');

  // Clinic 3x3 renders editable actions
  vm.runInContext(`renderWeekly3x3();`, sandbox);
  const w3Html = getEl('weekly-3x3-body').innerHTML;
  assert.ok(w3Html.includes('data-edit-type="3x3" data-edit-focus="edit-3x3-a0"'), 'Clinic 3x3 action must be directly editable');
});

test('In-place inline editing inside #detail-dialog for 3x3_action, clinic, and system', () => {
  const { sandbox, getEl } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      brief_log: [
        { date: '2027-01-02', am_work: 'OPD', am_volume: '20', pm_work: 'PCU', pm_volume: '12', overtime: 'ไม่มี', ot_volume: '0', home_ward: 'Y', palliative: 'N', issue: 'Slow queue', action: 'Added nurse', link_proj: 'HA-001' }
      ],
      project_board: [
        { proj_id: 'HA-001', name: 'SAR PCT', domain: 'quality', phase: 'in-progress', impact: 'high', due: '2027-02-01', stakeholder: 'Team A', blocker: 'Waiting data', next_action: 'Draft II-8' }
      ],
      weekly_summary_3x3: {
        week: 'W53',
        bottlenecks: [{ title: 'Bot 1', desc: 'Keep me' }],
        wins: [{ title: 'Win 1', desc: 'Keep me too' }],
        actions: [
          { title: 'Action 1', desc: 'Unchanged' },
          { title: 'Action 2', desc: 'Edit me' }
        ]
      }
    });
  `, sandbox);

  // 1) 3x3_action inline edit stays inside #detail-dialog without opening #edit-dialog
  sandbox.openDetailDialog('3x3_action', '1');
  assert.strictEqual(getEl('detail-dialog').open, true);
  assert.strictEqual(getEl('edit-dialog').open, false);
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('detail-save-btn').classList.contains('is-hidden'), true);

  sandbox.editCurrentDetailItem();
  assert.strictEqual(getEl('detail-dialog').open, true);
  assert.strictEqual(getEl('edit-dialog').open, false);
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), true);
  assert.strictEqual(getEl('detail-save-btn').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('detail-cancel-edit-btn').classList.contains('is-hidden'), false);
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('id="det-3x3-text"'));

  getEl('det-3x3-text').value = 'Action 2: Updated inline';
  const aPayload = sandbox.buildDetailInlinePayload({ type: '3x3_action', key: '1' });
  assert.strictEqual(aPayload.action, 'capture_weekly_3x3');
  assert.strictEqual(aPayload.bottlenecks[0], 'Bot 1: Keep me');
  assert.strictEqual(aPayload.wins[0], 'Win 1: Keep me too');
  assert.strictEqual(aPayload.actions[0], 'Action 1: Unchanged');
  assert.strictEqual(aPayload.actions[1], 'Action 2: Updated inline');

  // Cancel returns to View Mode inside the same open #detail-dialog
  sandbox.cancelDetailInlineEdit();
  assert.strictEqual(getEl('detail-dialog').open, true);
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('detail-save-btn').classList.contains('is-hidden'), true);
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('Action 2'));

  // 2) clinic inline edit
  sandbox.openDetailDialog('clinic', '2027-01-02');
  sandbox.editCurrentDetailItem();
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('id="det-clinic-am-vol"'));
  getEl('det-clinic-am-work').value = 'OPD';
  getEl('det-clinic-am-vol').value = '25';
  getEl('det-clinic-pm-work').value = 'PCU';
  getEl('det-clinic-pm-vol').value = '15';
  getEl('det-clinic-ot').value = '';
  getEl('det-clinic-ot-vol').value = '0';
  getEl('det-clinic-hw').checked = true;
  getEl('det-clinic-pal').checked = false;
  getEl('det-clinic-issue').value = 'Busy';
  getEl('det-clinic-action').value = 'OK';
  getEl('det-clinic-proj').value = 'HA-001';
  const cPayload = sandbox.buildDetailInlinePayload({ type: 'clinic', key: '2027-01-02' });
  assert.strictEqual(cPayload.action, 'capture_clinic');
  assert.strictEqual(cPayload.replace, true);
  assert.strictEqual(cPayload.am_volume, '25');
  assert.strictEqual(cPayload.home_ward, 'Y');

  // 3) system inline edit
  sandbox.openDetailDialog('system', 'HA-001');
  sandbox.editCurrentDetailItem();
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('id="det-proj-next"'));
  getEl('det-proj-name').value = 'SAR PCT Revised';
  getEl('det-proj-phase').value = 'review';
  getEl('det-proj-impact').value = 'high';
  getEl('det-proj-domain').value = 'quality';
  getEl('det-proj-due').value = '2027-02-15';
  getEl('det-proj-stakeholder').value = 'Team A';
  getEl('det-proj-blocker').value = '';
  getEl('det-proj-next').value = 'Submit report';
  const sPayload = sandbox.buildDetailInlinePayload({ type: 'system', key: 'HA-001' });
  assert.strictEqual(sPayload.action, 'capture_project');
  assert.strictEqual(sPayload.proj_id, 'HA-001');
  assert.strictEqual(sPayload.name, 'SAR PCT Revised');
  assert.strictEqual(sPayload.blocker, '');
  assert.strictEqual(sPayload.next_action, 'Submit report');
});

test('v9.24.3 UI polish: no 3x3 edit buttons, single-item 3x3 edit, clean System detail card, and keyboard viewport assist', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('id="edit-3x3-btn"'), 'index.html must not contain #edit-3x3-btn');
  assert.ok(indexHtml.includes('interactive-widget=resizes-content'), 'viewport meta must include interactive-widget=resizes-content');
  assert.ok(indexHtml.includes('id="edit-3x3-group-title"') && indexHtml.includes('id="edit-3x3-hint"'), '#edit-pane-3x3 must have dynamic title/hint IDs');

  const { sandbox, getEl } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      weekly_summary_3x3: {
        week: 'W53',
        bottlenecks: [{ title: 'Bot 1', desc: 'Keep bot' }],
        wins: [{ title: 'Win 1', desc: 'Keep win' }],
        actions: [
          { title: 'Action 0', desc: 'First' },
          { title: 'Action 1', desc: 'Second' },
          { title: 'Action 2', desc: 'Third' }
        ]
      },
      project_board: [
        { proj_id: 'HA-001', name: 'SAR PCT', domain: 'quality', phase: 'in-progress', impact: 'high', due: '2027-02-01', last_update: '2027-01-01', stakeholder: 'Team A', blocker: 'Waiting data', next_action: 'Draft II-8', doc_url: 'https://docs.google.com/document/d/p1' }
      ],
      stock_master: [
        { ticker: 'AAPL', market: 'US', review_next: '2026-12-01', verdict: 'buy', fair_value: '250', doc_url: 'https://docs.google.com/document/d/s1' }
      ]
    });
  `, sandbox);

  // 1) Clinic 3x3 list has directly editable text and NO .act-3x3-edit-btn
  vm.runInContext('renderWeekly3x3();', sandbox);
  const w3Html = getEl('weekly-3x3-body').innerHTML;
  assert.ok(w3Html.includes('data-edit-type="3x3" data-edit-focus="edit-3x3-a1"'));
  assert.ok(!w3Html.includes('act-3x3-edit-btn'), 'Clinic 3x3 must not render per-item edit button');

  // 2) openEdit3x3Dialog('edit-3x3-a1') shows ONLY item #2 and merges ONLY index 1
  sandbox.openEdit3x3Dialog('edit-3x3-a1');
  assert.strictEqual(getEl('edit-3x3-a0').classList.contains('is-hidden'), true);
  assert.strictEqual(getEl('edit-3x3-a1').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('edit-3x3-a2').classList.contains('is-hidden'), true);
  assert.ok(getEl('edit-dialog-title').textContent.includes('#2'));
  getEl('edit-3x3-a1').value = 'Action 1: Edited solo';
  const soloPayload = sandbox.buildDirectEditPayload('3x3');
  assert.strictEqual(soloPayload.bottlenecks[0], 'Bot 1: Keep bot');
  assert.strictEqual(soloPayload.wins[0], 'Win 1: Keep win');
  assert.strictEqual(soloPayload.actions[0], 'Action 0: First');
  assert.strictEqual(soloPayload.actions[1], 'Action 1: Edited solo');
  assert.strictEqual(soloPayload.actions[2], 'Action 2: Third');

  // 3) openEdit3x3Dialog() with no arg shows all 3 textareas again
  sandbox.openEdit3x3Dialog();
  assert.strictEqual(getEl('edit-3x3-a0').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('edit-3x3-a1').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('edit-3x3-a2').classList.contains('is-hidden'), false);

  // 4) System card detail view is decluttered & keeps Edit as sole primary button
  sandbox.openDetailDialog('system', 'HA-001');
  const sysHtml = getEl('detail-dialog-body').innerHTML;
  assert.ok(sysHtml.includes('class="det-badges"'));
  assert.ok(sysHtml.includes('det-section is-primary') && sysHtml.includes('Draft II-8'));
  assert.ok(sysHtml.includes('det-section is-danger') && sysHtml.includes('Waiting data'));
  assert.ok(!sysHtml.includes('Notes 0 ไฟล์'), 'zero counts must be omitted from compact meta line');
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('detail-doc-link').classList.contains('primary'), false, 'doc link must be secondary on editable items');

  // Stock card (read-only) promotes doc link to primary
  sandbox.openDetailDialog('stock', 'AAPL');
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), true);
  assert.strictEqual(getEl('detail-doc-link').classList.contains('primary'), true, 'doc link must be primary on read-only stock items');

  // 5) syncKeyboardViewportState toggles kb-open & CSS custom properties
  const cssVars = {};
  vm.runInContext(`
    document.documentElement.style.setProperty = function(k, v) { this[k] = v; };
    window.innerHeight = 840;
    window.visualViewport = { height: 420, offsetTop: 0, addEventListener: () => {} };
  `, sandbox);
  const openRes = sandbox.syncKeyboardViewportState();
  assert.strictEqual(openRes, true);
  assert.strictEqual(vm.runInContext('document.documentElement.classList.contains("kb-open")', sandbox), true);
  assert.strictEqual(vm.runInContext('document.documentElement.style["--vvh"]', sandbox), '420px');
  assert.strictEqual(vm.runInContext('document.documentElement.style["--kb-inset"]', sandbox), '420px');

  vm.runInContext(`window.visualViewport = { height: 840, offsetTop: 0, addEventListener: () => {} };`, sandbox);
  const closedRes = sandbox.syncKeyboardViewportState();
  assert.strictEqual(closedRes, false);
  assert.strictEqual(vm.runInContext('document.documentElement.classList.contains("kb-open")', sandbox), false);
  assert.strictEqual(vm.runInContext('document.documentElement.style["--kb-inset"]', sandbox), '0px');
  void cssVars;
});

test('v9.24.4 UI polish & Note descriptions: Brief Log/System cleanup, no duplicate Notion tag, inline edit & v6.7.0 fallback', async () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const briefCardStart = indexHtml.indexOf('id="clinic-log-card"');
  const briefCardSlice = indexHtml.slice(briefCardStart, indexHtml.indexOf('id="clinic-filter-drawer"'));
  assert.ok(!briefCardSlice.includes('openEditClinicDialog()'), 'Brief Log header must not contain add button');
  assert.ok(!briefCardSlice.includes('exportClinicCsv()'), 'Brief Log header must not contain CSV button');
  assert.ok(!briefCardSlice.includes('printClinicReport()'), 'Brief Log header must not contain Print button');
  assert.ok(briefCardSlice.includes('id="clinic-filter-btn"'), 'Brief Log header must keep filter button');
  assert.ok(indexHtml.includes('Second Brain v9.26.0'), 'footer must show v9.26.0');
  assert.ok(indexHtml.includes('id="theme-seg"') && indexHtml.includes("setThemePreference('system')"), 'mascot popup must include 3-state system theme control');
  const cssText = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const toastBlock = cssText.slice(cssText.indexOf('.toast {'), cssText.indexOf('/* Native Sync Diagnostics Dialog'));
  assert.ok(!toastBlock.includes('left: 50%'), 'toast must not use left: 50% which caps shrink-to-fit width at 50vw on mobile');
  assert.ok(toastBlock.includes('border-radius: 14px') && toastBlock.includes('border-radius: 16px'), 'toast must use clean snackbar border-radius');
  assert.ok(cssText.includes('.mp-theme-seg') && cssText.includes('minmax(52px, 1fr)'), 'mascot popup must style 3-state theme control and 3-column quick links');

  const { sandbox, getEl, localStorage } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      brief_log: [
        { date: '2027-01-02', am_work: 'OPD', am_volume: '18', pm_work: 'PCU', pm_volume: '10', overtime: 'ไม่มี', ot_volume: '0', issue: 'Long wait', action: 'Added flow', link_proj: 'HA-001', doc_url: 'https://docs.google.com/document/d/c1' }
      ],
      project_board: [
        { proj_id: 'HA-001', name: 'SAR PCT', domain: 'quality', phase: 'in-progress', impact: 'high', due: '2027-02-01', stakeholder: 'Team A', blocker: '-', next_action: 'Draft II-8', doc_url: 'https://docs.google.com/document/d/p1' }
      ],
      note_inbox: [
        { captured: '2026-12-20', source_file: 'NRP.pdf', origin: 'lecture', topic: 'Existing Drive summary', processed: 'Y', links_to: 'PED', doc_url: 'https://drive.google.com/file/d/nrp/view' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        { id: 'med-bare', title: 'Hypertension Note', collection: 'Medical knowledge', category: 'MED', tags: ['MED'], notion_url: 'https://www.notion.so/htn', last_edited_time: '2026-12-28T00:00:00Z' }
      ]
    });
    noteSummariesMap = {};
    noteSummariesDirty = false;
  `, sandbox);

  // Brief Log mobile & desktop rows tap-to-detail without edit/view/doc buttons
  vm.runInContext(`document.body.classList.add('mode-mobile'); renderClinicList();`, sandbox);
  const clinicMob = getEl('clinic-mobile').innerHTML;
  assert.ok(clinicMob.includes('data-card-detail-type="clinic" data-card-detail-key="2027-01-02"'));
  assert.ok(clinicMob.includes('proj-jump-btn'), 'must keep link_proj jump tag');
  assert.ok(clinicMob.includes('vol-badge is-editable'), 'must keep volume stepper badge');
  assert.ok(!clinicMob.includes('✏️ แก้ไข') && !clinicMob.includes('👁️ ดูเต็ม') && !clinicMob.includes('📄 เปิดบันทึก'));

  vm.runInContext(`document.body.classList.remove('mode-mobile'); renderClinicList();`, sandbox);
  const clinicTbl = getEl('clinic-tbody').innerHTML;
  assert.ok(clinicTbl.includes('data-card-detail-type="clinic" data-card-detail-key="2027-01-02"'));
  assert.ok(!clinicTbl.includes('title="แก้ไขรายการนี้"') && !clinicTbl.includes('data-detail-type="clinic"') && !clinicTbl.includes('📄'));

  // System Board mobile, kanban, and desktop remove data-edit-type="system" while keeping backlinks & doc links
  vm.runInContext(`systemViewMode = 'list'; document.body.classList.add('mode-mobile'); renderSystemList();`, sandbox);
  const sysMob = getEl('system-mobile').innerHTML;
  assert.ok(!sysMob.includes('data-edit-type="system"'));
  assert.ok(sysMob.includes('backlink-btn') && sysMob.includes('📄 เปิดเอกสาร'));

  vm.runInContext(`document.body.classList.remove('mode-mobile'); renderSystemList();`, sandbox);
  const sysTbl = getEl('system-tbody').innerHTML;
  assert.ok(!sysTbl.includes('data-edit-type="system"'));
  assert.ok(sysTbl.includes('backlink-btn') && sysTbl.includes('📄 เปิด'));

  vm.runInContext(`systemViewMode = 'kanban'; renderSystemList();`, sandbox);
  const sysKanban = getEl('system-kanban').innerHTML;
  assert.ok(!sysKanban.includes('data-edit-type="system"'));
  assert.ok(sysKanban.includes('backlink-btn') && sysKanban.includes('📄'));

  // Notion item with only bare category tag does NOT duplicate 'MED' as summary
  const bareNote = JSON.parse(JSON.stringify(sandbox.getUnifiedNotes().find(n => n.id === 'med-bare')));
  assert.strictEqual(bareNote.subtitle, '');
  assert.strictEqual(bareNote.topic, '');

  // Opening Note detail shows placeholder, promotes doc link to primary, and allows inline edit
  sandbox.openDetailDialog('note', 'note:notion:med-bare');
  assert.strictEqual(getEl('detail-edit-btn').classList.contains('is-hidden'), false);
  assert.strictEqual(getEl('detail-edit-btn').textContent, '✏️ เพิ่มคำอธิบาย');
  assert.strictEqual(getEl('detail-doc-link').classList.contains('primary'), true);
  assert.strictEqual(getEl('detail-doc-link').textContent, '📓 เปิดใน Notion');
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('det-note-placeholder'));

  // Inline save with legacy v6.7.0 server error falls back gracefully while saving locally
  sandbox.editCurrentDetailItem();
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('id="det-note-summary"'));
  getEl('det-note-summary').value = 'Target BP < 130/80 in high-risk CKD';
  vm.runInContext(`
    captureCfg = { url: 'https://script.google.com/macros/s/test/exec', token: 'tok' };
    navigator.onLine = true;
    globalThis._origPost = postToCaptureEndpoint;
    postToCaptureEndpoint = async () => { throw new Error('ไม่รู้จัก action: save_note_summary'); };
  `, sandbox);
  await sandbox.submitDetailInlineEdit();
  assert.strictEqual(getEl('detail-dialog').open, false);
  assert.ok(getEl('toast').textContent.includes('Code.gs v6.8.0'));
  assert.strictEqual(sandbox.getNoteSummary('note:notion:med-bare'), 'Target BP < 130/80 in high-risk CKD');
  assert.strictEqual(JSON.parse(localStorage.getItem('sb_note_summaries_v1'))['note:notion:med-bare'].text, 'Target BP < 130/80 in high-risk CKD');

  // getUnifiedNotes reflects custom summary and includes it in _q search index
  const updatedNote = JSON.parse(JSON.stringify(sandbox.getUnifiedNotes().find(n => n.id === 'med-bare')));
  assert.strictEqual(updatedNote.subtitle, 'Target BP < 130/80 in high-risk CKD');
  assert.ok(updatedNote._q.includes('ckd'));
  assert.strictEqual(vm.runInContext('noteSummariesDirty', sandbox), true);

  // Re-opening shows edit label & custom summary
  sandbox.openDetailDialog('note', 'note:notion:med-bare');
  assert.strictEqual(getEl('detail-edit-btn').textContent, '✏️ แก้คำอธิบาย');
  assert.ok(getEl('detail-dialog-body').innerHTML.includes('Target BP &lt; 130/80 in high-risk CKD'));

  // 3-state theme preference: System (follows OS), Dark, Light, and back to System
  vm.runInContext(`
    globalThis._mockMeta = { content: 'light dark' };
    globalThis._osDark = false;
    var _origQS = document.querySelector;
    document.querySelector = sel => sel === 'meta[name="color-scheme"]' ? globalThis._mockMeta : _origQS(sel);
    window.matchMedia = q => ({ matches: q.includes('dark') ? globalThis._osDark : false, addEventListener: () => {} });
    const makeOpt = opt => {
      const a = { 'data-theme-opt': opt, 'aria-checked': 'false' };
      return {
        getAttribute: k => a[k] ?? null,
        setAttribute: (k, v) => { a[k] = String(v); },
        classList: { _s: new Set(), toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); } }
      };
    };
    globalThis._tOpts = [makeOpt('light'), makeOpt('dark'), makeOpt('system')];
    document.getElementById('theme-seg').querySelectorAll = () => globalThis._tOpts;
  `, sandbox);

  sandbox.syncThemeUi();
  assert.strictEqual(sandbox.getThemePreference(), 'system');
  assert.strictEqual(sandbox.getEffectiveScheme(), 'light');
  assert.strictEqual(getEl('mp-theme-hint').textContent, 'ตามระบบ (สว่าง)');
  assert.strictEqual(vm.runInContext('_tOpts[2].getAttribute("aria-checked")', sandbox), 'true');

  // OS switches to dark while in system mode -> effective scheme & hint update automatically
  vm.runInContext('_osDark = true; syncThemeUi();', sandbox);
  assert.strictEqual(sandbox.getThemePreference(), 'system');
  assert.strictEqual(sandbox.getEffectiveScheme(), 'dark');
  assert.strictEqual(getEl('mp-theme-hint').textContent, 'ตามระบบ (มืด)');

  // Explicitly pin Light -> stays light even when OS is dark
  sandbox.setThemePreference('light');
  assert.strictEqual(vm.runInContext('_mockMeta.content', sandbox), 'light');
  assert.strictEqual(localStorage.getItem('color-scheme'), 'light');
  assert.strictEqual(sandbox.getEffectiveScheme(), 'light');
  assert.strictEqual(getEl('mp-theme-hint').textContent, 'สว่างตลอด');
  assert.strictEqual(vm.runInContext('_tOpts[0].getAttribute("aria-checked")', sandbox), 'true');

  // Explicitly pin Dark
  sandbox.setThemePreference('dark');
  assert.strictEqual(vm.runInContext('_mockMeta.content', sandbox), 'dark');
  assert.strictEqual(localStorage.getItem('color-scheme'), 'dark');
  assert.strictEqual(getEl('mp-theme-hint').textContent, 'มืดตลอด');
  assert.strictEqual(vm.runInContext('_tOpts[1].getAttribute("aria-checked")', sandbox), 'true');

  // Return to System -> removes localStorage override and sets meta to 'light dark'
  sandbox.setThemePreference('system');
  assert.strictEqual(vm.runInContext('_mockMeta.content', sandbox), 'light dark');
  assert.strictEqual(localStorage.getItem('color-scheme'), null);
  assert.strictEqual(sandbox.getThemePreference(), 'system');
  assert.strictEqual(getEl('mp-theme-hint').textContent, 'ตามระบบ (มืด)');
});

test('Phase 1 (v9.25.0): security escaping, URL allowlists, auth/pairing, concurrency, UI fixes, CSS checks, and memoization', async () => {
  const cssText = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!cssText.includes('var(--card)'), 'undefined var(--card) must be replaced with var(--surface-solid)');
  assert.ok(cssText.includes('body.mode-desktop .table-wrap.is-hidden'), 'desktop table-wrap must honor .is-hidden');
  assert.ok(cssText.includes(':root:not(:has(> head > meta[name="color-scheme"][content="light"]))'), 'dark .live-pill media query must respect explicit light override');

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('<meta name="referrer" content="no-referrer">'));

  const { sandbox, getEl, localStorage } = loadFrontendEnv();

  // URL validators
  assert.strictEqual(sandbox.safeUrl('https://example.com/path'), 'https://example.com/path');
  assert.strictEqual(sandbox.safeUrl('javascript:alert(1)'), '');
  assert.strictEqual(sandbox.safeUrl('https://example.com/\nfoo'), '');
  assert.strictEqual(sandbox.safeGoogleUrl('https://docs.google.com/document/d/abc'), 'https://docs.google.com/document/d/abc');
  assert.strictEqual(sandbox.safeGoogleUrl('https://evil.example/docs'), '');
  assert.strictEqual(sandbox.safeGmailUrl('https://mail.google.com/mail/u/0/#inbox'), 'https://mail.google.com/mail/u/0/#inbox');
  assert.strictEqual(sandbox.safeGmailUrl('https://evil.example/mail'), '');

  // applyPrivateMetadataUi sanitizes non-Google URLs
  vm.runInContext(`
    DB = { metadata: { owner: 'Doc', links: { weekly_folder: 'https://evil.example/x', master_doc: 'https://docs.google.com/document/d/ok' } } };
    applyPrivateMetadataUi();
  `, sandbox);
  assert.strictEqual(getEl('mp-link-weekly').href, '#');
  assert.strictEqual(getEl('mp-link-weekly').classList.contains('is-hidden'), true);
  assert.strictEqual(getEl('mp-link-master').href, 'https://docs.google.com/document/d/ok');

  // XSS escaping in openSyncDialog, renderWatchlistChrome, renderPriceBannerHtml, renderToday, formatLivePrice
  assert.strictEqual(sandbox.formatLivePrice(123.45, 'usd<script>'), '123.45 USDSCRIP');
  vm.runInContext(`
    DB = normalizeDbClient({
      metadata: {
        last_updated: '2027-01-01 10:00',
        sync: {
          counts: { brief_log: '<img src=x onerror=1>', project_board: 2 },
          price_sync: { ok: '<svg>', total: '10', failed: 1, updated_at: '2027-01-01', failed_items: [{ ticker: 'AAPL', error: 'err', tried: 'not-an-array' }] }
        }
      },
      watchlist: [{ ticker: 'NVDA', market: '<img src=x onerror=2>', score: '9', status: 'pending', level: 'high' }],
      stock_master: [{ ticker: 'MSFT', market: 'US', price_live: 400, price_live_currency: 'USD<b>', entry_zone: '390-410', fair_value: '500', verdict: 'buy' }]
    });
    openSyncDialog();
    renderWatchlistChrome();
    renderPriceBannerHtml('stock-price-banner');
    renderToday();
  `, sandbox);
  assert.ok(!getEl('sync-dialog-body').innerHTML.includes('<img src=x'));
  assert.ok(!getEl('sync-dialog-body').innerHTML.includes('<svg>'));
  assert.ok(!getEl('kpi-watchlist').innerHTML.includes('<img src=x'));
  assert.ok(!getEl('stock-price-banner').innerHTML.includes('<svg>'));
  assert.ok(!getEl('today-content').innerHTML.includes('USD<b>'));

  // parsePriceRange ignores (FY26E) and (+15%)
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.parsePriceRange('120-140 (FY26E, +15%)'))), { lo: 120, hi: 140, mid: 130 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.parsePriceRange('THB 50.5 FY2027E'))), { lo: 50.5, hi: 50.5, mid: 50.5 });

  // renderStockChrome non-negative Other count
  vm.runInContext(`
    DB.stock_master = [
      { ticker: 'AAPL', market: 'US / NASDAQ', status: 'active', verdict: 'buy', conviction: 'high' },
      { ticker: 'BDMS', market: 'SET', status: 'active', verdict: 'watch', conviction: 'med' },
      { ticker: 'DR01', market: 'DR / Vietnam', status: 'active', verdict: 'watch', conviction: 'med' }
    ];
    renderStockChrome();
  `, sandbox);
  assert.ok(getEl('kpi-stock').innerHTML.includes('US 1 • TH 1'));
  assert.ok(getEl('kpi-stock').innerHTML.includes('DR / ETF อื่นๆ 1 ตัว'));

  // Thai Kedmanee Digit2 ('/') switches to clinic tab; bare '/' opens cmd palette
  const openCtx = { unlocked: true, isEditable: false, anyDialogOpen: false, cmdOpen: false };
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.resolveDesktopShortcut({ code: 'Digit2', key: '/' }, openCtx))), { type: 'tab', tab: 'clinic' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.resolveDesktopShortcut({ key: '/' }, openCtx))), { type: 'cmd_open' });

  // Notes setNoteSource('') clears __PINNED__
  vm.runInContext(`state.note.source = 'notion'; state.note.chip = '__PINNED__'; setNoteSource('');`, sandbox);
  assert.strictEqual(vm.runInContext('state.note.chip', sandbox), '');

  // Clinic __OT__ excludes overtime === '-'
  vm.runInContext(`
    clinicPeriod = 'all';
    state.clinic.chip = '__OT__';
    DB.brief_log = [
      { date: '2027-01-01', overtime: '-', ot_volume: '0', _q: '' },
      { date: '2027-01-02', overtime: 'SMC', ot_volume: '5', _q: '' }
    ];
  `, sandbox);
  assert.strictEqual(vm.runInContext('getFilteredClinicLogs().filtered.length', sandbox), 1);

  // resetFilters restores DEFAULT_SORTS
  vm.runInContext(`state.stock.sortKey = 'ticker'; state.stock.sortDir = 'asc'; resetFilters('stock');`, sandbox);
  assert.strictEqual(vm.runInContext('state.stock.sortKey', sandbox), 'date_reviewed');
  assert.strictEqual(vm.runInContext('state.stock.sortDir', sandbox), 'desc');

  // Heatmap skips non-ISO dates and preserves selecting an empty past day
  vm.runInContext(`
    const d0 = getTodayBangkokIso();
    selectedHeatmapDate = '2027-01-01';
    globalThis._hmOut = renderClinicHeatmap([
      { date: 'invalid-date', am_volume: '10' },
      { date: d0, am_volume: '5', pm_volume: '5', ot_volume: '0' }
    ]);
  `, sandbox);
  assert.ok(!vm.runInContext('_hmOut', sandbox).includes('invalid-date'));
  assert.strictEqual(vm.runInContext('selectedHeatmapDate', sandbox), '2027-01-01');

  // CSV formula neutralization
  let capturedCsv = '';
  vm.runInContext(`
    globalThis._origCreateObj = URL.createObjectURL;
    globalThis._origBlob = globalThis.Blob;
    globalThis._origCreateEl = document.createElement;
    document.createElement = () => ({ href: '', download: '', click() {} });
    globalThis.Blob = class MockBlob { constructor(parts) { globalThis._csvParts = parts; } };
    URL.createObjectURL = () => 'blob:mock';
    URL.revokeObjectURL = () => {};
    state.clinic.chip = '';
    DB.brief_log = [{ date: '2027-01-02', am_work: '=SUM(A1:A2)', pm_work: '+cmd', overtime: '-1', issue: '@risk', action: 'ok' }];
    exportClinicCsv();
    document.createElement = globalThis._origCreateEl;
    globalThis.Blob = globalThis._origBlob;
    URL.createObjectURL = globalThis._origCreateObj;
  `, sandbox);
  capturedCsv = vm.runInContext('String(globalThis._csvParts[0])', sandbox);
  assert.ok(capturedCsv.includes('"\'=SUM(A1:A2)"'));
  assert.ok(capturedCsv.includes('"\'+cmd"'));
  assert.ok(capturedCsv.includes('"\'-1"'));
  assert.ok(capturedCsv.includes('"\'@risk"'));

  // getUnifiedNotes memoization hit + invalidation on setLocalNoteSummary
  vm.runInContext(`
    DB.note_inbox = [{ captured: '2027-01-01', source_file: 'A.pdf', topic: 'T', links_to: 'MED' }];
    NOTION_INDEX = normalizeNotionIndex({ generated_at: '2027-01-01T00:00:00Z', items: [] });
    globalThis._u1 = getUnifiedNotes();
    globalThis._u2 = getUnifiedNotes();
  `, sandbox);
  assert.strictEqual(vm.runInContext('_u1 === _u2', sandbox), true);
  vm.runInContext(`setLocalNoteSummary('note:drive:A.pdf', 'New summary'); globalThis._u3 = getUnifiedNotes();`, sandbox);
  assert.strictEqual(vm.runInContext('_u1 === _u3', sandbox), false);

  // #pair= rejected & #server= mismatch reveals URL input and wipes token
  vm.runInContext(`
    captureCfg = { url: 'https://script.google.com/macros/s/OLD/exec', token: 'sess_old' };
    localStorage.setItem('sb_api_url_v1', captureCfg.url);
    window.location.hash = '#pair=' + utf8ToB64Url(JSON.stringify({ u: 'https://script.google.com/macros/s/NEW/exec', t: 'tok' }));
  `, sandbox);
  const pairRes = await sandbox.handlePairingHash();
  assert.strictEqual(pairRes, false);
  assert.ok(getEl('auth-status').textContent.includes('#pair='));

  vm.runInContext(`
    window.location.hash = '#server=' + utf8ToB64Url('https://script.google.com/macros/s/OTHER/exec');
  `, sandbox);
  const srvRes = await sandbox.handlePairingHash();
  assert.strictEqual(srvRes, true);
  assert.strictEqual(vm.runInContext('captureCfg.token', sandbox), '');
  assert.strictEqual(getEl('auth-login-url-wrap').style.display, '');
  assert.strictEqual(getEl('auth-login-url').value, 'https://script.google.com/macros/s/OTHER/exec');

  // showAuthGate closes open <dialog>
  vm.runInContext(`const d = document.getElementById('sync-dialog'); d.open = true; showAuthGate('login');`, sandbox);
  assert.strictEqual(getEl('sync-dialog').open, false);

  // initDialogDismiss forwards { alreadyClosed: true } on native close event
  const dlgCloseCalls = [];
  const fakeDlg = {
    _ls: {},
    _closingViaApp: false,
    addEventListener(ev, fn) { this._ls[ev] = fn; },
    close() {}
  };
  sandbox.initDialogDismiss(fakeDlg, opts => dlgCloseCalls.push(opts));
  fakeDlg._ls.close();
  assert.strictEqual(dlgCloseCalls.length, 1);
  assert.strictEqual(dlgCloseCalls[0].alreadyClosed, true);
  fakeDlg._closingViaApp = true;
  fakeDlg._ls.close();
  assert.strictEqual(dlgCloseCalls.length, 1);
  assert.strictEqual(fakeDlg._closingViaApp, false);

  // syncMarksWithCloud does not overwrite token via saveCaptureCfg and coalesces concurrent calls
  localStorage.setItem('sb_capture_cfg_v1', JSON.stringify({ url: 'https://script.google.com/macros/s/TEST/exec', token: 'saved_tok' }));
  vm.runInContext(`
    captureCfg = { url: 'https://script.google.com/macros/s/TEST/exec', token: 'mem_tok' };
    globalThis._marksCalls = 0;
    postToCaptureEndpoint = () => {
      globalThis._marksCalls++;
      return new Promise(r => { globalThis._resolveMarks = r; });
    };
  `, sandbox);
  const p1 = sandbox.syncMarksWithCloud('merge', { silent: false });
  const p2 = sandbox.syncMarksWithCloud('merge', { silent: false });
  assert.strictEqual(vm.runInContext('_marksCalls', sandbox), 1);
  vm.runInContext('globalThis._resolveMarks({ ok: true, marks: { done: {}, done_del: {}, pin: {}, pin_del: {} } });', sandbox);
  await Promise.all([p1, p2]);
  assert.strictEqual(JSON.parse(localStorage.getItem('sb_capture_cfg_v1')).token, 'saved_tok');
  assert.strictEqual(vm.runInContext('_marksCalls', sandbox), 1);

  // flushCaptureQueue mutex & preserves items enqueued mid-flush
  vm.runInContext(`
    captureQueue = [{ action: 'capture_note', title: 'first' }];
    globalThis._qSent = [];
    postToCaptureEndpoint = payload => {
      globalThis._qSent.push(payload.title);
      if (payload.title === 'first') {
        captureQueue.push({ action: 'capture_note', title: 'second' });
        return new Promise(r => { globalThis._resolveQFirst = r; });
      }
      return Promise.resolve({ ok: true });
    };
  `, sandbox);
  const fq1 = sandbox.flushCaptureQueue({ silentEmpty: true });
  const fq2 = sandbox.flushCaptureQueue({ silentEmpty: true });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('_qSent', sandbox))), ['first']);
  vm.runInContext('globalThis._resolveQFirst({ ok: true });', sandbox);
  await Promise.all([fq1, fq2]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('_qSent', sandbox))), ['first', 'second']);
  assert.strictEqual(vm.runInContext('captureQueue.length', sandbox), 0);

  // syncData sets notionChanged === false when generated_at is unchanged
  vm.runInContext(`
    _appUnlocked = true;
    sessionStorage.setItem(SB_PIN_UNLOCKED_KEY, '1');
    lastSyncSource = 'live';
    NOTION_INDEX = normalizeNotionIndex({ generated_at: '2027-01-01T00:00:00.000Z', items: [{ id: 'n1', title: 'N1', collection: 'Inbox' }] });
    DB = normalizeDbClient({ metadata: { last_updated: getTodayBangkokIso() + ' 10:00' } });
    postToCaptureEndpoint = async () => ({
      ok: true,
      unchanged: true,
      notion_index: { generated_at: '2027-01-01T00:00:00.000Z', items: [{ id: 'n1', title: 'N1', collection: 'Inbox' }] }
    });
  `, sandbox);
  await sandbox.syncData(false);
  assert.ok(getEl('toast').textContent.includes('ข้อมูลล่าสุดแล้ว'), 'actual toast: ' + getEl('toast').textContent);
});

test('Level 1 PDF Flow (v9.26.0): NotebookLM 30-day batch queue, Inbox pending banner, and 05_Reference Drive link', async () => {
  const { sandbox, getEl } = loadFrontendEnv();
  const today = sandbox.getTodayBangkokIso();
  const makeDateDaysAgo = days => {
    const p = today.split('-').map(Number);
    const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]) - days * 86400000);
    const pad = n => (n < 10 ? '0' + n : String(n));
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  };
  const recentDate = makeDateDaysAgo(3);
  const oldDate = makeDateDaysAgo(45);

  vm.runInContext(`
    DB = normalizeDbClient({
      metadata: {
        last_updated: '${today} 10:00',
        links: {
          index_folder: 'https://drive.google.com/drive/folders/INDEX1',
          reference_folder: 'https://drive.google.com/drive/folders/REF1',
          inbox_folder: 'https://drive.google.com/drive/folders/INBOX1'
        },
        inbox_pending: { count: 0, folder_url: 'https://drive.google.com/drive/folders/INBOX1', sample: [] }
      },
      note_inbox: [
        { captured: '${recentDate}', source_file: 'HTN_Guideline.pdf', origin: 'literature', topic: '-', processed: 'Y', links_to: 'Medical guideline', doc_url: 'https://drive.google.com/file/d/pdf1/view?usp=drivesdk', mime_type: 'application/pdf', auto_indexed: true, in_reference: true },
        { captured: '${recentDate}', source_file: 'ENT_Note.pdf', origin: 'notability', topic: '-', processed: 'Y', links_to: 'ENT', doc_url: 'https://drive.google.com/file/d/pdf2/view?usp=drivesdk', mime_type: 'application/pdf', auto_indexed: true, in_reference: true },
        { captured: '${recentDate}', source_file: 'Old_Slip.pdf', origin: 'pdf', topic: '-', processed: 'Y', links_to: '99_Archive', doc_url: 'https://drive.google.com/file/d/pdf3/view?usp=drivesdk', mime_type: 'application/pdf' },
        { captured: '${oldDate}', source_file: 'Legacy_CPG.pdf', origin: 'literature', topic: '-', processed: 'Y', links_to: 'Medical guideline', doc_url: 'https://drive.google.com/file/d/pdf4/view?usp=drivesdk', mime_type: 'application/pdf' },
        { captured: '${recentDate}', source_file: 'Meeting_Doc', origin: 'meeting', topic: '-', processed: 'Y', links_to: 'Fammed knowledge', doc_url: 'https://docs.google.com/document/d/doc1/edit', mime_type: 'application/vnd.google-apps.document' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '${today}T00:00:00.000Z',
      items: [{ id: 'n-med-1', title: 'HTN Notion Summary.pdf', collection: 'Medical knowledge', category: 'MED', notion_url: 'https://www.notion.so/nmed1' }]
    });
    invalidateUnifiedNotesCache();
  `, sandbox);

  // Inbox Zero keeps #note-inbox-banner hidden and shows Inbox Zero subtitle in KPI
  sandbox.renderNote();
  assert.ok(getEl('note-inbox-banner').classList.contains('is-hidden'), 'banner must hide at Inbox Zero');
  assert.ok(getEl('kpi-note').innerHTML.includes('Inbox Zero'));

  // Only recent non-archived Drive PDFs are NBLM pending
  const pending = vm.runInContext('getNblmPendingNotes().map(n => n.source_file)', sandbox);
  assert.deepStrictEqual(Array.from(pending).sort(), ['ENT_Note.pdf', 'HTN_Guideline.pdf']);
  assert.ok(getEl('note-source-chips').innerHTML.includes('รอเข้า NotebookLM (2)'));

  // Filter __NBLM__ renders #note-nblm-bar grouped by folder category
  vm.runInContext("state.note.chip = '__NBLM__'; renderNote();", sandbox);
  assert.ok(!getEl('note-nblm-bar').classList.contains('is-hidden'));
  assert.ok(getEl('note-nblm-bar').innerHTML.includes('Medical guideline (1)'));
  assert.ok(getEl('note-nblm-bar').innerHTML.includes('ENT (1)'));
  assert.ok(getEl('note-nblm-bar').innerHTML.includes('https://notebooklm.google.com/'));

  // toggleNblmSynced marks one PDF done & leaves tombstone on undo
  const pdf1Key = vm.runInContext("getUnifiedNotes().find(n => n.source_file === 'HTN_Guideline.pdf').pinKey", sandbox);
  sandbox.toggleNblmSynced(pdf1Key, 'HTN_Guideline.pdf');
  assert.strictEqual(vm.runInContext(`isNblmSynced('${pdf1Key}')`, sandbox), true);
  assert.strictEqual(vm.runInContext('getNblmPendingNotes().length', sandbox), 1);

  sandbox.toggleNblmSynced(pdf1Key, 'HTN_Guideline.pdf');
  assert.strictEqual(vm.runInContext(`isNblmSynced('${pdf1Key}')`, sandbox), false);
  assert.ok(vm.runInContext(`doneDelMap['nblm:${pdf1Key}'] > 0`, sandbox), 'undo must persist tombstone');

  // markNblmSyncedBulk clears filtered pending PDFs
  vm.runInContext('markNblmSyncedBulk(getNblmPendingNotes());', sandbox);
  assert.strictEqual(vm.runInContext('getNblmPendingNotes().length', sandbox), 0);

  // Inbox pending > 0 displays banner with count, sample, Drive URL, and @inbox-triage copy button
  vm.runInContext(`
    DB.metadata.inbox_pending = {
      count: 3,
      folder_url: 'https://drive.google.com/drive/folders/INBOX1',
      sample: [{ name: 'A.pdf' }, { name: '<script>x</script>.pdf' }]
    };
    renderNoteChrome();
  `, sandbox);
  assert.ok(!getEl('note-inbox-banner').classList.contains('is-hidden'));
  assert.ok(getEl('note-inbox-banner').innerHTML.includes('(3 ไฟล์)'));
  assert.ok(getEl('note-inbox-banner').innerHTML.includes('data-copy-triage="1"'));
  assert.ok(!getEl('note-inbox-banner').innerHTML.includes('<script>x</script>'), 'sample filenames must be escaped');

  // note-drive-link prefers reference_folder over index_folder
  vm.runInContext('applyPrivateMetadataUi();', sandbox);
  assert.strictEqual(getEl('note-drive-link').href, 'https://drive.google.com/drive/folders/REF1');
});


(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('✓ ' + t.name);
    } catch (e) {
      failed++;
      console.error('✗ ' + t.name + '\n    ' + (e && e.stack || e));
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
