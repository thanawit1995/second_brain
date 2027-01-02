#!/usr/bin/env node
/**
 * Offline unit tests for Code.gs v7.0.0 (Firebase Firestore One-Way Bridge).
 * Zero external dependencies — run with: node tests/sync.test.js
 */
'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CODE_PATH = path.resolve(__dirname, '../Code.gs');
const CODE_SRC = fs.readFileSync(CODE_PATH, 'utf8');

function createGasEnv(opts = {}) {
  const propsStore = new Map(Object.entries(opts.props || {}));
  const fsRequests = [];
  const fsDocs = new Map(Object.entries(opts.fsDocs || {}));
  const gmailActions = [];
  const triggers = [];

  const mockProps = {
    getProperty: k => (propsStore.has(k) ? propsStore.get(k) : null),
    setProperty: (k, v) => { propsStore.set(k, String(v)); },
    deleteProperty: k => { propsStore.delete(k); }
  };

  const makeHttpRes = (code, bodyObj) => ({
    getResponseCode: () => code,
    getContentText: () => (typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj))
  });

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
    isFinite,
    parseInt,
    parseFloat,
    Logger: { log: () => {} },
    PropertiesService: { getScriptProperties: () => mockProps },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => (opts.lockBusy ? false : true),
        releaseLock: () => {}
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: txt => ({
        _txt: txt,
        setMimeType() { return this; },
        getContent() { return this._txt; }
      })
    },
    ScriptApp: {
      getOAuthToken: () => 'mock_gas_oauth_token',
      getProjectTriggers: () => triggers,
      deleteTrigger: t => {
        const idx = triggers.indexOf(t);
        if (idx >= 0) triggers.splice(idx, 1);
      },
      newTrigger: handler => ({
        timeBased() { return this; },
        everyMinutes(m) { this._m = m; return this; },
        atHour(h) { this._h = h; return this; },
        everyDays(d) { this._d = d; return this; },
        inTimezone(tz) { this._tz = tz; return this; },
        create() {
          const obj = { getHandlerFunction: () => handler, getEventType: () => 'CLOCK' };
          triggers.push(obj);
          return obj;
        }
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      sleep: () => {},
      getUuid: () => crypto.randomUUID(),
      newBlob: str => ({ getBytes: () => Buffer.from(String(str), 'utf8') }),
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()),
      formatDate: (dt, _tz, fmt) => {
        const d = new Date(dt.getTime() + 7 * 3600 * 1000);
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(d.getUTCDate()).padStart(2, '0');
        const HH = String(d.getUTCHours()).padStart(2, '0');
        const MM = String(d.getUTCMinutes()).padStart(2, '0');
        if (fmt === 'yyyy-MM-dd') return `${yyyy}-${mm}-${dd}`;
        if (fmt === 'HH:mm') return `${HH}:${MM}`;
        if (fmt === 'HH') return HH;
        return `${yyyy}-${mm}-${dd} ${HH}:${MM}`;
      }
    },
    UrlFetchApp: {
      fetch: (url, init = {}) => {
        const u = String(url);
        fsRequests.push({ url: u, method: (init.method || 'get').toUpperCase(), headers: init.headers || {}, payload: init.payload || '' });
        if (opts.onFetch) {
          const custom = opts.onFetch(u, init);
          if (custom) return custom;
        }
        if (u.includes('firestore.googleapis.com/v1/')) {
          const m = (init.method || 'get').toUpperCase();
          const pathMatch = u.match(/\/documents\/([^?]+)/);
          const docPath = pathMatch ? decodeURIComponent(pathMatch[1]) : '';
          if (m === 'GET') {
            if (!docPath.includes('/')) {
              const prefix = docPath + '/';
              const documents = [];
              for (const [k, v] of fsDocs.entries()) {
                if (k.startsWith(prefix)) documents.push(Object.assign({ name: `projects/p/databases/d/documents/${k}` }, v));
              }
              return makeHttpRes(200, { documents });
            }
            return fsDocs.has(docPath) ? makeHttpRes(200, fsDocs.get(docPath)) : makeHttpRes(404, { error: { status: 'NOT_FOUND' } });
          }
          if (m === 'PATCH') {
            const parsed = JSON.parse(init.payload || '{}');
            fsDocs.set(docPath, parsed);
            return makeHttpRes(200, parsed);
          }
          if (m === 'DELETE') {
            const existed = fsDocs.delete(docPath);
            return existed ? makeHttpRes(200, {}) : makeHttpRes(404, {});
          }
        }
        if (u.includes('finance.yahoo.com')) {
          return makeHttpRes(200, {
            chart: {
              result: [{
                meta: { regularMarketPrice: 123.45, chartPreviousClose: 120.0, currency: 'USD', marketState: 'REGULAR' },
                indicators: { quote: [{ close: [120.0, 123.45] }] }
              }]
            }
          });
        }
        return makeHttpRes(404, {});
      }
    },
    CalendarApp: opts.CalendarApp || { getCalendarsByName: () => [] },
    SpreadsheetApp: opts.SpreadsheetApp || { openById: () => { throw new Error('no sheet'); } },
    GmailApp: opts.GmailApp || {
      getThreadById: tid => ({
        markRead: () => gmailActions.push({ tid, op: 'markRead' }),
        markUnread: () => gmailActions.push({ tid, op: 'markUnread' })
      }),
      search: () => (opts.gmailThreads || [])
    },
    DriveApp: opts.DriveApp || {
      getFolderById: () => ({ getFolders: () => ({ hasNext: () => false }) }),
      searchFiles: () => ({ hasNext: () => false }),
      getFileById: () => { throw new Error('not found'); }
    },
    Docs: opts.Docs || { Documents: { get: () => ({ body: { content: [] } }) } }
  };

  vm.createContext(sandbox);
  vm.runInContext(CODE_SRC, sandbox);
  return { sandbox, propsStore, fsRequests, fsDocs, gmailActions, triggers };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('Code.gs v7.0.0 has no hardcoded personal IDs/names/GitHub repo constants', () => {
  const forbidden = [
    '1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8',
    '1RaR4JBKmPKo4ga9eV1FVLxng34YQOr8ICvWXJnNqCw4',
    '12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN',
    '1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H',
    '1jjp_xCjNBF-rlS-Z6fpMq7RzqrkNRoC4',
    'FM Sukhothai',
    'Pealpeal-JOB',
    'thanawit1995'
  ];
  for (const s of forbidden) {
    assert.ok(!CODE_SRC.includes(s), `Code.gs must not hardcode ${s}`);
  }
});

