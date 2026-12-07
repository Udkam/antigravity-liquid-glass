import { execFile, spawn } from 'node:child_process';
import { watch as watchFs } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  discoverActiveCdpTargets,
  evaluateInTarget,
  getDefaultDevToolsActivePortPath,
} from './cdp.mjs';
import { isAutoSyncDue, syncDictionary } from './i18n/sync-dict.mjs';
import {
  DEFAULT_CONFIG_PATH,
  DEFAULT_CSS_PATH,
  PROJECT_ROOT,
  buildInspectDomExpression,
  buildRestoreExpression,
  computeHotReloadFingerprint,
  loadConfig,
  mergeConfigPatch,
  prepareRuntimePayloads,
} from './theme-runtime.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);

export function getDefaultAntigravityExePath() {
  if (process.env.AGY_EXE_PATH) {
    return process.env.AGY_EXE_PATH;
  }
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'Programs', 'antigravity', 'Antigravity.exe');
}

const STATE_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'AntigravityLiquidGlass'
);
const HOST_LOCK_PATH = path.join(STATE_DIR, 'host.lock.json');
const LEGACY_TEMP_LOCK_PATH = path.join(os.tmpdir(), 'antigravity-liquid-glass-host.lock.json');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parse CLI flags passed to host.mjs.
 */
export function parseHostCliArgs(argv = process.argv.slice(2)) {
  const flags = new Set();
  let outPath = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      outPath = path.resolve(argv[++i]);
      continue;
    }
    if (arg.startsWith('--')) {
      flags.add(arg);
    }
  }

  let mode = 'managed';
  if (flags.has('--inspect-dom')) mode = 'inspect-dom';
  else if (flags.has('--restore')) mode = 'restore';
  else if (flags.has('--inject')) mode = 'inject';
  else if (flags.has('--daemon')) mode = 'daemon';
  else if (flags.has('--watch')) mode = 'watch';
  else if (flags.has('--managed')) mode = 'managed';

  return {
    mode,
    uiAlert: flags.has('--ui-alert'),
    keepEntry: flags.has('--keep-entry'),
    outPath,
  };
}

/**
 * Read-only check whether any Antigravity.exe process is currently running.
 * NEVER terminates or signals any process.
 */
export async function isAntigravityProcessRunning() {
  try {
    const { stdout } = await execFileAsync(
      'tasklist.exe',
      ['/FI', 'IMAGENAME eq Antigravity.exe', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 4000 }
    );
    return stdout.toLowerCase().includes('"antigravity.exe"');
  } catch (_) {
    return false;
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (_) {
    return false;
  }
}

async function acquireHostLock(mode) {
  await fs.mkdir(STATE_DIR, { recursive: true }).catch(() => {});
  try {
    const raw = await fs.readFile(HOST_LOCK_PATH, 'utf8');
    const lock = JSON.parse(raw);
    if (lock && lock.pid && lock.pid !== process.pid && isPidAlive(lock.pid) && lock.stopRequested !== true) {
      return { acquired: false, existingPid: lock.pid };
    }
  } catch (_) {}

  const payload = JSON.stringify(
    { pid: process.pid, mode, startedAt: new Date().toISOString() },
    null,
    2
  );
  await fs.writeFile(HOST_LOCK_PATH, payload, 'utf8');
  return { acquired: true, existingPid: null };
}

async function releaseHostLock() {
  try {
    const raw = await fs.readFile(HOST_LOCK_PATH, 'utf8');
    const lock = JSON.parse(raw);
    if (!lock || lock.pid === process.pid) {
      await fs.unlink(HOST_LOCK_PATH).catch(() => {});
    }
  } catch (_) {}
}

/**
 * Show a non-intrusive native Windows dialog when launched via windowless VBS
 * and native Antigravity is already running without CDP enabled.
 */
async function showNativeNoticeDialog(title, message) {
  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms',
    `$msg = ${JSON.stringify(message)}`,
    `$ttl = ${JSON.stringify(title)}`,
    '[void][System.Windows.Forms.MessageBox]::Show($msg, $ttl, [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information)',
  ].join('; ');

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
      { windowsHide: true, timeout: 60000 }
    );
  } catch (_) {}
}

