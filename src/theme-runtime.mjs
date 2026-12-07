import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BUNDLE_PATH, buildLocalizationBundle } from './i18n/build-bundle.mjs';
import { buildControlPanelRuntimeSource } from './control-panel.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_CONFIG_PATH = path.join(PROJECT_ROOT, 'config.json');
export const DEFAULT_CSS_PATH = path.join(__dirname, 'liquid-glass.css');
export const DEFAULT_CONTROL_PANEL_PATH = path.join(__dirname, 'control-panel.mjs');

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: 1,
  enabled: true,
  localization: Object.freeze({
    enabled: true,
    autoSyncIntervalDays: 7,
  }),
  taskbarBadge: Object.freeze({
    enabled: true,
  }),
  imagePreview: Object.freeze({
    enabled: true,
    hdUploadMaxDim: 2560,
  }),
  glass: Object.freeze({
    theme: 'auto',
    blurPx: 26,
    saturation: 1.9,
    specularIntensity: 1.0,
    surfaceOpacityDark: 0.54,
    surfaceOpacityLight: 0.58,
    readingOpacityDark: 0.72,
    readingOpacityLight: 0.66,
    radiusPx: 22,
  }),
  background: Object.freeze({
    mode: 'ambient',
    imagePath: '',
    imagePathLight: '',
    imagePathDark: '',
    position: 'center center',
    blurPx: 0,
    grain: 0.022,
    dim: 0.14,
    veil: 0.24,
  }),
  layout: Object.freeze({
    contentMaxWidthPx: 0,
    zenMode: false,
  }),
  typography: Object.freeze({
    fontFamily: '',
    monoFontFamily: '',
    fontSizePx: 0,
  }),
});

const MIME_BY_EXT = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
});

const MAX_WALLPAPER_BYTES = 25 * 1024 * 1024;

