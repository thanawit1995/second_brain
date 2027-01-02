#!/usr/bin/env node
/**
 * Read-only Notion Knowledge Base Sync (Allowlist-only, Option B — Private Google Drive)
 * Zero external dependencies (requires Node.js 22+ native fetch).
 *
 * Syncs ONLY the 5 explicitly configured Notion sources via environment variables:
 *   1. Inbox (Database)
 *   2. Medical knowledge (Page — crawls ordered blocks, tracks H1 category & H2/H3 sub_category)
 *   3. Resource (Database — excludes Archives === true)
 *   4. Book Tracker (Database)
 *   5. Online Course (Database)
 *
 * Strict privacy guarantees:
 *   - Never calls workspace-wide /v1/search.
 *   - Never crawls child_database blocks embedded in Medical knowledge.
 *   - Never logs secrets or raw note titles in CI output.
 *   - Pushes sanitized index to Apps Script Private Drive (`save_notion_index`).
 */

import { createHash, createSign } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NOTION_API_BASE = 'https://api.notion.com/v1';
export const DEFAULT_NOTION_VERSION = process.env.NOTION_API_VERSION || '2022-06-28';
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

const CONTAINER_BLOCK_TYPES = new Set([
  'column_list',
  'column',
  'toggle',
  'callout',
  'synced_block',
  'bulleted_list_item',
  'numbered_list_item',
  'quote'
]);

export function redactNotionIds(str) {
  return String(str || '')
    .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, '[REDACTED_ID]')
    .replace(/\b[0-9a-fA-F]{32}\b/g, '[REDACTED_ID]');
}

