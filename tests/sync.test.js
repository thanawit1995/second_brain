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
const crypto = require('crypto');

const CODE_PATH = path.join(__dirname, '..', 'Code.gs');
const MASTER_ID = '1YfVLmthxbEobQolf4ejXpSw91NBYiade2OatBMjeaO8';
const BASE_ID = '1jjp_xCjNBF-rlS-Z6fpMq7RzqrkNRoC4';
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

function makeEnv({
  docs = {},
  base,
  remoteJson = null,
  weeklyFile,
  extraWeeklyFiles = [],
  emailFile,
  calendarEvents = {},
  sheets = [],
  fetchPlan = [],
  priceQuotes = {},
  docsPlan = [],
  lockFree = true,
  props = {},
  gmailThreads = null,
  gmailAuthError = null,
  refFolders = null,
  inboxTree = null
}) {
  const INDEX_ID = '13VZbYJjdb71lYcL4Qdgs7pMDNN_PdK6W';
  const WEEKLY_FOLDER = '1D-oCpEx6JXGSpf2qEpx-x4BBvibJgoTN';
  const REF_FOLDER_ID = '12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN';
  const INBOX_FOLDER_ID = '1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H';
  const calls = { docsGet: [], fetch: [], yahooFetch: [], sleeps: [], logs: [], puts: [], deletes: [], driveWrites: [], emails: [], triggers: [], refScans: 0 };
  const store = Object.assign({ GITHUB_TOKEN: 'test-token', SYNC_TARGET_MODE: 'github_legacy' }, props);
  let remoteSha = 'sha-1';
  let fetchCount = 0;
  let createdSeq = 0;
  let trigSeq = 0;

  const folders = { [INDEX_ID]: [], [WEEKLY_FOLDER]: [] };
  const makeFile = (id, name, updated, content, parentId) => {
    let fileContent = String(content == null ? '' : content);
    const f = {
      _parent: parentId || null,
      getId: () => id,
      getName: () => name,
      getUrl: () => 'https://docs.google.com/document/d/' + id + '/edit',
      isTrashed: () => false,
      getLastUpdated: () => new Date(updated),
      getBlob: () => ({ getDataAsString: () => fileContent }),
      setContent: next => {
        fileContent = String(next == null ? '' : next);
        calls.driveWrites.push({ id, name, content: fileContent, mode: 'update' });
        return f;
      },
      moveTo: targetFolder => {
        if (f._parent && folders[f._parent]) {
          folders[f._parent] = folders[f._parent].filter(x => x.getId() !== id);
        }
        const tid = targetFolder.getId();
        folders[tid] = folders[tid] || [];
        folders[tid].push(f);
        f._parent = tid;
      }
    };
    if (parentId) {
      folders[parentId] = folders[parentId] || [];
      folders[parentId].push(f);
    }
    return f;
  };

  const files = {
    [MASTER_ID]: makeFile(MASTER_ID, '00_MASTER_LOG_DB', '2026-12-10T14:42:26Z', '', INDEX_ID),
    [BASE_ID]: makeFile(BASE_ID, '00_MASTER_DATA_BASE.json', '2026-11-18T10:54:02Z', JSON.stringify(base), INDEX_ID)
  };
  if (weeklyFile) {
    files['older'] = makeFile('older', '2026-12-04_SYS_Weekly-Work-W49', '2026-12-05T00:00:00Z', '', WEEKLY_FOLDER);
    files[weeklyFile.id] = makeFile(weeklyFile.id, weeklyFile.name, weeklyFile.updated, '', WEEKLY_FOLDER);
  }
  extraWeeklyFiles.forEach(wf => {
    files[wf.id] = makeFile(wf.id, wf.name, wf.updated, '', WEEKLY_FOLDER);
  });
  if (emailFile) {
    files[emailFile.id] = makeFile(emailFile.id, emailFile.name, emailFile.updated, '', INDEX_ID);
  }

  const response = (code, body, headers = {}) => ({
    getResponseCode: () => code,
    getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)),
    getAllHeaders: () => headers
  });

  const cellTextOf = c => {
    const out = [];
    (c.content || []).forEach(el => {
      if (!el.paragraph) return;
      (el.paragraph.elements || []).forEach(pe => {
        if (pe.textRun) out.push(pe.textRun.content || '');
      });
    });
    return out.join('').trim();
  };
  const setCellText = (c, txt) => {
    c.content = [para(String(txt) + '\n')];
  };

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
      getFolderById: id => {
        const makeIter = arr => {
          let idx = 0;
          return { hasNext: () => idx < arr.length, next: () => arr[idx++] };
        };
        const wrapMockFile = f => ({
          getId: () => f.id,
          getName: () => f.name,
          getMimeType: () => f.mimeType || 'application/pdf',
          isTrashed: () => Boolean(f.trashed),
          getDateCreated: () => new Date(f.created || f.updated || '2027-01-01T00:00:00Z'),
          getLastUpdated: () => new Date(f.updated || f.created || '2027-01-01T00:00:00Z')
        });
        const wrapMockFolder = fld => ({
          getId: () => fld.id || fld.name,
          getName: () => fld.name || '',
          isTrashed: () => Boolean(fld.trashed),
          getFiles: () => makeIter((fld.files || []).map(wrapMockFile)),
          getFolders: () => makeIter((fld.subfolders || []).map(wrapMockFolder))
        });
        if (id === REF_FOLDER_ID && Array.isArray(refFolders)) {
          return {
            getId: () => id,
            getFolders: () => {
              calls.refScans++;
              return makeIter(refFolders.map(wrapMockFolder));
            },
            getFiles: () => makeIter([])
          };
        }
        if (id === INBOX_FOLDER_ID && inboxTree) {
          return {
            getId: () => id,
            getFiles: () => makeIter((inboxTree.files || []).map(wrapMockFile)),
            getFolders: () => makeIter((inboxTree.subfolders || []).map(wrapMockFolder))
          };
        }
        return {
          getId: () => id,
          createFile: (name, content, mimeType) => {
            const nid = 'drive-created-' + (++createdSeq);
            const f = makeFile(nid, name, new Date().toISOString(), content, id);
            files[nid] = f;
            calls.driveWrites.push({ id: nid, name, content: String(content), mimeType, mode: 'create' });
            return f;
          }
        };
      },
      searchFiles: q => {
        const pm = String(q || '').match(/'([^']+)'\s+in\s+parents/);
        const folderId = pm ? pm[1] : null;
        let list = folderId ? (folders[folderId] || []).slice() : Object.values(files);
        const exact = String(q || '').match(/title\s*=\s*'([^']+)'/);
        if (exact) list = list.filter(f => f.getName() === exact[1]);
        const contains = String(q || '').match(/title\s+contains\s+'([^']+)'/);
        if (contains) list = list.filter(f => f.getName().indexOf(contains[1]) !== -1);
        let i = 0;
        return { hasNext: () => i < list.length, next: () => list[i++] };
      }
    },
    DocumentApp: {
      ParagraphHeading: { HEADING1: 'H1', HEADING2: 'H2' },
      openById: id => {
        if (!docs[id]) throw new Error('DocumentApp mock: unknown doc ' + id);
        const docObj = docs[id];
        const wrapCell = c => ({ getText: () => cellTextOf(c), setText: v => setCellText(c, v) });
        const wrapRow = r => ({
          getNumCells: () => r.tableCells.length,
          getCell: ci => wrapCell(r.tableCells[ci]),
          appendTableCell: v => {
            const nc = cell(v == null ? '' : String(v));
            r.tableCells.push(nc);
            return wrapCell(nc);
          }
        });
        const wrapTable = t => ({
          getNumRows: () => t.tableRows.length,
          getRow: ri => wrapRow(t.tableRows[ri]),
          appendTableRow: () => {
            const nr = { tableCells: [] };
            t.tableRows.push(nr);
            return wrapRow(nr);
          }
        });
        const elemTextOf = el => {
          if (!el || !el.paragraph || !el.paragraph.elements) return '';
          return el.paragraph.elements.map(e => (e.textRun && e.textRun.content) || '').join('').replace(/\n$/, '');
        };
        const wrapChild = el => ({
          _raw: el,
          getText: () => elemTextOf(el),
          setHeading: h => {
            if (el.paragraph) el.paragraph.paragraphStyle = { namedStyleType: h === 'H1' ? 'HEADING_1' : (h === 'H2' ? 'HEADING_2' : h) };
            return wrapChild(el);
          }
        });
        return {
          getId: () => id,
          getBody: () => ({
            getTables: () => docObj.body.content.filter(el => el.table).map(el => wrapTable(el.table)),
            getNumChildren: () => docObj.body.content.length,
            getChild: idx => wrapChild(docObj.body.content[idx]),
            insertParagraph: (idx, txt) => {
              const el = para(String(txt) + '\n');
              docObj.body.content.splice(idx, 0, el);
              return wrapChild(el);
            },
            appendParagraph: txt => {
              const el = para(String(txt) + '\n');
              docObj.body.content.push(el);
              return wrapChild(el);
            },
            removeChild: child => {
              const raw = child && child._raw ? child._raw : child;
              const i = docObj.body.content.indexOf(raw);
              if (i >= 0) docObj.body.content.splice(i, 1);
            }
          }),
          saveAndClose: () => {}
        };
      },
      create: name => {
        const id = 'created-doc-' + (++createdSeq);
        const elements = [];
        const docApi = doc(name, elements);
        const body = {
          clear: () => { elements.length = 0; },
          appendParagraph: txt => {
            elements.push(para(String(txt) + '\n'));
            return { setHeading: () => {} };
          },
          appendListItem: txt => {
            elements.push(para(String(txt) + '\n'));
            return {};
          },
          appendTable: rows => {
            elements.push(table(rows));
            return {};
          }
        };
        return {
          getId: () => id,
          getUrl: () => 'https://docs.google.com/document/d/' + id + '/edit',
          getBody: () => body,
          saveAndClose: () => {
            docs[id] = docApi;
            files[id] = makeFile(id, name, '2026-12-11T00:00:00Z', '', null);
          }
        };
      }
    },
    CalendarApp: {
      getCalendarsByName: name => {
        const evs = calendarEvents[name];
        if (!evs) return [];
        return [{
          getEvents: (start, end) => evs.filter(e => {
            const st = e.isAllDay ? new Date(e.start + 'T00:00:00+07:00') : new Date(e.start);
            return st >= start && st < end;
          }).map(e => ({
            getTitle: () => e.title,
            isAllDayEvent: () => Boolean(e.isAllDay),
            getAllDayStartDate: () => new Date(e.start + 'T00:00:00+07:00'),
            getAllDayEndDate: () => new Date(e.end + 'T00:00:00+07:00'),
            getStartTime: () => new Date(e.start),
            getEndTime: () => new Date(e.end)
          }))
        }];
      }
    },
    SpreadsheetApp: {
      openById: () => ({
        getSheets: () => sheets.map(sh => ({
          getName: () => sh.name,
          getDataRange: () => ({ getDisplayValues: () => sh.values })
        }))
      })
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        const ym = String(url).match(/^https:\/\/query[12]\.finance\.yahoo\.com\/v8\/finance\/chart\/([^?]+)/);
        if (ym) {
          const sym = decodeURIComponent(ym[1]).toUpperCase();
          calls.yahooFetch.push(sym);
          if (sym in priceQuotes) {
            const q = priceQuotes[sym];
            if (typeof q === 'number') return response(q, { chart: { result: null, error: { description: 'HTTP ' + q } } });
            if (q === null) return response(404, { chart: { result: null, error: { description: 'Not Found' } } });
            return response(200, {
              chart: {
                result: [{
                  meta: {
                    regularMarketPrice: q.price,
                    chartPreviousClose: q.prev || q.price,
                    currency: q.currency || 'USD',
                    marketState: q.state || 'REGULAR'
                  },
                  indicators: { quote: [{ close: q.closes || [q.prev || q.price, q.price] }] }
                }]
              }
            });
          }
          // Default mock quote for existing unit tests (GOOGL, MSFT, OLD, etc.)
          return response(200, {
            chart: {
              result: [{
                meta: { regularMarketPrice: 100, chartPreviousClose: 98, currency: sym.endsWith('.BK') ? 'THB' : 'USD', marketState: 'REGULAR' },
                indicators: { quote: [{ close: [98, 100] }] }
              }]
            }
          });
        }
        fetchCount++;
        calls.fetch.push({ url, method: opts.method });
        const plan = fetchPlan.shift();
        if (plan === 'throw') throw new Error('Exception: Address unavailable: ' + url);
        if (typeof plan === 'number') return response(plan, { message: 'planned ' + plan });
        if (plan === 'sha-changed') { remoteSha = 'sha-2'; return response(409, { message: 'sha mismatch' }); }
        if (opts.method === 'get' && /\/contents\/00_MASTER_DATA\.json\?ref=main$/.test(url)) {
          if (remoteJson) return response(200, JSON.stringify(remoteJson));
          return response(404, { message: 'Not Found' });
        }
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
        if (opts.method === 'delete') {
          const body = JSON.parse(opts.payload);
          calls.deletes.push(body);
          return response(200, { commit: { sha: 'del-commit-' + calls.deletes.length } });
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
      DigestAlgorithm: { SHA_256: 'sha256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (algo, text) => Array.from(crypto.createHash(algo || 'sha256').update(String(text), 'utf8').digest()),
      computeHmacSha256Signature: (val, key) => Array.from(crypto.createHmac('sha256', String(key)).update(String(val), 'utf8').digest()),
      base64Encode: s => (Array.isArray(s) || s instanceof Uint8Array || Buffer.isBuffer(s)
        ? Buffer.from(s)
        : Buffer.from(String(s), 'utf8')).toString('base64'),
      newBlob: s => ({ getBytes: () => Buffer.from(s, 'utf8') }),
      sleep: ms => calls.sleeps.push(ms),
      formatDate: (dt, tz, fmt) => {
        if (fmt === 'yyyy-MM-dd HH:mm:ss') return '2026-12-10 22:00:00';
        const bkk = new Date(dt.getTime() + 7 * 3600000);
        const pad = n => (n < 10 ? '0' + n : String(n));
        if (fmt === 'yyyy-MM-dd') return `${bkk.getUTCFullYear()}-${pad(bkk.getUTCMonth() + 1)}-${pad(bkk.getUTCDate())}`;
        if (fmt === 'HH:mm') return `${pad(bkk.getUTCHours())}:${pad(bkk.getUTCMinutes())}`;
        if (fmt === 'HH') return pad(bkk.getUTCHours());
        return bkk.toISOString();
      }
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: s => ({ setMimeType: () => ({ body: s }) })
    },
    MailApp: {
      sendEmail: (to, subject, body) => { calls.emails.push({ to, subject, body }); }
    },
    GmailApp: {
      getInboxUnreadCount: () => {
        if (gmailAuthError) throw new Error(gmailAuthError);
        if (!gmailThreads) return 0;
        return Object.values(gmailThreads).filter(t => t && t.unread).length;
      },
      getThreadById: id => {
        if (gmailAuthError) throw new Error(gmailAuthError);
        const rec = gmailThreads && gmailThreads[id];
        if (!rec) return null;
        return { _id: id, isUnread: () => Boolean(rec.unread) };
      },
      markThreadsRead: arr => {
        if (gmailAuthError) throw new Error(gmailAuthError);
        (arr || []).forEach(th => {
          if (gmailThreads && gmailThreads[th._id]) gmailThreads[th._id].unread = false;
        });
      },
      markThreadsUnread: arr => {
        if (gmailAuthError) throw new Error(gmailAuthError);
        (arr || []).forEach(th => {
          if (gmailThreads && gmailThreads[th._id]) gmailThreads[th._id].unread = true;
        });
      }
    },
    Session: {
      getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' })
    },
    ScriptApp: {
      WeekDay: { MONDAY: 'MONDAY' },
      getOAuthToken: () => 'oauth',
      getProjectTriggers: () => calls.triggers.slice(),
      deleteTrigger: t => { calls.triggers = calls.triggers.filter(x => x !== t); },
      newTrigger: fn => {
        const rec = {
          handler: fn,
          everyMinutes: null,
          everyDays: null,
          weekDay: null,
          hour: null,
          tz: null,
          getHandlerFunction: () => rec.handler,
          getEventType: () => 'CLOCK',
          getUniqueId: () => 'trig-' + (++trigSeq)
        };
        const tb = {
          everyMinutes: m => { rec.everyMinutes = m; return tb; },
          everyDays: d => { rec.everyDays = d; return tb; },
          onWeekDay: wd => { rec.weekDay = wd; return tb; },
          atHour: h => { rec.hour = h; return tb; },
          inTimezone: tz => { rec.tz = tz; return tb; },
          create: () => { calls.triggers.push(rec); return rec; }
        };
        return { timeBased: () => tb };
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(CODE_PATH, 'utf8'), sandbox, { filename: 'Code.gs' });
  return { sandbox, calls, store, docs, files, fetchCount: () => fetchCount };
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

  assert.strictEqual(out.metadata.schema_version, '6.10-Private-PWA');
  assert.strictEqual(out.metadata.sync.status, 'ok');
  assert.strictEqual(out.metadata.sync.source.weekly_doc, '2026-12-11_SYS_Weekly-Work-W50');
  assert.strictEqual(out.metadata.sync.counts.brief_log, 6);

  assert.ok(env.store.LAST_SYNCED_SIGNATURE.startsWith('6.10.0|'));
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
    fetchPlan: [undefined, undefined, 'throw', 502] // remote GET OK, listing OK, PUT throws, PUT 502, then PUT OK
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
    fetchPlan: [undefined, undefined, 'sha-changed']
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

test('doGet requires token and defaults to cheap status endpoint', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), weeklyFile, props: { CAPTURE_TOKEN: 'secret-tok', LAST_SYNC_STATUS: '{"status":"ok","at":"x"}' } });
  const unauth = JSON.parse(env.sandbox.doGet({ parameter: {} }).body);
  assert.strictEqual(unauth.ok, false);
  assert.match(unauth.error, /Unauthorized/);
  const out = env.sandbox.doGet({ parameter: { token: 'secret-tok' } });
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

test('Level 1A: normalizers fix volume strings, Buddhist/slash dates, yes/no flags, and emit warnings', () => {
  const master = syntheticMaster();
  const briefHeader = ['date', 'am_work', 'am_volume', 'pm_work', 'pm_volume', 'overtime', 'ot_volume', 'home_ward', 'palliative', 'issue', 'action', 'link_proj', 'doc_url'];
  master.body.content.push(table([
    briefHeader,
    ['2569-12-10', 'รพ.สต.ทดสอบ', '30 ราย', 'งานระบบ', '~25', '-', '(รออัปเดต)', 'ใช่', 'ไม่มี', 'i1', 'a1', '-', '-'],
    ['11/12/2026', 'PCU', '15 คน', 'OPD', '0', 'ไม่มี', '0', 'Yes', 'ไม่', 'i2', 'a2', '-', '-']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);

  const d10 = out.brief_log.find(r => r.date === '2026-12-10');
  assert.ok(d10, 'BE year converted to 2026-12-10');
  assert.strictEqual(d10.am_volume, '30');
  assert.strictEqual(d10.pm_volume, '25');
  assert.strictEqual(d10.ot_volume, '0');
  assert.strictEqual(d10.overtime, 'ไม่มี');
  assert.strictEqual(d10.home_ward, 'Y');
  assert.strictEqual(d10.palliative, 'N');

  const d11 = out.brief_log.find(r => r.date === '2026-12-11');
  assert.ok(d11, 'DD/MM/YYYY converted to 2026-12-11');
  assert.strictEqual(d11.am_volume, '15');
  assert.strictEqual(d11.home_ward, 'Y');
  assert.strictEqual(d11.palliative, 'N');

  assert.ok(out.metadata.sync.warnings.some(w => w.includes('พ.ศ.')));
  assert.ok(out.metadata.sync.warnings.some(w => w.includes('30 ราย')));
});

test('Level 1A: smart merge of duplicate same-date live BRIEF_LOG rows preserves morning values', () => {
  const master = syntheticMaster();
  const briefHeader = ['date', 'am_work', 'am_volume', 'pm_work', 'pm_volume', 'overtime', 'ot_volume', 'home_ward', 'palliative', 'issue', 'action', 'link_proj', 'doc_url'];
  master.body.content.push(table([
    briefHeader,
    ['2026-12-12', 'รพ.สต.บ้านสวน', '30', '(รออัปเดต)', '0', 'ไม่มี', '0', 'Y', 'N', 'เช้าตรวจ 30 ราย', '-', 'HA-001', '-'],
    ['2026-12-12', '-', '0', 'พัฒนางานระบบ', '12', 'OPD นอกเวลา', '5', 'N', 'Y', 'บ่ายติดคิว', 'ปรับระบบคิว', '-', 'https://docs.google.com/document/d/W50/edit']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);
  const merged = out.brief_log.filter(r => r.date === '2026-12-12');
  assert.strictEqual(merged.length, 1);
  assert.strictEqual(merged[0].am_work, 'รพ.สต.บ้านสวน');
  assert.strictEqual(merged[0].am_volume, '30', 'morning positive volume preserved');
  assert.strictEqual(merged[0].pm_work, 'พัฒนางานระบบ');
  assert.strictEqual(merged[0].pm_volume, '12');
  assert.strictEqual(merged[0].overtime, 'OPD นอกเวลา');
  assert.strictEqual(merged[0].ot_volume, '5');
  assert.strictEqual(merged[0].home_ward, 'Y');
  assert.strictEqual(merged[0].palliative, 'Y');
  assert.strictEqual(merged[0].issue, 'เช้าตรวจ 30 ราย | บ่ายติดคิว');
  assert.strictEqual(merged[0].action, 'ปรับระบบคิว');
  assert.strictEqual(merged[0].link_proj, 'HA-001');
  assert.strictEqual(merged[0].doc_url, 'https://docs.google.com/document/d/W50/edit');
  assert.ok(out.metadata.sync.warnings.some(w => w.includes('พบวันที่ซ้ำใน BRIEF_LOG: 2026-12-12')));
});

test('Level 1A: Thai-only 3x3 headings parse cleanly', () => {
  const thaiWeekly = doc('2026-12-11_SYS_Weekly-Work-W50', [
    para('รายงานประจำสัปดาห์ที่ 50 (7 – 13 ธันวาคม 2569)\n'),
    table([
      ['วัน / วันที่', 'งานเช้า', 'ยอดเช้า', 'งานบ่าย', 'ยอดบ่าย', 'นอกเวลา', 'รวม', 'Home Ward / Palliative', 'ปัญหาคอขวด & การดำเนินการ'],
      ['ศุกร์ 11 ธ.ค. 2569 (2026-12-11)', 'รพ.สต.', '20', 'OPD GP', '10', '-', '30', 'N / N', 'ok']
    ]),
    para('3 ปัญหาคอขวดหน้างาน\n'),
    para('1. คิวยาว: ผู้ป่วยรอนานช่วงเช้า\n'),
    para('3 ความก้าวหน้าและผลงาน\n'),
    para('1. ปรับระบบคัดกรอง: ลดเวลารอ 20%\n'),
    para('3 ก้าวถัดไป\n'),
    para('1. ติดตามผล: ประชุมประเมินสัปดาห์หน้า\n')
  ]);
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), 'w50-thai': thaiWeekly },
    base: syntheticBase(),
    weeklyFile: { id: 'w50-thai', name: '2026-12-11_SYS_Weekly-Work-W50', updated: '2026-12-11T00:00:00Z' }
  });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);
  assert.strictEqual(out.weekly_summary_3x3.bottlenecks[0].title, 'คิวยาว');
  assert.strictEqual(out.weekly_summary_3x3.wins[0].title, 'ปรับระบบคัดกรอง');
  assert.strictEqual(out.weekly_summary_3x3.actions[0].title, 'ติดตามผล');
});