function clampNumber(value, fallback, min, max) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeCssPosition(value) {
  if (typeof value !== 'string') return DEFAULT_CONFIG.background.position;
  const cleaned = value.replace(/[;{}<>\\'"`\r\n]/g, '').trim();
  return cleaned.length > 0 && cleaned.length <= 64
    ? cleaned
    : DEFAULT_CONFIG.background.position;
}

function sanitizeFontFamily(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[;{}<>`\r\n]/g, '').trim();
  return cleaned.slice(0, 160);
}

/**
 * Parse and clamp raw config object into a guaranteed safe runtime schema.
 */
export function normalizeConfig(raw = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const loc = src.localization && typeof src.localization === 'object' ? src.localization : {};
  const badge = src.taskbarBadge && typeof src.taskbarBadge === 'object' ? src.taskbarBadge : {};
  const imgPrev = src.imagePreview && typeof src.imagePreview === 'object' ? src.imagePreview : {};
  const glass = src.glass && typeof src.glass === 'object' ? src.glass : {};
  const bg = src.background && typeof src.background === 'object' ? src.background : {};
  const layout = src.layout && typeof src.layout === 'object' ? src.layout : {};
  const typo = src.typography && typeof src.typography === 'object' ? src.typography : {};

  const theme = ['auto', 'dark', 'light'].includes(glass.theme) ? glass.theme : 'auto';
  const bgMode = ['ambient', 'aurora-ribbons', 'image'].includes(bg.mode)
    ? bg.mode
    : 'ambient';

  const rawWidth = Number(layout.contentMaxWidthPx);
  const contentMaxWidthPx =
    Number.isFinite(rawWidth) && rawWidth > 0
      ? Math.round(clampNumber(rawWidth, 0, 720, 1600))
      : 0;

  const rawFontSize = Number(typo.fontSizePx);
  const fontSizePx =
    Number.isFinite(rawFontSize) && rawFontSize > 0
      ? Math.round(clampNumber(rawFontSize, 0, 12, 20))
      : 0;

  return {
    schemaVersion: 1,
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_CONFIG.enabled,
    localization: {
      enabled:
        typeof loc.enabled === 'boolean' ? loc.enabled : DEFAULT_CONFIG.localization.enabled,
      autoSyncIntervalDays: clampNumber(
        loc.autoSyncIntervalDays,
        DEFAULT_CONFIG.localization.autoSyncIntervalDays,
        0,
        365
      ),
    },
    taskbarBadge: {
      enabled:
        typeof badge.enabled === 'boolean' ? badge.enabled : DEFAULT_CONFIG.taskbarBadge.enabled,
    },
    imagePreview: {
      enabled:
        typeof imgPrev.enabled === 'boolean'
          ? imgPrev.enabled
          : DEFAULT_CONFIG.imagePreview.enabled,
      hdUploadMaxDim: clampNumber(
        imgPrev.hdUploadMaxDim,
        DEFAULT_CONFIG.imagePreview.hdUploadMaxDim,
        1024,
        4096
      ),
    },
    glass: {
      theme,
      blurPx: clampNumber(glass.blurPx, DEFAULT_CONFIG.glass.blurPx, 0, 64),
      saturation: clampNumber(glass.saturation, DEFAULT_CONFIG.glass.saturation, 0.5, 3.0),
      specularIntensity: clampNumber(
        glass.specularIntensity,
        DEFAULT_CONFIG.glass.specularIntensity,
        0,
        2.5
      ),
      surfaceOpacityDark: clampNumber(
        glass.surfaceOpacityDark,
        DEFAULT_CONFIG.glass.surfaceOpacityDark,
        0.1,
        0.98
      ),
      surfaceOpacityLight: clampNumber(
        glass.surfaceOpacityLight,
        DEFAULT_CONFIG.glass.surfaceOpacityLight,
        0.1,
        0.98
      ),
      readingOpacityDark: clampNumber(
        glass.readingOpacityDark,
        DEFAULT_CONFIG.glass.readingOpacityDark,
        0.3,
        1.0
      ),
      readingOpacityLight: clampNumber(
        glass.readingOpacityLight,
        DEFAULT_CONFIG.glass.readingOpacityLight,
        0.3,
        1.0
      ),
      radiusPx: clampNumber(glass.radiusPx, DEFAULT_CONFIG.glass.radiusPx, 0, 36),
    },
    background: {
      mode: bgMode,
      imagePath: typeof bg.imagePath === 'string' ? bg.imagePath.trim() : '',
      imagePathLight: typeof bg.imagePathLight === 'string' ? bg.imagePathLight.trim() : '',
      imagePathDark: typeof bg.imagePathDark === 'string' ? bg.imagePathDark.trim() : '',
      position: sanitizeCssPosition(bg.position),
      blurPx: clampNumber(bg.blurPx, DEFAULT_CONFIG.background.blurPx, 0, 40),
      grain: clampNumber(bg.grain, DEFAULT_CONFIG.background.grain, 0, 0.12),
      dim: clampNumber(bg.dim, DEFAULT_CONFIG.background.dim, 0, 0.95),
      veil: clampNumber(bg.veil, DEFAULT_CONFIG.background.veil, 0, 0.95),
    },
    layout: {
      contentMaxWidthPx,
      zenMode:
        typeof layout.zenMode === 'boolean' ? layout.zenMode : DEFAULT_CONFIG.layout.zenMode,
    },
    typography: {
      fontFamily: sanitizeFontFamily(typo.fontFamily),
      monoFontFamily: sanitizeFontFamily(typo.monoFontFamily),
      fontSizePx,
    },
  };
}

/**
 * Safely deep-merge an incoming partial patch (e.g. from the Alt+G Control Panel)
 * onto an existing config and clamp/sanitize through normalizeConfig().
 */
export function mergeConfigPatch(currentConfig = {}, patch = {}) {
  const base = normalizeConfig(currentConfig);
  const src = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const mergeObj = (a, b) =>
    b && typeof b === 'object' && !Array.isArray(b) ? { ...a, ...b } : a;

  return normalizeConfig({
    ...base,
    enabled: typeof src.enabled === 'boolean' ? src.enabled : base.enabled,
    localization: mergeObj(base.localization, src.localization),
    taskbarBadge: mergeObj(base.taskbarBadge, src.taskbarBadge),
    imagePreview: mergeObj(base.imagePreview, src.imagePreview),
    glass: mergeObj(base.glass, src.glass),
    background: mergeObj(base.background, src.background),
    layout: mergeObj(base.layout, src.layout),
    typography: mergeObj(base.typography, src.typography),
  });
}

/**
 * List available wallpaper image files under assets/backgrounds/ as POSIX relative paths.
 */
export async function listAvailableWallpapers(projectRoot = PROJECT_ROOT) {
  const bgDir = path.join(projectRoot, 'assets', 'backgrounds');
  try {
    const entries = await fs.readdir(bgDir, { withFileTypes: true });
    return entries
      .filter((ent) => ent.isFile() && Boolean(MIME_BY_EXT[path.extname(ent.name).toLowerCase()]))
      .map((ent) => `assets/backgrounds/${ent.name}`)
      .sort((a, b) => a.localeCompare(b));
  } catch (_) {
    return [];
  }
}

/**
 * Load and normalize config.json from disk.
 */
export async function loadConfig(configPath = DEFAULT_CONFIG_PATH) {
  const rawText = await fs.readFile(configPath, 'utf8');
  const parsed = JSON.parse(rawText);
  return normalizeConfig(parsed);
}

async function readSingleImageAsDataUrl(rawPath, projectRoot) {
  if (!rawPath) return { dataUrl: null, warning: null };

  const candidatePath = path.isAbsolute(rawPath)
    ? rawPath
    : path.resolve(projectRoot, rawPath);

  const ext = path.extname(candidatePath).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    return {
      dataUrl: null,
      warning: `Unsupported wallpaper extension "${ext}" (${candidatePath})`,
    };
  }

  try {
    const stat = await fs.stat(candidatePath);
    if (!stat.isFile()) {
      return { dataUrl: null, warning: `Wallpaper path is not a file (${candidatePath})` };
    }
    if (stat.size > MAX_WALLPAPER_BYTES) {
      return { dataUrl: null, warning: `Wallpaper exceeds 25MB safety cap (${candidatePath})` };
    }
    const buf = await fs.readFile(candidatePath);
    return {
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      warning: null,
    };
  } catch (err) {
    return {
      dataUrl: null,
      warning: `Wallpaper unreadable (${candidatePath}: ${err.message})`,
    };
  }
}

/**
 * Convert configured single or dual-mode (Light/Dark) wallpaper images into CSP-safe data URLs.
 * Gracefully falls back to aurora-ribbons/ambient if paths are empty or unreadable.
 */
export async function resolveBackgroundAsset(config, projectRoot = PROJECT_ROOT) {
  if (config.background.mode !== 'image') {
    return {
      effectiveMode: config.background.mode,
      dataUrl: null,
      dataUrlLight: null,
      dataUrlDark: null,
      warning: null,
    };
  }

  const lightPath = config.background.imagePathLight || config.background.imagePath;
  const darkPath = config.background.imagePathDark || config.background.imagePath || lightPath;
  const resolvedLightPath = lightPath || darkPath;

  if (!resolvedLightPath && !darkPath) {
    return {
      effectiveMode: 'aurora-ribbons',
      dataUrl: null,
      dataUrlLight: null,
      dataUrlDark: null,
      warning: null,
    };
  }

  const [lightRes, darkRes] = await Promise.all([
    readSingleImageAsDataUrl(resolvedLightPath, projectRoot),
    darkPath === resolvedLightPath
      ? Promise.resolve(null)
      : readSingleImageAsDataUrl(darkPath, projectRoot),
  ]);

  const effectiveLight = lightRes.dataUrl;
  const effectiveDark = darkRes ? darkRes.dataUrl || effectiveLight : effectiveLight;
  const finalLight = effectiveLight || effectiveDark;

  const warnings = [lightRes.warning, darkRes && darkRes.warning].filter(Boolean);
  if (!finalLight && !effectiveDark) {
    return {
      effectiveMode: 'aurora-ribbons',
      dataUrl: null,
      dataUrlLight: null,
      dataUrlDark: null,
      warning: `${warnings.join('; ')}; falling back to aurora-ribbons.`,
    };
  }

  return {
    effectiveMode: 'image',
    dataUrl: finalLight,
    dataUrlLight: finalLight,
    dataUrlDark: effectiveDark || finalLight,
    warning: warnings.length > 0 ? warnings.join('; ') : null,
  };
}

/**
 * Generate the dynamic CSS variable block derived from config.json.
 */
export function buildDynamicVarsCss(config) {
  const g = config.glass;
  const b = config.background;
  const l = config.layout || DEFAULT_CONFIG.layout;
  const t = config.typography || DEFAULT_CONFIG.typography;

  const lines = [
    ':root, html[data-agy-lg-active="true"] {',
    `  --agy-lg-blur: ${g.blurPx}px;`,
    `  --agy-lg-sat: ${g.saturation};`,
    `  --agy-lg-specular-scale: ${g.specularIntensity};`,
    `  --agy-lg-surface-alpha-dark: ${g.surfaceOpacityDark};`,
    `  --agy-lg-surface-alpha-light: ${g.surfaceOpacityLight};`,
    `  --agy-lg-reading-alpha-dark: ${g.readingOpacityDark};`,
    `  --agy-lg-reading-alpha-light: ${g.readingOpacityLight};`,
    `  --agy-lg-radius: ${g.radiusPx}px;`,
    `  --agy-lg-bg-position: ${b.position};`,
    `  --agy-lg-bg-blur: ${b.blurPx}px;`,
    `  --agy-lg-bg-grain: ${b.grain};`,
    `  --agy-lg-bg-dim: ${b.dim};`,
    `  --agy-lg-bg-veil: ${b.veil};`,
  ];
  if (l.contentMaxWidthPx > 0) {
    lines.push(`  --agy-lg-content-max-width: ${l.contentMaxWidthPx}px;`);
  }
  if (t.fontFamily) {
    lines.push(`  --agy-lg-font-family: ${t.fontFamily};`);
  }
  if (t.monoFontFamily) {
    lines.push(`  --agy-lg-mono-font-family: ${t.monoFontFamily};`);
  }
  if (t.fontSizePx > 0) {
    lines.push(`  --agy-lg-font-size: ${t.fontSizePx}px;`);
  }
  lines.push('}');
  return lines.join('\n');
}

function toSafeJsLiteral(value) {
  return JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Compute SHA-256 fingerprint for hot-reload change detection across config, CSS, wallpaper, and i18n bundle.
 */
export async function computeHotReloadFingerprint({
  configPath = DEFAULT_CONFIG_PATH,
  cssPath = DEFAULT_CSS_PATH,
  bundlePath = DEFAULT_BUNDLE_PATH,
  projectRoot = PROJECT_ROOT,
} = {}) {
  const hash = crypto.createHash('sha256');
  const configRaw = await fs.readFile(configPath, 'utf8');
  const cssRaw = await fs.readFile(cssPath, 'utf8');
  hash.update('config:\n').update(configRaw).update('\ncss:\n').update(cssRaw);

  try {
    const cfg = normalizeConfig(JSON.parse(configRaw));
    if (cfg.background.mode === 'image') {
      const candidates = [
        cfg.background.imagePath,
        cfg.background.imagePathLight,
        cfg.background.imagePathDark,
      ].filter(Boolean);
      for (const rel of candidates) {
        const imgPath = path.isAbsolute(rel) ? rel : path.resolve(projectRoot, rel);
        try {
          const st = await fs.stat(imgPath);
          hash.update(`\nimg:${imgPath}:${st.size}:${st.mtimeMs}`);
        } catch (_) {}
      }
    }
  } catch (_) {}

  try {
    const bst = await fs.stat(bundlePath);
    hash.update(`\nbundle:${bst.size}:${bst.mtimeMs}`);
  } catch (_) {}

  try {
    const pst = await fs.stat(DEFAULT_CONTROL_PANEL_PATH);
    hash.update(`\npanel:${pst.size}:${pst.mtimeMs}`);
  } catch (_) {}

  try {
    const wps = await listAvailableWallpapers(projectRoot);
    hash.update(`\nwallpapers:${wps.join('|')}`);
  } catch (_) {}

  return hash.digest('hex');
}

/**
 * Load offline i18n bundle from disk (building it automatically from cached sources if needed).
 */
export async function loadOfflineI18nBundle(bundlePath = DEFAULT_BUNDLE_PATH) {
  try {
    return await fs.readFile(bundlePath, 'utf8');
  } catch (_) {
    await buildLocalizationBundle({ outputPath: bundlePath });
    return await fs.readFile(bundlePath, 'utf8');
  }
}

/**
 * Assemble an idempotent CDP Runtime.evaluate expression for target injection or hot-reload.
 * - targetRole === 'workbench': injects/updates Liquid Glass theme + localization
 * - targetRole === 'plugin': injects/updates localization only (never injects root wallpaper into plugin frames)
 */
export function buildInjectionExpression({
  config,
  cssText = '',
  effectiveBgMode = 'ambient',
  backgroundDataUrl = null,
  backgroundDataUrlLight = null,
  backgroundDataUrlDark = null,
  i18nBundleCode = '',
  availableWallpapers = [],
  targetRole = 'workbench',
}) {
  const normalized = normalizeConfig(config);
  const varsCss = buildDynamicVarsCss(normalized);
  const resolvedLightUrl = backgroundDataUrlLight || backgroundDataUrl || null;
  const resolvedDarkUrl = backgroundDataUrlDark || backgroundDataUrl || resolvedLightUrl || null;

  const payloadLiteral = toSafeJsLiteral({
    themeEnabled: targetRole === 'workbench' ? Boolean(normalized.enabled) : false,
    localizationEnabled: Boolean(normalized.localization.enabled),
    taskbarBadgeEnabled:
      targetRole === 'workbench' ? Boolean(normalized.taskbarBadge.enabled) : false,
    imagePreviewEnabled:
      targetRole === 'workbench' ? Boolean(normalized.imagePreview.enabled) : false,
    hdUploadMaxDim: normalized.imagePreview.hdUploadMaxDim,
    themePreference: normalized.glass.theme,
    effectiveBgMode,
    lightDataUrl:
      targetRole === 'workbench' && normalized.enabled && effectiveBgMode === 'image'
        ? resolvedLightUrl
        : null,
    darkDataUrl:
      targetRole === 'workbench' && normalized.enabled && effectiveBgMode === 'image'
        ? resolvedDarkUrl
        : null,
    cssText: targetRole === 'workbench' && normalized.enabled ? cssText : '',
    varsCss: targetRole === 'workbench' && normalized.enabled ? varsCss : '',
    currentConfig: targetRole === 'workbench' ? normalized : null,
    availableWallpapers: targetRole === 'workbench' ? availableWallpapers : [],
    targetRole,
  });

  const shouldEmbedI18n = Boolean(normalized.localization.enabled && i18nBundleCode);
  const i18nRunnerSource = shouldEmbedI18n
    ? `function runOfflineLocalizationBundle() {\n${i18nBundleCode}\n}`
    : 'function runOfflineLocalizationBundle() {}';
  const controlPanelSource =
    targetRole === 'workbench'
      ? buildControlPanelRuntimeSource()
      : 'function mountOrUpdateControlPanel() { return null; } function teardownControlPanel() {}';

  return `(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, reason: 'no-dom' };
  }

  const payload = ${payloadLiteral};
  ${i18nRunnerSource}
  ${controlPanelSource}

  function detectHostColorMode(preference) {
    if (preference === 'dark' || preference === 'light') return preference;
    const docEl = document.documentElement;
    const body = document.body;
    const checkAttrs = [docEl, body].filter(Boolean);

    for (let i = 0; i < checkAttrs.length; i++) {
      const el = checkAttrs[i];
      const cls = el.classList;
      if (cls) {
        if (cls.contains('light') || cls.contains('vscode-light') || cls.contains('theme-light')) return 'light';
        if (cls.contains('dark') || cls.contains('vscode-dark') || cls.contains('theme-dark')) return 'dark';
      }
      const dataTheme = (
        el.getAttribute('data-agy-theme') ||
        el.getAttribute('data-theme') ||
        el.getAttribute('data-color-mode') ||
        el.getAttribute('data-color-scheme') ||
        ''
      ).toLowerCase();
      if (dataTheme.includes('light')) return 'light';
      if (dataTheme.includes('dark')) return 'dark';
    }

    try {
      const cs = getComputedStyle(docEl).colorScheme || '';
      if (cs.includes('light') && !cs.includes('dark')) return 'light';
      if (cs.includes('dark') && !cs.includes('light')) return 'dark';
    } catch (_) {}

    if (typeof window.matchMedia === 'function') {
      try {
        return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      } catch (_) {}
    }
    return 'dark';
  }

  function upsertStyleTag(id, content) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      el.setAttribute('data-agy-lg', 'true');
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== content) {
      el.textContent = content;
    }
    return el;
  }

  function teardownThemeLayer() {
    if (window.__agyLgThemeRuntime && typeof window.__agyLgThemeRuntime.dispose === 'function') {
      try { window.__agyLgThemeRuntime.dispose(); } catch (_) {}
    }
    delete window.__agyLgThemeRuntime;

    ['agy-lg-style', 'agy-lg-vars', 'agy-lg-backdrop'].forEach(function (id) {
      const node = document.getElementById(id);
      if (node && node.parentNode) node.parentNode.removeChild(node);
    });

    if (document.documentElement) {
      document.documentElement.removeAttribute('data-agy-lg-active');
      document.documentElement.removeAttribute('data-agy-lg-mode');
    }
  }

  function mountOrUpdateThemeLayer() {
    upsertStyleTag('agy-lg-style', payload.cssText);
    upsertStyleTag('agy-lg-vars', payload.varsCss);

    const ensureBackdrop = function () {
      if (!document.body) return null;
      let backdrop = document.getElementById('agy-lg-backdrop');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'agy-lg-backdrop';
        backdrop.setAttribute('aria-hidden', 'true');
        document.body.insertBefore(backdrop, document.body.firstChild);
      } else if (document.body.firstChild !== backdrop) {
        document.body.insertBefore(backdrop, document.body.firstChild);
      }
      backdrop.setAttribute('data-bg-mode', payload.effectiveBgMode);

      // Remove any legacy single-layer image element if upgrading from v1.2.x
      const legacyPhoto = document.getElementById('agy-lg-backdrop-photo');
      if (legacyPhoto && legacyPhoto.parentNode) legacyPhoto.parentNode.removeChild(legacyPhoto);

      const ensurePhotoLayer = function (id, defaultActive) {
        let img = document.getElementById(id);
        if (!img || img.tagName !== 'IMG') {
          if (img && img.parentNode) img.parentNode.removeChild(img);
          img = document.createElement('img');
          img.id = id;
          img.setAttribute('class', 'agy-lg-backdrop-photo');
          img.setAttribute('alt', '');
          img.setAttribute('decoding', 'async');
          img.setAttribute('data-layer-active', defaultActive ? 'true' : 'false');
          backdrop.appendChild(img);
        }
        return img;
      };

      if (payload.effectiveBgMode === 'image') {
        ensurePhotoLayer('agy-lg-backdrop-photo-a', true);
        ensurePhotoLayer('agy-lg-backdrop-photo-b', false);
      } else {
        ['agy-lg-backdrop-photo-a', 'agy-lg-backdrop-photo-b'].forEach(function (id) {
          const n = document.getElementById(id);
          if (n && n.parentNode) n.parentNode.removeChild(n);
        });
      }
      return backdrop;
    };

    if (document.body) {
      ensureBackdrop();
    } else {
      document.addEventListener('DOMContentLoaded', ensureBackdrop, { once: true });
    }

    let bgCrossFadeSeq = 0;

    const applyWallpaperCrossFade = function (wantedUrl) {
      if (!wantedUrl) return;
      const photoA = document.getElementById('agy-lg-backdrop-photo-a');
      const photoB = document.getElementById('agy-lg-backdrop-photo-b');
      if (!photoA || !photoB) return;

      const activeLayer = photoB.getAttribute('data-layer-active') === 'true' ? photoB : photoA;
      const standbyLayer = activeLayer === photoA ? photoB : photoA;

      if (activeLayer.getAttribute('src') === wantedUrl) {
        return;
      }

      // First-time mount (active layer empty): paint immediately without waiting
      if (!activeLayer.getAttribute('src')) {
        activeLayer.setAttribute('src', wantedUrl);
        activeLayer.setAttribute('data-layer-active', 'true');
        standbyLayer.setAttribute('data-layer-active', 'false');
        return;
      }

      // Smooth 320ms dual-buffer cross-fade: preload on standby layer, then flip active flags
      const mySeq = ++bgCrossFadeSeq;
      const commitSwap = function () {
        if (mySeq !== bgCrossFadeSeq) return;
        standbyLayer.setAttribute('data-layer-active', 'true');
        activeLayer.setAttribute('data-layer-active', 'false');
      };

      if (standbyLayer.getAttribute('src') === wantedUrl) {
        commitSwap();
        return;
      }

      standbyLayer.setAttribute('src', wantedUrl);
      if (typeof standbyLayer.decode === 'function') {
        Promise.resolve(standbyLayer.decode()).then(commitSwap, commitSwap);
      } else if (typeof standbyLayer.addEventListener === 'function') {
        standbyLayer.addEventListener('load', commitSwap, { once: true });
        standbyLayer.addEventListener('error', commitSwap, { once: true });
      } else {
        commitSwap();
      }
    };

    const syncMode = function () {
      if (!document.documentElement) return 'dark';
      const rt = window.__agyLgThemeRuntime;
      const pref = rt ? rt.preference : payload.themePreference;
      const mode = detectHostColorMode(pref);
      if (document.documentElement.getAttribute('data-agy-lg-active') !== 'true') {
        document.documentElement.setAttribute('data-agy-lg-active', 'true');
      }
      if (document.documentElement.getAttribute('data-agy-lg-mode') !== mode) {
        document.documentElement.setAttribute('data-agy-lg-mode', mode);
      }
      if (rt) {
        const wantedUrl = mode === 'light' ? rt.lightBgSrc : rt.darkBgSrc;
        if (wantedUrl) {
          applyWallpaperCrossFade(wantedUrl);
        }
      }
      return mode;
    };

    let holeRaf = 0;
    let holeResizeObserver = null;
    let observedHoleNodes = [];

    const updateBrowserHoleCutout = function () {
      const backdrop = document.getElementById('agy-lg-backdrop');
      if (!backdrop || !document.body) return;

      const hasHole = document.body.getAttribute('data-has-browser-hole') === 'true';
      if (!hasHole) {
        if (backdrop.style.clipPath) backdrop.style.clipPath = '';
        if (holeResizeObserver && observedHoleNodes.length > 0) {
          holeResizeObserver.disconnect();
          observedHoleNodes = [];
        }
        return;
      }

      const candidates = Array.from(
        document.querySelectorAll('[data-browser-hole]:not([data-browser-hole="false"])')
      );
      const rects = [];
      for (let i = 0; i < candidates.length; i++) {
        const r = candidates[i].getBoundingClientRect();
        if (r.width >= 20 && r.height >= 20) {
          rects.push(r);
        }
      }

      if (holeResizeObserver) {
        const changed =
          candidates.length !== observedHoleNodes.length ||
          candidates.some(function (n, idx) { return n !== observedHoleNodes[idx]; });
        if (changed) {
          holeResizeObserver.disconnect();
          observedHoleNodes = candidates;
          candidates.forEach(function (n) {
            try { holeResizeObserver.observe(n); } catch (_) {}
          });
        }
      }

      if (rects.length === 0) {
        if (backdrop.style.clipPath) backdrop.style.clipPath = '';
        return;
      }

      // Cut out exact native Electron WebContentsView browser rectangle(s) via evenodd polygon
      // while keeping the wallpaper intact across Sidebar, Topbar, Center Chat & Browser Chrome!
      const vw = Math.max(window.innerWidth || 0, document.documentElement.clientWidth || 0);
      const vh = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0);
      const r0 = rects[0];
      const l = Math.max(0, Math.floor(r0.left));
      const t = Math.max(0, Math.floor(r0.top));
      const r = Math.min(vw, Math.ceil(r0.right));
      const b = Math.min(vh, Math.ceil(r0.bottom));
      const poly =
        'polygon(evenodd, 0px 0px, ' +
        vw + 'px 0px, ' +
        vw + 'px ' + vh + 'px, 0px ' + vh + 'px, 0px 0px, ' +
        l + 'px ' + t + 'px, ' +
        r + 'px ' + t + 'px, ' +
        r + 'px ' + b + 'px, ' +
        l + 'px ' + b + 'px, ' +
        l + 'px ' + t + 'px)';
      if (backdrop.style.clipPath !== poly) {
        backdrop.style.clipPath = poly;
      }
    };

    const scheduleHoleSync = function () {
      if (holeRaf) return;
      holeRaf = window.requestAnimationFrame(function () {
        holeRaf = 0;
        updateBrowserHoleCutout();
      });
    };

    if (window.__agyLgThemeRuntime && typeof window.__agyLgThemeRuntime.dispose === 'function') {
      try { window.__agyLgThemeRuntime.dispose(); } catch (_) {}
    }

    const mql = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: light)')
      : null;
    const onMediaChange = function () { syncMode(); };
    if (mql && typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onMediaChange);
    }

    if (typeof ResizeObserver === 'function') {
      holeResizeObserver = new ResizeObserver(scheduleHoleSync);
    }

    const attrObserver = new MutationObserver(function () {
      syncMode();
      scheduleHoleSync();
    });
    const obsOpts = {
      attributes: true,
      attributeFilter: [
        'class',
        'data-agy-theme',
        'data-theme',
        'data-color-mode',
        'data-color-scheme',
        'data-has-browser-hole',
        'style',
      ],
    };
    const domHoleObserver = new MutationObserver(function () {
      if (document.body && document.body.getAttribute('data-has-browser-hole') === 'true') {
        scheduleHoleSync();
      }
    });
    if (document.documentElement) attrObserver.observe(document.documentElement, obsOpts);
    if (document.body) {
      attrObserver.observe(document.body, obsOpts);
      domHoleObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-browser-hole', 'data-has-browser-hole'],
      });
    } else {
      document.addEventListener('DOMContentLoaded', function () {
        if (document.body && window.__agyLgThemeRuntime) {
          attrObserver.observe(document.body, obsOpts);
          domHoleObserver.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-browser-hole', 'data-has-browser-hole'],
          });
          syncMode();
          scheduleHoleSync();
        }
      }, { once: true });
    }
    window.addEventListener('resize', scheduleHoleSync);

    window.__agyLgThemeRuntime = {
      preference: payload.themePreference,
      lightBgSrc: payload.effectiveBgMode === 'image' ? payload.lightDataUrl : null,
      darkBgSrc: payload.effectiveBgMode === 'image' ? (payload.darkDataUrl || payload.lightDataUrl) : null,
      syncMode,
      updateBrowserHoleCutout,
      dispose() {
        try { attrObserver.disconnect(); } catch (_) {}
        try { domHoleObserver.disconnect(); } catch (_) {}
        if (holeResizeObserver) {
          try { holeResizeObserver.disconnect(); } catch (_) {}
        }
        if (holeRaf) {
          try { window.cancelAnimationFrame(holeRaf); } catch (_) {}
          holeRaf = 0;
        }
        window.removeEventListener('resize', scheduleHoleSync);
        if (mql && typeof mql.removeEventListener === 'function') {
          try { mql.removeEventListener('change', onMediaChange); } catch (_) {}
        }
      },
    };

    updateBrowserHoleCutout();
    return syncMode();
  }

  function teardownTaskbarBadge() {
    if (window.__agyLgTaskBadge && typeof window.__agyLgTaskBadge.dispose === 'function') {
      try { window.__agyLgTaskBadge.dispose(); } catch (_) {}
    }
    delete window.__agyLgTaskBadge;
    if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
      try { Promise.resolve(navigator.clearAppBadge()).catch(function () {}); } catch (_) {}
    }
  }

  function mountOrUpdateTaskbarBadge() {
    if (window.__agyLgTaskBadge && typeof window.__agyLgTaskBadge.dispose === 'function') {
      try { window.__agyLgTaskBadge.dispose(); } catch (_) {}
    }

    const prevRunning = new Set();
    const bgFinished = new Set();
    let lastAppliedCount = -1;
    let rafId = 0;

    function applyBadgeCount(count) {
      if (count === lastAppliedCount) return;
      lastAppliedCount = count;
      if (typeof navigator === 'undefined') return;
      try {
        if (count > 0 && typeof navigator.setAppBadge === 'function') {
          Promise.resolve(navigator.setAppBadge(count)).catch(function () {});
        } else if (typeof navigator.clearAppBadge === 'function') {
          Promise.resolve(navigator.clearAppBadge()).catch(function () {});
        }
      } catch (_) {}
    }

    function syncBadge() {
      const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      const rows = typeof document.querySelectorAll === 'function'
        ? document.querySelectorAll('[data-testid="conversation-row-sidebar"]')
        : [];
      const currentRunning = new Set();
      const seenIds = new Set();
      const badgeIds = new Set();

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const cid = row.getAttribute('data-cascade-id') || ('row-' + i);
        seenIds.add(cid);
        const isSelected = row.getAttribute('data-selected') === 'true';
        const hasQ = typeof row.querySelector === 'function';
        const isRunning = hasQ && Boolean(
          row.querySelector('[data-testid="status-loading-spinner"], [data-testid="status-task-running"]')
        );
        const hasUnread = hasQ && Boolean(row.querySelector('[data-testid="status-unread-dot"]'));
        const hasAttention = hasQ && Boolean(row.querySelector('[data-testid="attention-dot"]'));

        if (isRunning) {
          currentRunning.add(cid);
          bgFinished.delete(cid);
        } else if (prevRunning.has(cid)) {
          // Transitioned from running -> finished/waiting while away or viewing another tab
          if (!hasFocus || !isSelected) {
            bgFinished.add(cid);
          }
        }

        if (isSelected && hasFocus) {
          bgFinished.delete(cid);
        }

        if (hasUnread) {
          badgeIds.add(cid);
        } else if (hasAttention && (!isSelected || !hasFocus)) {
          badgeIds.add(cid);
        }
      }

      prevRunning.clear();
      currentRunning.forEach(function (cid) { prevRunning.add(cid); });

      if (rows.length > 0) {
        Array.from(bgFinished).forEach(function (cid) {
          if (!seenIds.has(cid)) bgFinished.delete(cid);
        });
      }
      bgFinished.forEach(function (cid) { badgeIds.add(cid); });

      const count = badgeIds.size;
      applyBadgeCount(count);
      return {
        count,
        runningCount: currentRunning.size,
        badgeIds: Array.from(badgeIds),
      };
    }

    function scheduleSync() {
      if (rafId || typeof window.requestAnimationFrame !== 'function') {
        if (typeof window.requestAnimationFrame !== 'function') syncBadge();
        return;
      }
      rafId = window.requestAnimationFrame(function () {
        rafId = 0;
        syncBadge();
      });
    }

    function onFocusOrVisible() {
      if (!document.hidden && (typeof document.hasFocus !== 'function' || document.hasFocus())) {
        // Clear background-finished markers for the currently selected conversation immediately
        const selected = typeof document.querySelector === 'function'
          ? document.querySelector('[data-testid="conversation-row-sidebar"][data-selected="true"]')
          : null;
        const selId = selected ? selected.getAttribute('data-cascade-id') : null;
        if (selId) bgFinished.delete(selId);
      }
      scheduleSync();
    }

    const badgeObserver = typeof MutationObserver === 'function' ? new MutationObserver(scheduleSync) : null;
    const startObserving = function () {
      if (!badgeObserver) return;
      const target =
        (typeof document.querySelector === 'function' ? document.querySelector('[data-testid="sidebar-split"]') : null) ||
        document.body ||
        document.documentElement;
      if (target) {
        badgeObserver.observe(target, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-selected', 'data-testid'],
        });
      }
    };

    if (document.body) {
      startObserving();
    } else if (typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', startObserving, { once: true });
    }

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('focus', onFocusOrVisible);
    }
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onFocusOrVisible);
    }
    const pollTimer = typeof window.setInterval === 'function' ? window.setInterval(syncBadge, 2000) : null;

    window.__agyLgTaskBadge = {
      sync: syncBadge,
      getState: function () {
        return {
          count: lastAppliedCount < 0 ? 0 : lastAppliedCount,
          runningCount: prevRunning.size,
          bgFinishedCount: bgFinished.size,
        };
      },
      dispose: function () {
        if (badgeObserver) {
          try { badgeObserver.disconnect(); } catch (_) {}
        }
        if (rafId && typeof window.cancelAnimationFrame === 'function') {
          try { window.cancelAnimationFrame(rafId); } catch (_) {}
          rafId = 0;
        }
        if (pollTimer !== null && typeof window.clearInterval === 'function') {
          window.clearInterval(pollTimer);
        }
        if (typeof window.removeEventListener === 'function') {
          window.removeEventListener('focus', onFocusOrVisible);
        }
        if (typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', onFocusOrVisible);
        }
      },
    };

    return syncBadge();
  }

  function teardownImagePreviewFix() {
    if (window.__agyLgImagePreview && typeof window.__agyLgImagePreview.dispose === 'function') {
      try { window.__agyLgImagePreview.dispose(); } catch (_) {}
    }
    delete window.__agyLgImagePreview;
  }

  function mountOrUpdateImagePreviewFix(maxDim) {
    if (window.__agyLgImagePreview && typeof window.__agyLgImagePreview.dispose === 'function') {
      try { window.__agyLgImagePreview.dispose(); } catch (_) {}
    }

    const capDim = typeof maxDim === 'number' && maxDim > 1024 ? Math.round(maxDim) : 2560;
    let origDrawImage = null;
    let drawPatched = false;

    // 1. Preserve HD resolution (up to capDim, default 2560px) when Antigravity's upload pipeline
    //    downscales pasted/uploaded screenshots on a detached offscreen canvas to 1024px.
    //    Antigravity's own JPEG size-cap binary search still enforces <= 1.0MB automatically.
    if (typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype) {
      origDrawImage = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (img, dx, dy, dw, dh) {
        try {
          if (
            arguments.length === 5 &&
            dx === 0 &&
            dy === 0 &&
            this &&
            this.canvas &&
            !this.canvas.isConnected &&
            typeof HTMLImageElement !== 'undefined' &&
            img instanceof HTMLImageElement &&
            img.naturalWidth > 0 &&
            img.naturalHeight > 0
          ) {
            const natW = img.naturalWidth;
            const natH = img.naturalHeight;
            const natMax = Math.max(natW, natH);
            const dstMax = Math.round(Math.max(Number(dw) || 0, Number(dh) || 0));
            const canvasMatch =
              Math.abs(this.canvas.width - dw) <= 2 && Math.abs(this.canvas.height - dh) <= 2;
            const ratioDiff = Math.abs(dw / dh - natW / natH);
            if (dstMax === 1024 && natMax > 1024 && canvasMatch && ratioDiff < 0.04) {
              let targetW = natW;
              let targetH = natH;
              if (natMax > capDim) {
                const scale = capDim / natMax;
                targetW = Math.round(natW * scale);
                targetH = Math.round(natH * scale);
              }
              this.canvas.width = targetW;
              this.canvas.height = targetH;
              this.imageSmoothingEnabled = true;
              this.imageSmoothingQuality = 'high';
              return origDrawImage.call(this, img, 0, 0, targetW, targetH);
            }
          }
        } catch (_) {}
        return origDrawImage.apply(this, arguments);
      };
      drawPatched = true;
    }

    // 2. Eliminate Chromium GPU-layer blur on [data-testid="media-modal-image"] lightbox:
    //    - At 100% zoom (scale(1) translate(0px, 0px)), clear redundant transform so Chromium
    //      renders natively at HiDPI without blurry compositor texture scaling.
    //    - On HiDPI displays (dpr > 1), snap pixel-exact display when natural size fits viewport
    //      and snap pan coordinates to integer pixels during zoom.
    let imgRaf = 0;
    const sharpenModalImages = function () {
      if (typeof document.querySelectorAll !== 'function') return;
      const imgs = document.querySelectorAll('img[data-testid="media-modal-image"]');
      for (let i = 0; i < imgs.length; i++) {
        const el = imgs[i];
        const tr = (el.style && el.style.transform) || '';
        if (/^scale\(\s*1(?:\.0+)?\s*\)\s*translate\(\s*0(?:px)?\s*,\s*0(?:px)?\s*\)$/i.test(tr.trim())) {
          el.style.transform = 'none';
        } else {
          const m = tr.match(/^scale\(([^)]+)\)\s*translate\(([^,]+)px,\s*([^)]+)px\)$/i);
          if (m) {
            const z = Number(m[1]);
            const x = Number(m[2]);
            const y = Number(m[3]);
            if (Number.isFinite(z) && Number.isFinite(x) && Number.isFinite(y)) {
              const rx = Math.round(x);
              const ry = Math.round(y);
              if (rx !== x || ry !== y) {
                el.style.transform = 'scale(' + z + ') translate(' + rx + 'px, ' + ry + 'px)';
              }
            }
          }
        }
      }
    };

    const scheduleSharpen = function () {
      if (imgRaf || typeof window.requestAnimationFrame !== 'function') {
        if (typeof window.requestAnimationFrame !== 'function') sharpenModalImages();
        return;
      }
      imgRaf = window.requestAnimationFrame(function () {
        imgRaf = 0;
        sharpenModalImages();
      });
    };

    const imgObserver = typeof MutationObserver === 'function'
      ? new MutationObserver(scheduleSharpen)
      : null;
    if (imgObserver && document.body) {
      imgObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
      });
    }

    window.__agyLgImagePreview = {
      hdUploadMaxDim: capDim,
      sharpen: sharpenModalImages,
      dispose: function () {
        if (imgObserver) {
          try { imgObserver.disconnect(); } catch (_) {}
        }
        if (imgRaf && typeof window.cancelAnimationFrame === 'function') {
          try { window.cancelAnimationFrame(imgRaf); } catch (_) {}
          imgRaf = 0;
        }
        if (drawPatched && origDrawImage && typeof CanvasRenderingContext2D !== 'undefined') {
          try { CanvasRenderingContext2D.prototype.drawImage = origDrawImage; } catch (_) {}
          drawPatched = false;
        }
      },
    };

    sharpenModalImages();
    return { active: true, hdUploadMaxDim: capDim };
  }

  let activeMode = null;
  let badgeState = null;
  let imagePreviewState = null;
  let controlPanelState = null;
  if (payload.targetRole === 'workbench') {
    if (payload.themeEnabled) {
      activeMode = mountOrUpdateThemeLayer();
      controlPanelState = mountOrUpdateControlPanel(payload);
    } else {
      teardownControlPanel();
      teardownThemeLayer();
    }

    if (payload.taskbarBadgeEnabled) {
      badgeState = mountOrUpdateTaskbarBadge();
    } else {
      teardownTaskbarBadge();
    }

    if (payload.imagePreviewEnabled) {
      imagePreviewState = mountOrUpdateImagePreviewFix(payload.hdUploadMaxDim);
    } else {
      teardownImagePreviewFix();
    }
  }

  let i18nStatus = 'unchanged';
  if (payload.localizationEnabled) {
    runOfflineLocalizationBundle();
    i18nStatus = window.__agyLgI18n && window.__agyLgI18n.active ? 'active' : 'initialized';
  } else if (window.__agyLgI18n && typeof window.__agyLgI18n.restore === 'function') {
    window.__agyLgI18n.restore();
    i18nStatus = 'restored';
  }

  return {
    ok: true,
    targetRole: payload.targetRole,
    themeEnabled: payload.themeEnabled,
    mode: activeMode,
    bgMode: payload.effectiveBgMode,
    taskbarBadge: badgeState,
    imagePreview: imagePreviewState,
    controlPanel: controlPanelState,
    i18nStatus,
  };
})();`;
}

/**
 * Build an instant, zero-reload stock restoration expression that removes all injected
 * Liquid Glass DOM/CSS artifacts and rolls back localized text/attributes to native English.
 */
export function buildRestoreExpression() {
  return `(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, reason: 'no-dom' };
  }

  let removedNodes = 0;
  if (window.__agyLgThemeRuntime && typeof window.__agyLgThemeRuntime.dispose === 'function') {
    try { window.__agyLgThemeRuntime.dispose(); } catch (_) {}
  }
  delete window.__agyLgThemeRuntime;

  if (window.__agyLgTaskBadge && typeof window.__agyLgTaskBadge.dispose === 'function') {
    try { window.__agyLgTaskBadge.dispose(); } catch (_) {}
  }
  delete window.__agyLgTaskBadge;
  if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
    try { Promise.resolve(navigator.clearAppBadge()).catch(function () {}); } catch (_) {}
  }

  if (window.__agyLgImagePreview && typeof window.__agyLgImagePreview.dispose === 'function') {
    try { window.__agyLgImagePreview.dispose(); } catch (_) {}
  }
  delete window.__agyLgImagePreview;

  if (window.__agyLgControlPanel && typeof window.__agyLgControlPanel.dispose === 'function') {
    try { window.__agyLgControlPanel.dispose(); } catch (_) {}
  }
  delete window.__agyLgControlPanel;
  delete window.__agyLgPendingConfigPatch;
  delete window.__agyLgPatchSeqCounter;

  ['agy-lg-style', 'agy-lg-vars', 'agy-lg-backdrop', 'agy-lg-panel-backdrop', 'agy-lg-toast', 'agy-lg-zen-pill'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
      removedNodes += 1;
    }
  });

  if (document.documentElement) {
    [
      'data-agy-lg-active',
      'data-agy-lg-mode',
      'data-agy-lg-zen',
      'data-agy-lg-wide',
      'data-agy-lg-font',
      'data-agy-lg-mono',
      'data-agy-lg-fontsize',
    ].forEach(function (attr) {
      document.documentElement.removeAttribute(attr);
    });
    if (document.documentElement.style && typeof document.documentElement.style.removeProperty === 'function') {
      [
        '--agy-lg-content-max-width',
        '--agy-lg-font-family',
        '--agy-lg-mono-font-family',
        '--agy-lg-font-size',
        '--agy-lg-bg-dim',
        '--agy-lg-bg-veil',
        '--agy-lg-bg-blur',
        '--agy-lg-blur',
      ].forEach(function (prop) {
        document.documentElement.style.removeProperty(prop);
      });
    }
  }

  const tagged = document.querySelectorAll('[data-agy-lg-layer], [data-agy-lg-surface]');
  for (let i = 0; i < tagged.length; i++) {
    tagged[i].removeAttribute('data-agy-lg-layer');
    tagged[i].removeAttribute('data-agy-lg-surface');
  }

  let i18nResult = null;
  if (window.__agyLgI18n && typeof window.__agyLgI18n.restore === 'function') {
    try {
      i18nResult = window.__agyLgI18n.restore();
    } catch (err) {
      i18nResult = { error: String(err && err.message || err) };
    }
  }

  return {
    ok: true,
    removedNodes,
    i18n: i18nResult || { restoredTexts: 0, restoredAttrs: 0 },
  };
})();`;
}

/**
 * Build a strictly read-only DOM probe expression for Stage 2 (`node src/host.mjs --inspect-dom`).
 * Never mutates any DOM node, style, or global state.
 */
export function buildInspectDomExpression() {
  return `(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, reason: 'no-dom' };
  }

  function describeEl(el) {
    if (!el || el.nodeType !== 1) return null;
    const rect = el.getBoundingClientRect();
    const attrs = {};
    for (let i = 0; i < el.attributes.length; i++) {
      const a = el.attributes[i];
      if (
        a.name === 'id' ||
        a.name === 'role' ||
        a.name.startsWith('data-') ||
        a.name === 'aria-label'
      ) {
        attrs[a.name] = a.value.slice(0, 120);
      }
    }
    const cs = getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      classes: Array.from(el.classList || []).slice(0, 24),
      attrs,
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      computed: {
        position: cs.position,
        backgroundColor: cs.backgroundColor,
        backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
        zIndex: cs.zIndex,
      },
    };
  }

  function walkTree(el, depth, maxDepth) {
    const info = describeEl(el);
    if (!info) return null;
    if (depth < maxDepth && el.children && el.children.length > 0) {
      info.children = Array.from(el.children)
        .slice(0, 20)
        .map(function (c) { return walkTree(c, depth + 1, maxDepth); })
        .filter(Boolean);
    }
    return info;
  }

  const rootCustomProps = {};
  try {
    for (let s = 0; s < document.styleSheets.length; s++) {
      const sheet = document.styleSheets[s];
      let rules;
      try { rules = sheet.cssRules; } catch (_) { continue; }
      if (!rules) continue;
      for (let r = 0; r < rules.length; r++) {
        const rule = rules[r];
        if (rule.style && (rule.selectorText === ':root' || (rule.selectorText && rule.selectorText.includes('dark')))) {
          for (let i = 0; i < rule.style.length; i++) {
            const prop = rule.style[i];
            if (prop.startsWith('--') && Object.keys(rootCustomProps).length < 180) {
              rootCustomProps[prop] = getComputedStyle(document.documentElement).getPropertyValue(prop).trim().slice(0, 100);
            }
          }
        }
      }
    }
  } catch (_) {}

  const candidateSelectors = {
    sidebar: '[data-testid="sidebar-split"] [role="navigation"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"]',
    topbar: '[data-testid="title-menu-bar"], [data-main-content-header="true"], [data-testid="pane-titlebar-toolbar"]',
    composer: '.surface-composer, .surface-composer-card, [data-testid="agent-input-box"], [data-lexical-editor="true"]',
    rightPanel: '[data-side-panel-body], [data-side-panel-strip], [data-side-panel-focus-scope="true"], [data-testid="overview-panel-host"]',
    dialogs: '.surface-glass, [data-base-ui-portal] [role="dialog"], [data-base-ui-portal] [role="menu"], [data-base-ui-portal] [role="listbox"]',
    readingAndCode: '[data-main-content-body="true"], [data-tiling-pane], [data-markdown-root], [data-testid="user-message-bubble"], pre',
  };

  const candidates = {};
  Object.keys(candidateSelectors).forEach(function (key) {
    const nodes = document.querySelectorAll(candidateSelectors[key]);
    candidates[key] = Array.from(nodes).slice(0, 8).map(describeEl);
  });

  return {
    ok: true,
    sampledAt: new Date().toISOString(),
    url: location.href,
    title: document.title,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    documentElement: describeEl(document.documentElement),
    body: describeEl(document.body),
    rootCustomProps,
    shellTree: document.body ? walkTree(document.body, 0, 3) : null,
    candidates,
  };
})();`;
}

/**
 * Full helper to load disk artifacts and assemble workbench & plugin injection payloads.
 */
export async function prepareRuntimePayloads({
  configPath = DEFAULT_CONFIG_PATH,
  cssPath = DEFAULT_CSS_PATH,
  bundlePath = DEFAULT_BUNDLE_PATH,
  projectRoot = PROJECT_ROOT,
} = {}) {
  const [config, cssText, availableWallpapers] = await Promise.all([
    loadConfig(configPath),
    fs.readFile(cssPath, 'utf8'),
    listAvailableWallpapers(projectRoot),
  ]);

  const bgAsset = await resolveBackgroundAsset(config, projectRoot);
  const i18nBundleCode = config.localization.enabled
    ? await loadOfflineI18nBundle(bundlePath)
    : '';

  return {
    config,
    warning: bgAsset.warning,
    workbenchExpression: buildInjectionExpression({
      config,
      cssText,
      effectiveBgMode: bgAsset.effectiveMode,
      backgroundDataUrl: bgAsset.dataUrl,
      backgroundDataUrlLight: bgAsset.dataUrlLight,
      backgroundDataUrlDark: bgAsset.dataUrlDark,
      i18nBundleCode,
      availableWallpapers,
      targetRole: 'workbench',
    }),
    pluginExpression: buildInjectionExpression({
      config,
      cssText: '',
      effectiveBgMode: 'ambient',
      backgroundDataUrl: null,
      i18nBundleCode,
      targetRole: 'plugin',
    }),
  };
}
