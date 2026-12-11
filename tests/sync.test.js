#!/usr/bin/env node
/**
 * Offline test harness for Code.gs (Google Apps Script) — no dependencies.
 *
 * Runs Code.gs inside a Node `vm` sandbox with mocked Apps Script services
 * (Docs, DriveApp, UrlFetchApp, PropertiesService, LockService, Utilities, ...).
 *
 *   node tests/sync.test.js                 # synthetic fixtures (safe for CI)
 *   FIXTURE_DIR=/path node tests/sync.test.js
 *       # optional: real data. FIXTURE_DIR must contain master_doc.json and
 *       # weekly_doc.json (Docs API documents.get shape) and base.json.
 *       # Writes FIXTURE_DIR/out.json with the generated 00_MASTER_DATA.json.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const CODE_PATH = path.join(__dirname, '..', 'Code.gs');
const MASTER_ID = '1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8';
const BASE_ID = '1fpujdTavBLtKX3zHFTVKi7xWLxlAs9B4';
const WEEKLY_ID = 'weekly-doc-id';

/* ---------------------------------------------------------------- builders */

const run = (text, url) => ({ textRun: { content: text, textStyle: url ? { link: { url } } : {} } });
const para = (...runs) => ({ paragraph: { elements: runs.map(r => (typeof r === 'string' ? run(r) : r)) } });
const cell = v => ({ content: [para(...(Array.isArray(v) ? v : [String(v)]), '\n')] });
const table = rows => ({ table: { tableRows: rows.map(r => ({ tableCells: r.map(cell) })) } });
const doc = (title, content) => ({ title, body: { content } });

function syntheticMaster({ includeBrief = true } = {}) {
  const briefHeader = ['date', 'am_work', 'am_volume', 'pm_work', 'pm_volume', 'overtime', 'ot_volume', 'home_ward', 'palliative', 'issue', 'action', 'link_proj', 'doc_url'];
  const briefRow = (d, vol, linked) => [d, 'รพ.สต.ทดสอบ', vol, 'พัฒนางานระบบ', '0', 'ไม่มี', '0', 'N', 'N', 'issue ' + d, 'action ' + d, 'HA-001',
    linked ? [run('W49', 'https://docs.google.com/document/d/W49DOC/edit')] : '-'];
  const content = [para('00_MASTER_LOG_DB\n'), para('1. CONFIG\n')];
  if (includeBrief) {
    content.push(para('2. BRIEF_LOG\n'));
    // ตารางหลัก (ไม่เรียงวัน) + ตารางที่ถูกแตกออกมา (ต้องถูกรวม ไม่ใช่เขียนทับ)
    content.push(table([briefHeader, briefRow('2026-11-30', '30'), briefRow('2026-12-02', '25', true), briefRow('2026-12-01', '10')]));
    content.push(table([briefHeader, briefRow('2026-12-03', '15'), briefRow('2026-12-04', '30', true)]));
  }
  content.push(table([
    ['proj_id', 'name', 'domain', 'phase', 'stakeholder', 'blocker', 'next_action', 'due', 'last_update', 'impact', 'doc_url'],
    ['HA-001', 'SAR HA', 'quality', 'doing', 'team', '-', 'next', '2026-12-31', '2026-12-09', 'high', [run('SAR', 'https://docs.google.com/document/d/SAR/edit')]],
    ['EDU-001', 'MedEdu', 'edu', 'pilot', 'pt', '-', 'next', '2027-01-15', '2026-12-09', 'mid', '-']
  ]));
  content.push(table([
    ['date_reviewed', 'ticker', 'name', 'market', 'sector', 'verdict', 'conviction', 'thesis_1line', 'doc_url'],
    ['2026-12-06', 'GOOGL', 'Alphabet', 'US', 'Tech', 'watch', 'high', 'AI', 'https://docs.google.com/document/d/GOOGL/edit']
  ]));
  content.push(table([
    ['date_screened', 'ticker', 'market', 'criteria_summary', 'score', 'level', 'status', 'screen_doc_ref'],
    ['2026-12-01', 'MSFT', 'US', 'quality', '8', 'A', 'queued', [run('screen', 'https://docs.google.com/document/d/SCREEN/edit')]]
  ]));
  content.push(table([
    ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'],
    ['2026-12-08', 'new-note.pdf', 'notability', 'new', 'Y', 'Ref', '-'],
    ['2026-12-09', 'newest-note.pdf', 'notability', 'newest', 'N', 'Ref', '-'],
    ['2026-09-11', 'old-note.pdf', 'notability', 'dup of base', 'Y', 'Ref', '-']
  ]));
  content.push(table([
    ['thread_id', 'date', 'time', 'digest_batch', 'category', 'sender', 'subject', 'summary', 'gmail_url'],
    ['aaa', '2026-12-09', '08:00', '2026-12-09', 'news', 'x', 'old batch', 's', '-'],
    ['bbb', '2026-12-10', '09:00', '2026-12-10', 'action', 'y', 'latest batch', 's', '-']
  ]));
  return doc('00_MASTER_LOG_DB', content);
}

