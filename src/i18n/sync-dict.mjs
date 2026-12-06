import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_I18N_DIR,
  DEFAULT_TRANSLATOR_PATH,
  DEFAULT_DICTIONARY_PATH,
  DEFAULT_BUNDLE_PATH,
  MIN_DICTIONARY_ENTRIES,
  parseDictionarySource,
  assembleBundleCode,
  validateJsSyntax,
} from './build-bundle.mjs';

const __filename = fileURLToPath(import.meta.url);

export const RAW_BASE_URLS = [
  'https://raw.githubusercontent.com/antigravity-cn-community/Antigravity-Chinese-Localization/master/src',
  'https://raw.githubusercontent.com/antigravity-cn-community/Antigravity-Chinese-Localization/main/src',
];

export const DEFAULT_META_PATH = path.join(DEFAULT_I18N_DIR, 'sync-meta.json');

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function atomicWriteUtf8(targetPath, content) {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await fs.writeFile(tempPath, content, 'utf8');
    await fs.rename(tempPath, targetPath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

async function fetchTextWithTimeout(url, timeoutMs = 20000, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('Built-in global fetch is unavailable (requires Node 22+)');
  }
  const parsed = new URL(url);
  if (parsed.hostname === 'api.github.com') {
    throw new Error('api.github.com is prohibited due to rate limits; use raw.githubusercontent.com');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'Accept': 'text/plain, application/javascript, */*',
        'Cache-Control': 'no-cache',
        'User-Agent': 'antigravity-liquid-glass/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
      err.status = res.status;
      throw err;
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchUpstreamPair({ baseUrls = RAW_BASE_URLS, timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
  let lastError = null;
  for (const baseUrl of baseUrls) {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const translatorUrl = `${cleanBase}/dom-translator.js`;
    const dictionaryUrl = `${cleanBase}/dictionary.js`;
    try {
      const [translatorSource, dictionarySource] = await Promise.all([
        fetchTextWithTimeout(translatorUrl, timeoutMs, fetchImpl),
        fetchTextWithTimeout(dictionaryUrl, timeoutMs, fetchImpl),
      ]);
      return {
        baseUrl: cleanBase,
        translatorUrl,
        dictionaryUrl,
        translatorSource,
        dictionarySource,
      };
    } catch (err) {
      lastError = err;
      if (err && err.status === 404) {
        continue;
      }
      break;
    }
  }
  throw lastError || new Error('Failed to fetch upstream localization sources');
}

/**
 * Determine if automatic background dictionary sync is due based on sync-meta.json.
 */
export async function isAutoSyncDue(autoSyncIntervalDays = 7, metaPath = DEFAULT_META_PATH) {
  if (!Number.isFinite(autoSyncIntervalDays) || autoSyncIntervalDays <= 0) {
    return false;
  }
  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    const meta = JSON.parse(raw);
    const lastSyncMs = Date.parse(meta.syncedAt || '');
    if (!Number.isFinite(lastSyncMs)) return true;
    const elapsedDays = (Date.now() - lastSyncMs) / (1000 * 60 * 60 * 24);
    return elapsedDays >= autoSyncIntervalDays;
  } catch (_) {
    return true;
  }
}

/**
 * Pull latest dom-translator.js & dictionary.js from raw.githubusercontent.com,
 * validate syntax + phrase floor (> 3000), build offline bundle, and atomically update local cache.
 * Preserves existing cached files untouched on any network or validation failure.
 */
export async function syncDictionary({
  translatorPath = DEFAULT_TRANSLATOR_PATH,
  dictionaryPath = DEFAULT_DICTIONARY_PATH,
  bundlePath = DEFAULT_BUNDLE_PATH,
  metaPath = DEFAULT_META_PATH,
  minEntries = MIN_DICTIONARY_ENTRIES,
  baseUrls = RAW_BASE_URLS,
  timeoutMs = 20000,
  fetchImpl = globalThis.fetch,
} = {}) {
  const fetched = await fetchUpstreamPair({ baseUrls, timeoutMs, fetchImpl });

  validateJsSyntax(fetched.translatorSource, 'dom-translator.js');
  const parsed = parseDictionarySource(fetched.dictionarySource, { minEntries });
  if (parsed.stats.dictionaryCount <= 3000 && minEntries >= 3000) {
    throw new Error(
      `Dictionary phrase count (${parsed.stats.dictionaryCount}) must exceed 3000 entries`
    );
  }

  const bundleCode = assembleBundleCode(fetched.translatorSource, {
    dictionary: parsed.dictionary,
    coreWords: parsed.coreWords,
  });

  await atomicWriteUtf8(translatorPath, fetched.translatorSource);
  await atomicWriteUtf8(dictionaryPath, fetched.dictionarySource);
  await atomicWriteUtf8(bundlePath, bundleCode);

  const meta = {
    syncedAt: new Date().toISOString(),
    sourceBaseUrl: fetched.baseUrl,
    translatorSha256: sha256Hex(fetched.translatorSource),
    dictionarySha256: sha256Hex(fetched.dictionarySource),
    bundleSha256: sha256Hex(bundleCode),
    stats: parsed.stats,
  };
  await atomicWriteUtf8(metaPath, `${JSON.stringify(meta, null, 2)}\n`);

  return {
    ...meta,
    translatorPath,
    dictionaryPath,
    bundlePath,
    bundleByteLength: Buffer.byteLength(bundleCode, 'utf8'),
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  console.log('[i18n:sync] Fetching latest dictionary from raw.githubusercontent.com...');
  syncDictionary()
    .then((res) => {
      console.log(
        `[i18n:sync] Success! Validated ${res.stats.dictionaryCount} phrases + ` +
          `${res.stats.coreWordsCount} core words (${res.stats.totalCount} total).`
      );
      console.log(`[i18n:sync] Offline bundle ready: ${res.bundlePath} (${(res.bundleByteLength / 1024).toFixed(1)} KB)`);
    })
    .catch((err) => {
      console.error(`[i18n:sync] Failed (existing local cache preserved): ${err.message}`);
      process.exitCode = 1;
    });
}
