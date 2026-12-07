import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import {
  classifyCdpTarget,
  filterSafeTargets,
  parseDevToolsActivePortContent,
} from '../src/cdp.mjs';
import { mergeCdpArgument, stripCdpArgument } from '../src/entry-manager.mjs';
import { parseHostCliArgs } from '../src/host.mjs';
import {
  CORE_WORDS_PLACEHOLDER,
  DEFAULT_BUNDLE_PATH,
  DEFAULT_DICTIONARY_PATH,
  DICT_PLACEHOLDER,
  assembleBundleCode,
  parseDictionarySource,
  validateJsSyntax,
} from '../src/i18n/build-bundle.mjs';
import { RAW_BASE_URLS, syncDictionary } from '../src/i18n/sync-dict.mjs';
import {
  DEFAULT_CONFIG_PATH,
  DEFAULT_CSS_PATH,
  buildDynamicVarsCss,
  buildInjectionExpression,
  buildInspectDomExpression,
  buildRestoreExpression,
  computeHotReloadFingerprint,
  listAvailableWallpapers,
  loadConfig,
  mergeConfigPatch,
  normalizeConfig,
} from '../src/theme-runtime.mjs';

test('config.json loads cleanly and normalizeConfig clamps out-of-range inputs safely', async () => {
  const diskConfig = await loadConfig(DEFAULT_CONFIG_PATH);
  assert.equal(diskConfig.schemaVersion, 1);
  assert.equal(diskConfig.enabled, true);
  assert.equal(diskConfig.localization.enabled, true);
  assert.equal(diskConfig.glass.blurPx, 22);
  assert.equal(diskConfig.background.mode, 'image');
  assert.match(diskConfig.background.imagePathLight, /^assets\/backgrounds\/.+\.(jpg|png|webp)$/i);
  assert.match(diskConfig.background.imagePathDark, /^assets\/backgrounds\/.+\.(jpg|png|webp)$/i);

  const dirty = normalizeConfig({
    enabled: 'yes',
    glass: {
      theme: 'neon-invalid',
      blurPx: 999,
      saturation: -5,
      surfaceOpacityDark: 5,
      radiusPx: -10,
    },
    background: {
      mode: 'video',
      position: 'center top; background: red; }',
      dim: 4,
      veil: -1,
    },
    layout: {
      contentMaxWidthPx: 9999,
      zenMode: true,
    },
    typography: {
      fontFamily: '"HarmonyOS Sans SC"; body { color: red }',
      monoFontFamily: '"JetBrains Mono"\n}',
      fontSizePx: 99,
    },
  });

  assert.equal(dirty.enabled, true);
  assert.equal(dirty.glass.theme, 'auto');
  assert.equal(dirty.glass.blurPx, 64);
  assert.equal(dirty.glass.saturation, 0.5);
  assert.equal(dirty.glass.surfaceOpacityDark, 0.98);
  assert.equal(dirty.glass.radiusPx, 0);
  assert.equal(dirty.background.mode, 'ambient');
  assert.ok(!dirty.background.position.includes(';'));
  assert.ok(!dirty.background.position.includes('}'));
  assert.equal(dirty.background.dim, 0.95);
  assert.equal(dirty.background.veil, 0);
  assert.equal(dirty.layout.contentMaxWidthPx, 1600);
  assert.equal(dirty.layout.zenMode, true);
  assert.ok(!dirty.typography.fontFamily.includes(';'));
  assert.ok(!dirty.typography.fontFamily.includes('{'));
  assert.ok(!dirty.typography.monoFontFamily.includes('}'));
  assert.equal(dirty.typography.fontSizePx, 20);

  const patched = mergeConfigPatch(diskConfig, {
    layout: { contentMaxWidthPx: 1160, zenMode: true },
    typography: { fontFamily: '"MiSans", sans-serif', fontSizePx: 15 },
    background: { dim: 0.28 },
  });
  assert.equal(patched.layout.contentMaxWidthPx, 1160);
  assert.equal(patched.layout.zenMode, true);
  assert.equal(patched.typography.fontFamily, '"MiSans", sans-serif');
  assert.equal(patched.typography.fontSizePx, 15);
  assert.equal(patched.background.dim, 0.28);
  assert.equal(patched.glass.blurPx, diskConfig.glass.blurPx);

  const wallpapers = await listAvailableWallpapers();
  assert.ok(wallpapers.length >= 2);
  assert.ok(wallpapers.every((w) => w.startsWith('assets/backgrounds/')));

  const varsCss = buildDynamicVarsCss(diskConfig);
  assert.match(varsCss, /--agy-lg-blur:\s*22px;/);
  assert.match(varsCss, /--agy-lg-sat:\s*1\.45;/);
});