test('Level 1B: regression guardrail blocks cliff drop, bypass works, and email_digest allows drop with warning', () => {
  const prevOk = JSON.stringify({
    status: 'ok',
    counts: { brief_log: 6, project_board: 2, stock_master: 20, watchlist: 1, note_inbox: 5, email_digest: 18 }
  });
  const master = syntheticMaster();
  // Remove stock_master table and email_digest table; also empty base.stock_master so stock_master drops 20 -> 0
  master.body.content = master.body.content.filter(el => {
    if (!el.table) return true;
    const h = el.table.tableRows[0].tableCells.map(c => c.content[0].paragraph.elements[0].textRun.content).join(',');
    return !h.includes('verdict') && !h.includes('thread_id');
  });
  const baseNoStock = Object.assign({}, syntheticBase(), { stock_master: [] });

  const envBlocked = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() },
    base: baseNoStock,
    weeklyFile,
    props: { LAST_SYNC_STATUS: prevOk }
  });
  assert.throws(() => envBlocked.sandbox.checkAndSyncToGitHub(), /stock_master ลดฮวบจาก 20 เหลือ 0/);
  assert.strictEqual(envBlocked.calls.puts.length, 0);

  // Bypass works, and missing email_digest is a non-fatal warning
  const bypassStatus = envBlocked.sandbox.forceSyncBypassGuardrail();
  assert.strictEqual(bypassStatus.status, 'ok');
  assert.strictEqual(envBlocked.calls.puts.length, 1);
  assert.ok(bypassStatus.warnings.some(w => w.includes('EMAIL_DIGEST')));

  // email_digest drop alone (without stock_master drop) does NOT block push
  const prevEmailOk = JSON.stringify({
    status: 'ok',
    counts: { brief_log: 6, project_board: 2, stock_master: 1, watchlist: 1, note_inbox: 5, email_digest: 18 }
  });
  const masterNoEmail = syntheticMaster();
  masterNoEmail.body.content = masterNoEmail.body.content.filter(el => {
    if (!el.table) return true;
    const h = el.table.tableRows[0].tableCells.map(c => c.content[0].paragraph.elements[0].textRun.content).join(',');
    return !h.includes('thread_id');
  });
  const envEmailDrop = makeEnv({
    docs: { [MASTER_ID]: masterNoEmail, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { LAST_SYNC_STATUS: prevEmailOk }
  });
  const okStatus = envEmailDrop.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(okStatus.status, 'ok');
  assert.ok(okStatus.warnings.some(w => w.includes('EMAIL_DIGEST')));
});

test('Level 2A: dedicated 00_EMAIL_DIGEST_LATEST doc overrides Section 7 and falls back when empty', () => {
  const emailDoc = doc('00_EMAIL_DIGEST_LATEST', [
    table([
      ['thread_id', 'date', 'time', 'digest_batch', 'category', 'sender', 'subject', 'summary', 'gmail_url'],
      ['ded1', '2026-12-11', '07:30', '2026-12-11', 'Action items', 'Boss', 'Dedicated doc mail', 'summary', '-']
    ])
  ]);
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly(), 'email-doc-id': emailDoc },
    base: syntheticBase(),
    weeklyFile,
    emailFile: { id: 'email-doc-id', name: '00_EMAIL_DIGEST_LATEST', updated: '2026-12-11T01:00:00Z' }
  });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  assert.strictEqual(status.email_source, 'dedicated_doc');
  const out = decodePut(env.calls.puts[0]);
  assert.deepStrictEqual(out.email_digest.map(e => e.thread_id), ['ded1']);
  assert.strictEqual(out.metadata.sync.email_source, 'dedicated_doc');

  // Empty dedicated doc -> gracefully falls back to Section 7 in 00_MASTER_LOG_DB
  const emptyEmailDoc = doc('00_EMAIL_DIGEST_LATEST', [
    table([['thread_id', 'date', 'time', 'digest_batch', 'category', 'sender', 'subject', 'summary', 'gmail_url']])
  ]);
  const envFallback = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly(), 'email-doc-id': emptyEmailDoc },
    base: syntheticBase(),
    weeklyFile,
    emailFile: { id: 'email-doc-id', name: '00_EMAIL_DIGEST_LATEST', updated: '2026-12-11T01:00:00Z' }
  });
  const fbStatus = envFallback.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(fbStatus.email_source, 'master_doc_fallback');
  const fbOut = decodePut(envFallback.calls.puts[0]);
  assert.deepStrictEqual(fbOut.email_digest.map(e => e.thread_id), ['bbb']);
});

test('Level 2A: initEmailDigestDoc creates 00_EMAIL_DIGEST_LATEST once and is idempotent', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const first = env.sandbox.initEmailDigestDoc();
  assert.strictEqual(first.created, true);
  assert.strictEqual(first.name, '00_EMAIL_DIGEST_LATEST');
  assert.strictEqual(env.store.EMAIL_DIGEST_DOC_ID, first.id);

  const second = env.sandbox.initEmailDigestDoc();
  assert.strictEqual(second.created, false);
  assert.strictEqual(second.id, first.id);
});

test('Level 2B: ISO week math handles W50, W51, and cross-year W53/W01', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase() });
  const w50 = env.sandbox.getIsoWeekInfo_(env.sandbox.parseUtcYmd_('2026-12-07'));
  assert.strictEqual(w50.fileName, '2026-12-11_SYS_Weekly-Work-W50');
  assert.strictEqual(w50.rangeThai, '7 – 13 ธันวาคม 2569');

  const w51 = env.sandbox.getIsoWeekInfo_(env.sandbox.parseUtcYmd_('2026-12-14'));
  assert.strictEqual(w51.fileName, '2026-12-18_SYS_Weekly-Work-W51');
  assert.strictEqual(w51.rangeThai, '14 – 20 ธันวาคม 2569');

  const w53 = env.sandbox.getIsoWeekInfo_(env.sandbox.parseUtcYmd_('2026-12-28'));
  assert.strictEqual(w53.fileName, '2027-01-01_SYS_Weekly-Work-W53');
  assert.strictEqual(w53.rangeThai, '28 ธันวาคม 2569 – 3 มกราคม 2570');

  const w01 = env.sandbox.getIsoWeekInfo_(env.sandbox.parseUtcYmd_('2027-01-04'));
  assert.strictEqual(w01.fileName, '2027-01-08_SYS_Weekly-Work-W01');
  assert.strictEqual(w01.rangeThai, '4 – 10 มกราคม 2570');
});