test('setupFirebaseConfig stores Script Properties and auto-generates NOTION_SYNC_TOKEN', () => {
  const { sandbox, propsStore } = createGasEnv();
  const res = sandbox.setupFirebaseConfig({
    FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w',
    DOCTOR_NAME_MATCH: 'TestDoc',
    CALENDAR_NAMES_JSON: ['WORK']
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.generated_token, true);
  assert.strictEqual(propsStore.get('FIREBASE_PROJECT_ID'), 'chromatic-trees-zg33w');
  assert.strictEqual(propsStore.get('FIREBASE_DATABASE_ID'), 'second-brain-db');
  assert.strictEqual(propsStore.get('CALENDAR_NAMES_JSON'), '["WORK"]');
  assert.ok(String(propsStore.get('NOTION_SYNC_TOKEN')).startsWith('nt_'));
});

test('toFsValue_ / fromFsValue_ round-trips nested objects, arrays, numbers, booleans, null', () => {
  const { sandbox } = createGasEnv();
  const sample = { a: 42, b: 3.14, c: true, d: null, e: 'hello', f: [1, 'two', { nested: true }] };
  const doc = sandbox.toFsDoc_(sample);
  const back = sandbox.fromFsDoc_(doc);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(back)), sample);
});

test('syncScheduleToFirestore_ patches ONLY the 10 read-only schedule fields via updateMask', () => {
  const { sandbox, fsRequests } = createGasEnv({
    props: { FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w', FIREBASE_DATABASE_ID: 'second-brain-db' }
  });
  const cfg = sandbox.getConfig_();
  const res = sandbox.syncScheduleToFirestore_(cfg, sandbox.PropertiesService.getScriptProperties(), Date.now() + 30000, []);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.days_synced, 14);
  const patches = fsRequests.filter(r => r.method === 'PATCH' && r.url.includes('/clinic_logs/'));
  assert.strictEqual(patches.length, 14);
  const expectedMask = [
    'date', 'day_label', 'week_code', 'am_work', 'pm_work', 'overtime',
    'schedule_hw', 'schedule_pal', 'schedule_locked', 'schedule_synced_at'
  ];
  for (const p of patches) {
    assert.strictEqual(p.headers['X-Goog-User-Project'], 'chromatic-trees-zg33w');
    const urlMask = p.url.split('updateMask.fieldPaths=').slice(1).map(s => decodeURIComponent(s.split('&')[0]));
    assert.deepStrictEqual(urlMask, expectedMask);
    const body = JSON.parse(p.payload);
    assert.strictEqual(body.fields.schedule_locked.booleanValue, true);
    assert.ok(!('am_volume' in body.fields));
    assert.ok(!('issue' in body.fields));
  }
});