test('DevToolsActivePort parser and strict CDP target whitelist enforce safety boundaries', () => {
  assert.deepEqual(
    parseDevToolsActivePortContent('54321\n/devtools/browser/1234-abcd\n'),
    { port: 54321, browserWsPath: '/devtools/browser/1234-abcd' }
  );
  assert.equal(parseDevToolsActivePortContent(''), null);
  assert.equal(parseDevToolsActivePortContent('99999\n/ws'), null);
  assert.equal(parseDevToolsActivePortContent('not-a-port'), null);

  const sampleTargets = [
    {
      id: 'wb-loopback-238',
      type: 'page',
      title: 'Project - Antigravity',
      url: 'https://127.0.0.1:15251/c/9a8f2011?project=1b30ce70',
      webSocketDebuggerUrl: 'ws://127.0.0.1:15247/devtools/page/wb-loopback-238',
    },
    {
      id: 'wb-1',
      type: 'page',
      title: 'Antigravity',
      url: 'vscode-file://vscode-app/c:/Program%20Files/Antigravity/workbench.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/wb-1',
    },
    {
      id: 'wb-2',
      type: 'page',
      title: 'Jetski Shell',
      url: 'jetski://workbench/index.html',
      webSocketDebuggerUrl: 'ws://localhost:54321/devtools/page/wb-2',
    },
    {
      id: 'plg-1',
      type: 'iframe',
      title: 'Plugin Panel',
      url: 'plugin://canva/panel.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/plg-1',
    },
    {
      id: 'loading-splash',
      type: 'page',
      title: 'data:text/html;charset=utf-8,...',
      url: 'data:text/html;charset=utf-8,<html></html>',
      webSocketDebuggerUrl: 'ws://127.0.0.1:15247/devtools/page/loading-splash',
    },
    {
      id: 'local-https-dev',
      type: 'page',
      title: 'Vite Local HTTPS App',
      url: 'https://127.0.0.1:5173/',
      webSocketDebuggerUrl: 'ws://127.0.0.1:15247/devtools/page/local-https-dev',
    },
    {
      id: 'dt-1',
      type: 'page',
      title: 'DevTools',
      url: 'devtools://devtools/bundled/inspector.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/dt-1',
    },
    {
      id: 'ext-web',
      type: 'page',
      title: 'External Docs',
      url: 'https://developers.google.com',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/ext-web',
    },
    {
      id: 'local-http',
      type: 'page',
      title: 'Local Dev Server',
      url: 'http://localhost:3000/',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/local-http',
    },
    {
      id: 'subagent-wv',
      type: 'webview',
      title: 'Browser Subagent Preview',
      url: 'file:///C:/fake/workbench.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/subagent-wv',
    },
    {
      id: 'sw-1',
      type: 'service_worker',
      title: 'SW',
      url: 'vscode-file://vscode-app/sw.js',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/sw-1',
    },
    {
      id: 'bg-1',
      type: 'background_page',
      title: 'BG',
      url: 'app://./bg.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:54321/devtools/page/bg-1',
    },
    {
      id: 'remote-ws',
      type: 'page',
      title: 'Remote Host',
      url: 'app://./workbench.html',
      webSocketDebuggerUrl: 'ws://192.168.1.99:9222/devtools/page/remote-ws',
    },
  ];

  const safe = filterSafeTargets(sampleTargets);
  assert.equal(safe.length, 4);
  assert.deepEqual(
    safe.map((s) => ({ id: s.target.id, role: s.role })),
    [
      { id: 'wb-loopback-238', role: 'workbench' },
      { id: 'wb-1', role: 'workbench' },
      { id: 'wb-2', role: 'workbench' },
      { id: 'plg-1', role: 'plugin' },
    ]
  );
  assert.equal(classifyCdpTarget(null), null);
});