test('Level 2B: createWeeklyWorkDoc_ merges Calendar (P1) + Schedule Sheet (P2), is idempotent, and round-trips through extractWeeklyData_', () => {
  const decSheetValues = [
    ['', 'ตารางงานแพทย์เวชศาสตร์ครอบครัว (ธันวาคม 2569)'],
    [],
    ['', '', '', 'เช้า 08.30-12.00 น.', '', '', '', '', '', 'บ่าย 13.00-16.30 น.', '', '', '', '', '', 'All day', '', '', '', 'รายชื่อแพทย์'],
    ['', 'วัน', '', 'ลง รพ.สต.', 'PCU รพ.สท.', 'PCU ริมน้ำ 1', 'PCU ริมน้ำ 2', 'PCU ริมน้ำ 3', 'OPD palliative',
      'OPD ตรวจสุขภาพ', 'Telemed', 'เรือนจำ', 'OPD LM', 'OPD geriatric', 'OPD GP', 'Home ward', 'IPD palliative', 'ลา / เรียน', '', 'นพ.วสุวัต'],
    ['', '14', 'จ', 'วสุวัต, ธนวิชญ์', '', '', '', '', '', '', '', '', '', '', 'ธนวิชญ์', '', '', '', '', '10'],
    ['', '15', 'อ', 'วสุวัต, ธนวิชญ์', '', '', '', '', '', '', 'ธนวิชญ์', '', '', '', '', '', '', '', '', '10'],
    ['', '16', 'พ', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '10'],
    ['', '17', 'พฤ', '', 'ธนวิชญ์', '', '', '', '', '', '', '', 'ธนวิชญ์', '', '', '', '', '', '', '10'],
    ['', '18', 'ศ', 'วสุวัต, จีริสุดา, ธนวิชญ์', '', '', '', '', '', '', '', '', '', '', 'ธนวิชญ์', '', '', '', '', '10'],
    ['', '19', 'ส', '', '', '', '', '', '', '', '', '', '', '', '', 'ธนวิชญ์', '', '', '', '10'],
    ['', '20', 'อา', '', '', '', '', '', '', '', '', '', '', '', '', '', 'ธนวิชญ์', '', '', '10']
  ];
  const calendarEvents = {
    JOB: [
      { title: 'รพ.สต.บ้านสวน', isAllDay: false, start: '2026-12-14T08:30:00+07:00', end: '2026-12-14T12:00:00+07:00' },
      { title: 'OPD นอกเวลา', isAllDay: false, start: '2026-12-15T16:30:00+07:00', end: '2026-12-15T20:30:00+07:00' },
      { title: 'วันหยุดชดเชยพิเศษ', isAllDay: true, start: '2026-12-16', end: '2026-12-17' }
    ],
    'Pealpeal-JOB': [
      { title: 'Yoga', isAllDay: false, start: '2026-12-18T18:00:00+07:00', end: '2026-12-18T19:00:00+07:00' }
    ]
  };
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster() },
    base: syntheticBase(),
    calendarEvents,
    sheets: [{ name: 'ธ.ค.69', values: decSheetValues }]
  });

  const monday = env.sandbox.parseUtcYmd_('2026-12-14');
  const created = env.sandbox.createWeeklyWorkDoc_(monday);
  assert.strictEqual(created.created, true);
  assert.strictEqual(created.name, '2026-12-18_SYS_Weekly-Work-W51');
  assert.strictEqual(created.days, 7);

  // Idempotent on second call
  const second = env.sandbox.createWeeklyWorkDoc_(monday);
  assert.strictEqual(second.created, false);
  assert.strictEqual(second.id, created.id);

  // Round-trip: parse the generated Google Doc back via extractWeeklyData_
  const parsed = env.sandbox.extractWeeklyData_(env.docs[created.id], env.files[created.id], []);
  assert.strictEqual(parsed.meta.week_code, 'W51');
  assert.strictEqual(parsed.meta.date_range_short, '14 – 20 ธ.ค.');
  assert.strictEqual(parsed.schedule.length, 7);
  // Mon 14: Calendar P1 (รพ.สต.บ้านสวน) + Sheet P2 PM (OPD GP)
  assert.strictEqual(parsed.schedule[0].am_work, 'รพ.สต.บ้านสวน');
  assert.strictEqual(parsed.schedule[0].pm_work, 'OPD GP');
  // Tue 15: Sheet AM (รพ.สต.) + Sheet PM (Telemed) + Calendar OT (OPD นอกเวลา)
  assert.strictEqual(parsed.schedule[1].am_work, 'รพ.สต.');
  assert.strictEqual(parsed.schedule[1].pm_work, 'Telemed');
  assert.strictEqual(parsed.schedule[1].overtime, 'OPD นอกเวลา');
  // Wed 16: Calendar all-day holiday overrides defaults
  assert.strictEqual(parsed.schedule[2].am_work, 'วันหยุดชดเชยพิเศษ');
  // Thu 17: Sheet AM normalized 'PCU รพ.สท. (OPD Fammed)' + PM 'OPD LM'
  assert.strictEqual(parsed.schedule[3].am_work, 'PCU รพ.สท. (OPD Fammed)');
  assert.strictEqual(parsed.schedule[3].pm_work, 'OPD LM');
  // Fri 18: Sheet PM 'OPD GP' + Calendar evening 'Yoga (18:00–19:00)'
  assert.strictEqual(parsed.schedule[4].pm_work, 'OPD GP / Yoga (18:00–19:00)');
  // Sat 19: Home ward from sheet -> home_ward='Y'
  assert.strictEqual(parsed.schedule[5].home_ward, 'Y');
  assert.strictEqual(parsed.schedule[5].am_work, 'Home ward');
  // Sun 20: IPD palliative from sheet -> palliative='Y'
  assert.strictEqual(parsed.schedule[6].palliative, 'Y');
});

test('Level 2B: getLatestWeeklyFile_ prefers current week over pre-created future-week doc and switches on Monday', () => {
  const env = makeEnv({
    docs: {},
    base: syntheticBase(),
    weeklyFile: { id: 'w50-id', name: '2026-12-11_SYS_Weekly-Work-W50', updated: '2026-12-11T06:00:00Z' },
    extraWeeklyFiles: [
      { id: 'w51-id', name: '2026-12-18_SYS_Weekly-Work-W51', updated: '2026-12-11T08:00:00Z' }
    ]
  });
  // Friday W50 (2026-12-11) -> must pick W50, not pre-created W51
  assert.strictEqual(env.sandbox.getLatestWeeklyFile_(new Date('2026-12-11T17:00:00+07:00')).getName(), '2026-12-11_SYS_Weekly-Work-W50');
  // Sunday W50 night (2026-12-13 23:30 ICT) -> still W50
  assert.strictEqual(env.sandbox.getLatestWeeklyFile_(new Date('2026-12-13T23:30:00+07:00')).getName(), '2026-12-11_SYS_Weekly-Work-W50');
  // Monday W51 morning (2026-12-14 00:10 ICT) -> switches to W51 automatically
  assert.strictEqual(env.sandbox.getLatestWeeklyFile_(new Date('2026-12-14T00:10:00+07:00')).getName(), '2026-12-18_SYS_Weekly-Work-W51');
});

test('Level 1A: PROJECT_BOARD normalizers fix domain, phase, blocker, dates, impact, and skip blank rows', () => {
  const master = syntheticMaster();
  const projHeader = ['proj_id', 'name', 'domain', 'phase', 'stakeholder', 'blocker', 'next_action', 'due', 'last_update', 'impact', 'doc_url'];
  master.body.content.push(table([
    projHeader,
    ['', '', '', '', '', '', '', '', '', '', ''],
    ['tm-001', 'Telemedicine Flow', 'telemed', 'In-Progress', 'ทีมเภสัช', 'None', 'ทดสอบส่งยา', '2569-12-20', '12/12/2026', 'high', '-'],
    ['pal-001', 'Palliative Protocol', 'palliative', 'Completed', 'ทีม PC', 'ไม่มีปัญหา', 'ติดตามผล', '-', '2026-12-11', 'mid', 'https://docs.google.com/document/d/PAL1/edit']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);

  assert.strictEqual(out.project_board.length, 4, 'blank row skipped, 2 existing + 2 new');
  const tm = out.project_board.find(p => p.proj_id === 'TM-001');
  assert.ok(tm, 'proj_id uppercased to TM-001');
  assert.strictEqual(tm.domain, 'telemedicine');
  assert.strictEqual(tm.phase, 'in-progress');
  assert.strictEqual(tm.blocker, '-');
  assert.strictEqual(tm.due, '2026-12-20');
  assert.strictEqual(tm.last_update, '2026-12-12');
  assert.strictEqual(tm.impact, 'High');

  const pal = out.project_board.find(p => p.proj_id === 'PAL-001');
  assert.ok(pal);
  assert.strictEqual(pal.phase, 'done');
  assert.strictEqual(pal.blocker, '-');
  assert.strictEqual(pal.due, '-');
  assert.strictEqual(pal.impact, 'Medium');

  assert.ok(out.metadata.sync.warnings.some(w => w.includes('telemed')));
  assert.ok(out.metadata.sync.warnings.some(w => w.includes('In-Progress')));
  assert.ok(out.metadata.sync.warnings.some(w => w.includes('พ.ศ.')));
});

test('Level 1A: PROJECT_BOARD smart dedupe merges duplicate proj_id rows and clears resolved blocker', () => {
  const master = syntheticMaster();
  const projHeader = ['proj_id', 'name', 'domain', 'phase', 'stakeholder', 'blocker', 'next_action', 'due', 'last_update', 'impact', 'doc_url'];
  master.body.content.push(table([
    projHeader,
    ['COC-001', 'Smart COC', 'pcu-service', 'in-progress', 'ทีม IT, พยาบาลชุมชน', 'ติดลิงก์', 'ส่ง KPI', '2026-11-30', '2026-11-28', 'High', 'https://docs.google.com/document/d/COC1/edit'],
    ['COC-001', '-', 'pcu-service', 'done', '-', 'None', 'ปิดโครงการ', '-', '2026-12-12', 'High', '-']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);

  const coc = out.project_board.filter(p => p.proj_id === 'COC-001');
  assert.strictEqual(coc.length, 1);
  assert.strictEqual(coc[0].name, 'Smart COC');
  assert.strictEqual(coc[0].stakeholder, 'ทีม IT, พยาบาลชุมชน');
  assert.strictEqual(coc[0].doc_url, 'https://docs.google.com/document/d/COC1/edit');
  assert.strictEqual(coc[0].phase, 'done');
  assert.strictEqual(coc[0].blocker, '-');
  assert.strictEqual(coc[0].next_action, 'ปิดโครงการ');
  assert.strictEqual(coc[0].due, '2026-11-30');
  assert.strictEqual(coc[0].last_update, '2026-12-12');
  assert.ok(out.metadata.sync.warnings.some(w => w.includes('พบ proj_id ซ้ำใน PROJECT_BOARD: COC-001')));
});

test('v6.1.3: OT time-range regex extracts patient count, not clock hour, and weekday holiday is not weekend', () => {
  const header = ['วัน / วันที่', 'งานเช้า (am_work)', 'ยอดเช้า (am_vol)', 'งานบ่าย (pm_work)', 'ยอดบ่าย (pm_vol)',
    'เวรนอกเวลา (overtime / ot_vol)', 'รวม (ราย)', 'Home Ward / Palliative', 'ปัญหาคอขวด (Issues) & การดำเนินการ (Actions)'];
  const wDoc = doc('2026-12-25_SYS_Weekly-Work-W52', [
    para('2026-12-25_SYS_Weekly-Work-W52\n'),
    table([
      header,
      ['จันทร์ 21 ธ.ค. 2569 (2026-12-21)', 'รพ.สต.', '20', 'OPD', '10', 'OPD นอกเวลา (16:30-20:30) 12 ราย', '42', 'N / N', '-'],
      ['อังคาร 22 ธ.ค. 2569 (2026-12-22)', 'รพ.สต.', '18', 'OPD', '9', 'OPD นอกเวลา (16:30-20:30)', '27', 'N / N', '-'],
      ['พุธ 23 ธ.ค. 2569 (2026-12-23)', 'รพ.สต.', '15', 'OPD', '8', 'OPD นอกเวลา 9', '32', 'N / N', '-'],
      ['พฤหัสบดี 24 ธ.ค. 2569 (2026-12-24) — วันหยุดนักขัตฤกษ์', '-', '-', '-', '-', '-', '-', 'N / N', 'หยุดพิเศษ'],
      ['ศุกร์ 25 ธ.ค. 2569 (2026-12-25)', 'รพ.สต.', '22', 'OPD', '11', '-', '33', 'N / N', '-'],
      ['เสาร์ 26 ธ.ค. 2569 (2026-12-26)', '-', '-', '-', '-', '-', '-', 'N / N', '-'],
      ['อาทิตย์ 27 ธ.ค. 2569 (2026-12-27)', '-', '-', '-', '-', '-', '-', 'N / N', '-']
    ])
  ]);
  const env = makeEnv({ docs: {}, base: syntheticBase() });
  const parsed = env.sandbox.extractWeeklyData_(wDoc, null, []);
  assert.strictEqual(parsed.schedule[0].ot_volume, '12', 'explicit unit wins over clock hour');
  assert.strictEqual(parsed.schedule[1].ot_volume, '-', 'clock time without count stays "-"');
  assert.strictEqual(parsed.schedule[2].ot_volume, '9', 'bare count after stripping times works');
  assert.strictEqual(parsed.schedule[3].am_work, '-', 'weekday holiday must not become วันหยุดสุดสัปดาห์');
  assert.strictEqual(parsed.schedule[5].am_work, 'วันหยุดสุดสัปดาห์', 'Saturday still defaults to weekend');
});

test('v6.1.3: email digest guards placeholder thread_id and dedicated doc keeps rows missing digest_batch', () => {
  const emailDoc = doc('00_EMAIL_DIGEST_LATEST', [
    table([
      ['thread_id', 'date', 'time', 'digest_batch', 'category', 'sender', 'subject', 'summary', 'gmail_url'],
      ['-', '2026-12-30', '23:45', '', 'action', 'Boss', 'No batch cell', 'late night', 'javascript:alert(1)'],
      ['abc/def 1', '2026-12-31', '05:00', '2026-12-31', 'news', 'App', 'With id', 'morning', '-']
    ])
  ]);
  const env = makeEnv({ docs: {}, base: syntheticBase() });
  const emails = env.sandbox.extractEmailDigestFromDoc_(emailDoc, []);
  assert.strictEqual(emails.length, 2, 'previous-night row without digest_batch retained in dedicated doc');
  assert.strictEqual(emails[0].gmail_url, 'https://mail.google.com/mail/u/0/#inbox', 'placeholder thread_id and unsafe url fall back to #inbox');
  assert.strictEqual(emails[1].gmail_url, 'https://mail.google.com/mail/u/0/#all/abc%2Fdef%201', 'thread_id is URL-encoded');
});

test('v6.1.3: NOTE_INBOX and WATCHLIST defensive normalizers repair shifted/corrupted rows', () => {
  const master = syntheticMaster();
  master.body.content.push(table([
    ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'],
    ['2026-11-15', 'lumbar CSF 4th year.pdf', 'Lecture slides on lumbar puncture and CSF analysis (CMU)', 'Y', 'Internal medicine', 'https://drive.google.com/file/d/1ABC/view', '-']
  ]));
  master.body.content.push(table([
    ['date_screened', 'ticker', 'market', 'criteria_summary', 'score', 'level', 'status', 'screen_doc_ref'],
    ['2026-12-02', 'KKP', 'SET', 'P/E<10', '88', 'deep_dived', 'pending_deep_dive', 'https://docs.google.com/document/d/KKP/edit']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);

  const repairedNote = out.note_inbox.find(n => n.source_file === 'lumbar CSF 4th year.pdf');
  assert.ok(repairedNote);
  assert.strictEqual(repairedNote.origin, 'lecture');
  assert.strictEqual(repairedNote.topic, 'Lecture slides on lumbar puncture and CSF analysis (CMU)');
  assert.strictEqual(repairedNote.processed, 'Y');
  assert.strictEqual(repairedNote.links_to, 'Internal medicine');
  assert.strictEqual(repairedNote.doc_url, 'https://drive.google.com/file/d/1ABC/view');

  const kkp = out.watchlist.find(w => w.ticker === 'KKP');
  assert.ok(kkp);
  assert.strictEqual(kkp.level, 'High');
  assert.strictEqual(kkp.status, 'deep_dived');

  assert.ok(out.metadata.sync.warnings.some(w => w.includes('NOTE_INBOX[lumbar CSF 4th year.pdf]')));
  assert.ok(out.metadata.sync.warnings.some(w => w.includes('WATCHLIST[KKP]')));
});

test('v6.1.3: pushPayloadToGitHub_ outputs minified JSON (no pretty-print indentation)', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const rawJson = Buffer.from(env.calls.puts[0].content, 'base64').toString('utf8');
  assert.ok(!rawJson.includes('\n  '), 'pushed JSON must be minified');
  assert.strictEqual(JSON.parse(rawJson).metadata.sync.code_version, '6.10.0');
});

test('v6.2.0: resolveYahooSymbolCandidates_ handles US, SET/mai, DR, ETF, HK, Crypto, Gold, and overrides', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase() });
  const r = (t, m, ov) => Array.from(env.sandbox.resolveYahooSymbolCandidates_(t, m, ov));
  assert.deepStrictEqual(r('NVDA', 'US'), ['NVDA']);
  assert.deepStrictEqual(r('BRK.B', 'US'), ['BRK-B', 'BRK.B']);
  assert.deepStrictEqual(r('SCB', 'SET'), ['SCB.BK', 'SCB']);
  assert.deepStrictEqual(r('MEB', 'mai'), ['MEB.BK', 'MEB']);
  assert.deepStrictEqual(r('NVDA80', 'DR'), ['NVDA80.BK', 'NVDA80']);
  assert.deepStrictEqual(r('JEPQ', 'ETF'), ['JEPQ', 'JEPQ.BK']);
  assert.deepStrictEqual(r('700', 'HK'), ['0700.HK', '700.HK']);
  assert.deepStrictEqual(r('BTC', 'Crypto'), ['BTC-USD', 'BTC']);
  assert.deepStrictEqual(r('GOLD', 'Commodity'), ['GC=F']);
  assert.deepStrictEqual(r('CUSTOM', 'US', { CUSTOM: 'MY.BK' }), ['MY.BK', 'CUSTOM']);
});

test('v6.2.0: dailyPriceRefresh refreshes all assets and installAllTriggers schedules 04:00 BKK', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    priceQuotes: {
      GOOGL: { price: 310.5, prev: 300, closes: [300, 310.5], currency: 'USD' },
      MSFT: { price: 420.25, prev: 410, closes: [410, 420.25], currency: 'USD' }
    }
  });
  env.sandbox.installAllTriggers();
  env.sandbox.installAllTriggers(); // idempotent check
  assert.strictEqual(env.calls.triggers.length, 3, 'should have exactly 3 triggers without duplicates');
  const priceTrig = env.calls.triggers.find(t => t.handler === 'dailyPriceRefresh');
  assert.ok(priceTrig, 'dailyPriceRefresh trigger created');
  assert.strictEqual(priceTrig.everyDays, 1);
  assert.strictEqual(priceTrig.hour, 4);
  assert.strictEqual(priceTrig.tz, 'Asia/Bangkok');

  const st = env.sandbox.dailyPriceRefresh();
  assert.strictEqual(st.status, 'ok');
  assert.strictEqual(st.price_sync.status, 'ok');
  assert.strictEqual(st.price_sync.ok, 2);
  assert.strictEqual(st.price_sync.failed, 0);
  const out = decodePut(env.calls.puts[0]);
  assert.strictEqual(out.stock_master[0].price_live, 310.5);
  assert.strictEqual(out.stock_master[0].price_live_chg_pct, 3.5);
  assert.strictEqual(out.stock_master[0].price_live_currency, 'USD');
  assert.strictEqual(out.stock_master[0].price_live_status, 'ok');
  assert.strictEqual(out.watchlist[0].price_live, 420.25);
});