function syntheticWeekly() {
  const header = ['วัน / วันที่', 'งานเช้า (am_work)', 'ยอดเช้า (am_vol)', 'งานบ่าย (pm_work)', 'ยอดบ่าย (pm_vol)',
    'เวรนอกเวลา (overtime / ot_vol)', 'รวม (ราย)', 'Home Ward / Palliative', 'ปัญหาคอขวด (Issues) & การดำเนินการ (Actions)'];
  const day = (label, am, issue) => [label, am, '-', am, '-', '-', '-', 'N / Y', issue];
  return doc('2026-12-11_SYS_Weekly-Work-W50', [
    para('2026-12-11_SYS_Weekly-Work-W50\n'),
    para('รายงานสรุปผลการปฏิบัติงานประจำสัปดาห์ที่ 50 (7 – 13 ธันวาคม 2569)\n'),
    table([
      header,
      day('จันทร์ 7 ธ.ค. 2569 (2026-12-07)', 'วันหยุดนักขัตฤกษ์', 'หยุดชดเชย'),
      day('อังคาร 8 ธ.ค. 2569 (2026-12-08)', 'ลา', 'เดินทาง'),
      day('พุธ 9 ธ.ค. 2569 (2026-12-09)', 'ลา', 'เดินทางกลับ'),
      day('พฤหัสบดี 10 ธ.ค. 2569 (2026-12-10)', 'วันหยุดนักขัตฤกษ์', 'วันรัฐธรรมนูญ'),
      day('ศุกร์ 11 ธ.ค. 2569 (2026-12-11)', 'รพ.สต.บ้านสวน', 'รออัปเดต'),
      day('เสาร์ 12 ธ.ค. 2569 (2026-12-12)', '', '-'),
      day('อาทิตย์ 13 ธ.ค. 2569 (2026-12-13)', '', '-')
    ]),
    para('3 Bottlenecks (ปัญหาคอขวด)\n'),
    para('1. คิวยาว: ผู้ป่วยรอนานช่วงเช้าเพราะเจ้าหน้าที่ไม่พอ\n'),
    para('3 Systems Wins (ผลงาน)\n'),
    para('1. (รอสรุปปิดสัปดาห์ที่ 50)\n'),
    para('3 Next Actions\n'),
    para('1. ติดตามผล: ประชุมทีมเพื่อปรับระบบนัดหมายผู้ป่วย\n')
  ]);
}

function syntheticBase() {
  return {
    metadata: { title: 'base', schema_version: '2.0-JSON' },
    config: { level: ['A', 'B'] },
    brief_log: [
      { date: '2026-09-08', am_work: 'base', am_volume: '20' },
      { date: '2026-11-30', am_work: 'stale base row (live must win)', am_volume: '1' }
    ],
    project_board: [{ proj_id: 'OLD' }],
    stock_master: [{ ticker: 'OLD' }],
    watchlist: [{ ticker: 'OLD' }],
    note_inbox: [
      { captured: '2026-09-11', source_file: 'old-note.pdf', topic: 'base' },
      { captured: '2026-09-10', source_file: 'older-note.pdf', topic: 'base' },
      { captured: '2026-09-10', source_file: 'older-note.pdf', topic: 'base copy (must be preserved)' }
    ]
  };
}

/* ------------------------------------------------------------- GAS mocks */

