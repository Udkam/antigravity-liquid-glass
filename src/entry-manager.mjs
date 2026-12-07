import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  getDefaultAntigravityExePath,
  main as runHostMain,
  stopExistingSupervisorGracefully,
} from './host.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DAEMON_VBS_PATH = path.join(
  PROJECT_ROOT,
  'launchers',
  'Daemon-Antigravity-Glass.vbs'
);
export const RUN_KEY_PATH = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const RUN_VALUE_NAME = 'AntigravityLiquidGlassDaemon';
export const BACKUP_STATE_PATH = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'AntigravityLiquidGlass',
  'entry-backup.json'
);
export const NODE_PATH_CACHE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'AntigravityLiquidGlass',
  'node-path.txt'
);

export const LEGACY_SHORTCUT_NAMES = [
  'Antigravity（液态玻璃中文版）.lnk',
  'Antigravity (液态玻璃中文版).lnk',
];

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function runPowerShellJson(psBody, timeoutMs = 20000) {
  const fullScript = [
    '$ErrorActionPreference = "Stop"',
    '$utf8NoBom = [System.Text.UTF8Encoding]::new($false)',
    '[Console]::InputEncoding = $utf8NoBom',
    '[Console]::OutputEncoding = $utf8NoBom',
    '$OutputEncoding = $utf8NoBom',
    psBody,
  ].join('\n');

  const encoded = Buffer.from(fullScript, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
    { windowsHide: true, timeout: timeoutMs }
  );
  const trimmed = stdout.trim();
  return trimmed ? JSON.parse(trimmed) : null;
}

/**
 * Append --remote-debugging-port=0 idempotently to an existing shortcut Arguments string.
 */
export function mergeCdpArgument(existingArgs = '') {
  const raw = typeof existingArgs === 'string' ? existingArgs.trim() : '';
  if (/(?:^|\s)--remote-debugging-port(?:=|\s)\S+/i.test(raw)) {
    return raw;
  }
  return raw ? `${raw} --remote-debugging-port=0` : '--remote-debugging-port=0';
}

/**
 * Remove --remote-debugging-port=0 from an Arguments string while preserving any user flags.
 */