test('v6.2.0: newly added asset auto-fetches price on regular sync without re-fetching cached assets', () => {
  const master = syntheticMaster();
  const env = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    priceQuotes: {
      GOOGL: { price: 300, prev: 295, closes: [295, 300], currency: 'USD' },
      MSFT: { price: 400, prev: 395, closes: [395, 400], currency: 'USD' },
      'SCB.BK': { price: 148.5, prev: 145, closes: [145, 148.5], currency: 'THB' }
    }
  });
  env.sandbox.checkAndSyncToGitHub();
  env.calls.yahooFetch.length = 0;

  // Simulate adding a brand-new stock SCB (SET) and changing master doc updated timestamp
  const stockTbl = master.body.content.find(el => el.table && el.table.tableRows[0].tableCells.length === 9);
  stockTbl.table.tableRows.push({
    tableCells: ['2026-12-11', 'SCB', 'SCB X', 'SET', 'Bank', 'buy', 'high', 'Div', '-'].map(cell)
  });
  env.files[MASTER_ID].getLastUpdated = () => new Date('2026-12-11T10:00:00Z');

  const st2 = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(st2.status, 'ok');
  assert.deepStrictEqual(env.calls.yahooFetch, ['SCB.BK'], 'only the newly added ticker should be fetched');
  const out2 = decodePut(env.calls.puts[1]);
  const scb = out2.stock_master.find(s => s.ticker === 'SCB');
  assert.strictEqual(scb.price_live, 148.5);
  assert.strictEqual(scb.price_live_currency, 'THB');
});

test('v6.2.0: failed price fetch emits explicit warning, error metadata, preserves stale price, and emails alert', () => {
  const master = syntheticMaster();
  const env = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    priceQuotes: {
      GOOGL: { price: 300, prev: 295, closes: [295, 300], currency: 'USD' },
      MSFT: { price: 400, prev: 395, closes: [395, 400], currency: 'USD' }
    }
  });
  env.sandbox.dailyPriceRefresh();
  assert.strictEqual(env.calls.emails.length, 0, 'no failure email when all succeed');

  // Now simulate GOOGL returning 404 while MSFT succeeds
  const env2 = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { ASSET_PRICE_CACHE_V1: env.store.ASSET_PRICE_CACHE_V1 },
    priceQuotes: {
      GOOGL: 404,
      MSFT: { price: 405, prev: 400, closes: [400, 405], currency: 'USD' }
    }
  });
  const st = env2.sandbox.dailyPriceRefresh();
  assert.strictEqual(st.price_sync.status, 'partial');
  assert.strictEqual(st.price_sync.failed, 1);
  assert.strictEqual(st.price_sync.failed_items[0].ticker, 'GOOGL');
  assert.ok(st.warnings.some(w => w.includes('PRICE_SYNC[GOOGL]')), 'must emit PRICE_SYNC warning');
  const out = decodePut(env2.calls.puts[0]);
  assert.strictEqual(out.stock_master[0].price_live, 300, 'stale cached price preserved');
  assert.strictEqual(out.stock_master[0].price_live_status, 'error');
  assert.strictEqual(out.stock_master[0].price_live_stale, true);
  assert.ok(out.stock_master[0].price_live_error.includes('404'));
  assert.strictEqual(env2.calls.emails.length, 1, 'failure email alert must be sent');
  assert.ok(env2.calls.emails[0].subject.includes('ซิงก์ราคาสินทรัพย์ไม่สำเร็จ'));
});

test('v6.2.0: doPost validates token and handles ping, capture_note, capture_clinic upsert, capture_project, and sync_marks', () => {
  const master = syntheticMaster();
  const env = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { CAPTURE_TOKEN: 'secret-123' }
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // Bad token
  assert.strictEqual(post({ token: 'wrong', action: 'ping' }).ok, false);

  // Ping
  const ping = post({ token: 'secret-123', action: 'ping' });
  assert.strictEqual(ping.ok, true);
  assert.strictEqual(ping.version, '6.10.0');

  // capture_note (7 cols)
  const noteRes = post({
    token: 'secret-123',
    action: 'capture_note',
    title: 'Shared Paper.pdf',
    origin: 'web',
    topic: 'Clinical guideline update',
    links_to: 'Fammed knowledge',
    url: 'https://example.com/paper',
    sync: false
  });
  assert.strictEqual(noteRes.ok, true);
  assert.strictEqual(noteRes.mode, 'appended');
  const noteTbl = master.body.content.find(el => el.table && el.table.tableRows[0].tableCells.length === 7);
  const lastNoteRow = noteTbl.table.tableRows[noteTbl.table.tableRows.length - 1];
  assert.strictEqual(lastNoteRow.tableCells.length, 7);

  // capture_clinic upsert (must preserve existing am_volume on same date 2026-12-02!)
  const clinicRes = post({
    token: 'secret-123',
    action: 'capture_clinic',
    date: '2026-12-02',
    pm_work: 'OPD Fammed',
    pm_volume: '18',
    sync: true
  });
  assert.strictEqual(clinicRes.ok, true);
  assert.strictEqual(clinicRes.mode, 'updated');
  assert.strictEqual(clinicRes.synced, true);
  const out = decodePut(env.calls.puts[0]);
  const row1202 = out.brief_log.find(r => r.date === '2026-12-02');
  assert.strictEqual(row1202.am_volume, '25', 'existing morning volume must be preserved on afternoon update');
  assert.strictEqual(row1202.pm_volume, '18');
  assert.ok(out.note_inbox.some(n => n.source_file === 'Shared Paper.pdf'));

  // capture_project update + append
  const projUpd = post({ token: 'secret-123', action: 'capture_project', proj_id: 'HA-001', phase: 'done', sync: false });
  assert.strictEqual(projUpd.ok, true);
  assert.strictEqual(projUpd.mode, 'updated');
  const projAdd = post({ token: 'secret-123', action: 'capture_project', proj_id: 'AI-001', name: 'New AI Tool', phase: 'planning', sync: false });
  assert.strictEqual(projAdd.ok, true);
  assert.strictEqual(projAdd.mode, 'appended');
  const projTbl = master.body.content.find(el => el.table && el.table.tableRows[0].tableCells.length === 11);
  assert.strictEqual(projTbl.table.tableRows[projTbl.table.tableRows.length - 1].tableCells.length, 11);

  // sync_marks merge
  const m1 = post({ token: 'secret-123', action: 'sync_marks', mode: 'merge', done: { 'mail:1': 1 }, pins: { 'stock:KKP': 1 } });
  assert.strictEqual(m1.ok, true);
  const m2 = post({ token: 'secret-123', action: 'sync_marks', mode: 'merge', done: { 'mail:2': 1 }, pins: {} });
  assert.strictEqual(m2.marks.done['mail:1'], 1);
  assert.strictEqual(m2.marks.done['mail:2'], 1);
  assert.strictEqual(m2.marks.pins['stock:KKP'], 1);
});

test('v6.1.3: readScheduleSheetWeek_ supports SCHEDULE_SHEET_ID_<BE_YEAR> override', () => {
  const janSheet = [
    ['', 'ตารางงานแพทย์ (มกราคม 2570)'],
    [],
    ['', '', '', 'เช้า 08.30-12.00 น.', 'บ่าย 13.00-16.30 น.', 'รายชื่อแพทย์'],
    ['', 'วัน', '', 'ลง รพ.สต.', 'OPD GP', 'นพ.ธนวิชญ์'],
    ['', '1', 'ศ', 'ธนวิชญ์', 'ธนวิชญ์', '10']
  ];
  const env = makeEnv({
    docs: {},
    base: syntheticBase(),
    sheets: [{ name: 'ม.ค.70', values: janSheet }],
    props: { SCHEDULE_SHEET_ID_2570: 'sheet-2570-id' }
  });
  // Verify SpreadsheetApp.openById receives the overridden 2570 sheet ID
  let openedId = '';
  const origOpen = env.sandbox.SpreadsheetApp.openById;
  env.sandbox.SpreadsheetApp.openById = id => { openedId = id; return origOpen(id); };
  const week = env.sandbox.readScheduleSheetWeek_(env.sandbox.parseUtcYmd_('2026-12-28'));
  assert.strictEqual(openedId, 'sheet-2570-id');
  assert.deepStrictEqual(Array.from(week['2027-01-01'].am), ['รพ.สต.']);
  assert.ok(env.calls.logs.some(l => l.includes('ไม่พบแท็บ "ธ.ค.69"')), 'logs warning for missing tab');
});

test('v6.2.0: same source_file with different doc_urls are BOTH retained', () => {
  const base = Object.assign({}, syntheticBase(), {
    note_inbox: [
      { captured: '2026-09-20', source_file: 'book_spirometry.pdf', origin: 'notability', topic: 'old copy', processed: 'Y', links_to: 'Occmed', doc_url: 'https://drive.google.com/file/d/OLD_ID_1/view' }
    ]
  });
  const master = syntheticMaster();
  master.body.content.push(table([
    ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'],
    ['2026-12-11', 'book_spirometry.pdf', 'lecture', 'new copy', 'Y', 'Occmed', 'https://drive.google.com/file/d/NEW_ID_2/view?usp=drivesdk']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base, weeklyFile });
  assert.strictEqual(env.sandbox.checkAndSyncToGitHub().status, 'ok');
  const out = decodePut(env.calls.puts[0]);
  const matches = out.note_inbox.filter(n => n.source_file === 'book_spirometry.pdf');
  assert.strictEqual(matches.length, 2, 'both distinct Drive IDs must be retained');
  assert.ok(matches.some(n => n.doc_url.includes('OLD_ID_1')));
  assert.ok(matches.some(n => n.doc_url.includes('NEW_ID_2')));
});

test('v6.2.0: live note matching existing doc_url (ignoring ?usp=drivesdk) upserts in-place without duplicating', () => {
  const base = Object.assign({}, syntheticBase(), {
    note_inbox: [
      { captured: '2026-12-10', source_file: 'ergo_2 (1).pdf', origin: 'other', topic: '-', processed: 'N', links_to: 'Occmed', doc_url: 'https://drive.google.com/file/d/ERGO123/view' }
    ]
  });
  const master = syntheticMaster();
  master.body.content.push(table([
    ['captured', 'source_file', 'origin', 'topic', 'processed', 'links_to', 'doc_url'],
    ['2026-12-31', 'ergo_2 (1).pdf', 'lecture', 'Ergonomics updated', 'Y', 'Occmed', 'https://drive.google.com/file/d/ERGO123/view?usp=drivesdk']
  ]));
  const env = makeEnv({ docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() }, base, weeklyFile });
  assert.strictEqual(env.sandbox.checkAndSyncToGitHub().status, 'ok');
  const out = decodePut(env.calls.puts[0]);
  const matches = out.note_inbox.filter(n => (n.doc_url || '').includes('ERGO123'));
  assert.strictEqual(matches.length, 1, 'must upsert in-place, not duplicate');
  assert.strictEqual(matches[0].origin, 'lecture');
  assert.strictEqual(matches[0].topic, 'Ergonomics updated');
  assert.strictEqual(matches[0].processed, 'Y');
  assert.strictEqual(matches[0].captured, '2026-12-31');
});

test('v6.2.0: trimming 00_MASTER_LOG_DB note_inbox preserves remoteJson history and passes guardrail', () => {
  const masterNoNotes = syntheticMaster();
  masterNoNotes.body.content = masterNoNotes.body.content.filter(el => {
    if (!el.table) return true;
    const h = el.table.tableRows[0].tableCells.map(c => c.content[0].paragraph.elements[0].textRun.content).join(',');
    return !h.includes('source_file');
  });
  const remoteHistory = Array.from({ length: 12 }, (_, i) => ({
    captured: '2026-12-' + String(i + 1).padStart(2, '0'),
    source_file: `remote-${i}.pdf`,
    origin: 'lecture',
    topic: `Topic ${i}`,
    processed: 'Y',
    links_to: 'Occmed',
    doc_url: `https://drive.google.com/file/d/REM_${i}/view?usp=drivesdk`
  }));
  const prevOk = JSON.stringify({
    status: 'ok',
    counts: { brief_log: 6, project_board: 2, stock_master: 1, watchlist: 1, note_inbox: 15, email_digest: 1 }
  });
  const env = makeEnv({
    docs: { [MASTER_ID]: masterNoNotes, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    remoteJson: { note_inbox: remoteHistory },
    weeklyFile,
    props: { LAST_SYNC_STATUS: prevOk }
  });
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  const out = decodePut(env.calls.puts[0]);
  assert.strictEqual(out.note_inbox.length, 15, '12 remote + 3 base preserved even with 0 live notes');
  assert.ok(out.note_inbox.some(n => n.doc_url.includes('REM_11')));
});

test('v6.2.0: updating 00_MASTER_DATA_BASE.json lastUpdated invalidates signature and triggers sync', () => {
  const env = makeEnv({ docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() }, base: syntheticBase(), weeklyFile });
  assert.strictEqual(env.sandbox.checkAndSyncToGitHub().status, 'ok');
  assert.strictEqual(env.calls.puts.length, 1);
  assert.strictEqual(env.sandbox.checkAndSyncToGitHub().status, 'unchanged');

  // Simulate updating 00_MASTER_DATA_BASE.json in Drive
  env.files[BASE_ID].getLastUpdated = () => new Date('2026-12-31T16:00:00Z');
  const status = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(status.status, 'ok');
  assert.strictEqual(env.calls.puts.length, 2);
  assert.ok(env.store.LAST_SYNCED_SIGNATURE.includes('base:2026-12-31T16:00:00.000Z'));
});

