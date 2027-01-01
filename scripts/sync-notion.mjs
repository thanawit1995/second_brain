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
  'quote',
  'heading_1',
  'heading_2',
  'heading_3'
]);

export function normalizeNotionId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const hexMatch = s.match(/([0-9a-fA-F]{32})/);
  if (hexMatch) {
    const h = hexMatch[1].toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  const uuidMatch = s.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
  if (uuidMatch) return uuidMatch[1].toLowerCase();
  return s;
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
  maxRetries = 4
} = {}) {
  if (!token) throw new Error('Missing NOTION_TOKEN');
  if (typeof fetchImpl !== 'function') throw new Error('fetch implementation is required');
  const url = endpoint.startsWith('http') ? endpoint : `${NOTION_API_BASE}${endpoint}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Notion-Version': notionVersion,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
    } catch (err) {
      if (attempt >= maxRetries) throw err;
      await sleepImpl(500 * (2 ** attempt));
      continue;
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
    throw new Error(`Notion API ${method} ${endpoint} failed with HTTP ${status}${detail ? ': ' + detail : ''}`);
  }
  throw new Error(`Notion API ${method} ${endpoint} exhausted retries`);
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
  const state = { currentH1: '', currentSub: '' };

  async function walk(parentId) {
    const blocks = await listAllBlockChildren(parentId, opts);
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
          state.currentH1 = headingText;
          state.currentSub = '';
        }
        if (block.has_children) await walk(block.id);
        continue;
      }

      if (type === 'heading_2' || type === 'heading_3') {
        const subText = extractRichText(block[type]?.rich_text);
        if (subText) {
          state.currentSub = subText;
        }
        if (block.has_children) await walk(block.id);
        continue;
      }

      if (type === 'child_page') {
        const title = String(block.child_page?.title || '').trim() || 'Untitled';
        const category = state.currentH1 || 'General';
        const subCategory = state.currentSub || '';
        const tags = [state.currentH1, subCategory].filter(Boolean);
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
        await walk(block.id);
      }
    }
  }

  await walk(cleanId);
  return items;
}

export async function syncDatabaseCollection(collection, databaseId, opts = {}) {
  const cleanId = normalizeNotionId(databaseId);
  if (!cleanId) return [];

  const filter = collection === 'Resource'
    ? { property: 'Archives', checkbox: { equals: false } }
    : undefined;

  const pages = await queryAllDatabasePages(cleanId, { ...opts, filter });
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
  const collected = [];
  const countsByCollection = {};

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

  for (const job of enabledJobs) {
    const rows = await job.run();
    countsByCollection[job.name] = rows.length;
    collected.push(...rows);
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

  return {
    generated_at: new Date().toISOString(),
    counts: {
      total: items.length,
      by_collection: finalCounts
    },
    items
  };
}

export async function pushNotionIndexToAppsScript(payload, {
  webappUrl,
  captureToken,
  fetchImpl = globalThis.fetch
} = {}) {
  const cleanUrl = String(webappUrl || '').trim();
  const cleanToken = String(captureToken || '').trim();
  if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error('Invalid APPS_SCRIPT_WEBAPP_URL (must start with https://script.google.com/)');
  }
  if (!cleanToken) throw new Error('Missing CAPTURE_TOKEN');

  const res = await fetchImpl(cleanUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify({
      action: 'save_notion_index',
      token: cleanToken,
      notion_index: payload
    })
  });

  if (!res.ok) {
    throw new Error(`Apps Script push failed with HTTP ${res.status}`);
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Apps Script returned non-JSON response (${text.slice(0, 120)})`);
  }
  if (!json || !json.ok) {
    throw new Error(`Apps Script rejected notion_index: ${json?.error || 'unknown error'}`);
  }
  return json;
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
    console.log('Dry-run mode enabled — skipping Apps Script Private Drive push.');
    return payload;
  }

  const pushRes = await pushNotionIndexToAppsScript(payload, {
    webappUrl: process.env.APPS_SCRIPT_WEBAPP_URL || '',
    captureToken: process.env.CAPTURE_TOKEN || ''
  });
  console.log('Pushed to Private Google Drive:', JSON.stringify({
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