export function stripCdpArgument(existingArgs = '') {
  const raw = typeof existingArgs === 'string' ? existingArgs : '';
  return raw
    .replace(/(?:^|\s)--remote-debugging-port=0(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Patch official Antigravity shortcuts (Desktop, Start Menu, Taskbar Pinned) in-place so their
 * TargetPath remains official Antigravity.exe (preserving Windows 11 taskbar icon grouping & JumpLists),
 * remove any legacy separate Liquid Glass shortcut, register startup daemon, and start daemon.
 */
export async function installStockEntryIntegration({
  antigravityExePath = getDefaultAntigravityExePath(),
  startDaemon = true,
} = {}) {
  let existingBackup = {};
  try {
    const raw = await fs.readFile(BACKUP_STATE_PATH, 'utf8');
    existingBackup = JSON.parse(raw) || {};
  } catch (_) {}

  // Persist current Node.js executable path in LOCALAPPDATA so silent VBS daemon
  // always finds node.exe even if Winlogon/CIM PATH differs from interactive shells.
  await fs.mkdir(path.dirname(NODE_PATH_CACHE), { recursive: true });
  await fs.writeFile(NODE_PATH_CACHE, `${process.execPath}\n`, 'utf8');

  if (startDaemon) {
    await stopExistingSupervisorGracefully().catch(() => {});
  }

  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellRefresh {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern void SHChangeNotify(int wEventId, uint uFlags, string dwItem1, string dwItem2);
}
"@

$exeExpected = [IO.Path]::GetFullPath(${psQuote(antigravityExePath)})
$legacyNames = @(${LEGACY_SHORTCUT_NAMES.map((n) => psQuote(n)).join(', ')})
$roots = @(
    [Environment]::GetFolderPath('Desktop'),
    (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'),
    (Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar')
)

$removedLegacy = @()
foreach ($r in $roots) {
    if (-not (Test-Path -LiteralPath $r)) { continue }
    foreach ($ln in $legacyNames) {
        $cand = Join-Path $r $ln
        if (Test-Path -LiteralPath $cand) {
            Remove-Item -LiteralPath $cand -ErrorAction Stop
            $removedLegacy += $cand
        }
    }
}

$wsh = New-Object -ComObject WScript.Shell
$patched = @()
foreach ($r in $roots) {
    if (-not (Test-Path -LiteralPath $r)) { continue }
    $items = Get-ChildItem -LiteralPath $r -Recurse -Filter '*Antigravity*.lnk' -ErrorAction SilentlyContinue
    foreach ($it in $items) {
        $sc = $wsh.CreateShortcut($it.FullName)
        if ([string]::IsNullOrWhiteSpace($sc.TargetPath)) { continue }
        $targetFull = ''
        try { $targetFull = [IO.Path]::GetFullPath($sc.TargetPath) } catch { continue }
        if (-not [string]::Equals($targetFull, $exeExpected, [StringComparison]::OrdinalIgnoreCase)) {
            continue
        }
        $origArgs = [string]$sc.Arguments
        $newArgs = $origArgs.Trim()
        if ($newArgs -notmatch '(?:^|\\s)--remote-debugging-port(?:=|\\s)\\S+') {
            $newArgs = if ($newArgs.Length -gt 0) { "$newArgs --remote-debugging-port=0" } else { "--remote-debugging-port=0" }
            $sc.Arguments = $newArgs
            $sc.Save()
            [ShellRefresh]::SHChangeNotify(0x00002000, 0x0005, $it.FullName, $null)
        }
        $patched += [pscustomobject]@{
            path = $it.FullName
            target = $sc.TargetPath
            previousArgs = $origArgs
            currentArgs = [string]$sc.Arguments
        }
    }
}
[ShellRefresh]::SHChangeNotify(0x08000000, 0x0000, $null, $null)

$runKey = ${psQuote(RUN_KEY_PATH)}
$runName = ${psQuote(RUN_VALUE_NAME)}
$vbsPath = ${psQuote(DAEMON_VBS_PATH)}
$runCmd = 'C:\\Windows\\System32\\wscript.exe //B //Nologo "' + $vbsPath + '"'
if (-not (Test-Path -Path $runKey)) {
    New-Item -Path $runKey -Force | Out-Null
}
New-ItemProperty -Path $runKey -Name $runName -Value $runCmd -PropertyType String -Force | Out-Null

$daemonStarted = $false
if ($${startDaemon ? 'true' : 'false'}) {
    $cim = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $runCmd
        CurrentDirectory = ${psQuote(PROJECT_ROOT)}
    }
    $daemonStarted = ($cim.ReturnValue -eq 0)
}

[pscustomobject]@{
    removedLegacy = $removedLegacy
    patchedShortcuts = $patched
    runCommand = $runCmd
    daemonStarted = $daemonStarted
} | ConvertTo-Json -Depth 5 -Compress
`;

  const res = await runPowerShellJson(psScript);

  const shortcutsMap = { ...(existingBackup.shortcuts || {}) };
  for (const item of res.patchedShortcuts || []) {
    if (!(item.path in shortcutsMap)) {
      shortcutsMap[item.path] = stripCdpArgument(item.previousArgs || '');
    }
  }

  await fs.mkdir(path.dirname(BACKUP_STATE_PATH), { recursive: true });
  await fs.writeFile(
    BACKUP_STATE_PATH,
    JSON.stringify(
      {
        updatedAt: new Date().toISOString(),
        antigravityExePath,
        shortcuts: shortcutsMap,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  return res;
}

/**
 * Restore all official Antigravity shortcuts to their stock argument state,
 * unregister the background startup daemon, and remove in-memory UI injections.
 */
export async function uninstallStockEntryIntegration({
  antigravityExePath = getDefaultAntigravityExePath(),
} = {}) {
  let savedMap = {};
  try {
    const raw = await fs.readFile(BACKUP_STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    savedMap = (parsed && parsed.shortcuts) || {};
  } catch (_) {}

  // First stop active daemon & clean live UI if CDP is open
  await runHostMain(['--restore']).catch(() => {});

  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellRefreshUninstall {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern void SHChangeNotify(int wEventId, uint uFlags, string dwItem1, string dwItem2);
}
"@

$exeExpected = [IO.Path]::GetFullPath(${psQuote(antigravityExePath)})
$savedJson = ${psQuote(JSON.stringify(savedMap))} | ConvertFrom-Json
$roots = @(
    [Environment]::GetFolderPath('Desktop'),
    (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'),
    (Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar')
)

$wsh = New-Object -ComObject WScript.Shell
$restored = @()
foreach ($r in $roots) {
    if (-not (Test-Path -LiteralPath $r)) { continue }
    $items = Get-ChildItem -LiteralPath $r -Recurse -Filter '*Antigravity*.lnk' -ErrorAction SilentlyContinue
    foreach ($it in $items) {
        $sc = $wsh.CreateShortcut($it.FullName)
        if ([string]::IsNullOrWhiteSpace($sc.TargetPath)) { continue }
        $targetFull = ''
        try { $targetFull = [IO.Path]::GetFullPath($sc.TargetPath) } catch { continue }
        if (-not [string]::Equals($targetFull, $exeExpected, [StringComparison]::OrdinalIgnoreCase)) {
            continue
        }
        $prop = $savedJson.PSObject.Properties[$it.FullName]
        $restoredArgs = if ($prop) { [string]$prop.Value } else {
            (([string]$sc.Arguments) -replace '(?:^|\\s)--remote-debugging-port=0(?=\\s|$)', ' ').Trim()
        }
        if ([string]$sc.Arguments -ne $restoredArgs) {
            $sc.Arguments = $restoredArgs
            $sc.Save()
            [ShellRefreshUninstall]::SHChangeNotify(0x00002000, 0x0005, $it.FullName, $null)
        }
        $restored += [pscustomobject]@{
            path = $it.FullName
            restoredArgs = $restoredArgs
        }
    }
}
[ShellRefreshUninstall]::SHChangeNotify(0x08000000, 0x0000, $null, $null)

$runKey = ${psQuote(RUN_KEY_PATH)}
$runName = ${psQuote(RUN_VALUE_NAME)}
if (Test-Path -Path $runKey) {
    Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue
}

[pscustomobject]@{
    restoredShortcuts = $restored
    unregisteredDaemon = $true
} | ConvertTo-Json -Depth 5 -Compress
`;

  const res = await runPowerShellJson(psScript);
  await fs.unlink(BACKUP_STATE_PATH).catch(() => {});
  return res;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--uninstall')) {
    uninstallStockEntryIntegration()
      .then((res) => {
        console.log(
          `[entry:uninstall] Restored ${res.restoredShortcuts.length} stock shortcut(s) and unregistered startup daemon.`
        );
      })
      .catch((err) => {
        console.error(`[entry:uninstall] Failed: ${err.message}`);
        process.exitCode = 1;
      });
  } else {
    installStockEntryIntegration({ startDaemon: !args.has('--no-start') })
      .then((res) => {
        if (res.removedLegacy && res.removedLegacy.length > 0) {
          console.log(`[entry:install] Removed legacy shortcut(s): ${res.removedLegacy.join(', ')}`);
        }
        console.log(
          `[entry:install] Integrated into ${res.patchedShortcuts.length} official Antigravity shortcut(s) (Desktop / Start Menu / Taskbar):`
        );
        for (const item of res.patchedShortcuts) {
          console.log(`  - ${item.path} -> Args: "${item.currentArgs}"`);
        }
        console.log(`[entry:install] Background auto-theme daemon started: ${res.daemonStarted}`);
      })
      .catch((err) => {
        console.error(`[entry:install] Failed: ${err.message}`);
        process.exitCode = 1;
      });
  }
}