test('v6.3.0: default private_drive mode writes to Drive with 0 GitHub PUTs, adds metadata.links, updates in place, and falls back to remote GitHub once', () => {
  const remoteHistory = [
    { captured: '2026-12-01', source_file: 'archived.pdf', origin: 'lecture', topic: 'old', processed: 'Y', links_to: 'Ref', doc_url: 'https://drive.google.com/file/d/ARCH1/view' }
  ];
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    remoteJson: { note_inbox: remoteHistory },
    weeklyFile,
    props: { SYNC_TARGET_MODE: '' } // default -> private_drive
  });
  const st1 = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(st1.status, 'ok');
  assert.strictEqual(st1.target, 'private_drive');
  assert.strictEqual(env.calls.puts.length, 0, 'must NOT push data to public GitHub');
  assert.strictEqual(env.calls.driveWrites.length, 1);
  assert.strictEqual(env.calls.driveWrites[0].mode, 'create');
  const saved1 = JSON.parse(env.calls.driveWrites[0].content);
  assert.strictEqual(saved1.metadata.schema_version, '6.10-Private-PWA');
  assert.ok(saved1.metadata.links && saved1.metadata.links.master_doc.includes(MASTER_ID));
  assert.ok(saved1.note_inbox.some(n => (n.doc_url || '').includes('ARCH1')), 'migrated remote history preserved');

  // Second run updates existing Drive file in place
  const st2 = env.sandbox.forceSyncNow();
  assert.strictEqual(st2.status, 'ok');
  assert.strictEqual(env.calls.puts.length, 0);
  assert.strictEqual(env.calls.driveWrites.length, 2);
  assert.strictEqual(env.calls.driveWrites[1].mode, 'update');
  assert.strictEqual(env.calls.driveWrites[1].id, env.calls.driveWrites[0].id);
});

test('v6.3.0: doPost get_data returns full payload, honors known_updated, and merges incoming marks', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { CAPTURE_TOKEN: 'priv-tok', SYNC_TARGET_MODE: 'private_drive' }
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // First fetch auto-syncs into Drive if missing and merges marks
  const r1 = post({
    token: 'priv-tok',
    action: 'get_data',
    known_updated: '',
    marks: { done: { 'mail:abc': 1798700000000 }, done_del: {}, pins: { 'stock:GOOGL': 1798700000000 }, pins_del: {} }
  });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.unchanged, false);
  assert.ok(r1.data && r1.data.brief_log.length > 0);
  assert.strictEqual(r1.marks.done['mail:abc'], 1798700000000);
  assert.strictEqual(r1.marks.pins['stock:GOOGL'], 1798700000000);
  assert.strictEqual(env.calls.puts.length, 0);

  // Second fetch with matching known_updated returns unchanged: true
  const r2 = post({ token: 'priv-tok', action: 'get_data', known_updated: r1.last_updated });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.unchanged, true);
  assert.strictEqual(r2.data, undefined);
  assert.strictEqual(r2.marks.done['mail:abc'], 1798700000000);
});

test('v6.3.0: doPost sync_marks LWW tombstones resolve check, uncheck, re-check, and pins across devices', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), props: { CAPTURE_TOKEN: 'tok-lww' } });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);
  const t1 = 1798700001000;
  const t2 = 1798700002000;
  const t3 = 1798700003000;

  // Device A checks mail:10 at t1 and pins stock:NVDA at t1
  const a1 = post({ token: 'tok-lww', action: 'sync_marks', mode: 'merge', done: { 'mail:10': t1 }, done_del: {}, pins: { 'stock:NVDA': t1 }, pins_del: {} });
  assert.strictEqual(a1.marks.done['mail:10'], t1);
  assert.strictEqual(a1.marks.pins['stock:NVDA'], t1);

  // Device B unchecks mail:10 at t2 (> t1) and unpins stock:NVDA at t2
  const b1 = post({ token: 'tok-lww', action: 'sync_marks', mode: 'merge', done: {}, done_del: { 'mail:10': t2 }, pins: {}, pins_del: { 'stock:NVDA': t2 } });
  assert.strictEqual(b1.marks.done['mail:10'], undefined, 'newer tombstone must remove done mark');
  assert.strictEqual(b1.marks.done_del['mail:10'], t2);
  assert.strictEqual(b1.marks.pins['stock:NVDA'], undefined, 'newer tombstone must remove pin');

  // Stale Device A re-sends old check at t1 (< t2) -> must NOT resurrect!
  const a2 = post({ token: 'tok-lww', action: 'sync_marks', mode: 'merge', done: { 'mail:10': t1 }, done_del: {}, pins: { 'stock:NVDA': t1 }, pins_del: {} });
  assert.strictEqual(a2.marks.done['mail:10'], undefined, 'stale check must not override newer uncheck');
  assert.strictEqual(a2.marks.pins['stock:NVDA'], undefined, 'stale pin must not override newer unpin');

  // Device B checks mail:10 again at t3 (> t2) -> must resurrect!
  const b2 = post({ token: 'tok-lww', action: 'sync_marks', mode: 'merge', done: { 'mail:10': t3 }, done_del: {}, pins: {}, pins_del: {} });
  assert.strictEqual(b2.marks.done['mail:10'], t3, 'newer check must override older tombstone');
  assert.strictEqual(b2.marks.done_del['mail:10'], undefined);
});

test('v6.3.0: brute-force rate limiting locks out after 10 wrong token attempts', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), props: { CAPTURE_TOKEN: 'real-secret' } });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);
  for (let i = 0; i < 9; i++) {
    const res = post({ token: 'bad-' + i, action: 'ping' });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.rate_limited, false);
  }
  const tenth = post({ token: 'bad-9', action: 'ping' });
  assert.strictEqual(tenth.ok, false);
  assert.strictEqual(tenth.rate_limited, true);
  // Even real token is blocked during lockout window
  const blocked = post({ token: 'real-secret', action: 'ping' });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.rate_limited, true);
  // After lockout expires, valid token succeeds and resets tracker
  const tr = JSON.parse(env.store.AUTH_FAIL_TRACKER);
  tr.lockedUntil = Date.now() - 1000;
  env.store.AUTH_FAIL_TRACKER = JSON.stringify(tr);
  const okRes = post({ token: 'real-secret', action: 'ping' });
  assert.strictEqual(okRes.ok, true);
  assert.strictEqual(env.store.AUTH_FAIL_TRACKER, undefined);
});

test('v6.3.0: setupPrivateMode generates token, sets private_drive, writes Drive live JSON, and deletes public GitHub file', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile
  });
  const res = env.sandbox.setupPrivateMode();
  assert.strictEqual(res.ok, true);
  assert.ok(res.token && res.token.length >= 32);
  assert.strictEqual(env.store.SYNC_TARGET_MODE, 'private_drive');
  assert.strictEqual(env.calls.driveWrites.length, 1);
  assert.strictEqual(env.calls.puts.length, 0);
  assert.strictEqual(env.calls.deletes.length, 1);
  assert.strictEqual(res.github_cleanup.deleted, true);
});

test('v6.4.0: setupOwnerLogin and doPost login verify username/password (case-insensitive) and issue working session token', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { SYNC_TARGET_MODE: 'private_drive' }
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  const setup = env.sandbox.setupOwnerLogin('Thanawit', 'MyPass123!');
  assert.strictEqual(setup.ok, true);
  assert.strictEqual(setup.username, 'Thanawit');
  assert.ok(!env.store.AUTH_CRED_JSON.includes('MyPass123!'), 'password must NEVER be stored in plaintext');

  // Wrong password rejected
  const bad = post({ action: 'login', username: 'thanawit', password: 'wrong' });
  assert.strictEqual(bad.ok, false);
  assert.match(bad.error, /ไม่ถูกต้อง/);

  // Valid login (case-insensitive username)
  const ok = post({ action: 'login', username: 'thanawit', password: 'MyPass123!', device_label: 'Android' });
  assert.strictEqual(ok.ok, true);
  assert.ok(ok.session_token && ok.session_token.startsWith('sess_'));
  assert.ok(ok.data && ok.data.brief_log.length > 0);
  assert.strictEqual(env.calls.puts.length, 0);

  // Session token authenticates get_data & ping & doGet
  const gd = post({ action: 'get_data', token: ok.session_token, known_updated: ok.last_updated });
  assert.strictEqual(gd.ok, true);
  assert.strictEqual(gd.unchanged, true);
  const pg = post({ action: 'ping', token: ok.session_token });
  assert.strictEqual(pg.auth_type, 'session');
  assert.strictEqual(pg.has_login, true);
  assert.strictEqual(pg.username, 'Thanawit');
  const getOk = JSON.parse(env.sandbox.doGet({ parameter: { token: ok.session_token } }).body);
  assert.strictEqual(getOk.status, 'ok');
});

test('v6.4.0: logout revokes single session while keeping other devices active, and all_devices revokes everyone', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), props: { SYNC_TARGET_MODE: 'private_drive' } });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);
  env.sandbox.setupOwnerLogin('owner', 'pass1234');

  const d1 = post({ action: 'login', username: 'owner', password: 'pass1234', device_label: 'Phone' });
  const d2 = post({ action: 'login', username: 'owner', password: 'pass1234', device_label: 'Laptop' });
  assert.strictEqual(post({ action: 'ping', token: d1.session_token }).ok, true);
  assert.strictEqual(post({ action: 'ping', token: d2.session_token }).ok, true);

  // Single-device logout revokes d1 only
  const l1 = post({ action: 'logout', token: d1.session_token, all_devices: false });
  assert.strictEqual(l1.ok, true);
  assert.strictEqual(post({ action: 'ping', token: d1.session_token }).ok, false, 'd1 must be revoked immediately');
  assert.strictEqual(post({ action: 'ping', token: d2.session_token }).ok, true, 'd2 must stay active');

  // Login d3, then all_devices logout revokes d2 AND d3
  const d3 = post({ action: 'login', username: 'owner', password: 'pass1234', device_label: 'Tablet' });
  const lAll = post({ action: 'logout', token: d2.session_token, all_devices: true });
  assert.strictEqual(lAll.ok, true);
  assert.strictEqual(post({ action: 'ping', token: d2.session_token }).ok, false);
  assert.strictEqual(post({ action: 'ping', token: d3.session_token }).ok, false);
});

test('v6.4.0: set_credentials sets initial login via CAPTURE_TOKEN, requires current password later, and revokes other sessions', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), props: { CAPTURE_TOKEN: 'boot-tok', SYNC_TARGET_MODE: 'private_drive' } });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // Initial setup via CAPTURE_TOKEN
  const s1 = post({ action: 'set_credentials', token: 'boot-tok', username: 'thanawit', new_password: 'firstPassword' });
  assert.strictEqual(s1.ok, true);
  assert.ok(s1.session_token.startsWith('sess_'));

  // Device 2 logs in with firstPassword
  const d2 = post({ action: 'login', username: 'thanawit', password: 'firstPassword' });
  assert.strictEqual(d2.ok, true);

  // Changing password via session WITHOUT correct current_password fails
  const failChg = post({ action: 'set_credentials', token: s1.session_token, username: 'thanawit', current_password: 'nope', new_password: 'secondPassword' });
  assert.strictEqual(failChg.ok, false);
  assert.match(failChg.error, /รหัสผ่านเดิม/);

  // Changing password WITH correct current_password succeeds, returns fresh session, revokes d2 and old s1
  const okChg = post({ action: 'set_credentials', token: s1.session_token, username: 'thanawit', current_password: 'firstPassword', new_password: 'secondPassword' });
  assert.strictEqual(okChg.ok, true);
  assert.strictEqual(post({ action: 'ping', token: d2.session_token }).ok, false, 'other devices revoked after password change');
  assert.strictEqual(post({ action: 'ping', token: s1.session_token }).ok, false, 'old session revoked');
  assert.strictEqual(post({ action: 'ping', token: okChg.session_token }).ok, true, 'fresh session active');
  assert.strictEqual(post({ action: 'login', username: 'thanawit', password: 'firstPassword' }).ok, false);
  assert.strictEqual(post({ action: 'login', username: 'thanawit', password: 'secondPassword' }).ok, true);
});

test('v6.4.0: login brute-force rate limiting locks out after 10 wrong password attempts', () => {
  const env = makeEnv({ docs: {}, base: syntheticBase(), props: { SYNC_TARGET_MODE: 'private_drive' } });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);
  env.sandbox.setupOwnerLogin('owner', 'StrongPass99');
  for (let i = 0; i < 9; i++) {
    const r = post({ action: 'login', username: 'owner', password: 'bad' + i });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.rate_limited, false);
  }
  const tenth = post({ action: 'login', username: 'owner', password: 'bad9' });
  assert.strictEqual(tenth.ok, false);
  assert.strictEqual(tenth.rate_limited, true);
  // Real password blocked while locked out
  const blocked = post({ action: 'login', username: 'owner', password: 'StrongPass99' });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.rate_limited, true);
});

test('v6.5.0: capture_clinic replace:true updates split BRIEF_LOG table, clears fields, preserves doc_url, and syncs Weekly Doc row', () => {
  const master = syntheticMaster();
  const weekly = syntheticWeekly();
  const env = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: weekly },
    base: syntheticBase(),
    weeklyFile,
    props: { CAPTURE_TOKEN: 'tok-edit' }
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // Edit 2026-12-04 which lives in the SECOND split BRIEF_LOG table (must NOT duplicate!)
  const splitRes = post({
    token: 'tok-edit',
    action: 'capture_clinic',
    replace: true,
    date: '2026-12-04',
    am_work: 'OPD Fammed',
    am_volume: '42',
    pm_work: 'Telemed',
    pm_volume: '12',
    overtime: '',
    ot_volume: '',
    home_ward: 'N',
    palliative: 'N',
    issue: '',
    action_note: '',
    link_proj: 'EDU-001',
    sync: false
  });
  assert.strictEqual(splitRes.ok, true);
  assert.strictEqual(splitRes.mode, 'updated', 'must match row in second split BRIEF_LOG table');
  assert.strictEqual(splitRes.weekly_updated, false, '2026-12-04 is not in W50 weekly doc');
  const briefTbls = master.body.content.filter(el => el.table && el.table.tableRows[0].tableCells.length === 13);
  assert.strictEqual(briefTbls.length, 2);
  const totalBriefRows = (briefTbls[0].table.tableRows.length - 1) + (briefTbls[1].table.tableRows.length - 1);
  assert.strictEqual(totalBriefRows, 5, 'must not append duplicate row');
  const row1204 = briefTbls[1].table.tableRows[2].tableCells.map(c => c.content[0].paragraph.elements.map(e => e.textRun.content).join('').trim());
  assert.strictEqual(row1204[2], '42');
  assert.strictEqual(row1204[4], '12');
  assert.strictEqual(row1204[5], 'ไม่มี', 'cleared overtime must become ไม่มี');
  assert.strictEqual(row1204[9], '-', 'cleared issue must become -');
  assert.strictEqual(row1204[10], '-', 'cleared action must become -');
  assert.ok(briefTbls[1].table.tableRows[2].tableCells[12].content[0].paragraph.elements[0].textRun.textStyle.link.url.includes('W49DOC'), 'doc_url hyperlink must be preserved when omitted');

  // Edit 2026-12-11 which IS in the W50 weekly doc -> must update weekly row & recalculate total + OT round-trip
  const wkEdit = post({
    token: 'tok-edit',
    action: 'capture_clinic',
    replace: true,
    date: '2026-12-11',
    am_work: 'รพ.สต.บ้านสวน',
    am_volume: '20',
    pm_work: 'คลินิกเบาหวาน',
    pm_volume: '15',
    overtime: 'เวรนอกเวลา',
    ot_volume: '7',
    home_ward: 'Y',
    palliative: 'N',
    issue: 'ยาหมด',
    action_note: 'เบิกเพิ่มแล้ว',
    link_proj: 'HA-001',
    sync: true
  });
  assert.strictEqual(wkEdit.ok, true);
  assert.strictEqual(wkEdit.weekly_updated, true, 'must update matching row in latest Weekly Doc');
  const out = decodePut(env.calls.puts[0]);
  const wFri = out.weekly_living_schedule.find(r => r.date === '2026-12-11');
  assert.ok(wFri, 'weekly schedule must contain 2026-12-11');
  assert.strictEqual(wFri.am_volume, '20');
  assert.strictEqual(wFri.pm_volume, '15');
  assert.strictEqual(wFri.ot_volume, '7', 'OT volume must round-trip cleanly via formatted overtime cell');
  assert.strictEqual(wFri.total, '42', 'total must equal 20 + 15 + 7');
  assert.strictEqual(wFri.home_ward, 'Y');
  assert.strictEqual(wFri.palliative, 'N');
  assert.ok(wFri.issue_action.includes('ยาหมด') && wFri.issue_action.includes('เบิกเพิ่มแล้ว'));
});