test('cached community dictionary and offline bundle pass syntax and >3000 entry floor', async () => {
  for (const url of RAW_BASE_URLS) {
    assert.ok(url.startsWith('https://raw.githubusercontent.com/'));
    assert.ok(!url.includes('api.github.com'));
  }

  const [dictSrc, bundleSrc, cssSrc] = await Promise.all([
    fs.readFile(DEFAULT_DICTIONARY_PATH, 'utf8'),
    fs.readFile(DEFAULT_BUNDLE_PATH, 'utf8'),
    fs.readFile(DEFAULT_CSS_PATH, 'utf8'),
  ]);

  const parsed = parseDictionarySource(dictSrc);
  assert.ok(
    parsed.stats.dictionaryCount > 3000,
    `Expected >3000 phrases, got ${parsed.stats.dictionaryCount}`
  );
  assert.ok(parsed.stats.coreWordsCount > 50);
  validateJsSyntax(bundleSrc, 'bundle.iife.js');

  // Verify CSS discipline: L0 backdrop + L1 backdrop-filter + L2 explicit backdrop-filter: none
  assert.match(cssSrc, /#agy-lg-backdrop/);
  assert.match(cssSrc, /backdrop-filter:\s*var\(--agy-lg-backdrop-filter\)/);
  assert.match(cssSrc, /\[data-markdown-root\][\s\S]*backdrop-filter:\s*none\s*!important/);

  const fp = await computeHotReloadFingerprint();
  assert.match(fp, /^[a-f0-9]{64}$/);
});

test('assembleBundleCode preserves $-patterns safely and syncDictionary preserves cache on failure', async () => {
  const mockTranslator = `
    (function(){
      const dictionary = ${DICT_PLACEHOLDER};
      const coreWords = ${CORE_WORDS_PLACEHOLDER};
      window.__testDict = dictionary;
      window.__testCore = coreWords;
    })();
  `;
  const specialDict = {
    'Price $& Pattern': '价格 $$ 与 $& 原样 $` $\'',
  };
  const specialCore = { token: '$100' };

  const code = assembleBundleCode(mockTranslator, {
    dictionary: specialDict,
    coreWords: specialCore,
  });

  const sandbox = {
    window: {
      MutationObserver: class { observe() {} disconnect() {} },
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
    },
    document: {
      addEventListener() {},
      removeEventListener() {},
    },
    clearTimeout,
  };
  vm.runInNewContext(code, sandbox);
  assert.equal(sandbox.window.__testDict['Price $& Pattern'], '价格 $$ 与 $& 原样 $` $\'');
  assert.equal(sandbox.window.__testCore.token, '$100');

  // Verify atomic preservation on bad upstream sync
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-lg-test-'));
  try {
    const tPath = path.join(tmpDir, 'dom-translator.js');
    const dPath = path.join(tmpDir, 'dictionary.js');
    const bPath = path.join(tmpDir, 'bundle.iife.js');
    const mPath = path.join(tmpDir, 'sync-meta.json');

    await fs.writeFile(tPath, '// original translator', 'utf8');
    await fs.writeFile(dPath, '// original dictionary', 'utf8');

    // 1) Reject api.github.com
    await assert.rejects(
      () =>
        syncDictionary({
          translatorPath: tPath,
          dictionaryPath: dPath,
          bundlePath: bPath,
          metaPath: mPath,
          baseUrls: ['https://api.github.com/repos/foo/bar'],
        }),
      /api\.github\.com is prohibited/
    );

    // 2) Reject undersized dictionary (< 3000) and keep existing files intact
    await assert.rejects(
      () =>
        syncDictionary({
          translatorPath: tPath,
          dictionaryPath: dPath,
          bundlePath: bPath,
          metaPath: mPath,
          fetchImpl: async (url) => ({
            ok: true,
            status: 200,
            text: async () =>
              url.endsWith('dictionary.js')
                ? 'module.exports = { dictionary: { "A": "甲" }, coreWords: { "b": "乙" } };'
                : mockTranslator,
          }),
        }),
      /below minimum safety threshold/
    );

    assert.equal(await fs.readFile(tPath, 'utf8'), '// original translator');
    assert.equal(await fs.readFile(dPath, 'utf8'), '// original dictionary');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('injection and restore expressions mount theme + reversible i18n and cleanly roll back to stock', async () => {
  // Minimal mock DOM environment for verifying runtime injection + rollback
  class MockNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
      this._nodeValue = null;
    }
    get nodeValue() {
      return this._nodeValue;
    }
    set nodeValue(val) {
      this._nodeValue = val === null ? null : String(val);
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const idx = ref ? this.childNodes.indexOf(ref) : -1;
      if (idx >= 0) this.childNodes.splice(idx, 0, child);
      else this.childNodes.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
  }

  class MockText extends MockNode {
    constructor(text) {
      super(3);
      this._nodeValue = text;
    }
  }

  class MockElement extends MockNode {
    constructor(tag) {
      super(1);
      this.tagName = tag.toUpperCase();
      this.id = '';
      this.textContent = '';
      this.style = {};
      this._attrs = new Map();
      this.classList = {
        _set: new Set(),
        contains(c) { return this._set.has(c); },
      };
    }
    setAttribute(name, value) {
      const k = String(name);
      const v = String(value);
      if (k === 'id') this.id = v;
      this._attrs.set(k, v);
    }
    getAttribute(name) {
      const k = String(name);
      if (k === 'id') return this.id || null;
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(name) {
      const k = String(name);
      if (k === 'id') return Boolean(this.id);
      return this._attrs.has(k);
    }
    removeAttribute(name) {
      const k = String(name);
      if (k === 'id') this.id = '';
      this._attrs.delete(k);
    }
  }

  const htmlEl = new MockElement('html');
  htmlEl.classList._set.add('dark');
  const headEl = new MockElement('head');
  const bodyEl = new MockElement('body');
  const btnEl = new MockElement('button');
  btnEl.setAttribute('aria-label', 'Toggle Developer Tools');
  const btnText = new MockText('Cancel');
  btnEl.appendChild(btnText);
  bodyEl.appendChild(btnEl);
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);

  function findById(root, id) {
    if (root.nodeType === 1 && root.id === id) return root;
    for (const c of root.childNodes) {
      const hit = findById(c, id);
      if (hit) return hit;
    }
    return null;
  }

  const miniTranslator = `
    const dictionary = ${DICT_PLACEHOLDER};
    const coreWords = ${CORE_WORDS_PLACEHOLDER};
    if (!window.__agyDomTranslatorInitialized) {
      window.__agyDomTranslatorInitialized = true;
      if (document._sampleBtnText && dictionary[document._sampleBtnText.nodeValue]) {
        document._sampleBtnText.nodeValue = dictionary[document._sampleBtnText.nodeValue];
      }
      if (document._sampleBtnEl) {
        const cur = document._sampleBtnEl.getAttribute('aria-label');
        if (dictionary[cur]) document._sampleBtnEl.setAttribute('aria-label', dictionary[cur]);
      }
    }
  `;

  const miniBundle = assembleBundleCode(miniTranslator, {
    dictionary: {
      Cancel: '取消',
      'Toggle Developer Tools': '切换开发者工具',
    },
    coreWords: { file: '文件' },
  });

  const documentMock = {
    documentElement: htmlEl,
    head: headEl,
    body: bodyEl,
    _sampleBtnEl: btnEl,
    _sampleBtnText: btnText,
    createElement(tag) { return new MockElement(tag); },
    getElementById(id) { return findById(htmlEl, id); },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };

  const sandbox = {
    Node: MockNode,
    Element: MockElement,
    MutationObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ colorScheme: 'dark' }),
    setTimeout,
    clearTimeout,
    document: documentMock,
    window: null,
  };
  sandbox.window = {
    document: documentMock,
    MutationObserver: sandbox.MutationObserver,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
  };

  const config = await loadConfig(DEFAULT_CONFIG_PATH);

  // 1) Plugin target must NOT receive #agy-lg-backdrop or theme style tags
  const pluginExpr = buildInjectionExpression({
    config,
    cssText: 'body { color: red; }',
    i18nBundleCode: '',
    targetRole: 'plugin',
  });
  validateJsSyntax(pluginExpr, 'plugin-inject.js');
  const pluginRes = vm.runInNewContext(pluginExpr, sandbox);
  assert.equal(pluginRes.ok, true);
  assert.equal(pluginRes.themeEnabled, false);
  assert.equal(documentMock.getElementById('agy-lg-backdrop'), null);

  // 2) Workbench target receives Liquid Glass DOM + Control Panel + Reversible Localization
  const wbExpr = buildInjectionExpression({
    config,
    cssText: '#agy-lg-backdrop { position: fixed; }',
    effectiveBgMode: 'image',
    backgroundDataUrlDark: 'data:image/jpeg;base64,AAAA',
    backgroundDataUrlLight: 'data:image/jpeg;base64,BBBB',
    availableWallpapers: ['assets/backgrounds/07-aenami-starry-mirror.jpg'],
    i18nBundleCode: miniBundle,
    targetRole: 'workbench',
  });
  validateJsSyntax(wbExpr, 'workbench-inject.js');
  const wbRes = vm.runInNewContext(wbExpr, sandbox);
  assert.equal(wbRes.ok, true);
  assert.equal(wbRes.mode, 'dark');
  assert.equal(wbRes.controlPanel.mounted, true);
  assert.equal(htmlEl.getAttribute('data-agy-lg-active'), 'true');
  assert.equal(htmlEl.getAttribute('data-agy-lg-mode'), 'dark');
  assert.ok(documentMock.getElementById('agy-lg-style'));
  assert.ok(documentMock.getElementById('agy-lg-vars'));
  assert.ok(documentMock.getElementById('agy-lg-backdrop'));
  assert.ok(documentMock.getElementById('agy-lg-backdrop-photo-a'));
  assert.ok(documentMock.getElementById('agy-lg-backdrop-photo-b'));
  assert.ok(documentMock.getElementById('agy-lg-panel-backdrop'));
  assert.ok(documentMock.getElementById('agy-lg-zen-pill'));
  assert.equal(btnText.nodeValue, '取消');
  assert.equal(btnEl.getAttribute('aria-label'), '切换开发者工具');

  // 3) Stock restore cleanly removes theme + control panel nodes and rolls text/attributes back to English
  const restoreExpr = buildRestoreExpression();
  validateJsSyntax(restoreExpr, 'restore.js');
  const restoreRes = vm.runInNewContext(restoreExpr, sandbox);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.removedNodes, 5);
  assert.equal(restoreRes.i18n.restoredTexts, 1);
  assert.equal(restoreRes.i18n.restoredAttrs, 1);
  assert.equal(documentMock.getElementById('agy-lg-style'), null);
  assert.equal(documentMock.getElementById('agy-lg-vars'), null);
  assert.equal(documentMock.getElementById('agy-lg-backdrop'), null);
  assert.equal(documentMock.getElementById('agy-lg-panel-backdrop'), null);
  assert.equal(documentMock.getElementById('agy-lg-zen-pill'), null);
  assert.equal(htmlEl.getAttribute('data-agy-lg-active'), null);
  assert.equal(btnText.nodeValue, 'Cancel');
  assert.equal(btnEl.getAttribute('aria-label'), 'Toggle Developer Tools');
});