function makeEnv({ docs, base, weeklyFile, fetchPlan = [], docsPlan = [], lockFree = true, props = {} }) {
  const calls = { docsGet: [], fetch: [], sleeps: [], logs: [], puts: [] };
  const store = Object.assign({ GITHUB_TOKEN: 'test-token' }, props);
  let remoteSha = 'sha-1';
  let fetchCount = 0;

  const file = (id, name, updated, content) => ({
    getId: () => id,
    getName: () => name,
    getLastUpdated: () => new Date(updated),
    getBlob: () => ({ getDataAsString: () => content })
  });
  const files = {
    [MASTER_ID]: file(MASTER_ID, '00_MASTER_LOG_DB', '2026-12-10T14:42:26Z', ''),
    [BASE_ID]: file(BASE_ID, '00_MASTER_DATA_BASE.json', '2026-11-18T10:54:02Z', JSON.stringify(base))
  };
  const weekly = weeklyFile ? file(weeklyFile.id, weeklyFile.name, weeklyFile.updated, '') : null;

  const response = (code, body, headers = {}) => ({
    getResponseCode: () => code,
    getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)),
    getAllHeaders: () => headers
  });

  const sandbox = {
    console,
    Logger: { log: m => calls.logs.push(String(m)) },
    Docs: {
      Documents: {
        get: (id, opts) => {
          calls.docsGet.push({ id, opts });
          const nextPlan = docsPlan.shift();
          if (nextPlan instanceof Error) throw nextPlan;
          if (typeof nextPlan === 'string') throw new Error(nextPlan);
          if (!docs[id]) throw new Error('Docs mock: unknown doc ' + id);
          return JSON.parse(JSON.stringify(docs[id]));
        }
      }
    },
    DriveApp: {
      getFileById: id => {
        if (!files[id]) throw new Error('Drive mock: unknown file ' + id);
        return files[id];
      },
      searchFiles: () => {
        const list = weekly ? [file('older', '2026-12-04_SYS_Weekly-Work-W49', '2026-12-05T00:00:00Z', ''), weekly] : [];
        let i = 0;
        return { hasNext: () => i < list.length, next: () => list[i++] };
      }
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        fetchCount++;
        calls.fetch.push({ url, method: opts.method });
        const plan = fetchPlan.shift();
        if (plan === 'throw') throw new Error('Exception: Address unavailable: ' + url);
        if (typeof plan === 'number') return response(plan, { message: 'planned ' + plan });
        if (plan === 'sha-changed') { remoteSha = 'sha-2'; return response(409, { message: 'sha mismatch' }); }
        if (opts.method === 'get' && /\/contents\/\?ref=main$/.test(url)) {
          return response(200, [{ name: 'index.html', sha: 'x' }, { name: '00_MASTER_DATA.json', sha: remoteSha }]);
        }
        if (opts.method === 'put') {
          const body = JSON.parse(opts.payload);
          if (body.sha !== remoteSha) return response(409, { message: 'does not match' });
          calls.puts.push(body);
          remoteSha = 'sha-' + (calls.puts.length + 1);
          return response(200, { commit: { sha: 'commit-' + calls.puts.length } });
        }
        return response(404, { message: 'mock: unhandled ' + url });
      }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in store ? store[k] : null),
        setProperty: (k, v) => { store[k] = String(v); },
        deleteProperty: k => { delete store[k]; }
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => lockFree, releaseLock: () => {} }) },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      base64Encode: s => Buffer.from(s, 'utf8').toString('base64'),
      newBlob: s => ({ getBytes: () => Buffer.from(s, 'utf8') }),
      sleep: ms => calls.sleeps.push(ms),
      formatDate: () => '2026-12-10 22:00:00'
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: s => ({ setMimeType: () => ({ body: s }) })
    },
    ScriptApp: { getOAuthToken: () => 'oauth' }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CODE_PATH, 'utf8'), sandbox, { filename: 'Code.gs' });
  return { sandbox, calls, store, fetchCount: () => fetchCount };
}

const decodePut = put => JSON.parse(Buffer.from(put.content, 'base64').toString('utf8'));
const weeklyFile = { id: WEEKLY_ID, name: '2026-12-11_SYS_Weekly-Work-W50', updated: '2026-12-07T00:41:32Z' };