export function normalizeNotionId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const base = s.split(/[?#]/)[0];
  if (!base) return '';
  const uuidMatch = base.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
  if (uuidMatch) return uuidMatch[1].toLowerCase();
  const hexMatch = base.match(/([0-9a-fA-F]{32})/);
  if (hexMatch) {
    const h = hexMatch[1].toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  if (/[/\\?#\s]|\.\./.test(base)) return '';
  return /^[A-Za-z0-9_-]+$/.test(base) ? base : '';
}

export function notionPageUrl(id, fallbackUrl = '') {
  const fb = String(fallbackUrl || '').trim();
  if (/^https?:\/\//i.test(fb)) return fb;
  const cleanHex = String(id || '').replace(/-/g, '').trim();
  if (!cleanHex) return '';
  return `https://www.notion.so/${cleanHex}`;
}

export function extractRichText(arr) {
  if (!Array.isArray(arr)) return '';
  return arr.map(r => (r && (r.plain_text ?? r.text?.content ?? '')) || '').join('').trim();
}

export function extractProp(props, candidates) {
  if (!props || typeof props !== 'object') return null;
  const keys = Object.keys(props);
  for (const name of candidates) {
    if (Object.prototype.hasOwnProperty.call(props, name)) return props[name];
  }
  const lowerMap = new Map(keys.map(k => [k.toLowerCase(), k]));
  for (const name of candidates) {
    const match = lowerMap.get(String(name).toLowerCase());
    if (match) return props[match];
  }
  return null;
}

function readTitle(props, preferredNames) {
  const prop = extractProp(props, preferredNames);
  if (prop && prop.type === 'title') {
    const t = extractRichText(prop.title);
    if (t) return t;
  }
  if (props && typeof props === 'object') {
    for (const val of Object.values(props)) {
      if (val && val.type === 'title') {
        const t = extractRichText(val.title);
        if (t) return t;
      }
    }
  }
  return 'Untitled';
}

function readMultiSelect(prop) {
  if (!prop) return [];
  if (prop.type === 'multi_select' && Array.isArray(prop.multi_select)) {
    return prop.multi_select.map(o => String(o?.name || '').trim()).filter(Boolean);
  }
  if (prop.type === 'select' && prop.select?.name) {
    return [String(prop.select.name).trim()].filter(Boolean);
  }
  return [];
}

function readSelect(prop) {
  if (!prop) return '';
  if (prop.type === 'select') return String(prop.select?.name || '').trim();
  if (prop.type === 'status') return String(prop.status?.name || '').trim();
  return '';
}

function readStatus(prop) {
  if (!prop) return '';
  if (prop.type === 'status') return String(prop.status?.name || '').trim();
  if (prop.type === 'select') return String(prop.select?.name || '').trim();
  return '';
}

function readText(prop) {
  if (!prop) return '';
  if (prop.type === 'rich_text') return extractRichText(prop.rich_text);
  if (prop.type === 'title') return extractRichText(prop.title);
  if (prop.type === 'multi_select') return readMultiSelect(prop).join(', ');
  if (prop.type === 'select') return String(prop.select?.name || '').trim();
  return '';
}

function readUrl(prop) {
  if (!prop) return '';
  const raw = prop.type === 'url' ? String(prop.url || '').trim() : '';
  return /^https?:\/\//i.test(raw) ? raw : '';
}

function readCheckbox(prop) {
  return Boolean(prop && prop.type === 'checkbox' && prop.checkbox === true);
}

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function notionFetch(endpoint, {
  token,
  method = 'GET',
  body = undefined,
  notionVersion = DEFAULT_NOTION_VERSION,
  fetchImpl = globalThis.fetch,
  sleepImpl = defaultSleep,
  maxRetries = 4,
  timeoutMs = 20000
} = {}) {
  if (!token) throw new Error('Missing NOTION_TOKEN');
  if (typeof fetchImpl !== 'function') throw new Error('fetch implementation is required');
  if (/^https?:\/\//i.test(endpoint) && !endpoint.startsWith('https://api.notion.com/')) {
    throw new Error('Rejected non-Notion API URL');
  }
  const url = endpoint.startsWith('https://api.notion.com/') ? endpoint : `${NOTION_API_BASE}${endpoint}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = (ctrl && timeoutMs > 0) ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Notion-Version': notionVersion,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
    } catch (err) {
      if (attempt >= maxRetries) {
        const msg = err && err.message ? redactNotionIds(err.message) : String(err);
        throw new Error(`Notion API ${method} ${redactNotionIds(endpoint)} failed: ${msg}`);
      }
      await sleepImpl(500 * (2 ** attempt));
      continue;
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (res.ok) {
      return await res.json();
    }

    const status = res.status;
    if (RETRYABLE_STATUSES.has(status) && attempt < maxRetries) {
      const retryAfterRaw = res.headers?.get?.('retry-after');
      const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
      const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 15000)
        : 500 * (2 ** attempt);
      await sleepImpl(delayMs);
      continue;
    }

    let detail = '';
    try {
      const errBody = await res.text();
      detail = errBody.slice(0, 240);
    } catch {}
    const safeMsg = redactNotionIds(`Notion API ${method} ${endpoint} failed with HTTP ${status}${detail ? ': ' + detail : ''}`);
    const err = new Error(safeMsg);
    err.status = status;
    throw err;
  }
  throw new Error(redactNotionIds(`Notion API ${method} ${endpoint} exhausted retries`));
}

export async function queryAllDatabasePages(databaseId, { filter, ...opts } = {}) {
  const cleanId = normalizeNotionId(databaseId);
  if (!cleanId) return [];
  const results = [];
  let cursor = undefined;

  while (true) {
    const payload = { page_size: 100 };
    if (filter) payload.filter = filter;
    if (cursor) payload.start_cursor = cursor;
    const data = await notionFetch(`/databases/${cleanId}/query`, {
      ...opts,
      method: 'POST',
      body: payload
    });
    if (Array.isArray(data.results)) {
      results.push(...data.results);
    }
    if (!data.has_more || !data.next_cursor) break;
    cursor = data.next_cursor;
  }
  return results;
}

export async function listAllBlockChildren(blockId, opts = {}) {
  const cleanId = normalizeNotionId(blockId);
  if (!cleanId) return [];
  const results = [];
  let cursor = undefined;

  while (true) {
    const qs = new URLSearchParams({ page_size: '100' });
    if (cursor) qs.set('start_cursor', cursor);
    const data = await notionFetch(`/blocks/${cleanId}/children?${qs.toString()}`, {
      ...opts,
      method: 'GET'
    });
    if (Array.isArray(data.results)) {
      results.push(...data.results);
    }
    if (!data.has_more || !data.next_cursor) break;
    cursor = data.next_cursor;
  }
  return results;
}

export async function crawlMedicalKnowledgePage(pageId, opts = {}) {
  const cleanId = normalizeNotionId(pageId);
  if (!cleanId) return [];
  const items = [];
  const visited = new Set();

  async function walk(parentId, ctx) {
    const normParent = normalizeNotionId(parentId);
    if (!normParent || visited.has(normParent)) return;
    visited.add(normParent);
    const blocks = await listAllBlockChildren(normParent, opts);
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      const type = block.type;

      // Strict privacy/scope guard: never crawl embedded databases.
      if (type === 'child_database') {
        continue;
      }

      if (type === 'heading_1') {
        const headingText = extractRichText(block.heading_1?.rich_text);
        if (headingText) {
          ctx.currentH1 = headingText;
          ctx.currentSub = '';
        }
        if (block.has_children) await walk(block.id, { ...ctx });
        continue;
      }

      if (type === 'heading_2' || type === 'heading_3') {
        const subText = extractRichText(block[type]?.rich_text);
        if (subText) {
          ctx.currentSub = subText;
        }
        if (block.has_children) await walk(block.id, { ...ctx });
        continue;
      }

      if (type === 'child_page') {
        const title = String(block.child_page?.title || '').trim() || 'Untitled';
        const category = ctx.currentH1 || 'General';
        const subCategory = ctx.currentSub || '';
        const tags = [ctx.currentH1, subCategory].filter(Boolean);
        items.push({
          id: String(block.id || '').trim(),
          title,
          source: 'notion',
          collection: 'Medical knowledge',
          category,
          sub_category: subCategory,
          tags,
          status: '',
          external_url: '',
          notion_url: notionPageUrl(block.id),
          last_edited_time: String(block.last_edited_time || '').trim(),
          authors: '',
          type: '',
          priority: ''
        });
        // Do NOT recurse into child_page body blocks (index only).
        continue;
      }

      if (block.has_children && CONTAINER_BLOCK_TYPES.has(type)) {
        const targetId = (type === 'synced_block' && block.synced_block?.synced_from?.block_id)
          ? block.synced_block.synced_from.block_id
          : block.id;
        const scopedCtx = (type === 'column_list' || type === 'column' || type === 'toggle')
          ? { ...ctx }
          : ctx;
        await walk(targetId, scopedCtx);
      }
    }
  }

  await walk(cleanId, { currentH1: '', currentSub: '' });
  return items;
}

export async function syncDatabaseCollection(collection, databaseId, opts = {}) {
  const cleanId = normalizeNotionId(databaseId);
  if (!cleanId) return [];

  const filter = collection === 'Resource'
    ? { property: 'Archives', checkbox: { equals: false } }
    : undefined;

  let pages;
  try {
    pages = await queryAllDatabasePages(cleanId, { ...opts, filter });
  } catch (err) {
    const is400 = collection === 'Resource' && (err?.status === 400 || /\bHTTP 400\b/.test(String(err?.message || '')));
    if (!is400) throw err;
    pages = await queryAllDatabasePages(cleanId, { ...opts, filter: undefined });
  }
  const items = [];

  for (const page of pages) {
    if (!page || typeof page !== 'object' || page.archived || page.in_trash) continue;
    const props = page.properties || {};

    if (collection === 'Resource') {
      // Defensive second-layer filter in case Archives is true despite API filter.
      if (readCheckbox(extractProp(props, ['Archives', 'Archive', 'Archived']))) continue;
    }

    const tags = readMultiSelect(extractProp(props, ['Tags', 'Tag']));
    let title = 'Untitled';
    let category = '';
    let status = '';
    let externalUrl = '';
    let authors = '';
    let type = '';
    let priority = '';

    if (collection === 'Inbox') {
      title = readTitle(props, ['Name', 'Title']);
      category = tags[0] || 'Inbox';
    } else if (collection === 'Resource') {
      title = readTitle(props, ['Name', 'Title']);
      type = readSelect(extractProp(props, ['Type']));
      status = readStatus(extractProp(props, ['Status']));
      priority = readSelect(extractProp(props, ['Priority']));
      externalUrl = readUrl(extractProp(props, ['URL', 'Link']));
      authors = readText(extractProp(props, ['Authors', 'Author']));
      category = type || tags[0] || 'Resource';
    } else if (collection === 'Book Tracker') {
      title = readTitle(props, ['BookName', 'Book Name', 'Name', 'Title']);
      authors = readText(extractProp(props, ['Authors', 'Author']));
      status = readStatus(extractProp(props, ['Status']));
      category = tags[0] || 'Books';
    } else if (collection === 'Online Course') {
      title = readTitle(props, ['Name', 'Title']);
      status = readStatus(extractProp(props, ['Status']));
      externalUrl = readUrl(extractProp(props, ['URL', 'Link']));
      authors = readText(extractProp(props, ['Authors', 'Author']));
      category = tags[0] || 'Courses';
    }

    items.push({
      id: String(page.id || '').trim(),
      title,
      source: 'notion',
      collection,
      category,
      sub_category: '',
      tags,
      status,
      external_url: externalUrl,
      notion_url: notionPageUrl(page.id, page.url),
      last_edited_time: String(page.last_edited_time || '').trim(),
      authors,
      type,
      priority
    });
  }

  return items;
}

export async function buildNotionIndex(config = {}, opts = {}) {
  const {
    token,
    inboxDbId,
    medicalPageId,
    resourceDbId,
    bookDbId,
    courseDbId
  } = config;
  if (!token) throw new Error('Missing NOTION_TOKEN');

  const reqOpts = { ...opts, token };

  const jobs = [
    { name: 'Inbox', enabled: Boolean(inboxDbId), run: () => syncDatabaseCollection('Inbox', inboxDbId, reqOpts) },
    { name: 'Medical knowledge', enabled: Boolean(medicalPageId), run: () => crawlMedicalKnowledgePage(medicalPageId, reqOpts) },
    { name: 'Resource', enabled: Boolean(resourceDbId), run: () => syncDatabaseCollection('Resource', resourceDbId, reqOpts) },
    { name: 'Book Tracker', enabled: Boolean(bookDbId), run: () => syncDatabaseCollection('Book Tracker', bookDbId, reqOpts) },
    { name: 'Online Course', enabled: Boolean(courseDbId), run: () => syncDatabaseCollection('Online Course', courseDbId, reqOpts) }
  ];

  const enabledJobs = jobs.filter(j => j.enabled);
  if (!enabledJobs.length) {
    throw new Error('No Notion source IDs configured (set at least one NOTION_DB_*/NOTION_PAGE_* env var)');
  }

  const jobResults = new Array(enabledJobs.length);
  let nextIdx = 0;
  const workerCount = Math.min(2, enabledJobs.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIdx < enabledJobs.length) {
      const idx = nextIdx++;
      jobResults[idx] = await enabledJobs[idx].run();
    }
  });
  await Promise.all(workers);

  const collected = [];
  for (const rows of jobResults) {
    if (Array.isArray(rows)) collected.push(...rows);
  }

  // Deduplicate by id while preserving order.
  const seen = new Set();
  const items = [];
  const finalCounts = {};
  for (const item of collected) {
    if (item.id) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
    }
    items.push(item);
    finalCounts[item.collection] = (finalCounts[item.collection] || 0) + 1;
  }

  const itemsHash = createHash('sha256').update(JSON.stringify(items)).digest('hex');

  return {
    generated_at: new Date().toISOString(),
    items_hash: itemsHash,
    counts: {
      total: items.length,
      by_collection: finalCounts
    },
    items
  };
}

export function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || v === undefined) continue;
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export async function mintGoogleAccessToken(serviceAccount, {
  scope = 'https://www.googleapis.com/auth/datastore',
  fetchImpl = globalThis.fetch,
  nowSec = Math.floor(Date.now() / 1000)
} = {}) {
  const sa = typeof serviceAccount === 'string' ? JSON.parse(serviceAccount) : serviceAccount;
  if (!sa || !sa.client_email || !sa.private_key) {
    throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT_JSON (missing client_email or private_key)');
  }
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64UrlEncode(JSON.stringify({
    iss: sa.client_email,
    scope,
    aud: tokenUri,
    iat: nowSec,
    exp: nowSec + 3600
  }));
  const signingInput = `${header}.${claims}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key, 'base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion
  }).toString();

  const res = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!res.ok) {
    throw new Error(`OAuth2 token exchange failed with HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data || !data.access_token) {
    throw new Error('OAuth2 response missing access_token');
  }
  return data.access_token;
}

export async function pushNotionIndexToFirestore(payload, {
  serviceAccountJson,
  projectId,
  databaseId = 'second-brain-db',
  chunkSize = 300,
  fetchImpl = globalThis.fetch
} = {}) {
  const cleanProject = String(projectId || '').trim();
  const cleanDb = String(databaseId || 'second-brain-db').trim();
  if (!cleanProject) throw new Error('Missing FIREBASE_PROJECT_ID');
  if (!serviceAccountJson) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON');
  const items = Array.isArray(payload?.items) ? payload.items : [];
  if (!items.length) throw new Error('Refusing to overwrite Firestore notion_index with empty items');

  const accessToken = await mintGoogleAccessToken(serviceAccountJson, { fetchImpl });
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cleanProject)}/databases/${encodeURIComponent(cleanDb)}/documents/notion_index`;
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'X-Goog-User-Project': cleanProject,
    'Content-Type': 'application/json'
  };

  let prevChunks = 0;
  try {
    const metaRes = await fetchImpl(`${baseUrl}/meta`, { method: 'GET', headers });
    if (metaRes.ok) {
      const metaJson = await metaRes.json();
      const rawPrev = metaJson?.fields?.chunk_count?.integerValue;
      prevChunks = rawPrev ? Number(rawPrev) : 0;
    }
  } catch {}

  const size = Math.max(50, Number(chunkSize) || 300);
  const chunkCount = Math.ceil(items.length / size);
  for (let i = 0; i < chunkCount; i++) {
    const slice = items.slice(i * size, (i + 1) * size);
    const body = JSON.stringify({
      fields: {
        chunk_index: { integerValue: String(i) },
        items: toFirestoreValue(slice)
      }
    });
    const res = await fetchImpl(`${baseUrl}/chunk_${i}`, { method: 'PATCH', headers, body });
    if (!res.ok) throw new Error(`Firestore PATCH chunk_${i} failed with HTTP ${res.status}`);
  }

  const byCol = payload?.counts?.by_collection || {};
  const metaBody = JSON.stringify({
    fields: {
      generated_at: { stringValue: String(payload?.generated_at || new Date().toISOString()) },
      items_hash: { stringValue: String(payload?.items_hash || '') },
      total: { integerValue: String(items.length) },
      chunk_count: { integerValue: String(chunkCount) },
      counts: toFirestoreValue({ total: items.length, by_collection: byCol }),
      updated_at: { stringValue: new Date().toISOString() }
    }
  });
  const metaPatchRes = await fetchImpl(`${baseUrl}/meta`, { method: 'PATCH', headers, body: metaBody });
  if (!metaPatchRes.ok) throw new Error(`Firestore PATCH meta failed with HTTP ${metaPatchRes.status}`);

  let deletedChunks = 0;
  for (let j = chunkCount; j < prevChunks; j++) {
    const delRes = await fetchImpl(`${baseUrl}/chunk_${j}`, { method: 'DELETE', headers });
    if (delRes.ok) deletedChunks++;
  }

  return {
    ok: true,
    target: 'firestore',
    saved: {
      item_count: items.length,
      chunk_count: chunkCount,
      deleted_chunks: deletedChunks,
      generated_at: String(payload?.generated_at || '')
    }
  };
}

export async function pushNotionIndexToAppsScript(payload, {
  webappUrl,
  notionSyncToken,
  captureToken,
  fetchImpl = globalThis.fetch,
  sleepImpl = defaultSleep,
  maxAttempts = 3,
  timeoutMs = 30000
} = {}) {
  const cleanUrl = String(webappUrl || '').trim();
  const cleanToken = String(notionSyncToken || captureToken || '').trim();
  if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error('Invalid APPS_SCRIPT_WEBAPP_URL (must start with https://script.google.com/)');
  }
  if (!cleanToken) throw new Error('Missing NOTION_SYNC_TOKEN (or legacy CAPTURE_TOKEN)');

  const bodyStr = JSON.stringify({
    action: 'save_notion_index',
    token: cleanToken,
    notion_index: payload
  });

  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = (ctrl && timeoutMs > 0) ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetchImpl(cleanUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: bodyStr,
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await sleepImpl(500 * (2 ** (attempt - 1)));
        continue;
      }
      throw lastErr;
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (!res.ok) {
      const err = new Error(`Apps Script push failed with HTTP ${res.status}`);
      if (RETRYABLE_STATUSES.has(res.status) && attempt < maxAttempts) {
        lastErr = err;
        await sleepImpl(500 * (2 ** (attempt - 1)));
        continue;
      }
      throw err;
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Apps Script returned non-JSON response (${text.slice(0, 120)})`);
    }
    if (!json || !json.ok) {
      const msg = String(json?.error || 'unknown error');
      const err = new Error(`Apps Script rejected notion_index: ${msg}`);
      if (/กำลังทำงานอื่นอยู่|locked/i.test(msg) && attempt < maxAttempts) {
        lastErr = err;
        await sleepImpl(500 * (2 ** (attempt - 1)));
        continue;
      }
      throw err;
    }
    return json;
  }
  throw lastErr || new Error('Apps Script push failed');
}

function parseArgs(argv) {
  const args = { dryRun: false, outFile: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--out' && argv[i + 1]) args.outFile = argv[++i];
  }
  return args;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const config = {
    token: process.env.NOTION_TOKEN || '',
    inboxDbId: process.env.NOTION_DB_INBOX_ID || '',
    medicalPageId: process.env.NOTION_PAGE_MEDICAL_ID || '',
    resourceDbId: process.env.NOTION_DB_RESOURCE_ID || '',
    bookDbId: process.env.NOTION_DB_BOOK_ID || '',
    courseDbId: process.env.NOTION_DB_COURSE_ID || ''
  };

  const payload = await buildNotionIndex(config);
  // Log aggregate counts only (never log titles or secrets).
  console.log(`Synced ${payload.counts.total} Notion items:`, JSON.stringify(payload.counts.by_collection));

  if (args.outFile) {
    const outPath = path.resolve(args.outFile);
    await fs.writeFile(outPath, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`Wrote local output to ${outPath}`);
  }

  if (args.dryRun) {
    console.log('Dry-run mode enabled — skipping push.');
    return payload;
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON && process.env.FIREBASE_PROJECT_ID) {
    const pushRes = await pushNotionIndexToFirestore(payload, {
      serviceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
      projectId: process.env.FIREBASE_PROJECT_ID,
      databaseId: process.env.FIREBASE_DATABASE_ID || 'second-brain-db'
    });
    console.log('Pushed directly to Firestore:', JSON.stringify(pushRes.saved));
    return payload;
  }

  const pushRes = await pushNotionIndexToAppsScript(payload, {
    webappUrl: process.env.APPS_SCRIPT_WEBAPP_URL || '',
    notionSyncToken: process.env.NOTION_SYNC_TOKEN || '',
    captureToken: process.env.CAPTURE_TOKEN || ''
  });
  console.log('Pushed via Apps Script bridge:', JSON.stringify({
    ok: pushRes.ok,
    item_count: pushRes.saved?.item_count,
    bytes: pushRes.saved?.bytes,
    generated_at: pushRes.saved?.generated_at
  }));
  return payload;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch(err => {
    console.error('Notion sync failed:', err?.message || err);
    process.exit(1);
  });
}