test('syncGmailSnippetsToFirestore_ applies pending marks and excludes custom_category from updateMask', () => {
  const fakeThread = {
    getId: () => 't_abc123',
    isUnread: () => true,
    getMessages: () => [{
      getFrom: () => 'Bank <no-reply@bank.test>',
      getSubject: () => 'Payment Alert',
      getPlainBody: () => 'Transfer completed\n\nThank you.',
      getDate: () => new Date('2027-01-02T03:00:00Z')
    }]
  };
  const { sandbox, fsRequests, gmailActions } = createGasEnv({
    props: { FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w' },
    fsDocs: {
      'emails/t_pending': {
        fields: {
          thread_id: { stringValue: 't_pending' },
          gmail_sync_pending: { stringValue: 'mark_read' },
          custom_category: { stringValue: 'VIP' }
        }
      }
    },
    gmailThreads: [fakeThread]
  });
  const res = sandbox.syncGmailSnippetsToFirestore_(sandbox.getConfig_(), sandbox.PropertiesService.getScriptProperties(), Date.now() + 30000, []);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.applied_marks, 1);
  assert.strictEqual(res.pulled, 1);
  assert.deepStrictEqual(gmailActions, [{ tid: 't_pending', op: 'markRead' }]);
  const pullPatch = fsRequests.find(r => r.method === 'PATCH' && r.url.includes('/emails/t_abc123'));
  assert.ok(pullPatch);
  assert.ok(!pullPatch.url.includes('custom_category'), 'must never overwrite custom_category');
  const body = JSON.parse(pullPatch.payload);
  assert.strictEqual(body.fields.snippet.stringValue, 'Transfer completed Thank you.');
});

test('syncReferenceDriveToFirestore_ chunks 05_Reference files into reference_index', () => {
  const files = [{
    isTrashed: () => false,
    getMimeType: () => 'application/pdf',
    getId: () => 'f1',
    getName: () => 'CPG_HTN.pdf',
    getDateCreated: () => new Date('2027-01-01T00:00:00Z')
  }];
  let fIdx = 0, cIdx = 0;
  const fakeDrive = {
    getFolderById: () => ({
      getFolders: () => ({
        hasNext: () => cIdx < 1,
        next: () => {
          cIdx++;
          return {
            isTrashed: () => false,
            getName: () => 'MED',
            getFiles: () => ({ hasNext: () => fIdx < files.length, next: () => files[fIdx++] }),
            getFolders: () => ({ hasNext: () => false })
          };
        }
      })
    })
  };
  const { sandbox, fsDocs } = createGasEnv({
    props: { FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w', REFERENCE_FOLDER_ID: 'REF_FOLDER' },
    DriveApp: fakeDrive
  });
  const res = sandbox.syncReferenceDriveToFirestore_(sandbox.getConfig_(), sandbox.PropertiesService.getScriptProperties(), { force: true }, Date.now() + 30000, []);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.count, 1);
  assert.ok(fsDocs.has('reference_index/meta'));
  assert.ok(fsDocs.has('reference_index/chunk_0'));
});