/* ------------------------------------------------------------------ tests */

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('full sync: 1 Docs call per document, merged + validated payload pushed', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  assert.strictEqual(env.calls.docsGet.length, 2, 'Docs.Documents.get should be called once per document');
  assert.strictEqual(env.calls.puts.length, 1);
  assert.strictEqual(env.calls.puts[0].sha, 'sha-1');

  const out = decodePut(env.calls.puts[0]);
  const dates = out.brief_log.map(r => r.date);
  assert.deepStrictEqual(dates, ['2026-09-08', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], 'base + live (incl. split table) merged, sorted, unique');
  assert.strictEqual(out.brief_log[1].am_work, 'รพ.สต.ทดสอบ', 'live row overrides base row with same date');
  assert.strictEqual(out.brief_log[3].doc_url, 'https://docs.google.com/document/d/W49DOC/edit', 'link extracted from text run');
  assert.strictEqual(out.project_board.length, 2);
  assert.strictEqual(out.project_board[0].doc_url, 'https://docs.google.com/document/d/SAR/edit');
  assert.strictEqual(out.project_board[1].doc_url, '', '"-" link cell becomes empty');
  assert.strictEqual(out.watchlist[0].screen_doc_ref, 'https://docs.google.com/document/d/SCREEN/edit');
  assert.deepStrictEqual(out.note_inbox.map(n => n.source_file), ['newest-note.pdf', 'new-note.pdf', 'old-note.pdf', 'older-note.pdf', 'older-note.pdf'], 'live notes newest-first, live dup of base dropped, base history untouched');
  assert.deepStrictEqual(out.email_digest.map(e => e.thread_id), ['bbb'], 'only latest digest batch');
  assert.strictEqual(out.email_digest[0].gmail_url, 'https://mail.google.com/mail/u/0/#all/bbb');
  assert.deepStrictEqual(out.config, { level: ['A', 'B'] });

  assert.strictEqual(out.weekly_meta.week_code, 'W50');
  assert.strictEqual(out.weekly_meta.date_range_short, '7 – 13 ธ.ค.');
  assert.strictEqual(out.weekly_living_schedule.length, 7);
  const fri = out.weekly_living_schedule[4];
  assert.strictEqual(fri.date, '2026-12-11');
  assert.strictEqual(fri.short_day, 'ศ. 11 ธ.ค.');
  assert.strictEqual(fri.issue_action, 'รออัปเดต', 'issue column mapped by header, not the Home Ward column');
  assert.strictEqual(fri.home_ward, 'N');
  assert.strictEqual(fri.palliative, 'Y');
  assert.strictEqual(out.weekly_living_schedule[5].am_work, 'วันหยุดสุดสัปดาห์');
  assert.strictEqual(out.weekly_summary_3x3.bottlenecks.length, 1);
  assert.strictEqual(out.weekly_summary_3x3.wins.length, 0, 'placeholder "(รอสรุป...)" ignored');
  assert.strictEqual(out.weekly_summary_3x3.actions[0].title, 'ติดตามผล');
  assert.deepStrictEqual(out.w42_living_schedule, out.weekly_living_schedule, 'legacy alias kept');
  assert.strictEqual(Object.keys(out).indexOf('weekly_living_schedule') < Object.keys(out).indexOf('w42_living_schedule'), true);

  assert.strictEqual(out.metadata.schema_version, '6.0-AutoSync-PWA');
  assert.strictEqual(out.metadata.sync.status, 'ok');
  assert.strictEqual(out.metadata.sync.source.weekly_doc, '2026-12-11_SYS_Weekly-Work-W50');
  assert.strictEqual(out.metadata.sync.counts.brief_log, 6);

  assert.ok(env.store.LAST_SYNCED_SIGNATURE.startsWith('6.0.0|'));
  assert.strictEqual(JSON.parse(env.store.LAST_SYNC_STATUS).status, 'ok');
});

test('unchanged signature: no document reads, no push', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  env.sandbox.checkAndSyncToGitHub();
  const second = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(second.status, 'unchanged');
  assert.strictEqual(env.calls.docsGet.length, 2);
  assert.strictEqual(env.calls.puts.length, 1);
  assert.strictEqual(env.sandbox.forceSyncNow().status, 'ok', 'forceSyncNow ignores the signature');
  assert.strictEqual(env.calls.puts.length, 2);
});