test('v6.5.0: capture_project replace:true clears resolved blocker and preserves doc_url', () => {
  const master = syntheticMaster();
  const projTbl = master.body.content.find(el => el.table && el.table.tableRows[0].tableCells.length === 11);
  // Seed an existing blocker on HA-001
  projTbl.table.tableRows[1].tableCells[5].content = [para('รอ IT อนุมัติ\n')];
  const env = makeEnv({
    docs: { [MASTER_ID]: master, [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { CAPTURE_TOKEN: 'tok-proj' }
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  const res = post({
    token: 'tok-proj',
    action: 'capture_project',
    replace: true,
    proj_id: 'HA-001',
    name: 'SAR HA 2027',
    domain: 'quality',
    phase: 'in-progress',
    stakeholder: 'ทีมคุณภาพ',
    blocker: '',
    next_action: 'ส่งเอกสารฉบับสุดท้าย',
    due: '',
    impact: 'high',
    sync: false
  });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.mode, 'updated');
  const rowCells = projTbl.table.tableRows[1].tableCells.map(c => c.content[0].paragraph.elements.map(e => e.textRun.content).join('').trim());
  assert.strictEqual(rowCells[1], 'SAR HA 2027');
  assert.strictEqual(rowCells[3], 'in-progress');
  assert.strictEqual(rowCells[5], '-', 'cleared blocker must overwrite existing blocker with -');
  assert.strictEqual(rowCells[6], 'ส่งเอกสารฉบับสุดท้าย');
  assert.strictEqual(rowCells[7], '-', 'cleared due must become -');
  assert.ok(projTbl.table.tableRows[1].tableCells[10].content[0].paragraph.elements[0].textRun.textStyle.link.url.includes('/SAR/'), 'doc_url hyperlink must be preserved');
});

test('v6.5.0: gmail_sync_read handles mark_read, mark_unread, pull, missing IDs, permission fallback, and authorizeGmailSync', () => {
  const threads = {
    t1: { unread: true },
    t2: { unread: true },
    t3: { unread: false }
  };
  const env = makeEnv({
    docs: {},
    base: syntheticBase(),
    props: { CAPTURE_TOKEN: 'tok-gm' },
    gmailThreads: threads
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // authorizeGmailSync()
  const authRes = env.sandbox.authorizeGmailSync();
  assert.strictEqual(authRes.ok, true);
  assert.strictEqual(authRes.inbox_unread, 2);

  // pull initial state
  const p1 = post({ token: 'tok-gm', action: 'gmail_sync_read', mode: 'pull', thread_ids: ['t1', 't2', 't3', '-', 'missing-id'] });
  assert.strictEqual(p1.ok, true);
  assert.strictEqual(p1.gmail_synced, true);
  assert.deepStrictEqual(p1.read_ids, ['t3']);
  assert.deepStrictEqual(p1.unread_ids, ['t1', 't2']);
  assert.strictEqual(p1.missing, 1);

  // mark_read batch
  const mr = post({ token: 'tok-gm', action: 'gmail_sync_read', mode: 'mark_read', thread_ids: ['t1', 't2', 't2', 'missing-id'] });
  assert.strictEqual(mr.ok, true);
  assert.strictEqual(mr.gmail_synced, true);
  assert.strictEqual(mr.requested, 3, 'deduplicated');
  assert.strictEqual(mr.updated, 2);
  assert.strictEqual(mr.missing, 1);
  assert.strictEqual(threads.t1.unread, false);
  assert.strictEqual(threads.t2.unread, false);

  // mark_unread single
  const mu = post({ token: 'tok-gm', action: 'gmail_sync_read', mode: 'mark_unread', thread_ids: ['t1'] });
  assert.strictEqual(mu.ok, true);
  assert.strictEqual(mu.updated, 1);
  assert.strictEqual(threads.t1.unread, true);

  // Permission error graceful fallback
  const envNoAuth = makeEnv({
    docs: {},
    base: syntheticBase(),
    props: { CAPTURE_TOKEN: 'tok-gm' },
    gmailAuthError: 'You do not have permission to call GmailApp.getThreadById. Required permissions: https://mail.google.com/'
  });
  const na = JSON.parse(envNoAuth.sandbox.doPost({ postData: { contents: JSON.stringify({ token: 'tok-gm', action: 'gmail_sync_read', mode: 'mark_read', thread_ids: ['t1'] }) } }).body);
  assert.strictEqual(na.ok, true);
  assert.strictEqual(na.gmail_synced, false);
  assert.strictEqual(na.needs_gmail_auth, true);
});

test('v6.6.0: ping returns health status for Gmail auth and installed triggers', () => {
  const env = makeEnv({
    docs: {},
    base: syntheticBase(),
    props: { CAPTURE_TOKEN: 'tok-hlth' },
    gmailThreads: { t1: { unread: true } }
  });
  env.sandbox.installAllTriggers();
  const ping = JSON.parse(env.sandbox.doPost({
    postData: { contents: JSON.stringify({ token: 'tok-hlth', action: 'ping' }) }
  }).body);
  assert.strictEqual(ping.ok, true);
  assert.strictEqual(ping.version, '6.10.0');
  assert.ok(ping.health, 'ping must include health object');
  assert.strictEqual(ping.health.gmail_auth_ready, true);
  assert.strictEqual(ping.health.triggers.ok, true);
  assert.strictEqual(ping.health.triggers.has_sync, true);
  assert.strictEqual(ping.health.triggers.has_weekly, true);
  assert.strictEqual(ping.health.triggers.has_price, true);

  const envNoAuth = makeEnv({
    docs: {},
    base: syntheticBase(),
    props: { CAPTURE_TOKEN: 'tok-hlth' },
    gmailAuthError: 'Permission denied'
  });
  const pingNoAuth = JSON.parse(envNoAuth.sandbox.doPost({
    postData: { contents: JSON.stringify({ token: 'tok-hlth', action: 'ping' }) }
  }).body);
  assert.strictEqual(pingNoAuth.health.gmail_auth_ready, false);
  assert.strictEqual(pingNoAuth.health.triggers.has_sync, false);
});

test('v6.6.0: capture_weekly_3x3 replaces existing 3x3, supports short Thai items, preserves table/footer, and round-trips via runSync_', () => {
  const weeklyDocObj = doc('2026-12-11_SYS_Weekly-Work-W50', [
    para('Weekly Work W50\n'),
    table([
      ['วันที่', 'งานเช้า', 'ยอดเช้า', 'งานบ่าย', 'ยอดบ่าย', 'OT', 'ยอด OT', 'รวม', 'HW', 'Pal', 'ประเด็น'],
      ['2026-12-11', 'OPD', '20', 'PCU', '10', 'ไม่มี', '0', '30', 'N', 'N', '-']
    ]),
    para('3 Bottlenecks (ปัญหาคอขวดและอุปสรรคหน้างาน)\n'),
    para('1. ของเดิม: ข้อความเก่าที่ต้องถูกแทนที่\n'),
    para('3 Systems Wins (ผลงานการพัฒนาระบบปฐมภูมิและความก้าวหน้า)\n'),
    para('1. (รอสรุปปิดสัปดาห์)\n'),
    para('3 Next Actions (สิ่งที่ต้องดำเนินการต่อในสัปดาห์ถัดไป)\n'),
    para('1. (รอสรุปปิดสัปดาห์)\n'),
    para('เอกสารนี้จัดทำอัตโนมัติสำหรับระบบ Second Brain\n')
  ]);
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: weeklyDocObj },
    base: syntheticBase(),
    props: { CAPTURE_TOKEN: 'tok-3x3' },
    weeklyFile: { id: WEEKLY_ID, name: '2026-12-11_SYS_Weekly-Work-W50', updated: '2026-12-11T08:00:00Z' }
  });
  const res = JSON.parse(env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: 'tok-3x3',
        action: 'capture_weekly_3x3',
        sync: false,
        bottlenecks: ['คิวยาว: ช่วงเช้าวันจันทร์', 'ระบบล่ม'],
        wins: ['เปิดคลินิกใหม่: ลดเวลารอ 20%'],
        actions: ['นัดประชุมทีม']
      })
    }
  }).body);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.action, 'capture_weekly_3x3');
  assert.strictEqual(res.bottlenecks, 2);
  assert.strictEqual(res.wins, 1);
  assert.strictEqual(res.actions, 1);

  const tables = weeklyDocObj.body.content.filter(el => el.table);
  assert.strictEqual(tables.length, 1, 'weekly schedule table must be preserved');
  const texts = weeklyDocObj.body.content
    .filter(el => el.paragraph)
    .map(el => el.paragraph.elements.map(e => e.textRun.content).join('').trim());
  assert.ok(texts.some(t => t.startsWith('เอกสารนี้จัดทำ')), 'footer must be preserved');
  assert.ok(!texts.some(t => t.includes('ข้อความเก่าที่ต้องถูกแทนที่')), 'old 3x3 item must be removed');
  assert.ok(texts.some(t => t.includes('คิวยาว: ช่วงเช้าวันจันทร์')));
  assert.ok(texts.some(t => t.includes('ระบบล่ม')));
  assert.ok(texts.some(t => t.includes('นัดประชุมทีม')));

  // Round-trip through runSync_
  const syncRes = env.sandbox.runSync_({ force: true, trigger: 'test' });
  assert.strictEqual(syncRes.status, 'ok');
  const synced = env.calls.driveWrites.length
    ? JSON.parse(env.calls.driveWrites[0].content)
    : decodePut(env.calls.puts[0]);
  assert.strictEqual(synced.weekly_summary_3x3.bottlenecks.length, 2);
  assert.strictEqual(synced.weekly_summary_3x3.bottlenecks[0].title, 'คิวยาว');
  assert.strictEqual(synced.weekly_summary_3x3.bottlenecks[0].desc, 'ช่วงเช้าวันจันทร์');
  assert.strictEqual(synced.weekly_summary_3x3.bottlenecks[1].title, 'ระบบล่ม');
  assert.strictEqual(synced.weekly_summary_3x3.wins[0].title, 'เปิดคลินิกใหม่');
  assert.strictEqual(synced.weekly_summary_3x3.actions[0].title, 'นัดประชุมทีม');
});

test('v6.7.0: save_notion_index stores NOTION_INDEX_LIVE.json privately, guards empty overwrite, and serves via login/get_data', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile: { id: WEEKLY_ID, name: '2026-12-11_SYS_Weekly-Work-W50', updated: '2026-12-11T08:00:00Z' },
    props: { CAPTURE_TOKEN: 'tok-notion', SYNC_TARGET_MODE: 'private_drive' }
  });
  env.sandbox.runSync_({ force: true, trigger: 'seed' });
  env.sandbox.setupOwnerLogin('docowner', 'SecretPass123!');

  // Save initial Notion index
  const save1 = JSON.parse(env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: 'tok-notion',
        action: 'save_notion_index',
        notion_index: {
          generated_at: '2027-01-01T10:00:00.000Z',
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
              external_url: 'javascript:alert(1)',
              notion_url: 'https://www.notion.so/med1',
              last_edited_time: '2026-12-28T00:00:00.000Z'
            },
            {
              id: 'med-1', // duplicate must be deduped
              title: 'Duplicate',
              collection: 'Medical knowledge',
              category: 'MED'
            }
          ]
        }
      })
    }
  }).body);
  assert.strictEqual(save1.ok, true);
  assert.strictEqual(save1.saved.item_count, 1);
  assert.strictEqual(save1.saved.generated_at, '2027-01-01T10:00:00.000Z');

  // Empty overwrite rejected without allow_empty
  const rejectEmpty = JSON.parse(env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: 'tok-notion',
        action: 'save_notion_index',
        notion_index: { generated_at: '2027-01-01T11:00:00.000Z', items: [] }
      })
    }
  }).body);
  assert.strictEqual(rejectEmpty.ok, false);

  // Login includes notion_index and sanitizes javascript: URL
  const loginRes = JSON.parse(env.sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'login', username: 'docowner', password: 'SecretPass123!' }) }
  }).body);
  assert.strictEqual(loginRes.ok, true);
  assert.strictEqual(loginRes.notion_updated, '2027-01-01T10:00:00.000Z');
  assert.strictEqual(loginRes.notion_index.items.length, 1);
  assert.strictEqual(loginRes.notion_index.items[0].external_url, '');

  // get_data omits notion_index when both known_updated and known_notion_updated match
  const gSame = JSON.parse(env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: loginRes.session_token,
        action: 'get_data',
        known_updated: loginRes.last_updated,
        known_notion_updated: '2027-01-01T10:00:00.000Z'
      })
    }
  }).body);
  assert.strictEqual(gSame.ok, true);
  assert.strictEqual(gSame.unchanged, true);
  assert.strictEqual(gSame.notion_index, undefined);

  // Update Notion index timestamp; get_data returns new notion_index even when master is unchanged
  env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: 'tok-notion',
        action: 'save_notion_index',
        notion_index: {
          generated_at: '2027-01-01T16:00:00.000Z',
          items: [{ id: 'book-1', title: 'Deep Work', collection: 'Book Tracker', category: 'Focus', notion_url: 'https://www.notion.so/book1' }]
        }
      })
    }
  });
  const gNotionChanged = JSON.parse(env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: loginRes.session_token,
        action: 'get_data',
        known_updated: loginRes.last_updated,
        known_notion_updated: '2027-01-01T10:00:00.000Z'
      })
    }
  }).body);
  assert.strictEqual(gNotionChanged.ok, true);
  assert.strictEqual(gNotionChanged.unchanged, true);
  assert.strictEqual(gNotionChanged.notion_updated, '2027-01-01T16:00:00.000Z');
  assert.strictEqual(gNotionChanged.notion_index.items[0].title, 'Deep Work');

  // ping reports notion_sync summary
  const ping = JSON.parse(env.sandbox.doPost({
    postData: { contents: JSON.stringify({ token: loginRes.session_token, action: 'ping' }) }
  }).body);
  assert.strictEqual(ping.notion_sync.count, 1);
  assert.strictEqual(ping.notion_sync.generated_at, '2027-01-01T16:00:00.000Z');

  // allow_empty: true permits intentional wipe
  const allowEmpty = JSON.parse(env.sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        token: 'tok-notion',
        action: 'save_notion_index',
        allow_empty: true,
        notion_index: { generated_at: '2027-01-01T17:00:00.000Z', items: [] }
      })
    }
  }).body);
  assert.strictEqual(allowEmpty.ok, true);
  assert.strictEqual(allowEmpty.saved.item_count, 0);
});

