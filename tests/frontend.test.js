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

test('Notes unified filters: source, collection (incl. Books & Courses), medCat, and resetFilters', () => {
  const { sandbox, getEl } = loadFrontendEnv();
  vm.runInContext(`
    DB = normalizeDbClient({
      note_inbox: [
        { captured: '2026-12-01', source_file: 'drive-file.pdf', origin: 'notability', topic: 'T', processed: 'Y', links_to: 'ENT', doc_url: 'https://drive.google.com/d' }
      ]
    });
    NOTION_INDEX = normalizeNotionIndex({
      generated_at: '2027-01-01T08:00:00.000Z',
      items: [
        { id: 'i1', title: 'Inbox Item', collection: 'Inbox', category: 'Idea', notion_url: 'https://www.notion.so/i1', last_edited_time: '2026-12-29T00:00:00Z' },
        { id: 'm1', title: 'FAMMED Core Note', collection: 'Medical knowledge', category: 'FAMMED', sub_category: 'Core FAMMED', notion_url: 'https://www.notion.so/m1', last_edited_time: '2026-12-28T00:00:00Z' },
        { id: 'm2', title: 'Surgery Trauma Note', collection: 'Medical knowledge', category: 'Surgery', notion_url: 'https://www.notion.so/m2', last_edited_time: '2026-12-27T00:00:00Z' },
        { id: 'b1', title: 'Atomic Habits', collection: 'Book Tracker', category: 'Self', authors: 'James Clear', notion_url: 'https://www.notion.so/b1', last_edited_time: '2026-12-26T00:00:00Z' },
        { id: 'c1', title: 'ML Course', collection: 'Online Course', category: 'AI', notion_url: 'https://www.notion.so/c1', last_edited_time: '2026-12-25T00:00:00Z' }
      ]
    });
    document.body.classList.remove('mode-mobile');
    document.getElementById('note-search').value = '';
    setNoteSource('notion');
  `, sandbox);
  let html = getEl('note-tbody').innerHTML;
  assert.ok(html.includes('FAMMED Core Note') && !html.includes('drive-file.pdf'));

  vm.runInContext(`setNoteCollection('Books & Courses');`, sandbox);
  html = getEl('note-tbody').innerHTML;
  assert.ok(html.includes('Atomic Habits') && html.includes('ML Course') && !html.includes('Inbox Item'));

  vm.runInContext(`setNoteCollection('Medical knowledge'); setNoteMedCat('FAMMED');`, sandbox);
  html = getEl('note-tbody').innerHTML;
  assert.ok(html.includes('FAMMED Core Note') && !html.includes('Surgery Trauma Note'));
  assert.ok(!getEl('note-med-chips').classList.contains('is-hidden'));

  // Mobile <768px card rendering includes clickable data-notion-open and overflow-safe classes
  vm.runInContext(`document.body.classList.add('mode-mobile'); renderNoteList();`, sandbox);
  const mobHtml = getEl('note-mobile').innerHTML;
  assert.ok(mobHtml.includes('data-notion-open="https://www.notion.so/m1"'));
  assert.ok(mobHtml.includes('note-wrap'));
  assert.ok(mobHtml.includes('FAMMED Core Note') && !mobHtml.includes('Surgery Trauma Note'));

  vm.runInContext(`document.body.classList.remove('mode-mobile'); resetFilters('note');`, sandbox);
  const st = vm.runInContext('state.note', sandbox);
  assert.strictEqual(st.source, '');
  assert.strictEqual(st.collection, '');
  assert.strictEqual(st.medCat, '');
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
  assert.ok(first.includes('data-notion-open="https://www.notion.so/'));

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

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log('✓ ' + t.name);
  } catch (e) {
    failed++;
    console.error('✗ ' + t.name + '\n    ' + (e && e.stack || e));
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
