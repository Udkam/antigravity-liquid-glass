import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_I18N_DIR = __dirname;
export const DEFAULT_TRANSLATOR_PATH = path.join(DEFAULT_I18N_DIR, 'dom-translator.js');
export const DEFAULT_DICTIONARY_PATH = path.join(DEFAULT_I18N_DIR, 'dictionary.js');
export const DEFAULT_BUNDLE_PATH = path.join(DEFAULT_I18N_DIR, 'bundle.iife.js');

export const DICT_PLACEHOLDER = '/* __AGY_DICTIONARY__ */ {}';
export const CORE_WORDS_PLACEHOLDER = '/* __AGY_CORE_WORDS__ */ {}';
export const MIN_DICTIONARY_ENTRIES = 3000;

/**
 * Safely serialize an object to JS literal JSON without U+2028 / U+2029 hazards.
 */
function toSafeJsonLiteral(value) {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Validate JS syntax using Node's built-in vm.Script.
 */
export function validateJsSyntax(sourceCode, filename = 'inline.js') {
  if (typeof sourceCode !== 'string' || sourceCode.trim().length === 0) {
    throw new Error(`Invalid or empty JavaScript source in ${filename}`);
  }
  if (sourceCode.includes('\uFFFD')) {
    throw new Error(`UTF-8 replacement character (U+FFFD) detected in ${filename}`);
  }
  new vm.Script(sourceCode, { filename });
}

/**
 * Parse and validate upstream CommonJS dictionary.js inside an isolated VM context.
 */
export function parseDictionarySource(dictionarySource, { minEntries = MIN_DICTIONARY_ENTRIES } = {}) {
  validateJsSyntax(dictionarySource, 'dictionary.js');

  const sandbox = {
    module: { exports: {} },
    exports: {},
  };
  sandbox.exports = sandbox.module.exports;

  const script = new vm.Script(dictionarySource, { filename: 'dictionary.js' });
  const context = vm.createContext(sandbox);
  script.runInContext(context, { timeout: 3000 });

  const exported = sandbox.module.exports || sandbox.exports || {};
  const dictionary = exported.dictionary;
  const coreWords = exported.coreWords;

  if (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary)) {
    throw new Error('dictionary.js did not export a valid "dictionary" object');
  }
  if (!coreWords || typeof coreWords !== 'object' || Array.isArray(coreWords)) {
    throw new Error('dictionary.js did not export a valid "coreWords" object');
  }

  const dictKeys = Object.keys(dictionary);
  const coreKeys = Object.keys(coreWords);

  if (dictKeys.length < minEntries) {
    throw new Error(
      `Dictionary entry count (${dictKeys.length}) is below minimum safety threshold (${minEntries})`
    );
  }

  for (const key of dictKeys) {
    if (typeof dictionary[key] !== 'string') {
      throw new Error(`Non-string translation value found for key "${key}"`);
    }
  }
  for (const key of coreKeys) {
    if (typeof coreWords[key] !== 'string') {
      throw new Error(`Non-string coreWords value found for key "${key}"`);
    }
  }

  return {
    dictionary,
    coreWords,
    stats: {
      dictionaryCount: dictKeys.length,
      coreWordsCount: coreKeys.length,
      totalCount: dictKeys.length + coreKeys.length,
    },
  };
}

/**
 * Assemble a self-contained, reversible browser IIFE from dom-translator.js and parsed dictionary data.
 * Uses function callback replacements in String.prototype.replace to prevent $/$$/$& template corruption.
 */
