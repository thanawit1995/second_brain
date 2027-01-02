#!/usr/bin/env node
/**
 * Offline unit tests for scripts/sync-notion.mjs (Option B — Private Google Drive).
 * Zero external dependencies — run with: node tests/notion-sync.test.js
 */
'use strict';

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

const SCRIPT_URL = pathToFileURL(path.resolve(__dirname, '../scripts/sync-notion.mjs')).href;

async function runTests() {
  const mod = await import(SCRIPT_URL);
  const {
    normalizeNotionId,
    notionPageUrl,
    notionFetch,
    crawlMedicalKnowledgePage,
    buildNotionIndex,
    pushNotionIndexToAppsScript
  } = mod;

  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });

  test('normalizeNotionId and notionPageUrl handle dashed, compact, and URL inputs', () => {
    assert.strictEqual(
      normalizeNotionId('1234567890abcdef1234567890abcdef'),
      '12345678-90ab-cdef-1234-567890abcdef'
    );
    assert.strictEqual(
      normalizeNotionId('https://www.notion.so/ws/My-Page-1234567890abcdef1234567890abcdef?v=123'),
      '12345678-90ab-cdef-1234-567890abcdef'
    );
    assert.strictEqual(
      notionPageUrl('12345678-90ab-cdef-1234-567890abcdef'),
      'https://www.notion.so/1234567890abcdef1234567890abcdef'
    );
    assert.strictEqual(
      notionPageUrl('12345678-90ab-cdef-1234-567890abcdef', 'https://www.notion.so/custom-link'),
      'https://www.notion.so/custom-link'
    );
  });

  test('notionFetch retries on HTTP 429 and 503 respecting Retry-After', async () => {
    const sleeps = [];
    let calls = 0;
    const mockFetch = async () => {
      calls++;
      if (calls === 1) {
        return {
          ok: false,
          status: 429,
          headers: { get: k => (k.toLowerCase() === 'retry-after' ? '2' : null) },
          text: async () => 'rate limited'
        };
      }
      if (calls === 2) {
        return { ok: false, status: 503, headers: { get: () => null }, text: async () => 'temp' };
      }
      return { ok: true, status: 200, json: async () => ({ results: [] }) };
    };
    const data = await notionFetch('/databases/test/query', {
      token: 'tok-test',
      method: 'POST',
      body: {},
      fetchImpl: mockFetch,
      sleepImpl: async ms => sleeps.push(ms)
    });
    assert.deepStrictEqual(data, { results: [] });
    assert.strictEqual(calls, 3);
    assert.deepStrictEqual(sleeps, [2000, 1000]);
  });

  test('buildNotionIndex syncs all 5 allowlisted sources, crawls Medical knowledge H1/H2, skips child_database, and filters Resource Archives', async () => {
    const requests = [];
    const INBOX_ID = '11111111111111111111111111111111';
    const MED_ID = '22222222222222222222222222222222';
    const RES_ID = '33333333333333333333333333333333';
    const BOOK_ID = '44444444444444444444444444444444';
    const COURSE_ID = '55555555555555555555555555555555';

    const mockBlocks = {
      '22222222-2222-2222-2222-222222222222': [
        {
          id: 'blk-h1-fm',
          type: 'heading_1',
          heading_1: { rich_text: [{ plain_text: 'FAMMED' }] },
          has_children: false
        },
        {
          id: 'blk-h2-core',
          type: 'heading_2',
          heading_2: { rich_text: [{ plain_text: 'Core FAMMED' }] },
          has_children: false
        },
        {
          id: 'page-fm-1',
          type: 'child_page',
          child_page: { title: 'Family Assessment Tools' },
          last_edited_time: '2026-12-20T05:00:00.000Z',
          has_children: true // must NOT crawl into child_page body
        },
        {
          id: 'blk-cols',
          type: 'column_list',
          has_children: true
        },
        {
          id: 'blk-embedded-db',
          type: 'child_database',
          child_database: { title: 'Home visit (DO NOT CRAWL)' },
          has_children: true
        },
        {
          id: 'blk-h1-med',
          type: 'heading_1',
          heading_1: { rich_text: [{ plain_text: 'MED' }] },
          has_children: false
        },
        {
          id: 'page-med-1',
          type: 'child_page',
          child_page: { title: 'Hypertension Guideline' },
          last_edited_time: '2026-12-22T08:00:00.000Z',
          has_children: false
        }
      ],
      'blk-cols': [
        { id: 'blk-col-1', type: 'column', has_children: true }
      ],
      'blk-col-1': [
        {
          id: 'blk-h3-pal',
          type: 'heading_3',
          heading_3: { rich_text: [{ plain_text: 'Palliative care' }] },
          has_children: false
        },
        {
          id: 'page-pal-1',
          type: 'child_page',
          child_page: { title: 'Symptom Control in EOL' },
          last_edited_time: '2026-12-21T06:00:00.000Z',
          has_children: false
        }
      ]
    };

    const jsonRes = body => ({ ok: true, status: 200, json: async () => body });

    const mockFetch = async (url, init) => {
      const parsedBody = init?.body ? JSON.parse(init.body) : null;
      requests.push({ url, method: init?.method || 'GET', body: parsedBody });

      // Ensure workspace-wide /v1/search is NEVER called.
      assert.ok(!url.includes('/v1/search'), 'must never call workspace-wide /v1/search');
      // Ensure child_database and child_page internals are NEVER crawled.
      assert.ok(!url.includes('blk-embedded-db'), 'must never crawl child_database');
      assert.ok(!url.includes('page-fm-1/children'), 'must never crawl child_page body');

      if (url.includes('/databases/11111111-1111-1111-1111-111111111111/query')) {
        if (!parsedBody.start_cursor) {
          return jsonRes({
            has_more: true,
            next_cursor: 'cur-2',
            results: [{
              id: 'inbox-1',
              url: 'https://www.notion.so/inbox-1',
              last_edited_time: '2026-12-25T10:00:00.000Z',
              properties: {
                Name: { type: 'title', title: [{ plain_text: 'Idea for PCU Flow' }] },
                Tags: { type: 'multi_select', multi_select: [{ name: 'System' }, { name: 'Idea' }] }
              }
            }]
          });
        }
        return jsonRes({
          has_more: false,
          results: [{
            id: 'inbox-2',
            url: 'https://www.notion.so/inbox-2',
            last_edited_time: '2026-12-26T10:00:00.000Z',
            properties: {
              Name: { type: 'title', title: [{ plain_text: 'Quick Clinical Note' }] },
              Tags: { type: 'multi_select', multi_select: [] }
            }
          }]
        });
      }

      if (url.includes('/blocks/') && url.includes('/children')) {
        const m = url.match(/\/blocks\/([^/]+)\/children/);
        const blockId = m ? m[1] : '';
        if (blockId === '22222222-2222-2222-2222-222222222222' && !url.includes('start_cursor=')) {
          const firstHalf = mockBlocks[blockId].slice(0, 3);
          return jsonRes({ has_more: true, next_cursor: 'med-p2', results: firstHalf });
        }
        if (blockId === '22222222-2222-2222-2222-222222222222' && url.includes('start_cursor=med-p2')) {
          return jsonRes({ has_more: false, results: mockBlocks[blockId].slice(3) });
        }
        return jsonRes({ has_more: false, results: mockBlocks[blockId] || [] });
      }

      if (url.includes('/databases/33333333-3333-3333-3333-333333333333/query')) {
        assert.deepStrictEqual(parsedBody.filter, {
          property: 'Archives',
          checkbox: { equals: false }
        });
        return jsonRes({
          has_more: false,
          results: [
            {
              id: 'res-active',
              url: 'https://www.notion.so/res-active',
              last_edited_time: '2026-12-27T09:00:00.000Z',
              properties: {
                Name: { type: 'title', title: [{ plain_text: 'DCF Valuation Guide' }] },
                Tags: { type: 'multi_select', multi_select: [{ name: 'Finance' }] },
                Type: { type: 'select', select: { name: 'Article' } },
                Status: { type: 'status', status: { name: 'Reading' } },
                Priority: { type: 'select', select: { name: 'High' } },
                URL: { type: 'url', url: 'https://example.com/dcf' },
                Archives: { type: 'checkbox', checkbox: false },
                Authors: { type: 'rich_text', rich_text: [{ plain_text: 'Damodaran' }] }
              }
            },
            {
              id: 'res-archived-leak',
              url: 'https://www.notion.so/res-archived',
              last_edited_time: '2025-01-01T00:00:00.000Z',
              properties: {
                Name: { type: 'title', title: [{ plain_text: 'Old Paper Archived' }] },
                Archives: { type: 'checkbox', checkbox: true }
              }
            }
          ]
        });
      }

      if (url.includes('/databases/44444444-4444-4444-4444-444444444444/query')) {
        return jsonRes({
          has_more: false,
          results: [{
            id: 'book-1',
            url: 'https://www.notion.so/book-1',
            last_edited_time: '2026-12-24T12:00:00.000Z',
            properties: {
              BookName: { type: 'title', title: [{ plain_text: 'Atomic Habits' }] },
              Authors: { type: 'rich_text', rich_text: [{ plain_text: 'James Clear' }] },
              Tags: { type: 'multi_select', multi_select: [{ name: 'Self-Improvement' }] },
              Status: { type: 'status', status: { name: 'Done' } }
            }
          }]
        });
      }

      if (url.includes('/databases/55555555-5555-5555-5555-555555555555/query')) {
        return jsonRes({
          has_more: false,
          results: [{
            id: 'course-1',
            url: 'https://www.notion.so/course-1',
            last_edited_time: '2026-12-23T12:00:00.000Z',
            properties: {
              Name: { type: 'title', title: [{ plain_text: 'AI for Clinicians' }] },
              Tags: { type: 'multi_select', multi_select: [{ name: 'AI' }] },
              Status: { type: 'status', status: { name: 'In Progress' } },
              URL: { type: 'url', url: 'https://example.com/course' },
              Authors: { type: 'rich_text', rich_text: [{ plain_text: 'Stanford' }] }
            }
          }]
        });
      }

      throw new Error('Unexpected fetch URL: ' + url);
    };

    const index = await buildNotionIndex({
      token: 'tok-test',
      inboxDbId: INBOX_ID,
      medicalPageId: MED_ID,
      resourceDbId: RES_ID,
      bookDbId: BOOK_ID,
      courseDbId: COURSE_ID
    }, { fetchImpl: mockFetch, sleepImpl: async () => {} });

    assert.strictEqual(index.counts.total, 8);
    assert.deepStrictEqual(index.counts.by_collection, {
      Inbox: 2,
      'Medical knowledge': 3,
      Resource: 1,
      'Book Tracker': 1,
      'Online Course': 1
    });

    const byId = Object.fromEntries(index.items.map(it => [it.id, it]));
    // Inbox
    assert.strictEqual(byId['inbox-1'].title, 'Idea for PCU Flow');
    assert.strictEqual(byId['inbox-1'].source, 'notion');
    assert.deepStrictEqual(byId['inbox-1'].tags, ['System', 'Idea']);
    assert.strictEqual(byId['inbox-2'].category, 'Inbox');

    // Medical knowledge H1/H2/H3 tracking + reset on new H1
    assert.strictEqual(byId['page-fm-1'].category, 'FAMMED');
    assert.strictEqual(byId['page-fm-1'].sub_category, 'Core FAMMED');
    assert.strictEqual(byId['page-pal-1'].category, 'FAMMED');
    assert.strictEqual(byId['page-pal-1'].sub_category, 'Palliative care');
    assert.strictEqual(byId['page-med-1'].category, 'MED');
    assert.strictEqual(byId['page-med-1'].sub_category, '', 'sub_category must reset when new H1 starts');

    // Resource filtered Archives === true defensively
    assert.ok(byId['res-active']);
    assert.strictEqual(byId['res-active'].external_url, 'https://example.com/dcf');
    assert.strictEqual(byId['res-active'].type, 'Article');
    assert.strictEqual(byId['res-active'].priority, 'High');
    assert.strictEqual(byId['res-active'].authors, 'Damodaran');
    assert.ok(!byId['res-archived-leak'], 'archived resource must be excluded');

    // Book Tracker
    assert.strictEqual(byId['book-1'].title, 'Atomic Habits');
    assert.strictEqual(byId['book-1'].authors, 'James Clear');
    assert.strictEqual(byId['book-1'].status, 'Done');

    // Online Course
    assert.strictEqual(byId['course-1'].title, 'AI for Clinicians');
    assert.strictEqual(byId['course-1'].external_url, 'https://example.com/course');
    assert.strictEqual(byId['course-1'].authors, 'Stanford');
    assert.strictEqual(byId['course-1'].status, 'In Progress');
  });

  test('pushNotionIndexToAppsScript sends save_notion_index with text/plain and handles errors', async () => {
    let sent = null;
    const okRes = await pushNotionIndexToAppsScript(
      { generated_at: '2027-01-01T00:00:00.000Z', counts: { total: 1 }, items: [{ id: '1' }] },
      {
        webappUrl: 'https://script.google.com/macros/s/abc/exec',
        captureToken: 'tok-cap',
        fetchImpl: async (url, init) => {
          sent = { url, init, body: JSON.parse(init.body) };
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, saved: { item_count: 1 } }) };
        }
      }
    );
    assert.strictEqual(okRes.ok, true);
    assert.strictEqual(sent.init.redirect, 'follow');
    assert.strictEqual(sent.init.headers['Content-Type'], 'text/plain;charset=utf-8');
    assert.strictEqual(sent.body.action, 'save_notion_index');
    assert.strictEqual(sent.body.token, 'tok-cap');
    assert.strictEqual(sent.body.notion_index.items.length, 1);

    await assert.rejects(
      () => pushNotionIndexToAppsScript(
        { items: [] },
        {
          webappUrl: 'https://script.google.com/macros/s/abc/exec',
          captureToken: 'tok-cap',
          fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: 'rejected' }) })
        }
      ),
      /rejected/
    );
  });

  test('Phase 1: normalizeNotionId prioritizes UUID over ?v= and rejects path traversal while keeping test IDs', () => {
    assert.strictEqual(
      normalizeNotionId('https://www.notion.so/ws/11111111-2222-3333-4444-555555555555?v=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
      '11111111-2222-3333-4444-555555555555'
    );
    assert.strictEqual(normalizeNotionId('../etc/passwd'), '');
    assert.strictEqual(normalizeNotionId('abc/def'), '');
    assert.strictEqual(normalizeNotionId('id with spaces'), '');
    assert.strictEqual(normalizeNotionId('blk-cols'), 'blk-cols');
  });

  test('Phase 1: notionFetch rejects non-Notion absolute URLs and redacts Notion IDs in errors', async () => {
    await assert.rejects(
      () => notionFetch('https://evil.example/steal', {
        token: 'tok-test',
        fetchImpl: async () => { throw new Error('must not fetch'); }
      }),
      /non-Notion/i
    );

    const secretId = '11111111-2222-3333-4444-555555555555';
    await assert.rejects(
      () => notionFetch(`/databases/${secretId}/query`, {
        token: 'tok-test',
        method: 'POST',
        body: {},
        maxRetries: 0,
        fetchImpl: async () => ({
          ok: false,
          status: 404,
          headers: { get: () => null },
          text: async () => `Could not find ${secretId} or aabbccddeeff00112233445566778899`
        })
      }),
      err => {
        assert.ok(!err.message.includes(secretId), 'UUID must be redacted');
        assert.ok(!err.message.includes('aabbccddeeff00112233445566778899'), '32-hex ID must be redacted');
        assert.ok(err.message.includes('[REDACTED_ID]'));
        return true;
      }
    );
  });

  test('Phase 1: pushNotionIndexToAppsScript retries on HTTP 503 and Apps Script busy-lock errors', async () => {
    const sleeps = [];
    let calls = 0;
    const res = await pushNotionIndexToAppsScript(
      { items: [] },
      {
        webappUrl: 'https://script.google.com/macros/s/abc/exec',
        captureToken: 'tok-cap',
        sleepImpl: async ms => sleeps.push(ms),
        fetchImpl: async () => {
          calls++;
          if (calls === 1) return { ok: false, status: 503, text: async () => 'unavailable' };
          if (calls === 2) return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: 'กำลังทำงานอื่นอยู่ กรุณาลองใหม่' }) };
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
        }
      }
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(calls, 3);
    assert.strictEqual(sleeps.length, 2);
  });

  test('Phase 1: crawlMedicalKnowledgePage scopes headings to columns and prevents synced_block cycles', async () => {
    const blocks = {
      'root-med': [
        { id: 'h1-1', type: 'heading_1', heading_1: { rich_text: [{ plain_text: 'FAMMED' }] }, has_children: false },
        { id: 'col-list', type: 'column_list', has_children: true },
        { id: 'after-page', type: 'child_page', child_page: { title: 'After Columns' }, has_children: false },
        { id: 'sync-loop', type: 'synced_block', synced_block: { synced_from: { block_id: 'root-med' } }, has_children: true }
      ],
      'col-list': [
        { id: 'col-a', type: 'column', has_children: true },
        { id: 'col-b', type: 'column', has_children: true }
      ],
      'col-a': [
        { id: 'h3-a', type: 'heading_3', heading_3: { rich_text: [{ plain_text: 'Palliative care' }] }, has_children: false },
        { id: 'page-a', type: 'child_page', child_page: { title: 'EOL Care' }, has_children: false }
      ],
      'col-b': [
        { id: 'page-b', type: 'child_page', child_page: { title: 'Sibling Page' }, has_children: false }
      ]
    };
    const items = await crawlMedicalKnowledgePage('root-med', {
      token: 'tok-test',
      sleepImpl: async () => {},
      fetchImpl: async url => {
        const m = url.match(/\/blocks\/([^/]+)\/children/);
        const id = m ? m[1] : '';
        return { ok: true, status: 200, json: async () => ({ has_more: false, results: blocks[id] || [] }) };
      }
    });
    const byId = Object.fromEntries(items.map(it => [it.id, it]));
    assert.strictEqual(byId['page-a'].category, 'FAMMED');
    assert.strictEqual(byId['page-a'].sub_category, 'Palliative care');
    assert.strictEqual(byId['page-b'].category, 'FAMMED');
    assert.strictEqual(byId['page-b'].sub_category, '', 'column A H3 must not leak into sibling column B');
    assert.strictEqual(byId['after-page'].sub_category, '', 'column A H3 must not leak after column_list');
  });

  test('Phase 1: buildNotionIndex attaches items_hash and syncDatabaseCollection falls back on Resource 400 filter error', async () => {
    const RES_ID = '33333333333333333333333333333333';
    let resourceCalls = 0;
    const idx = await buildNotionIndex(
      { token: 'tok-test', resourceDbId: RES_ID },
      {
        sleepImpl: async () => {},
        fetchImpl: async (_url, init) => {
          resourceCalls++;
          const body = init?.body ? JSON.parse(init.body) : {};
          if (resourceCalls === 1) {
            assert.ok(body.filter);
            return { ok: false, status: 400, headers: { get: () => null }, text: async () => 'property Archives not found' };
          }
          assert.strictEqual(body.filter, undefined);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              has_more: false,
              results: [
                { id: 'r1', properties: { Name: { type: 'title', title: [{ plain_text: 'Keep' }] }, Archives: { type: 'checkbox', checkbox: false } } },
                { id: 'r2', properties: { Name: { type: 'title', title: [{ plain_text: 'Skip' }] }, Archives: { type: 'checkbox', checkbox: true } } }
              ]
            })
          };
        }
      }
    );
    assert.strictEqual(resourceCalls, 2);
    assert.strictEqual(idx.counts.total, 1);
    assert.strictEqual(idx.items[0].id, 'r1');
    assert.match(idx.items_hash, /^[0-9a-f]{64}$/);
  });

  test('v7.0: pushNotionIndexToAppsScript prefers NOTION_SYNC_TOKEN over legacy CAPTURE_TOKEN', async () => {
    let sentToken = '';
    const { pushNotionIndexToAppsScript: pushFn } = mod;
    await pushFn(
      { generated_at: '2027-01-02T00:00:00Z', counts: { total: 1, by_collection: {} }, items: [{ id: '1', title: 'T' }] },
      {
        webappUrl: 'https://script.google.com/macros/s/test/exec',
        notionSyncToken: 'nt_dedicated_secret',
        captureToken: 'old_legacy_token',
        fetchImpl: async (_url, init) => {
          sentToken = JSON.parse(init.body).token;
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, saved: { item_count: 1 } }) };
        }
      }
    );
    assert.strictEqual(sentToken, 'nt_dedicated_secret');
  });

  test('v7.0: pushNotionIndexToFirestore mints RS256 JWT, chunks items, updates meta, and deletes stale chunks', async () => {
    const { generateKeyPairSync } = require('crypto');
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' }
    });
    const sa = { client_email: 'sync@test-proj.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://oauth2.googleapis.com/token' };
    const calls = [];
    const items = Array.from({ length: 5 }, (_, i) => ({ id: `id_${i}`, title: `Item ${i}`, collection: 'Resource' }));
    const res = await mod.pushNotionIndexToFirestore(
      { generated_at: '2027-01-02T00:00:00Z', items_hash: 'abc123', counts: { total: 5, by_collection: { Resource: 5 } }, items },
      {
        serviceAccountJson: JSON.stringify(sa),
        projectId: 'chromatic-trees-zg33w',
        databaseId: 'second-brain-db',
        chunkSize: 50,
        fetchImpl: async (url, init) => {
          calls.push({ url: String(url), method: init.method, body: init.body });
          if (String(url).includes('oauth2.googleapis.com/token')) {
            assert.ok(String(init.body).includes('assertion='));
            return { ok: true, status: 200, json: async () => ({ access_token: 'mock_tok_123' }) };
          }
          if (init.method === 'GET' && String(url).endsWith('/meta')) {
            return { ok: true, status: 200, json: async () => ({ fields: { chunk_count: { integerValue: '3' } } }) };
          }
          return { ok: true, status: 200, json: async () => ({}) };
        }
      }
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.saved.chunk_count, 1);
    assert.strictEqual(res.saved.deleted_chunks, 2);
    assert.ok(calls.some(c => c.method === 'PATCH' && c.url.endsWith('/chunk_0')));
    assert.ok(calls.some(c => c.method === 'PATCH' && c.url.endsWith('/meta')));
    assert.ok(calls.some(c => c.method === 'DELETE' && c.url.endsWith('/chunk_1')));
    assert.ok(calls.some(c => c.method === 'DELETE' && c.url.endsWith('/chunk_2')));
  });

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
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