test('syncGeminiDocsToFirestore_ writes project_board, stock_master, watchlist + Yahoo prices', () => {
  const makeCell = text => ({ paragraph: { elements: [{ textRun: { content: text + '\n' } }] } });
  const makeTable = rows => ({
    table: { tableRows: rows.map(r => ({ tableCells: r.map(c => ({ content: [makeCell(c)] })) })) }
  });
  const fakeDoc = {
    body: {
      content: [
        makeTable([['proj_id', 'name', 'phase'], ['HA-001', 'SAR', 'doing']]),
        makeTable([['ticker', 'market', 'verdict'], ['AAPL', 'US', 'buy']]),
        makeTable([['ticker', 'market', 'score'], ['NVDA', 'US', '90']])
      ]
    }
  };
  const { sandbox, fsDocs } = createGasEnv({
    props: { FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w', MASTER_DB_DOC_ID: 'MASTER_ID', WORKSPACE_LABEL: 'My Lab' },
    Docs: { Documents: { get: () => fakeDoc } }
  });
  const res = sandbox.syncGeminiDocsToFirestore_(sandbox.getConfig_(), sandbox.PropertiesService.getScriptProperties(), { refreshPrices: true }, Date.now() + 30000, []);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.projects, 1);
  assert.strictEqual(res.stocks, 1);
  assert.strictEqual(res.watchlist, 1);
  const saved = sandbox.fromFsDoc_(fsDocs.get('gemini_synced/latest'));
  assert.strictEqual(saved.metadata.workspace_label, 'My Lab');
  assert.strictEqual(saved.stock_master[0].price_live, 123.45);
});

test('doGet is disabled and doPost restricts strictly to save_notion_index with NOTION_SYNC_TOKEN + lockout', () => {
  const { sandbox } = createGasEnv({
    props: { FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w', NOTION_SYNC_TOKEN: 'nt_secret_123' }
  });
  const getOut = JSON.parse(sandbox.doGet().getContent());
  assert.strictEqual(getOut.ok, false);

  const badAction = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'get_data', token: 'nt_secret_123' }) } }).getContent());
  assert.strictEqual(badAction.ok, false);
  assert.match(badAction.error, /Unsupported action/);

  for (let i = 0; i < 10; i++) {
    const fail = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'save_notion_index', token: 'wrong' }) } }).getContent());
    assert.strictEqual(fail.ok, false);
  }
  const locked = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'save_notion_index', token: 'nt_secret_123' }) } }).getContent());
  assert.strictEqual(locked.ok, false);
  assert.match(locked.error, /locked temporarily/i);
});

test('doPost save_notion_index writes chunked items and skips unchanged hash', () => {
  const { sandbox, fsDocs } = createGasEnv({
    props: { FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w', NOTION_SYNC_TOKEN: 'nt_secret_123' }
  });
  const payload = {
    action: 'save_notion_index',
    token: 'nt_secret_123',
    notion_index: {
      generated_at: '2027-01-02T00:00:00Z',
      items_hash: 'hash_v1',
      items: [{ id: 'p1', title: 'HTN Note', collection: 'Medical knowledge', category: 'MED', notion_url: 'https://www.notion.so/p1' }]
    }
  };
  const r1 = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).getContent());
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.saved.item_count, 1);
  assert.ok(fsDocs.has('notion_index/meta'));
  assert.ok(fsDocs.has('notion_index/chunk_0'));

  const r2 = JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).getContent());
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.unchanged, true);
});

test('migrateLegacyDataToFirestore imports historical brief_log, weekly_summary_3x3, marks, and note summaries', () => {
  const legacyObj = {
    brief_log: [{ date: '2026-12-01', am_work: 'OPD', am_volume: '15', pm_work: 'PCU', pm_volume: '10', home_ward: 'Y', palliative: 'N' }],
    weekly_summary_3x3: { week_code: 'W49', bottlenecks: ['B1'], systems_wins: ['W1'], next_actions: ['A1'] }
  };
  const { sandbox, fsDocs } = createGasEnv({
    props: {
      FIREBASE_PROJECT_ID: 'chromatic-trees-zg33w',
      BASE_JSON_FILE_ID: 'BASE_ID',
      USER_MARKS_JSON: JSON.stringify({ done: { 'mail:t1': 123 }, pins: { 'stock:AAPL': 456 } })
    },
    DriveApp: {
      searchFiles: () => ({ hasNext: () => false }),
      getFileById: () => ({ getBlob: () => ({ getDataAsString: () => JSON.stringify(legacyObj) }) })
    }
  });
  const res = sandbox.migrateLegacyDataToFirestore();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.stats.clinic_logs, 1);
  assert.strictEqual(res.stats.weekly_summaries, 1);
  assert.strictEqual(res.stats.marks_migrated, true);
  assert.ok(fsDocs.has('clinic_logs/2026-12-01'));
  assert.ok(fsDocs.has('weekly_summaries/W49'));
  assert.ok(fsDocs.has('user_state/marks'));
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