export function assembleBundleCode(translatorSource, { dictionary, coreWords }) {
  validateJsSyntax(translatorSource, 'dom-translator.js');

  if (!translatorSource.includes(DICT_PLACEHOLDER)) {
    throw new Error(`Placeholder ${DICT_PLACEHOLDER} not found in dom-translator.js`);
  }
  if (!translatorSource.includes(CORE_WORDS_PLACEHOLDER)) {
    throw new Error(`Placeholder ${CORE_WORDS_PLACEHOLDER} not found in dom-translator.js`);
  }

  const dictJson = toSafeJsonLiteral(dictionary);
  const coreJson = toSafeJsonLiteral(coreWords);

  const inlinedTranslator = translatorSource
    .replace(DICT_PLACEHOLDER, () => dictJson)
    .replace(CORE_WORDS_PLACEHOLDER, () => coreJson);

  const wrappedBundle = `/* Antigravity Liquid Glass — Offline Reversible Localization Bundle (Auto-generated) */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__agyLgI18n && window.__agyLgI18n.active) return;

  const state = {
    active: true,
    trackingDepth: 0,
    observers: [],
    timers: [],
    listeners: [],
    textMeta: new WeakMap(),
    textRefs: [],
    attrMeta: new WeakMap(),
    attrRefs: [],
  };

  function findPropertyOwner(proto, prop) {
    let cur = proto;
    while (cur) {
      const desc = Object.getOwnPropertyDescriptor(cur, prop);
      if (desc && typeof desc.get === 'function' && typeof desc.set === 'function') {
        return { owner: cur, desc };
      }
      cur = Object.getPrototypeOf(cur);
    }
    return null;
  }

  const nodeValueTarget = typeof Node !== 'undefined' ? findPropertyOwner(Node.prototype, 'nodeValue') : null;
  const origSetAttr = typeof Element !== 'undefined' && Element.prototype ? Element.prototype.setAttribute : null;
  const origGetAttr = typeof Element !== 'undefined' && Element.prototype ? Element.prototype.getAttribute : null;
  const origHasAttr = typeof Element !== 'undefined' && Element.prototype ? Element.prototype.hasAttribute : null;

  function recordTextMutation(node, prevVal, nextVal) {
    if (!node || prevVal === nextVal) return;
    const existing = state.textMeta.get(node);
    if (!existing) {
      state.textMeta.set(node, { original: prevVal, translated: nextVal });
      if (typeof WeakRef === 'function') {
        state.textRefs.push(new WeakRef(node));
      } else {
        state.textRefs.push({ deref: () => node });
      }
    } else if (prevVal === existing.translated) {
      existing.translated = nextVal;
    } else {
      existing.original = prevVal;
      existing.translated = nextVal;
    }
  }

  function recordAttrMutation(el, attrName, hadOriginal, prevVal, nextVal) {
    if (!el || (hadOriginal && prevVal === nextVal)) return;
    let map = state.attrMeta.get(el);
    if (!map) {
      map = new Map();
      state.attrMeta.set(el, map);
      if (typeof WeakRef === 'function') {
        state.attrRefs.push(new WeakRef(el));
      } else {
        state.attrRefs.push({ deref: () => el });
      }
    }
    const existing = map.get(attrName);
    if (!existing) {
      map.set(attrName, { hadOriginal, original: prevVal, translated: nextVal });
    } else if (prevVal === existing.translated) {
      existing.translated = nextVal;
    } else {
      existing.hadOriginal = hadOriginal;
      existing.original = prevVal;
      existing.translated = nextVal;
    }
  }

  function withWriteTracking(fn) {
    if (!state.active) return undefined;
    state.trackingDepth += 1;
    let patchedNodeValue = false;
    let patchedSetAttr = false;

    if (state.trackingDepth === 1) {
      if (nodeValueTarget) {
        try {
          const { owner, desc } = nodeValueTarget;
          Object.defineProperty(owner, 'nodeValue', {
            configurable: true,
            enumerable: desc.enumerable,
            get: desc.get,
            set(val) {
              const prev = desc.get.call(this);
              const next = val === null || val === undefined ? '' : String(val);
              if (prev !== next) {
                recordTextMutation(this, prev, next);
              }
              return desc.set.call(this, val);
            },
          });
          patchedNodeValue = true;
        } catch (_) {}
      }
      if (origSetAttr && origGetAttr && origHasAttr) {
        try {
          Element.prototype.setAttribute = function (name, value) {
            const attr = String(name);
            const had = origHasAttr.call(this, attr);
            const prev = had ? origGetAttr.call(this, attr) : null;
            const next = String(value);
            if (!had || prev !== next) {
              recordAttrMutation(this, attr, had, prev, next);
            }
            return origSetAttr.call(this, name, value);
          };
          patchedSetAttr = true;
        } catch (_) {}
      }
    }

    try {
      return fn();
    } finally {
      state.trackingDepth -= 1;
      if (state.trackingDepth === 0) {
        if (patchedNodeValue && nodeValueTarget) {
          try {
            Object.defineProperty(nodeValueTarget.owner, 'nodeValue', nodeValueTarget.desc);
          } catch (_) {}
        }
        if (patchedSetAttr && origSetAttr) {
          try {
            Element.prototype.setAttribute = origSetAttr;
          } catch (_) {}
        }
      }
    }
  }

  const NativeMutationObserver = window.MutationObserver;
  function TrackedMutationObserver(callback) {
    const obs = new NativeMutationObserver(function (mutations, instance) {
      if (!state.active) return;
      withWriteTracking(function () {
        callback(mutations, instance);
      });
    });
    state.observers.push(obs);
    return obs;
  }
  if (NativeMutationObserver) {
    TrackedMutationObserver.prototype = NativeMutationObserver.prototype;
  }

  const nativeSetTimeout = window.setTimeout.bind(window);
  function trackedSetTimeout(fn, delay) {
    const args = Array.prototype.slice.call(arguments, 2);
    const id = nativeSetTimeout(function () {
      if (!state.active || typeof fn !== 'function') return;
      withWriteTracking(function () {
        fn.apply(window, args);
      });
    }, delay);
    state.timers.push(id);
    return id;
  }

  const nativeQueueMicrotask =
    typeof window.queueMicrotask === 'function'
      ? window.queueMicrotask.bind(window)
      : null;
  function trackedQueueMicrotask(fn) {
    if (!nativeQueueMicrotask) {
      return trackedSetTimeout(fn, 0);
    }
    return nativeQueueMicrotask(function () {
      if (!state.active || typeof fn !== 'function') return;
      withWriteTracking(fn);
    });
  }

  const nativeRaf =
    typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame.bind(window)
      : null;
  function trackedRequestAnimationFrame(fn) {
    if (!nativeRaf) {
      return trackedSetTimeout(fn, 16);
    }
    return nativeRaf(function (ts) {
      if (!state.active || typeof fn !== 'function') return;
      withWriteTracking(function () {
        fn(ts);
      });
    });
  }

  function installTrackedAddEventListener(target) {
    if (!target || typeof target.addEventListener !== 'function') return () => {};
    const origAdd = target.addEventListener;
    target.addEventListener = function (type, listener, options) {
      if (typeof listener !== 'function') {
        return origAdd.call(this, type, listener, options);
      }
      const wrapped = function () {
        if (!state.active) return;
        const self = this;
        const callArgs = arguments;
        withWriteTracking(function () {
          listener.apply(self, callArgs);
        });
      };
      state.listeners.push({ target: this, type, wrapped, options });
      return origAdd.call(this, type, wrapped, options);
    };
    return function restoreAdd() {
      target.addEventListener = origAdd;
    };
  }

  function restoreOriginalDom() {
    if (!state.active) return { restoredTexts: 0, restoredAttrs: 0 };
    state.active = false;

    for (let i = 0; i < state.observers.length; i++) {
      try { state.observers[i].disconnect(); } catch (_) {}
    }
    state.observers.length = 0;

    for (let i = 0; i < state.timers.length; i++) {
      try { clearTimeout(state.timers[i]); } catch (_) {}
    }
    state.timers.length = 0;

    for (let i = 0; i < state.listeners.length; i++) {
      const item = state.listeners[i];
      try { item.target.removeEventListener(item.type, item.wrapped, item.options); } catch (_) {}
    }
    state.listeners.length = 0;

    let restoredTexts = 0;
    for (let i = 0; i < state.textRefs.length; i++) {
      const node = state.textRefs[i].deref();
      if (!node) continue;
      const meta = state.textMeta.get(node);
      if (meta && node.nodeValue === meta.translated) {
        try {
          node.nodeValue = meta.original;
          restoredTexts += 1;
        } catch (_) {}
      }
    }
    state.textRefs.length = 0;

    let restoredAttrs = 0;
    for (let i = 0; i < state.attrRefs.length; i++) {
      const el = state.attrRefs[i].deref();
      if (!el) continue;
      const map = state.attrMeta.get(el);
      if (!map) continue;
      map.forEach((info, attrName) => {
        try {
          if (el.getAttribute(attrName) === info.translated) {
            if (info.hadOriginal && info.original !== null) {
              el.setAttribute(attrName, info.original);
            } else {
              el.removeAttribute(attrName);
            }
            restoredAttrs += 1;
          }
        } catch (_) {}
      });
    }
    state.attrRefs.length = 0;

    window.__agyDomTranslatorInitialized = false;
    delete window.__agyLgI18n;
    return { restoredTexts, restoredAttrs };
  }

  window.__agyLgI18n = {
    active: true,
    restore: restoreOriginalDom,
  };

  const restoreWinAdd = installTrackedAddEventListener(window);
  const restoreDocAdd = installTrackedAddEventListener(document);
  try {
    withWriteTracking(function () {
      (function (MutationObserver, setTimeout, queueMicrotask, requestAnimationFrame) {
${inlinedTranslator}
      })(
        NativeMutationObserver ? TrackedMutationObserver : window.MutationObserver,
        trackedSetTimeout,
        trackedQueueMicrotask,
        trackedRequestAnimationFrame
      );
    });
  } finally {
    restoreWinAdd();
    restoreDocAdd();
  }
})();
`;

  validateJsSyntax(wrappedBundle, 'bundle.iife.js');
  return wrappedBundle;
}