test('v6.8.0: save_note_summary persists NOTE_SUMMARIES_LIVE.json privately, merges LWW (incl. clear), and serves via login/get_data', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile: { id: WEEKLY_ID, name: '2026-12-11_SYS_Weekly-Work-W50', updated: '2026-12-11T08:00:00Z' },
    props: { CAPTURE_TOKEN: 'tok-sum', SYNC_TARGET_MODE: 'private_drive' }
  });
  env.sandbox.runSync_({ force: true, trigger: 'seed' });
  env.sandbox.setupOwnerLogin('docowner', 'SecretPass123!');
  const putsBefore = env.calls.puts.length;

  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // Initial save creates NOTE_SUMMARIES_LIVE.json without running full Master Doc sync
  const s1 = post({
    token: 'tok-sum',
    action: 'save_note_summary',
    key: 'note:notion:med-1',
    summary: 'First draft note summary',
    ts: 1700000100000
  });
  assert.strictEqual(s1.ok, true);
  assert.strictEqual(s1.note_summaries['note:notion:med-1'].text, 'First draft note summary');
  assert.strictEqual(env.calls.puts.length, putsBefore, 'save_note_summary must not trigger full master sync');
  assert.ok(env.store.NOTE_SUMMARIES_FILE_ID, 'must cache NOTE_SUMMARIES_FILE_ID');

  // Older timestamp must NOT overwrite newer server entry (LWW)
  const sOlder = post({
    token: 'tok-sum',
    action: 'save_note_summary',
    key: 'note:notion:med-1',
    summary: 'Stale write',
    ts: 1700000050000
  });
  assert.strictEqual(sOlder.ok, true);
  assert.strictEqual(sOlder.note_summaries['note:notion:med-1'].text, 'First draft note summary');

  // Login returns persisted note_summaries
  const loginRes = post({ action: 'login', username: 'docowner', password: 'SecretPass123!' });
  assert.strictEqual(loginRes.ok, true);
  assert.strictEqual(loginRes.note_summaries['note:notion:med-1'].text, 'First draft note summary');

  // get_data (even when unchanged: true) merges client note_summaries and returns merged map
  const gMerge = post({
    token: loginRes.session_token,
    action: 'get_data',
    known_updated: loginRes.last_updated,
    note_summaries: {
      'note:notion:med-1': { text: 'Updated via get_data', ts: 1700000200000 },
      'note:drive:file1': { text: 'Drive PDF summary', ts: 1700000200000 }
    }
  });
  assert.strictEqual(gMerge.ok, true);
  assert.strictEqual(gMerge.unchanged, true);
  assert.strictEqual(gMerge.note_summaries['note:notion:med-1'].text, 'Updated via get_data');
  assert.strictEqual(gMerge.note_summaries['note:drive:file1'].text, 'Drive PDF summary');

  // Clearing a description with newer empty string persists tombstone and wins over older non-empty text
  const sClear = post({
    token: loginRes.session_token,
    action: 'save_note_summary',
    key: 'note:notion:med-1',
    summary: '',
    ts: 1700000300000
  });
  assert.strictEqual(sClear.ok, true);
  assert.strictEqual(sClear.note_summaries['note:notion:med-1'].text, '');
  assert.strictEqual(sClear.note_summaries['note:notion:med-1'].ts, 1700000300000);
});

test('v6.9.0: auth hardening — transparent hash migration, set_credentials lockout, and doPost JSON/size guards', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { SYNC_TARGET_MODE: 'private_drive' }
  });
  const postRaw = raw => JSON.parse(env.sandbox.doPost({ postData: { contents: raw } }).body);
  const post = payload => postRaw(JSON.stringify(payload));

  // Non-object JSON & oversized payload rejected cleanly
  assert.strictEqual(postRaw('null').ok, false);
  assert.strictEqual(postRaw('[1,2]').ok, false);
  assert.strictEqual(postRaw('"' + 'a'.repeat(15 * 1024 * 1024 + 10) + '"').ok, false);

  // Seed legacy iter=1000 credential directly
  const oldSalt = 'legacy-salt-1';
  const oldHash = env.sandbox.hashPassword_('LegacyPass123!', oldSalt, 1000);
  env.store.AUTH_CRED_JSON = JSON.stringify({
    username: 'docowner',
    salt: oldSalt,
    hash: oldHash,
    iter: 1000,
    updated_at: '2026-11-01 00:00:00'
  });

  // Login succeeds and transparently upgrades iter to 10000 with a new salt
  const l1 = post({ action: 'login', username: 'docowner', password: 'LegacyPass123!' });
  assert.strictEqual(l1.ok, true);
  const upgraded = JSON.parse(env.store.AUTH_CRED_JSON);
  assert.strictEqual(upgraded.iter, 10000);
  assert.notStrictEqual(upgraded.salt, oldSalt);

  // Subsequent login with upgraded credential still succeeds
  const l2 = post({ action: 'login', username: 'docowner', password: 'LegacyPass123!' });
  assert.strictEqual(l2.ok, true);

  // set_credentials rate-limits after 10 wrong current_password attempts
  let lastRes = null;
  for (let i = 0; i < 10; i++) {
    if (i === 5) {
      const p = post({ token: l2.session_token, action: 'ping' });
      assert.strictEqual(p.ok, true);
    }
    lastRes = post({
      token: l2.session_token,
      action: 'set_credentials',
      current_password: 'WrongPassword-' + i,
      new_password: 'NewPassword999!'
    });
    assert.strictEqual(lastRes.ok, false);
  }
  assert.strictEqual(lastRes.rate_limited, true);
  const blocked = post({
    token: l2.session_token,
    action: 'set_credentials',
    current_password: 'LegacyPass123!',
    new_password: 'NewPassword999!'
  });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(blocked.rate_limited, true);
});

test('v6.9.0: prototype-pollution keys and unsafe URLs are sanitized across maps, links, email digest, and capture actions', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { CAPTURE_TOKEN: 'tok-sec', SYNC_TARGET_MODE: 'private_drive' }
  });
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // Dangerous keys stripped in sanitizeMarkMap_ & sanitizeNoteSummariesMap_
  const dirtyMarks = JSON.parse('{"__proto__":123,"constructor":456,"prototype":789,"ok:1":1700000000000}');
  const cleanMarks = env.sandbox.sanitizeMarkMap_(dirtyMarks);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(cleanMarks, '__proto__'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(cleanMarks, 'constructor'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(cleanMarks, 'prototype'), false);
  assert.strictEqual(cleanMarks['ok:1'], 1700000000000);

  const dirtySums = JSON.parse('{"__proto__":{"text":"x","ts":1700000000000},"constructor":{"text":"y","ts":1700000000000},"prototype":{"text":"z","ts":1700000000000},"note:ok":{"text":"good","ts":1700000000000}}');
  const cleanSums = env.sandbox.sanitizeNoteSummariesMap_(dirtySums);
  assert.deepStrictEqual(Object.keys(cleanSums), ['note:ok']);

  // Single dangerous key rejected by save_note_summary
  assert.strictEqual(post({ token: 'tok-sec', action: 'save_note_summary', key: '__proto__', summary: 'bad' }).ok, false);

  // resolveLink_ strips javascript: / data: schemes
  assert.strictEqual(env.sandbox.resolveLink_({ text: 'javascript:alert(1)', links: [] }), '');
  assert.strictEqual(env.sandbox.resolveLink_({ text: 'data:text/html,<h1>x</h1>', links: [] }), '');
  assert.strictEqual(env.sandbox.resolveLink_({ text: 'Safe Label', links: ['javascript:alert(1)'] }), 'Safe Label');
  assert.strictEqual(env.sandbox.resolveLink_({ text: 'Safe Label', links: ['https://example.com/a'] }), 'https://example.com/a');

  // normalizeEmailDigest_ restricts fallback gmail_url to https://mail.google.com/
  const emails = env.sandbox.normalizeEmailDigest_([
    { thread_id: '-', date: '2026-12-10', gmail_url: 'https://evil.example/phish', subject: 'Hi' },
    { thread_id: '-', date: '2026-12-10', gmail_url: 'http://mail.google.com/mail/u/0/#inbox', subject: 'Http' },
    { thread_id: '-', date: '2026-12-10', gmail_url: 'https://mail.google.com/mail/u/0/#starred', subject: 'Ok' }
  ]);
  assert.strictEqual(emails[0].gmail_url, 'https://mail.google.com/mail/u/0/#inbox');
  assert.strictEqual(emails[1].gmail_url, 'https://mail.google.com/mail/u/0/#inbox');
  assert.strictEqual(emails[2].gmail_url, 'https://mail.google.com/mail/u/0/#starred');

  // capture_note rejects javascript:-only URL with empty title/topic
  const badNote = post({ token: 'tok-sec', action: 'capture_note', doc_url: 'javascript:alert(1)', sync: false });
  assert.strictEqual(badNote.ok, false);

  // capture_project normalizes domain, phase, impact, and strips javascript: doc_url
  const projRes = post({
    token: 'tok-sec',
    action: 'capture_project',
    proj_id: 'HA-001',
    domain: 'telemed',
    phase: 'กำลังดำเนินการ',
    impact: 'high',
    blocker: 'ไม่มี',
    doc_url: 'javascript:alert(1)',
    sync: false
  });
  assert.strictEqual(projRes.ok, true);
  assert.strictEqual(projRes.row.domain, 'telemedicine');
  assert.strictEqual(projRes.row.phase, 'in-progress');
  assert.strictEqual(projRes.row.impact, 'High');
  assert.strictEqual(projRes.row.blocker, '-');
  assert.strictEqual(projRes.row.doc_url, undefined);
});

test('v6.9.0: save_note_summary accepts note_summaries, save_notion_index hashes & skips unchanged, get_data/ping use Drive meta fast-path', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { CAPTURE_TOKEN: 'tok-fast', SYNC_TARGET_MODE: 'private_drive' }
  });
  env.sandbox.runSync_({ force: true, trigger: 'seed' });
  env.sandbox.setupOwnerLogin('docowner', 'SecretPass123!');
  const post = payload => JSON.parse(env.sandbox.doPost({ postData: { contents: JSON.stringify(payload) } }).body);

  // save_note_summary accepts Phase 1 frontend's body.note_summaries and skips redundant writes
  const ns1 = post({
    token: 'tok-fast',
    action: 'save_note_summary',
    note_summaries: { 'note:notion:p1': { text: 'Phase 1 summary', ts: 1700000500000 } }
  });
  assert.strictEqual(ns1.ok, true);
  assert.strictEqual(ns1.unchanged, false);
  assert.strictEqual(ns1.note_summaries['note:notion:p1'].text, 'Phase 1 summary');
  const writesAfterNs1 = env.calls.driveWrites.length;
  const nsSame = post({
    token: 'tok-fast',
    action: 'save_note_summary',
    note_summaries: { 'note:notion:p1': { text: 'Phase 1 summary', ts: 1700000500000 } }
  });
  assert.strictEqual(nsSame.ok, true);
  assert.strictEqual(nsSame.unchanged, true);
  assert.strictEqual(env.calls.driveWrites.length, writesAfterNs1);

  // save_notion_index stores 64-hex items_hash and skips rewrite when identical
  const notionItems = [{ id: 'n-1', title: 'Alpha', collection: 'Medical knowledge', category: 'MED', notion_url: 'https://www.notion.so/n1' }];
  const ni1 = post({
    token: 'tok-fast',
    action: 'save_notion_index',
    notion_index: { generated_at: '2027-01-01T10:00:00.000Z', items: notionItems }
  });
  assert.strictEqual(ni1.ok, true);
  assert.strictEqual(ni1.unchanged, false);
  assert.match(ni1.saved.items_hash, /^[0-9a-f]{64}$/);
  const writesAfterNi1 = env.calls.driveWrites.length;
  const niSame = post({
    token: 'tok-fast',
    action: 'save_notion_index',
    notion_index: { generated_at: '2027-01-01T12:00:00.000Z', items: notionItems }
  });
  assert.strictEqual(niSame.ok, true);
  assert.strictEqual(niSame.unchanged, true);
  assert.strictEqual(niSame.saved.generated_at, '2027-01-01T10:00:00.000Z');
  assert.strictEqual(env.calls.driveWrites.length, writesAfterNi1);

  // force: true still writes even when items_hash matches
  const niForce = post({
    token: 'tok-fast',
    action: 'save_notion_index',
    force: true,
    notion_index: { generated_at: '2027-01-01T13:00:00.000Z', items: notionItems }
  });
  assert.strictEqual(niForce.ok, true);
  assert.strictEqual(niForce.unchanged, false);
  assert.strictEqual(niForce.saved.generated_at, '2027-01-01T13:00:00.000Z');

  // Wrap getBlob on live JSON & notion index files to verify metadata fast-path skips reading blobs
  const liveFile = env.files[env.store.LIVE_DATA_FILE_ID];
  const notionFile = env.files[env.store.NOTION_INDEX_FILE_ID];
  let liveReads = 0;
  let notionReads = 0;
  const origLiveBlob = liveFile.getBlob.bind(liveFile);
  const origNotionBlob = notionFile.getBlob.bind(notionFile);
  liveFile.getBlob = () => { liveReads++; return origLiveBlob(); };
  notionFile.getBlob = () => { notionReads++; return origNotionBlob(); };

  const loginRes = post({ action: 'login', username: 'docowner', password: 'SecretPass123!' });
  assert.strictEqual(loginRes.ok, true);
  liveReads = 0;
  notionReads = 0;

  // get_data with matching known_updated & known_notion_updated skips BOTH blob reads
  const gFast = post({
    token: loginRes.session_token,
    action: 'get_data',
    known_updated: loginRes.last_updated,
    known_notion_updated: '2027-01-01T13:00:00.000Z'
  });
  assert.strictEqual(gFast.ok, true);
  assert.strictEqual(gFast.unchanged, true);
  assert.strictEqual(gFast.notion_index, undefined);
  assert.strictEqual(liveReads, 0, 'fast-path must skip reading 00_MASTER_DATA_LIVE.json blob');
  assert.strictEqual(notionReads, 0, 'fast-path must skip reading NOTION_INDEX_LIVE.json blob');

  // ping also skips reading NOTION_INDEX_LIVE.json blob
  const ping = post({ token: loginRes.session_token, action: 'ping' });
  assert.strictEqual(ping.notion_sync.count, 1);
  assert.strictEqual(ping.notion_sync.generated_at, '2027-01-01T13:00:00.000Z');
  assert.strictEqual(notionReads, 0, 'ping fast-path must skip reading NOTION_INDEX_LIVE.json blob');

  // Updating Notion index refreshes meta and forces get_data to read the new index
  post({
    token: 'tok-fast',
    action: 'save_notion_index',
    notion_index: {
      generated_at: '2027-01-01T15:00:00.000Z',
      items: [{ id: 'n-2', title: 'Beta', collection: 'Book Tracker', category: 'Books', notion_url: 'https://www.notion.so/n2' }]
    }
  });
  const gUpdated = post({
    token: loginRes.session_token,
    action: 'get_data',
    known_updated: loginRes.last_updated,
    known_notion_updated: '2027-01-01T13:00:00.000Z'
  });
  assert.strictEqual(gUpdated.unchanged, true);
  assert.strictEqual(liveReads, 0);
  assert.strictEqual(notionReads, 1);
  assert.strictEqual(gUpdated.notion_index.items[0].title, 'Beta');
});