async function reportNoCdpWhileRunning({ uiAlert = false } = {}) {
  const message =
    '检测到 Antigravity 当前实例在接管任务栏入口前已启动（尚未开启本地调试通道）。\n\n' +
    '安全保护：本工具绝不会强行关闭正在运行的 Antigravity 进程。\n' +
    '请先正常关闭一次当前 Antigravity，之后直接点击任务栏或桌面的原版 Antigravity 图标打开即可永久自动生效。';

  console.warn(`[host] ${message.replace(/\n+/g, ' ')}`);
  if (uiAlert) {
    await showNativeNoticeDialog('Antigravity 液态玻璃提示', message);
  }
}

/**
 * Spawn Antigravity.exe with --remote-debugging-port=0 without modifying any installation files.
 */
async function launchAntigravityWithCdp(exePath = getDefaultAntigravityExePath()) {
  try {
    await fs.access(exePath);
  } catch (_) {
    throw new Error(`Antigravity executable not found at: ${exePath}`);
  }

  const child = spawn(exePath, ['--remote-debugging-port=0'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return child.pid;
}

/**
 * Wait until CDP endpoint and at least one safe workbench target become ready.
 */
async function waitForActiveCdp({ timeoutMs = 25000, pollIntervalMs = 250 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const discovered = await discoverActiveCdpTargets();
    if (discovered && discovered.safeTargets.some((item) => item.role === 'workbench')) {
      return discovered;
    }
    await sleep(pollIntervalMs);
  }
  return await discoverActiveCdpTargets();
}

/**
 * Zero-port config write-back bridge:
 * Polls workbench targets for pending patches queued by the in-app Control Panel (Alt+G),
 * safely merges & validates them via mergeConfigPatch(), writes config.json, and clears the queue.
 */
export async function flushPendingConfigPatchFromTargets(
  safeTargets,
  configPath = DEFAULT_CONFIG_PATH
) {
  let wroteConfig = false;
  for (const entry of safeTargets) {
    if (entry.role !== 'workbench') continue;
    try {
      const pending = await evaluateInTarget(
        entry.target,
        '(function(){ const p = typeof window !== "undefined" ? window.__agyLgPendingConfigPatch : null; return (p && typeof p === "object" && p.patch) ? p : null; })()',
        { timeoutMs: 2500 }
      );
      if (!pending || !pending.patch) continue;

      let existing = {};
      try {
        existing = JSON.parse(await fs.readFile(configPath, 'utf8'));
      } catch (_) {}

      const merged = mergeConfigPatch(existing, pending.patch);
      await fs.writeFile(configPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
      wroteConfig = true;

      await evaluateInTarget(
        entry.target,
        `(function(){ if (window.__agyLgPendingConfigPatch && window.__agyLgPendingConfigPatch.seq === ${JSON.stringify(pending.seq)}) { delete window.__agyLgPendingConfigPatch; } return true; })()`,
        { timeoutMs: 2500 }
      ).catch(() => {});
    } catch (_) {}
  }
  return wroteConfig;
}

/**
 * Apply runtime injection across all safe targets, skipping targets that already match fingerprint
 * unless force=true.
 */
async function applyPayloadsToTargets(safeTargets, payloads, fingerprint, { force = false } = {}) {
  let injectedCount = 0;

  for (const entry of safeTargets) {
    const { role, target } = entry;
    try {
      if (!force && fingerprint) {
        const currentFp = await evaluateInTarget(
          target,
          'typeof window !== "undefined" ? (window.__agyLgAppliedFingerprint || null) : null',
          { timeoutMs: 2500 }
        );
        if (currentFp === fingerprint) {
          continue;
        }
      }

      const baseExpr =
        role === 'workbench' ? payloads.workbenchExpression : payloads.pluginExpression;
      const stampedExpr = fingerprint
        ? `(function(){ const r = ${baseExpr}; try { window.__agyLgAppliedFingerprint = ${JSON.stringify(fingerprint)}; } catch (_) {} return r; })()`
        : baseExpr;

      await evaluateInTarget(target, stampedExpr, { timeoutMs: 12000 });
      injectedCount += 1;
    } catch (err) {
      console.warn(`[host] Skipping target "${target.title || target.url}": ${err.message}`);
    }
  }

  return injectedCount;
}

async function runOneShotInject() {
  const discovered = await discoverActiveCdpTargets();
  if (!discovered) {
    const running = await isAntigravityProcessRunning();
    if (running) {
      await reportNoCdpWhileRunning({ uiAlert: false });
      process.exitCode = 2;
      return;
    }
    console.error(
      `[host:inject] Antigravity is not running or no active DevToolsActivePort at ${getDefaultDevToolsActivePortPath()}`
    );
    process.exitCode = 1;
    return;
  }

  const fingerprint = await computeHotReloadFingerprint();
  const payloads = await prepareRuntimePayloads();
  if (payloads.warning) {
    console.warn(`[host:inject] ${payloads.warning}`);
  }

  const count = await applyPayloadsToTargets(
    discovered.safeTargets,
    payloads,
    fingerprint,
    { force: true }
  );
  console.log(
    `[host:inject] Injected Liquid Glass + Localization into ${count}/${discovered.safeTargets.length} safe target(s) on port ${discovered.port}.`
  );
}

async function shouldStopSupervisor() {
  try {
    const raw = await fs.readFile(HOST_LOCK_PATH, 'utf8');
    const lock = JSON.parse(raw);
    if (!lock) return false;
    if (lock.stopRequested === true) return true;
    if (lock.pid && lock.pid !== process.pid && isPidAlive(lock.pid)) {
      return true;
    }
    return false;
  } catch (err) {
    // If lock file was externally deleted (e.g. disk cleanup), self-heal instead of killing daemon
    if (err && err.code === 'ENOENT') {
      try {
        await fs.mkdir(STATE_DIR, { recursive: true });
        await fs.writeFile(
          HOST_LOCK_PATH,
          JSON.stringify({ pid: process.pid, mode: 'daemon', healedAt: new Date().toISOString() }, null, 2),
          'utf8'
        );
      } catch (_) {}
    }
    return false;
  }
}

export async function stopExistingSupervisorGracefully() {
  let stopped = false;
  for (const lockPath of [HOST_LOCK_PATH, LEGACY_TEMP_LOCK_PATH]) {
    try {
      const raw = await fs.readFile(lockPath, 'utf8');
      const lock = JSON.parse(raw);
      if (!lock || !lock.pid || lock.pid === process.pid || !isPidAlive(lock.pid)) {
        await fs.unlink(lockPath).catch(() => {});
        continue;
      }
      await fs.writeFile(
        lockPath,
        JSON.stringify({ ...lock, stopRequested: true }, null, 2),
        'utf8'
      );
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline && isPidAlive(lock.pid)) {
        await sleep(100);
      }
      await fs.unlink(lockPath).catch(() => {});
      stopped = true;
    } catch (_) {}
  }
  return stopped;
}

async function runOneShotRestore({ uiAlert = false } = {}) {
  const stoppedHost = await stopExistingSupervisorGracefully();
  if (stoppedHost) {
    console.log('[host:restore] Stopped background hot-reload supervisor cleanly.');
  }

  const discovered = await discoverActiveCdpTargets();
  if (!discovered) {
    const running = await isAntigravityProcessRunning();
    if (running) {
      console.log('[host:restore] Antigravity is running in stock mode (no CDP session active); nothing to restore.');
      return;
    }
    console.log('[host:restore] Antigravity is not running; stock files were never modified.');
    return;
  }

  const restoreExpr = `(function(){ delete window.__agyLgAppliedFingerprint; return ${buildRestoreExpression()}; })()`;
  let restoredTargets = 0;

  for (const { target } of discovered.safeTargets) {
    try {
      const res = await evaluateInTarget(target, restoreExpr, { timeoutMs: 8000 });
      restoredTargets += 1;
      const texts = res && res.i18n ? res.i18n.restoredTexts : 0;
      const attrs = res && res.i18n ? res.i18n.restoredAttrs : 0;
      console.log(
        `[host:restore] Restored "${target.title || target.url}" (removedNodes=${res?.removedNodes ?? 0}, restoredTexts=${texts}, restoredAttrs=${attrs})`
      );
    } catch (err) {
      console.warn(`[host:restore] Failed on target "${target.url}": ${err.message}`);
    }
  }

  console.log(`[host:restore] Completed clean stock restoration across ${restoredTargets} target(s).`);
  if (uiAlert) {
    await showNativeNoticeDialog(
      'Antigravity 原生界面已恢复',
      `已从内存中无痕移除液态玻璃与汉化注入（共恢复 ${restoredTargets} 个视图）。`
    );
  }
}

async function runInspectDom({ outPath = null } = {}) {
  const discovered = await discoverActiveCdpTargets();
  if (!discovered) {
    const running = await isAntigravityProcessRunning();
    if (running) {
      await reportNoCdpWhileRunning({ uiAlert: false });
      process.exitCode = 2;
      return;
    }
    console.error('[host:inspect-dom] No active Antigravity CDP session found.');
    process.exitCode = 1;
    return;
  }

  const workbenchTargets = discovered.safeTargets.filter((t) => t.role === 'workbench');
  if (workbenchTargets.length === 0) {
    console.error('[host:inspect-dom] Connected to CDP, but no safe workbench target was found.');
    process.exitCode = 1;
    return;
  }

  const reports = [];
  const expr = buildInspectDomExpression();
  for (const { target } of workbenchTargets) {
    const snapshot = await evaluateInTarget(target, expr, { timeoutMs: 10000 });
    reports.push({
      targetId: target.id,
      targetTitle: target.title,
      targetUrl: target.url,
      snapshot,
    });
  }

  const outputJson = JSON.stringify(
    {
      inspectedAt: new Date().toISOString(),
      cdpPort: discovered.port,
      browserVersion: discovered.versionInfo,
      workbenchCount: reports.length,
      reports,
    },
    null,
    2
  );

  if (outPath) {
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, `${outputJson}\n`, 'utf8');
    console.log(`[host:inspect-dom] Saved read-only DOM snapshot to ${outPath}`);
  } else {
    console.log(outputJson);
  }
}

async function maybeBackgroundSyncDictionary() {
  try {
    const cfg = await loadConfig(DEFAULT_CONFIG_PATH);
    if (!cfg.localization.enabled) return;
    const due = await isAutoSyncDue(cfg.localization.autoSyncIntervalDays);
    if (!due) return;
    console.log('[host:i18n] Auto-sync interval reached; refreshing community dictionary in background...');
    const res = await syncDictionary();
    console.log(`[host:i18n] Background dictionary sync succeeded (${res.stats.dictionaryCount} phrases).`);
  } catch (err) {
    console.warn(`[host:i18n] Background dictionary sync skipped (offline cache kept): ${err.message}`);
  }
}

/**
 * Continuous supervisor loop used by --managed and --watch modes:
 * - Hot-reloads config.json & liquid-glass.css within <500ms on SHA-256 change
 * - Automatically injects newly opened windows or reloaded workbenches
 * - Exits cleanly with zero orphan processes as soon as Antigravity exits
 */
async function runSupervisorLoop({ managedLaunch = false, uiAlert = false } = {}) {
  let discovered = await discoverActiveCdpTargets();

  if (!discovered) {
    const running = await isAntigravityProcessRunning();
    if (running) {
      await reportNoCdpWhileRunning({ uiAlert });
      process.exitCode = 2;
      return;
    }

    if (!managedLaunch) {
      console.error('[host:watch] Antigravity is not running with an active CDP port.');
      process.exitCode = 1;
      return;
    }

    const exePath = getDefaultAntigravityExePath();
    console.log(`[host:managed] Launching Antigravity with --remote-debugging-port=0: ${exePath}`);
    await launchAntigravityWithCdp(exePath);
    discovered = await waitForActiveCdp({ timeoutMs: 25000, pollIntervalMs: 250 });

    if (!discovered) {
      console.error('[host:managed] Timed out waiting for DevToolsActivePort after launching Antigravity.');
      process.exitCode = 1;
      return;
    }
  } else {
    console.log(`[host] Attached to active Antigravity CDP session on port ${discovered.port}.`);
  }

  const lock = await acquireHostLock(managedLaunch ? 'managed' : 'watch');
  if (!lock.acquired) {
    console.log(
      `[host] Supervisor already active (PID ${lock.existingPid}); performing one-shot refresh and exiting.`
    );
    await runOneShotInject();
    return;
  }

  let shuttingDown = false;
  const requestShutdown = () => {
    shuttingDown = true;
  };
  process.on('SIGINT', requestShutdown);
  process.on('SIGTERM', requestShutdown);
  process.on('SIGHUP', requestShutdown);

  try {
    let lastFingerprint = await computeHotReloadFingerprint();
    let cachedPayloads = await prepareRuntimePayloads();
    if (cachedPayloads.warning) {
      console.warn(`[host] ${cachedPayloads.warning}`);
    }

    await applyPayloadsToTargets(discovered.safeTargets, cachedPayloads, lastFingerprint, {
      force: true,
    });
    console.log(
      `[host] Initial injection complete (${discovered.safeTargets.length} target(s)). Watching ${path.relative(PROJECT_ROOT, DEFAULT_CONFIG_PATH)} & ${path.relative(PROJECT_ROOT, DEFAULT_CSS_PATH)}...`
    );

    // Non-blocking periodic dictionary freshness check after startup settles
    const bgSyncTimer = setTimeout(() => {
      void maybeBackgroundSyncDictionary();
    }, 5000);
    bgSyncTimer.unref();

    let consecutiveDeadChecks = 0;
    let lastTargetPollAt = Date.now();

    while (!shuttingDown) {
      await sleep(320);
      if (shuttingDown || (await shouldStopSupervisor())) break;

      // 1) Fast <500ms hot-reload detection via SHA-256 fingerprint
      let currentFingerprint = lastFingerprint;
      try {
        currentFingerprint = await computeHotReloadFingerprint();
      } catch (err) {
        console.warn(`[host] Waiting for valid config/CSS syntax: ${err.message}`);
      }

      const fingerprintChanged = currentFingerprint !== lastFingerprint;
      const shouldPollTargets = fingerprintChanged || Date.now() - lastTargetPollAt >= 650;

      if (!shouldPollTargets) {
        continue;
      }
      lastTargetPollAt = Date.now();

      const live = await discoverActiveCdpTargets();
      if (!live) {
        const procAlive = await isAntigravityProcessRunning();
        if (!procAlive) {
          consecutiveDeadChecks += 1;
          if (consecutiveDeadChecks >= 2) {
            console.log('[host] Antigravity has exited; terminating host cleanly.');
            break;
          }
        } else {
          consecutiveDeadChecks = 0;
        }
        continue;
      }

      consecutiveDeadChecks = 0;

      // Flush any pending in-app Control Panel (Alt+G) config patch before reload check
      let effectiveChanged = fingerprintChanged;
      const panelSaved = await flushPendingConfigPatchFromTargets(live.safeTargets);
      if (panelSaved) {
        try {
          currentFingerprint = await computeHotReloadFingerprint();
          effectiveChanged = currentFingerprint !== lastFingerprint;
        } catch (_) {}
      }

      if (effectiveChanged) {
        try {
          cachedPayloads = await prepareRuntimePayloads();
          if (cachedPayloads.warning) {
            console.warn(`[host] ${cachedPayloads.warning}`);
          }
          lastFingerprint = currentFingerprint;
          const updated = await applyPayloadsToTargets(
            live.safeTargets,
            cachedPayloads,
            lastFingerprint,
            { force: true }
          );
          console.log(`[host:hot-reload] Applied updated config/CSS to ${updated} target(s).`);
        } catch (err) {
          console.warn(`[host:hot-reload] Reload skipped due to error: ${err.message}`);
        }
      } else {
        // Ensure any newly opened window or reloaded workbench receives current payload
        await applyPayloadsToTargets(live.safeTargets, cachedPayloads, lastFingerprint, {
          force: false,
        });
      }
    }
  } finally {
    await releaseHostLock();
  }
}

/**
 * Zero-polling OS event-driven background daemon (`--daemon`):
 * Sleeps cleanly via fs.watch on %APPDATA%\Antigravity when Antigravity is closed,
 * and wakes up within milliseconds whenever Antigravity is launched from the taskbar/desktop
 * to inject Liquid Glass + Localization and maintain live hot-reload.
 */
async function runDaemonLoop() {
  const lock = await acquireHostLock('daemon');
  if (!lock.acquired) {
    console.log(`[host:daemon] Already running (PID ${lock.existingPid}); exiting duplicate.`);
    return;
  }

  let shuttingDown = false;
  let wakeSignal = null;
  const triggerWake = () => {
    if (wakeSignal) {
      const fn = wakeSignal;
      wakeSignal = null;
      fn();
    }
  };

  const requestShutdown = () => {
    shuttingDown = true;
    triggerWake();
  };
  process.on('SIGINT', requestShutdown);
  process.on('SIGTERM', requestShutdown);
  process.on('SIGHUP', requestShutdown);

  const portFilePath = getDefaultDevToolsActivePortPath();
  const appDataDir = path.dirname(portFilePath);
  await fs.mkdir(appDataDir, { recursive: true }).catch(() => {});

  let dirWatcher = null;
  try {
    dirWatcher = watchFs(appDataDir, { persistent: true }, (_eventType, filename) => {
      if (!filename || String(filename).toLowerCase().includes('devtoolsactiveport')) {
        triggerWake();
      }
    });
    dirWatcher.on('error', () => {});
  } catch (_) {}

  console.log(`[host:daemon] Watching ${appDataDir} for Antigravity taskbar/desktop launches...`);

  // Self-heal stock shortcuts on daemon startup (protects against official updater overwriting .lnk)
  import('./entry-manager.mjs')
    .then((m) => m.installStockEntryIntegration({ startDaemon: false }))
    .catch(() => {});

  try {
    while (!shuttingDown) {
      if (await shouldStopSupervisor()) break;

      const discovered = await discoverActiveCdpTargets();
      if (!discovered) {
        // Idle standby: wait for fs.watch wake event or lightweight 2.5s stop-token heartbeat
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            if (wakeSignal === onWake) wakeSignal = null;
            resolve();
          }, 2500);
          const onWake = () => {
            clearTimeout(timer);
            resolve();
          };
          wakeSignal = onWake;
        });
        continue;
      }

      // Active session attached! Run fast <500ms hot-reload + multi-window injection until closed
      console.log(`[host:daemon] Attached to Antigravity on port ${discovered.port}.`);
      let lastFingerprint = '';
      let cachedPayloads = null;

      try {
        lastFingerprint = await computeHotReloadFingerprint();
        cachedPayloads = await prepareRuntimePayloads();
        await applyPayloadsToTargets(discovered.safeTargets, cachedPayloads, lastFingerprint, {
          force: true,
        });
      } catch (err) {
        console.warn(`[host:daemon] Initial attach warning: ${err.message}`);
      }

      const bgSyncTimer = setTimeout(() => {
        void maybeBackgroundSyncDictionary();
      }, 5000);
      bgSyncTimer.unref();

      let lastTargetPollAt = Date.now();
      while (!shuttingDown) {
        await sleep(320);
        if (shuttingDown || (await shouldStopSupervisor())) break;

        let currentFingerprint = lastFingerprint;
        try {
          currentFingerprint = await computeHotReloadFingerprint();
        } catch (_) {}

        const fingerprintChanged = Boolean(currentFingerprint && currentFingerprint !== lastFingerprint);
        if (!fingerprintChanged && Date.now() - lastTargetPollAt < 650) {
          continue;
        }
        lastTargetPollAt = Date.now();

        let live = null;
        try {
          live = await discoverActiveCdpTargets();
        } catch (_) {
          live = null;
        }
        if (!live) {
          console.log('[host:daemon] Antigravity session closed; returning to idle standby.');
          break;
        }

        let effectiveChanged = fingerprintChanged;
        try {
          const panelSaved = await flushPendingConfigPatchFromTargets(live.safeTargets);
          if (panelSaved) {
            currentFingerprint = await computeHotReloadFingerprint();
            effectiveChanged = Boolean(currentFingerprint && currentFingerprint !== lastFingerprint);
          }
        } catch (_) {}

        if (effectiveChanged || !cachedPayloads) {
          try {
            cachedPayloads = await prepareRuntimePayloads();
            lastFingerprint = currentFingerprint;
            await applyPayloadsToTargets(live.safeTargets, cachedPayloads, lastFingerprint, {
              force: true,
            });
          } catch (_) {}
        } else {
          try {
            await applyPayloadsToTargets(live.safeTargets, cachedPayloads, lastFingerprint, {
              force: false,
            });
          } catch (_) {}
        }
      }
    }
  } finally {
    if (dirWatcher) {
      try { dirWatcher.close(); } catch (_) {}
    }
    await releaseHostLock();
  }
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseHostCliArgs(argv);
  switch (opts.mode) {
    case 'managed':
      await runSupervisorLoop({ managedLaunch: true, uiAlert: opts.uiAlert });
      break;
    case 'daemon':
      await runDaemonLoop();
      break;
    case 'watch':
      await runSupervisorLoop({ managedLaunch: false, uiAlert: opts.uiAlert });
      break;
    case 'inject':
      await runOneShotInject();
      break;
    case 'restore':
      await runOneShotRestore({ uiAlert: opts.uiAlert });
      break;
    case 'inspect-dom':
      await runInspectDom({ outPath: opts.outPath });
      break;
    default:
      throw new Error(`Unsupported mode: ${opts.mode}`);
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  main().catch((err) => {
    console.error(`[host] Fatal error: ${err.message}`);
    process.exitCode = 1;
  });
}