/**
 * Read cached dom-translator.js + dictionary.js, validate, and write offline bundle.iife.js atomically.
 */
export async function buildLocalizationBundle({
  translatorPath = DEFAULT_TRANSLATOR_PATH,
  dictionaryPath = DEFAULT_DICTIONARY_PATH,
  outputPath = DEFAULT_BUNDLE_PATH,
  minEntries = MIN_DICTIONARY_ENTRIES,
} = {}) {
  const [translatorSource, dictionarySource] = await Promise.all([
    fs.readFile(translatorPath, 'utf8'),
    fs.readFile(dictionaryPath, 'utf8'),
  ]);

  const { dictionary, coreWords, stats } = parseDictionarySource(dictionarySource, { minEntries });
  const bundleCode = assembleBundleCode(translatorSource, { dictionary, coreWords });

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const tempPath = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tempPath, bundleCode, 'utf8');
  await fs.rename(tempPath, outputPath);

  return {
    outputPath,
    byteLength: Buffer.byteLength(bundleCode, 'utf8'),
    stats,
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  buildLocalizationBundle()
    .then((result) => {
      console.log(
        `[i18n:build] Built offline bundle: ${result.outputPath} ` +
          `(${result.stats.dictionaryCount} phrases + ${result.stats.coreWordsCount} core words, ` +
          `${(result.byteLength / 1024).toFixed(1)} KB)`
      );
    })
    .catch((err) => {
      console.error(`[i18n:build] Failed: ${err.message}`);
      process.exitCode = 1;
    });
}