test('retry + backoff on "Address unavailable" and 502', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile,
    fetchPlan: [undefined, 'throw', 502] // listing OK, PUT throws, PUT 502, then PUT OK
  });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  assert.strictEqual(env.calls.puts.length, 1);
  assert.strictEqual(env.calls.sleeps.length, 2);
  assert.ok(env.calls.sleeps[1] > env.calls.sleeps[0], 'exponential backoff');
});

test('SHA conflict (409) → refresh SHA and retry once', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile,
    fetchPlan: [undefined, 'sha-changed']
  });
  assert.strictEqual(env.sandbox.checkAndSyncToGitHub().status, 'ok');
  assert.strictEqual(env.calls.puts[0].sha, 'sha-2');
});

test('401 from GitHub → clear error, signature not saved', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile, fetchPlan: [401] });
  assert.throws(() => env.sandbox.checkAndSyncToGitHub(), /GITHUB_TOKEN/);
  assert.strictEqual(env.store.LAST_SYNCED_SIGNATURE, undefined);
  assert.strictEqual(JSON.parse(env.store.LAST_SYNC_STATUS).status, 'error');
});

test('validation: missing BRIEF_LOG table → no push', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster({ includeBrief: false }), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  assert.throws(() => env.sandbox.checkAndSyncToGitHub(), /BRIEF_LOG/);
  assert.strictEqual(env.calls.puts.length, 0);
});

test('lock busy → skipped without touching documents', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), weeklyFile, lockFree: false });
  assert.strictEqual(env.sandbox.checkAndSyncToGitHub().status, 'skipped_locked');
  assert.strictEqual(env.calls.docsGet.length, 0);
});

test('doGet defaults to cheap status endpoint', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), weeklyFile, props: { LAST_SYNC_STATUS: '{"status":"ok","at":"x"}' } });
  const out = env.sandbox.doGet({ parameter: {} });
  assert.deepStrictEqual(JSON.parse(out.body), { status: 'ok', at: 'x' });
  assert.strictEqual(env.calls.docsGet.length, 0);
});

test('richLink smart chip in doc_url cell extracts URI and title', () => {
  const smartChip = { richLink: { richLinkProperties: { title: 'Note Chip', uri: 'https://drive.google.com/file/d/CHIP123/view' } } };
  const master = syntheticMaster();
  master.body.content.push(table([
    ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'],
    ['2026-12-10', 'chip-note.pdf', 'notability', 'smart chip test', 'Y', 'Ref', [smartChip]]
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);
  const chipNote = out.note_inbox.find(n => n.source_file === 'chip-note.pdf');
  assert.ok(chipNote, 'chip note present');
  assert.strictEqual(chipNote.doc_url, 'https://drive.google.com/file/d/CHIP123/view');
});

test('Docs.Documents.get transient failure ("Service unavailable") retries with backoff', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    docsPlan: ['GoogleJsonResponseException: Service unavailable (503)']
  });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  assert.strictEqual(env.calls.docsGet.length, 3, '1 failed + 2 successful reads');
  assert.strictEqual(env.calls.sleeps.length, 1);
  assert.ok(env.calls.sleeps[0] >= 1000);
});

test('Docs.Documents.get permanent error (403 Forbidden) fails fast with 0 sleeps', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    docsPlan: ['GoogleJsonResponseException: API call to docs.documents.get failed with error: 403 Forbidden']
  });
  assert.throws(() => env.sandbox.checkAndSyncToGitHub(), /403 Forbidden/);
  assert.strictEqual(env.calls.docsGet.length, 1);
  assert.strictEqual(env.calls.sleeps.length, 0);
  assert.strictEqual(env.calls.puts.length, 0);
});

if (process.env.FIXTURE_DIR) {
  test('real-data fixture (FIXTURE_DIR)', () => {
    const dir = process.env.FIXTURE_DIR;
    const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const env = makeEnv({
      docs: { [MASTER_ID]: read('master_doc.json'), [WEEKLY_ID]: read('weekly_doc.json') },
      base: read('base.json'),
      weeklyFile
    });
    const status = env.sandbox.forceSyncNow();
    assert.strictEqual(status.status, 'ok');
    const out = decodePut(env.calls.puts[0]);
    fs.writeFileSync(path.join(dir, 'out.json'), JSON.stringify(out, null, 2));
    console.log('    counts:', JSON.stringify(out.metadata.sync.counts));
    console.log('    weekly:', JSON.stringify(out.weekly_meta));
  });
}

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