test('DOM inspector expression and CLI mode flags validate cleanly', () => {
  const inspectExpr = buildInspectDomExpression();
  validateJsSyntax(inspectExpr, 'inspect-dom.js');

  assert.equal(parseHostCliArgs(['--managed']).mode, 'managed');
  assert.equal(parseHostCliArgs(['--daemon']).mode, 'daemon');
  assert.equal(parseHostCliArgs(['--watch']).mode, 'watch');
  assert.equal(parseHostCliArgs(['--inject']).mode, 'inject');
  assert.equal(parseHostCliArgs(['--restore']).mode, 'restore');
  const inspectParsed = parseHostCliArgs(['--inspect-dom', '--out', 'dom.json']);
  assert.equal(inspectParsed.mode, 'inspect-dom');
  assert.ok(inspectParsed.outPath.endsWith('dom.json'));

  assert.equal(mergeCdpArgument(''), '--remote-debugging-port=0');
  assert.equal(mergeCdpArgument('--foo'), '--foo --remote-debugging-port=0');
  assert.equal(mergeCdpArgument('--remote-debugging-port=0'), '--remote-debugging-port=0');
  assert.equal(stripCdpArgument('--foo --remote-debugging-port=0'), '--foo');
  assert.equal(stripCdpArgument('--remote-debugging-port=0'), '');
});
