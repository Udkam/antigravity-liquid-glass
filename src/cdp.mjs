import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function getDefaultDevToolsActivePortPath() {
  const appData =
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Antigravity', 'DevToolsActivePort');
}

/**
 * Parse raw contents of Electron's DevToolsActivePort file.
 */
export function parseDevToolsActivePortContent(rawContent) {
  if (typeof rawContent !== 'string') return null;
  const lines = rawContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const port = Number.parseInt(lines[0], 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return null;
  }

  return {
    port,
    browserWsPath: lines[1] || null,
  };
}

/**
 * Read DevToolsActivePort from %APPDATA%\Antigravity\DevToolsActivePort.
 * Returns null if the file does not exist or cannot be parsed.
 */
export async function readDevToolsActivePort(
  portFilePath = getDefaultDevToolsActivePortPath()
) {
  try {
    const raw = await fs.readFile(portFilePath, 'utf8');
    return parseDevToolsActivePortContent(raw);
  } catch (_) {
    return null;
  }
}

async function fetchLocalJson(url, timeoutMs = 2000, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verify that the discovered loopback CDP port is alive and list its targets.
 * Returns null if the port is stale/closed (e.g., left behind after an unclean exit).
 */
export async function discoverActiveCdpTargets({
  portFilePath = getDefaultDevToolsActivePortPath(),
  timeoutMs = 1800,
  fetchImpl = globalThis.fetch,
} = {}) {
  const parsed = await readDevToolsActivePort(portFilePath);
  if (!parsed) return null;

  const baseUrl = `http://127.0.0.1:${parsed.port}`;
  try {
    const [versionInfo, rawTargets] = await Promise.all([
      fetchLocalJson(`${baseUrl}/json/version`, timeoutMs, fetchImpl),
      fetchLocalJson(`${baseUrl}/json/list`, timeoutMs, fetchImpl),
    ]);
    if (!Array.isArray(rawTargets)) return null;

    return {
      port: parsed.port,
      versionInfo,
      rawTargets,
      safeTargets: filterSafeTargets(rawTargets),
    };
  } catch (_) {
    return null;
  }
}

const BLOCKED_TARGET_TYPES = new Set([
  'webview', // Built-in browser subagent preview webviews — strictly off-limits
  'service_worker',
  'shared_worker',
  'worker',
  'background_page',
  'other',
]);

const WORKBENCH_PROTOCOLS = new Set([
  'file:',
  'vscode-file:',
  'app:',
  'jetski:',
  'antigravity:',
]);

function isLoopbackWsUrl(wsUrl) {
  if (typeof wsUrl !== 'string' || !wsUrl) return false;
  try {
    const u = new URL(wsUrl);
    return (
      u.protocol === 'ws:' &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')
    );
  } catch (_) {
    return false;
  }
}

/**
 * Strictly classify a CDP target according to safety whitelist rules:
 * - Returns { role: 'workbench', target } for Antigravity main shell pages
 *   (workbench / jetski / local file:// / vscode-file:// / app://)
 * - Returns { role: 'plugin', target } for plugin:// sidebar frames (localization only)
 * - Returns null for devtools://, external/local http(s):// pages, browser subagent webviews,
 *   background_page, service_worker, about:blank, or non-loopback debugger URLs.
 */
export function classifyCdpTarget(target) {
  if (!target || typeof target !== 'object') return null;

  const type = String(target.type || '').toLowerCase();
  if (BLOCKED_TARGET_TYPES.has(type)) return null;
  if (type !== 'page' && type !== 'iframe') return null;

  if (!isLoopbackWsUrl(target.webSocketDebuggerUrl)) return null;

  const rawUrl = typeof target.url === 'string' ? target.url.trim() : '';
  if (!rawUrl) return null;

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch (_) {
    return null;
  }

  const protocol = parsedUrl.protocol.toLowerCase();
  const hostname = parsedUrl.hostname.toLowerCase();
  const title = typeof target.title === 'string' ? target.title.trim() : '';

  // Strictly block DevTools, browser internals, data/blob/about, and plain http:// pages
  if (
    protocol === 'devtools:' ||
    protocol === 'chrome-devtools:' ||
    protocol === 'chrome:' ||
    protocol === 'chrome-extension:' ||
    protocol === 'edge:' ||
    protocol === 'http:' ||
    protocol === 'about:' ||
    protocol === 'data:' ||
    protocol === 'blob:' ||
    protocol === 'javascript:'
  ) {
    return null;
  }

  // Antigravity 2.38+ serves its native Electron shell over an internal HTTPS 127.0.0.1 loopback port.
  // Strictly reject any external https:// origin, nested frames, or non-Antigravity titles.
  if (protocol === 'https:') {
    const isAntigravityLoopbackShell =
      type === 'page' &&
      !target.parentId &&
      hostname === '127.0.0.1' &&
      Boolean(parsedUrl.port) &&
      (title === 'Antigravity' || title.endsWith(' - Antigravity'));

    if (!isAntigravityLoopbackShell) {
      return null;
    }
    return {
      role: 'workbench',
      target,
    };
  }

  // Allow plugin:// sidebar frames ONLY for localization
  if (protocol === 'plugin:') {
    return {
      role: 'plugin',
      target,
    };
  }

  // Legacy / local protocol Antigravity shell fallback
  if (type === 'page' && !target.parentId && WORKBENCH_PROTOCOLS.has(protocol)) {
    const lowerHref = rawUrl.toLowerCase();
    if (lowerHref.includes('devtools') || lowerHref.includes('browser-preview')) {
      return null;
    }
    return {
      role: 'workbench',
      target,
    };
  }

  return null;
}

/**
 * Filter raw /json/list entries into safe whitelisted targets annotated with their injection role.
 */
export function filterSafeTargets(targets = []) {
  if (!Array.isArray(targets)) return [];
  const results = [];
  for (const t of targets) {
    const classified = classifyCdpTarget(t);
    if (classified) {
      results.push(classified);
    }
  }
  return results;
}

/**
 * Minimal zero-dependency CDP WebSocket client powered by Node 24 built-in global WebSocket.
 */
export class CdpClient {
  constructor(wsUrl, { connectTimeoutMs = 3000 } = {}) {
    if (!isLoopbackWsUrl(wsUrl)) {
      throw new Error(`Refusing non-loopback CDP WebSocket URL: ${wsUrl}`);
    }
    if (typeof globalThis.WebSocket !== 'function') {
      throw new Error('Global WebSocket is unavailable (requires Node 22+)');
    }
    this.wsUrl = wsUrl;
    this.connectTimeoutMs = connectTimeoutMs;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      const timer = setTimeout(() => {
        try { ws.close(); } catch (_) {}
        reject(new Error(`CDP WebSocket connection timeout (${this.connectTimeoutMs}ms)`));
      }, this.connectTimeoutMs);

      const onOpen = () => {
        clearTimeout(timer);
        cleanupInit();
        resolve();
      };

      const onError = (ev) => {
        clearTimeout(timer);
        cleanupInit();
        const detail = ev && ev.error && ev.error.message ? ev.error.message : 'WebSocket error';
        reject(new Error(`CDP WebSocket failed to connect: ${detail}`));
      };

      const cleanupInit = () => {
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
      };

      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onError);

      ws.addEventListener('message', (event) => {
        let msg;
        try {
          const text =
            typeof event.data === 'string'
              ? event.data
              : Buffer.from(event.data).toString('utf8');
          msg = JSON.parse(text);
        } catch (_) {
          return;
        }
        if (msg && typeof msg.id === 'number' && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) {
            entry.reject(
              new Error(`CDP error (${msg.error.code}): ${msg.error.message || 'Unknown'}`)
            );
          } else {
            entry.resolve(msg.result);
          }
        }
      });

      ws.addEventListener('close', () => {
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error('CDP WebSocket closed before response arrived'));
        }
        this.pending.clear();
      });
    });
  }

  send(method, params = {}, timeoutMs = 8000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP WebSocket is not open'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async close() {
    if (!this.ws) return;
    const ws = this.ws;
    this.ws = null;
    if (ws.readyState === WebSocket.CLOSED) return;

    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 400);
      ws.addEventListener(
        'close',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      try {
        ws.close();
      } catch (_) {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}

/**
 * Evaluate a JS expression inside a single whitelisted target and cleanly close the connection.
 */
export async function evaluateInTarget(
  target,
  expression,
  { returnByValue = true, awaitPromise = false, timeoutMs = 10000 } = {}
) {
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  try {
    const res = await client.send(
      'Runtime.evaluate',
      {
        expression,
        returnByValue,
        awaitPromise,
        userGesture: false,
      },
      timeoutMs
    );
    if (res && res.exceptionDetails) {
      const desc =
        (res.exceptionDetails.exception && res.exceptionDetails.exception.description) ||
        res.exceptionDetails.text ||
        'Runtime evaluation exception';
      throw new Error(desc);
    }
    return res && res.result ? res.result.value : undefined;
  } finally {
    await client.close();
  }
}