test('v6.9.0: GAS 9KB limits — saveStoredMarks_ trims oldest entries and syncAssetPrices_ spills cache to Drive', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { SYNC_TARGET_MODE: 'private_drive', DISABLE_PRICE_FAILURE_EMAIL: 'true' }
  });

  // 1) saveStoredMarks_ trims oversized tombstones/done to stay safely under 8500 bytes
  const done = {};
  const done_del = {};
  for (let i = 0; i < 160; i++) {
    const k = 'note:notion:very-long-identifier-padding-' + String(i).padStart(4, '0') + '-' + 'x'.repeat(50);
    done[k] = 1700000000000 + i;
    done_del['del:' + k] = 1700000000000 + i;
  }
  const savedMarks = env.sandbox.saveStoredMarks_(env.sandbox.PropertiesService.getScriptProperties(), { done, done_del, pins: {}, pins_del: {} });
  const marksBytes = Buffer.byteLength(env.store.USER_MARKS_JSON, 'utf8');
  assert.ok(marksBytes <= 8500, 'USER_MARKS_JSON must stay under 8500 bytes, got ' + marksBytes);
  assert.ok(Object.keys(savedMarks.done).length > 0, 'newest done entries should be kept');

  // 2) syncAssetPrices_ spills cache to Drive when > 8000 bytes and reloads it transparently
  const manyStocks = [];
  for (let i = 0; i < 60; i++) {
    manyStocks.push({ ticker: 'TICK' + String(i).padStart(2, '0'), market: 'US' });
  }
  const payload = { stock_master: manyStocks, watchlist: [] };
  const rep1 = env.sandbox.syncAssetPrices_(payload, env.sandbox.PropertiesService.getScriptProperties(), { refreshAll: true });
  assert.strictEqual(rep1.total, 60);
  assert.strictEqual(env.store.ASSET_PRICE_CACHE_V1, '__DRIVE__');
  assert.ok(env.store.PRICE_CACHE_FILE_ID);
  const spilled = JSON.parse(env.files[env.store.PRICE_CACHE_FILE_ID].getBlob().getDataAsString('UTF-8'));
  assert.strictEqual(Object.keys(spilled).length, 60);

  // Second run without refreshAll loads Drive cache and performs zero new Yahoo fetches
  env.calls.yahooFetch.length = 0;
  const rep2 = env.sandbox.syncAssetPrices_(payload, env.sandbox.PropertiesService.getScriptProperties(), { refreshAll: false });
  assert.strictEqual(rep2.newly_fetched, 0);
  assert.strictEqual(env.calls.yahooFetch.length, 0);
});

test('v6.9.0: Yahoo fetchAll parallel batching, Retry-After header, HTTPS webhook, masked setupPrivateMode log, and trigger timezone', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile,
    props: { SYNC_TARGET_MODE: 'private_drive', ALERT_WEBHOOK_URL: 'http://insecure.example/hook', DISABLE_PRICE_FAILURE_EMAIL: 'true' }
  });

  // fetchAll batching with fallback for failed primary ticker
  let fetchAllBatches = 0;
  env.sandbox.UrlFetchApp.fetchAll = reqs => {
    fetchAllBatches++;
    return reqs.map(r => {
      if (r.url.includes('/AAPL?')) {
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({
            chart: { result: [{ meta: { regularMarketPrice: 205, chartPreviousClose: 200, currency: 'USD' }, indicators: { quote: [{ close: [200, 205] }] } }] }
          })
        };
      }
      return { getResponseCode: () => 404, getContentText: () => '{}' };
    });
  };
  const payload = { stock_master: [{ ticker: 'AAPL', market: 'US' }, { ticker: 'MSFT', market: 'US' }], watchlist: [] };
  const rep = env.sandbox.syncAssetPrices_(payload, env.sandbox.PropertiesService.getScriptProperties(), { refreshAll: true });
  assert.strictEqual(fetchAllBatches, 1);
  assert.strictEqual(rep.ok, 2);
  assert.strictEqual(payload.stock_master[0].price_live, 205);
  assert.ok(env.calls.yahooFetch.includes('MSFT'), 'failed primary in fetchAll must fall back to fetchYahooQuote_');

  // fetchWithRetry_ honors numeric Retry-After header on HTTP 429
  env.calls.sleeps.length = 0;
  let attempts = 0;
  const origFetch = env.sandbox.UrlFetchApp.fetch;
  env.sandbox.UrlFetchApp.fetch = (url, opts) => {
    attempts++;
    if (attempts === 1) {
      return { getResponseCode: () => 429, getContentText: () => 'rate limit', getAllHeaders: () => ({ 'Retry-After': '3' }) };
    }
    return { getResponseCode: () => 200, getContentText: () => 'ok', getAllHeaders: () => ({}) };
  };
  const raRes = env.sandbox.fetchWithRetry_('https://example.com/test', { method: 'get' }, Date.now() + 20000, 2);
  assert.strictEqual(raRes.getResponseCode(), 200);
  assert.deepStrictEqual(env.calls.sleeps, [3000]);
  env.sandbox.UrlFetchApp.fetch = origFetch;

  // notifyPriceSyncFailure_ ignores http:// webhook and accepts https://
  env.calls.fetch.length = 0;
  env.sandbox.notifyPriceSyncFailure_({ ok: 0, total: 1, failed: 1, failed_items: [{ ticker: 'BAD', market: 'US', error: '404' }] }, env.sandbox.PropertiesService.getScriptProperties());
  assert.strictEqual(env.calls.fetch.length, 0);
  env.store.ALERT_WEBHOOK_URL = 'https://secure.example/hook';
  env.sandbox.notifyPriceSyncFailure_({ ok: 0, total: 1, failed: 1, failed_items: [{ ticker: 'BAD', market: 'US', error: '404' }] }, env.sandbox.PropertiesService.getScriptProperties());
  assert.strictEqual(env.calls.fetch.length, 1);
  assert.strictEqual(env.calls.fetch[0].url, 'https://secure.example/hook');

  // setupPrivateMode masks CAPTURE_TOKEN in Logger.log while returning full token
  env.calls.logs.length = 0;
  const priv = env.sandbox.setupPrivateMode();
  assert.ok(priv.token && priv.token.length >= 32);
  assert.ok(!env.calls.logs.some(line => line.includes(priv.token)), 'full CAPTURE_TOKEN must not appear in Logger.log');

  // installWeeklyInitTrigger pins Asia/Bangkok timezone
  env.sandbox.installWeeklyInitTrigger();
  const wkTrig = env.calls.triggers.find(t => t.handler === 'createCurrentWeekDoc');
  assert.ok(wkTrig);
  assert.strictEqual(wkTrig.tz, 'Asia/Bangkok');
});

test('v6.9.0: normalizeIsoDate_ calendar check, weekday-based weekend detection, and formatWeeklyOvertimeCell_ count replace', () => {
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: syntheticBase(),
    weeklyFile
  });
  const warnings = [];
  assert.strictEqual(env.sandbox.normalizeIsoDate_('2026-02-30', warnings, 't'), '');
  assert.strictEqual(env.sandbox.normalizeIsoDate_('2026-13-45', warnings, 't'), '');
  assert.strictEqual(env.sandbox.normalizeIsoDate_('31/04/2026', warnings, 't'), '');
  assert.strictEqual(warnings.length, 3);
  assert.strictEqual(env.sandbox.normalizeIsoDate_('2024-02-29', warnings, 't'), '2024-02-29');

  assert.strictEqual(env.sandbox.formatWeeklyOvertimeCell_('เวรนอกเวลา (7 ราย)', 9), 'เวรนอกเวลา (9 ราย)');
  assert.strictEqual(env.sandbox.formatWeeklyOvertimeCell_('คลินิกเสริม 3 เคส', 5), 'คลินิกเสริม 5 เคส');

  // Row >= 6 with a Monday ISO date must NOT be flagged as weekend
  const customWeekly = doc('2026-12-11_SYS_Weekly-Work-W50', [
    table([
      ['วัน/วันที่', 'งานเช้า', 'ยอดเช้า', 'งานบ่าย', 'ยอดบ่าย', 'นอกเวลา/OT', 'Home Ward / Palliative', 'Issue / Action'],
      ['วัน 2026-12-07', 'OPD', '10', '-', '-', 'ไม่มี', '-', '-'],
      ['วัน 2026-12-08', 'OPD', '10', '-', '-', 'ไม่มี', '-', '-'],
      ['วัน 2026-12-09', 'OPD', '10', '-', '-', 'ไม่มี', '-', '-'],
      ['วัน 2026-12-10', 'OPD', '10', '-', '-', 'ไม่มี', '-', '-'],
      ['วัน 2026-12-11', 'OPD', '10', '-', '-', 'ไม่มี', '-', '-'],
      ['วัน 2026-12-14', '-', '-', '-', '-', 'ไม่มี', '-', '-']
    ])
  ]);
  const wkData = env.sandbox.extractWeeklyData_(customWeekly, { getId: () => 'w', getName: () => '2026-12-11_SYS_Weekly-Work-W50', getUrl: () => 'https://docs.google.com/document/d/w/edit' }, []);
  const monRow = wkData.schedule.find(r => r.date === '2026-12-14');
  assert.ok(monRow);
  assert.strictEqual(monRow.am_work, '-', 'Monday at row index 6 must not be turned into วันหยุดสุดสัปดาห์');
});

test('v6.10.0: 05_Reference auto-indexer, topic preservation, ghost cleanup, 04_Inbox-Notes pending count, and 20-min throttle', () => {
  const refFolders = [
    {
      name: 'Medical guideline',
      files: [
        { id: 'f-existing', name: 'DM_CPG_2026_Renamed.pdf', mimeType: 'application/pdf', created: '2026-12-01T00:00:00Z' },
        { id: 'f-new', name: 'Notability_HTN_2027.pdf', mimeType: 'application/pdf', created: '2027-01-02T03:00:00Z' }
      ],
      subfolders: [
        {
          name: 'Cardio',
          files: [
            { id: 'f-nested', name: 'ACC_HF_Guideline.pdf', mimeType: 'application/pdf', created: '2026-12-28T03:00:00Z' }
          ]
        }
      ]
    },
    {
      name: 'ENT',
      files: [
        { id: 'f-ent', name: 'Vertigo_Slide.pdf', mimeType: 'application/pdf', created: '2026-12-30T03:00:00Z' }
      ]
    }
  ];
  const inboxTree = {
    files: [{ id: 'in-1', name: 'Quick_Scan.pdf', mimeType: 'application/pdf', updated: '2027-01-02T02:00:00Z' }],
    subfolders: [
      { name: 'FAMMED', files: [{ id: 'in-2', name: 'Case_Note.pdf', mimeType: 'application/pdf', updated: '2027-01-02T01:00:00Z' }] }
    ]
  };
  const baseWithExisting = syntheticBase();
  baseWithExisting.note_inbox = [
    {
      captured: '2026-11-10',
      source_file: 'DM_CPG_2026.pdf',
      origin: 'literature',
      topic: 'Rich curated AI summary for DM CPG',
      processed: 'Y',
      links_to: 'Fammed knowledge',
      doc_url: 'https://drive.google.com/file/d/f-existing/view?usp=drivesdk'
    }
  ];
  const remoteWithGhost = {
    note_inbox: [
      {
        captured: '2026-12-20',
        source_file: 'Deleted_Auto_PDF.pdf',
        origin: 'pdf',
        topic: '-',
        processed: 'Y',
        links_to: 'ENT',
        doc_url: 'https://drive.google.com/file/d/f-gone/view?usp=drivesdk',
        auto_indexed: true
      }
    ]
  };
  const env = makeEnv({
    docs: { [MASTER_ID]: syntheticMaster(), [WEEKLY_ID]: syntheticWeekly() },
    base: baseWithExisting,
    remoteJson: remoteWithGhost,
    weeklyFile,
    refFolders,
    inboxTree
  });

  const st1 = env.sandbox.forceSyncNow();
  assert.strictEqual(st1.status, 'ok');
  const out1 = decodePut(env.calls.puts[0]);

  // Metadata links and inbox_pending populated
  assert.ok(out1.metadata.links.reference_folder.includes('12fmRlkY1_kRQz83f0B3IaaIM6JNl9azN'));
  assert.ok(out1.metadata.links.inbox_folder.includes('1-ETDwNAFQKQPggpyhqr2Er2D0U3bmx7H'));
  assert.strictEqual(out1.metadata.inbox_pending.count, 2);
  assert.strictEqual(out1.metadata.inbox_pending.sample.length, 2);
  assert.strictEqual(out1.metadata.sync.drive_scan.ref_files, 4);
  assert.strictEqual(out1.metadata.sync.drive_scan.ref_categories, 2);

  // Auto-indexed new files + nested depth-1 file appear in note_inbox
  const newNote = out1.note_inbox.find(n => n.doc_url.includes('/d/f-new/'));
  assert.ok(newNote);
  assert.strictEqual(newNote.links_to, 'Medical guideline');
  assert.strictEqual(newNote.origin, 'notability');
  assert.strictEqual(newNote.processed, 'Y');
  assert.strictEqual(newNote.mime_type, 'application/pdf');
  assert.strictEqual(newNote.in_reference, true);
  assert.strictEqual(newNote.auto_indexed, true);
  const nestedNote = out1.note_inbox.find(n => n.doc_url.includes('/d/f-nested/'));
  assert.ok(nestedNote && nestedNote.links_to === 'Medical guideline');
  assert.strictEqual(nestedNote.origin, 'literature');

  // Existing curated note keeps topic/captured/origin, updates folder links_to & source_file
  const existingNote = out1.note_inbox.find(n => n.doc_url.includes('/d/f-existing/'));
  assert.ok(existingNote);
  assert.strictEqual(existingNote.topic, 'Rich curated AI summary for DM CPG');
  assert.strictEqual(existingNote.captured, '2026-11-10');
  assert.strictEqual(existingNote.origin, 'literature');
  assert.strictEqual(existingNote.links_to, 'Medical guideline');
  assert.strictEqual(existingNote.source_file, 'DM_CPG_2026_Renamed.pdf');
  assert.strictEqual(existingNote.in_reference, true);

  // Removed auto_indexed ghost note is cleanly dropped
  assert.strictEqual(out1.note_inbox.some(n => n.doc_url.includes('/d/f-gone/')), false);

  // Non-forced tick within 20 minutes skips Drive folder scans (cached signature -> unchanged)
  const scanMeta = JSON.parse(env.store.REF_SCAN_META_V1);
  assert.ok(scanMeta.ref_sig && scanMeta.inbox_sig);
  const refCallsBefore = env.calls.refScans;
  refFolders[1].files.push({ id: 'f-brand-new', name: 'New_ENT.pdf', mimeType: 'application/pdf', created: '2027-01-02T04:00:00Z' });
  const stThrottled = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(stThrottled.status, 'unchanged');
  assert.strictEqual(env.calls.refScans, refCallsBefore, 'throttled 10-min tick must not re-scan 05_Reference');

  // Forcing a sync (or aging REF_SCAN_META_V1 past 20 min) picks up the new file and invalidates signature
  scanMeta.ts = Date.now() - 25 * 60 * 1000;
  env.store.REF_SCAN_META_V1 = JSON.stringify(scanMeta);
  const stRescan = env.sandbox.checkAndSyncToGitHub();
  assert.strictEqual(stRescan.status, 'ok');
  assert.ok(env.calls.refScans > refCallsBefore);
  const out2 = decodePut(env.calls.puts[1]);
  assert.ok(out2.note_inbox.some(n => n.doc_url.includes('/d/f-brand-new/')));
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
