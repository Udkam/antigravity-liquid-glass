/**
 * Returns browser-side source defining `mountOrUpdateControlPanel(payload)` and
 * `teardownControlPanel()` for the compact bottom-right Liquid Glass popover (Alt+G),
 * wallpaper hotkey cycling (Alt+[ / Alt+]), and Zen Focus Mode (Alt+Z).
 */
export function buildControlPanelRuntimeSource() {
  return `
  function teardownControlPanel() {
    if (window.__agyLgControlPanel && typeof window.__agyLgControlPanel.dispose === 'function') {
      try { window.__agyLgControlPanel.dispose(); } catch (_) {}
    }
    delete window.__agyLgControlPanel;
    delete window.__agyLgPendingConfigPatch;
    delete window.__agyLgPanelTab;
    ['agy-lg-panel-backdrop', 'agy-lg-toast', 'agy-lg-zen-pill'].forEach(function (id) {
      const node = document.getElementById(id);
      if (node && node.parentNode) node.parentNode.removeChild(node);
    });
    if (document.documentElement) {
      ['data-agy-lg-zen', 'data-agy-lg-wide', 'data-agy-lg-font', 'data-agy-lg-mono', 'data-agy-lg-fontsize'].forEach(function (a) {
        document.documentElement.removeAttribute(a);
      });
    }
  }

  function mountOrUpdateControlPanel(payload) {
    const wasOpen = Boolean(window.__agyLgControlPanel && window.__agyLgControlPanel.isOpen && window.__agyLgControlPanel.isOpen());
    if (window.__agyLgControlPanel && typeof window.__agyLgControlPanel.dispose === 'function') {
      try { window.__agyLgControlPanel.dispose(); } catch (_) {}
    }

    const staleToast = document.getElementById('agy-lg-toast');
    if (staleToast && staleToast.parentNode) staleToast.parentNode.removeChild(staleToast);

    const state = JSON.parse(JSON.stringify(payload.currentConfig || {}));
    state.glass = state.glass || {};
    state.background = state.background || {};
    state.layout = state.layout || {};
    state.typography = state.typography || {};
    state.localization = state.localization || {};
    state.taskbarBadge = state.taskbarBadge || {};
    state.imagePreview = state.imagePreview || {};
    const wallpapers = Array.isArray(payload.availableWallpapers) ? payload.availableWallpapers : [];
    let saveTimer = 0;
    let panelOpen = wasOpen;
    let activeTab = window.__agyLgPanelTab || 'bg';

    function setRootStyleProp(el, prop, val) {
      if (el && el.style && typeof el.style.setProperty === 'function') {
        el.style.setProperty(prop, val);
      }
    }
    function removeRootStyleProp(el, prop) {
      if (el && el.style && typeof el.style.removeProperty === 'function') {
        el.style.removeProperty(prop);
      }
    }

    function applyLayoutAndTypographyAttrs(cfg) {
      const docEl = document.documentElement;
      if (!docEl) return;
      const layout = cfg.layout || {};
      const typo = cfg.typography || {};
      if (layout.contentMaxWidthPx > 0) {
        docEl.setAttribute('data-agy-lg-wide', 'true');
        setRootStyleProp(docEl, '--agy-lg-content-max-width', layout.contentMaxWidthPx + 'px');
      } else {
        docEl.removeAttribute('data-agy-lg-wide');
        removeRootStyleProp(docEl, '--agy-lg-content-max-width');
      }
      if (layout.zenMode) {
        docEl.setAttribute('data-agy-lg-zen', 'true');
      } else {
        docEl.removeAttribute('data-agy-lg-zen');
      }
      if (typo.fontFamily) {
        docEl.setAttribute('data-agy-lg-font', 'custom');
        setRootStyleProp(docEl, '--agy-lg-font-family', typo.fontFamily);
      } else {
        docEl.removeAttribute('data-agy-lg-font');
        removeRootStyleProp(docEl, '--agy-lg-font-family');
      }
      if (typo.monoFontFamily) {
        docEl.setAttribute('data-agy-lg-mono', 'custom');
        setRootStyleProp(docEl, '--agy-lg-mono-font-family', typo.monoFontFamily);
      } else {
        docEl.removeAttribute('data-agy-lg-mono');
        removeRootStyleProp(docEl, '--agy-lg-mono-font-family');
      }
      if (typo.fontSizePx > 0) {
        docEl.setAttribute('data-agy-lg-fontsize', 'custom');
        setRootStyleProp(docEl, '--agy-lg-font-size', typo.fontSizePx + 'px');
      } else {
        docEl.removeAttribute('data-agy-lg-fontsize');
        removeRootStyleProp(docEl, '--agy-lg-font-size');
      }
    }

    applyLayoutAndTypographyAttrs(state);

    if (!document.body || typeof document.createElement !== 'function') {
      window.__agyLgControlPanel = {
        isOpen: function () { return false; },
        toggle: function () {},
        dispose: function () {},
      };
      return { mounted: false };
    }

    function deepMerge(target, src) {
      const out = Object.assign({}, target);
      Object.keys(src || {}).forEach(function (k) {
        const v = src[k];
        if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') {
          out[k] = deepMerge(out[k], v);
        } else {
          out[k] = v;
        }
      });
      return out;
    }

    function enqueueConfigSave(patch, immediate) {
      const commit = function () {
        saveTimer = 0;
        const nextSeq = (window.__agyLgPatchSeqCounter || 0) + 1;
        window.__agyLgPatchSeqCounter = nextSeq;
        const merged = window.__agyLgPendingConfigPatch && window.__agyLgPendingConfigPatch.patch
          ? deepMerge(window.__agyLgPendingConfigPatch.patch, patch)
          : patch;
        window.__agyLgPendingConfigPatch = {
          seq: nextSeq,
          updatedAt: Date.now(),
          patch: merged,
        };
      };
      if (saveTimer) window.clearTimeout(saveTimer);
      if (immediate) commit();
      else saveTimer = window.setTimeout(commit, 220);
    }

    function getActiveMode() {
      return (document.documentElement && document.documentElement.getAttribute('data-agy-lg-mode')) || 'dark';
    }

    function formatWallpaperLabel(relPath) {
      const base = String(relPath || '').replace(/\\\\/g, '/').split('/').pop() || relPath;
      return base.replace(/\\.(jpe?g|png|webp|avif|gif)$/i, '');
    }

    function cycleWallpaper(delta) {
      if (!wallpapers.length) return;
      const mode = getActiveMode();
      const field = mode === 'light' ? 'imagePathLight' : 'imagePathDark';
      const cur = (state.background && (state.background[field] || state.background.imagePath)) || '';
      const normCur = cur.replace(/\\\\/g, '/').toLowerCase();
      let idx = wallpapers.findIndex(function (w) { return w.toLowerCase() === normCur; });
      if (idx < 0) idx = delta > 0 ? 0 : wallpapers.length - 1;
      else idx = (idx + delta + wallpapers.length) % wallpapers.length;
      const nextRel = wallpapers[idx];
      if (!state.background) state.background = {};
      state.background.mode = 'image';
      state.background[field] = nextRel;
      const bgPatch = { mode: 'image' };
      bgPatch[field] = nextRel;
      enqueueConfigSave({ background: bgPatch }, true);
      const sel = document.getElementById('agy-lg-p-wp-select');
      if (sel) sel.value = nextRel;
    }

    function toggleZenMode(explicitVal) {
      if (!state.layout) state.layout = {};
      const next = typeof explicitVal === 'boolean' ? explicitVal : !state.layout.zenMode;
      state.layout.zenMode = next;
      applyLayoutAndTypographyAttrs(state);
      enqueueConfigSave({ layout: { zenMode: next } }, true);
      const cb = document.getElementById('agy-lg-p-zen');
      if (cb) cb.checked = next;
    }

    // Subtle top-right exit capsule for Zen Mode
    let zenPill = document.getElementById('agy-lg-zen-pill');
    if (!zenPill) {
      zenPill = document.createElement('button');
      zenPill.id = 'agy-lg-zen-pill';
      zenPill.type = 'button';
      zenPill.textContent = '退出专注 (Alt+Z)';
      document.body.appendChild(zenPill);
    }
    zenPill.onclick = function () { toggleZenMode(false); };

    // Compact bottom-right popover container (pointer-events: none wrapper so scrolling chat still works!)
    let backdrop = document.getElementById('agy-lg-panel-backdrop');
    if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    backdrop = document.createElement('div');
    backdrop.id = 'agy-lg-panel-backdrop';
    backdrop.setAttribute('data-open', panelOpen ? 'true' : 'false');

    const panel = document.createElement('div');
    panel.id = 'agy-lg-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Liquid Glass 快捷面板');

    const mode = getActiveMode();
    const isLight = mode === 'light';
    const wpField = isLight ? 'imagePathLight' : 'imagePathDark';
    const curWp = (state.background && (state.background[wpField] || state.background.imagePath)) || '';
    const normCurWp = curWp.replace(/\\\\/g, '/').toLowerCase();
    const wpMatched = wallpapers.some(function (w) { return w.toLowerCase() === normCurWp; });
    const wpBaseOptions = wallpapers.map(function (w) {
      const label = formatWallpaperLabel(w);
      const selected = w.toLowerCase() === normCurWp ? ' selected' : '';
      return '<option value="' + w.replace(/"/g, '&quot;') + '"' + selected + '>' + label + '</option>';
    });
    if (curWp && !wpMatched) {
      wpBaseOptions.unshift('<option value="' + curWp.replace(/"/g, '&quot;') + '" selected>本地 · ' + formatWallpaperLabel(curWp) + '</option>');
    }
    const wpOptions = wpBaseOptions.join('');

    const curWidth = (state.layout && state.layout.contentMaxWidthPx) || 0;
    const curFont = (state.typography && state.typography.fontFamily) || '';
    const curMono = (state.typography && state.typography.monoFontFamily) || '';
    const curFontSize = (state.typography && state.typography.fontSizePx) || 0;

    const fontPresets = [
      ['', '跟随原生'],
      ['"HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif', 'HarmonyOS Sans'],
      ['"MiSans", "Microsoft YaHei UI", sans-serif', 'MiSans'],
      ['"LXGW WenKai", "KaiTi", serif', '霞鹜文楷'],
      ['"Microsoft YaHei UI", "Segoe UI", sans-serif', '微软雅黑 UI'],
      ['"PingFang SC", "Segoe UI", sans-serif', '苹方 / PingFang'],
    ];
    const monoPresets = [
      ['', '跟随原生'],
      ['"JetBrains Mono", "Cascadia Code", Consolas, monospace', 'JetBrains Mono'],
      ['"Maple Mono", "JetBrains Mono", Consolas, monospace', 'Maple Mono'],
      ['"Cascadia Code", Consolas, monospace', 'Cascadia Code'],
      ['"Fira Code", Consolas, monospace', 'Fira Code'],
      ['Consolas, monospace', 'Consolas'],
    ];

    function buildOptions(presets, current) {
      const hasExact = presets.some(function (p) { return p[0] === current; });
      const list = hasExact || !current ? presets : presets.concat([[current, current]]);
      return list.map(function (p) {
        const sel = p[0] === current ? ' selected' : '';
        return '<option value="' + p[0].replace(/"/g, '&quot;') + '"' + sel + '>' + p[1] + '</option>';
      }).join('');
    }

    function renderSwitch(id, label, hint, checked) {
      return [
        '<label class="agy-p-toggle" for="' + id + '">',
        '  <span class="agy-p-toggle-label">' + label + (hint ? '<span class="agy-p-hint">' + hint + '</span>' : '') + '</span>',
        '  <span class="agy-p-switch">',
        '    <input type="checkbox" id="' + id + '"' + (checked ? ' checked' : '') + '>',
        '    <span class="agy-p-switch-track"></span>',
        '  </span>',
        '</label>',
      ].join('');
    }

    function sliderPct(val, min, max) {
      const r = (Number(val) - min) / (max - min || 1);
      return Math.max(0, Math.min(100, Math.round(r * 100))) + '%';
    }

    const iconClose = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    const iconPrev = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
    const iconNext = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
    const iconFolder = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>';
    const iconReset = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';

    const toneVal = isLight ? state.background.veil : state.background.dim;
    const fsVal = curFontSize >= 13 ? curFontSize : 12;

    panel.innerHTML = [
      '<div class="agy-p-head">',
      '  <div class="agy-p-tabs" role="tablist">',
      '    <button type="button" class="agy-p-tab" data-tab="bg" data-active="' + (activeTab === 'bg') + '">壁纸</button>',
      '    <button type="button" class="agy-p-tab" data-tab="read" data-active="' + (activeTab === 'read') + '">阅读</button>',
      '    <button type="button" class="agy-p-tab" data-tab="more" data-active="' + (activeTab === 'more') + '">更多</button>',
      '  </div>',
      '  <button type="button" class="agy-p-close" id="agy-lg-p-close" title="关闭 (Esc)">' + iconClose + '</button>',
      '</div>',

      // Tab 1: 壁纸与光学
      '<div class="agy-p-pane" data-pane="bg" data-active="' + (activeTab === 'bg') + '">',
      '  <div class="agy-p-wp-bar">',
      '    <select id="agy-lg-p-wp-select" class="agy-p-select">' + (wpOptions || '<option value="">无内置壁纸</option>') + '</select>',
      '    <button type="button" class="agy-p-icon-btn" id="agy-lg-p-prev" title="上一张 (Alt+[)">' + iconPrev + '</button>',
      '    <button type="button" class="agy-p-icon-btn" id="agy-lg-p-next" title="下一张 (Alt+])">' + iconNext + '</button>',
      '    <button type="button" class="agy-p-icon-btn" id="agy-lg-p-pick-file" title="选择本机图片">' + iconFolder + '</button>',
      '    <input type="file" id="agy-lg-p-file-input" accept="image/*" style="display:none;" />',
      '  </div>',
      '  <div class="agy-p-seg">',
      '    <button type="button" class="agy-p-seg-item agy-p-bgmode" data-bgmode="image" data-active="' + (state.background.mode === 'image') + '">图片</button>',
      '    <button type="button" class="agy-p-seg-item agy-p-bgmode" data-bgmode="aurora-ribbons" data-active="' + (state.background.mode === 'aurora-ribbons') + '">流光</button>',
      '    <button type="button" class="agy-p-seg-item agy-p-bgmode" data-bgmode="ambient" data-active="' + (state.background.mode === 'ambient') + '">极光</button>',
      '  </div>',
      '  <div class="agy-p-sliders">',
      '    <div class="agy-p-slider-row"><span class="agy-p-label" id="agy-lg-p-tone-label">' + (isLight ? '浅色柔雾' : '深色压暗') + '</span><input type="range" id="agy-lg-p-tone" min="0" max="0.7" step="0.02" value="' + toneVal + '" style="--p:' + sliderPct(toneVal, 0, 0.7) + '"><span class="agy-p-val" id="agy-lg-p-tone-v">' + Math.round(toneVal * 100) + '%</span></div>',
      '    <div class="agy-p-slider-row"><span class="agy-p-label">背景散景</span><input type="range" id="agy-lg-p-bgblur" min="0" max="24" step="1" value="' + state.background.blurPx + '" style="--p:' + sliderPct(state.background.blurPx, 0, 24) + '"><span class="agy-p-val" id="agy-lg-p-bgblur-v">' + state.background.blurPx + 'px</span></div>',
      '    <div class="agy-p-slider-row"><span class="agy-p-label">玻璃模糊</span><input type="range" id="agy-lg-p-gblur" min="0" max="42" step="1" value="' + state.glass.blurPx + '" style="--p:' + sliderPct(state.glass.blurPx, 0, 42) + '"><span class="agy-p-val" id="agy-lg-p-gblur-v">' + state.glass.blurPx + 'px</span></div>',
      '  </div>',
      '</div>',

      // Tab 2: 阅读与字体
      '<div class="agy-p-pane" data-pane="read" data-active="' + (activeTab === 'read') + '">',
      '  <div class="agy-p-seg">',
      '    <button type="button" class="agy-p-seg-item agy-p-width" data-w="0" data-active="' + (curWidth === 0) + '">原生</button>',
      '    <button type="button" class="agy-p-seg-item agy-p-width" data-w="980" data-active="' + (curWidth === 980) + '">980</button>',
      '    <button type="button" class="agy-p-seg-item agy-p-width" data-w="1160" data-active="' + (curWidth === 1160) + '">1160</button>',
      '    <button type="button" class="agy-p-seg-item agy-p-width" data-w="1360" data-active="' + (curWidth === 1360) + '">1360</button>',
      '  </div>',
      '  <div class="agy-p-field-row"><span class="agy-p-label">正文字体</span><select id="agy-lg-p-font" class="agy-p-select">' + buildOptions(fontPresets, curFont) + '</select></div>',
      '  <div class="agy-p-field-row"><span class="agy-p-label">代码字体</span><select id="agy-lg-p-mono" class="agy-p-select">' + buildOptions(monoPresets, curMono) + '</select></div>',
      '  <div class="agy-p-slider-row"><span class="agy-p-label">正文字号</span><input type="range" id="agy-lg-p-fontsize" min="12" max="18" step="1" value="' + fsVal + '" style="--p:' + sliderPct(fsVal, 12, 18) + '"><span class="agy-p-val" id="agy-lg-p-fontsize-v">' + (curFontSize >= 13 ? curFontSize + 'px' : '原生') + '</span></div>',
      '</div>',

      // Tab 3: 更多开关与重置
      '<div class="agy-p-pane" data-pane="more" data-active="' + (activeTab === 'more') + '">',
      '  <div class="agy-p-toggle-list">',
      renderSwitch('agy-lg-p-zen', '沉浸专注', 'Alt+Z', Boolean(state.layout && state.layout.zenMode)),
      renderSwitch('agy-lg-p-i18n', '简体中文', '', Boolean(state.localization.enabled)),
      renderSwitch('agy-lg-p-badge', '任务栏角标', '', Boolean(state.taskbarBadge.enabled)),
      renderSwitch('agy-lg-p-imgprev', '高清预览', '2560px', Boolean(state.imagePreview.enabled)),
      '  </div>',
      '  <div class="agy-p-more-foot">',
      '    <span class="agy-p-shortcut-note">Alt+G 开关 · Alt+[ ] 切图</span>',
      '    <button type="button" class="agy-p-reset-btn" id="agy-lg-p-reset">' + iconReset + '<span>重置</span></button>',
      '  </div>',
      '</div>',
    ].join('');

    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);

    function syncSliderFill(inp) {
      if (!inp || !inp.style || typeof inp.style.setProperty !== 'function') return;
      const min = Number(inp.min) || 0;
      const max = Number(inp.max) || 100;
      const val = Number(inp.value) || 0;
      inp.style.setProperty('--p', sliderPct(val, min, max));
    }

    function syncPanelModeContext() {
      const m = getActiveMode();
      const lightNow = m === 'light';
      const toneLabel = document.getElementById('agy-lg-p-tone-label');
      const toneInp = document.getElementById('agy-lg-p-tone');
      const toneValEl = document.getElementById('agy-lg-p-tone-v');
      if (toneLabel) toneLabel.textContent = lightNow ? '浅色柔雾' : '深色压暗';
      if (toneInp) {
        const tv = lightNow ? state.background.veil : state.background.dim;
        toneInp.value = String(tv);
        syncSliderFill(toneInp);
        if (toneValEl) toneValEl.textContent = Math.round(tv * 100) + '%';
      }
      const sel = document.getElementById('agy-lg-p-wp-select');
      if (sel) {
        const f = lightNow ? 'imagePathLight' : 'imagePathDark';
        const cur = (state.background && (state.background[f] || state.background.imagePath)) || '';
        const norm = cur.replace(/\\\\/g, '/').toLowerCase();
        const match = wallpapers.find(function (w) { return w.toLowerCase() === norm; });
        if (match) sel.value = match;
      }
    }

    function setOpen(flag) {
      panelOpen = Boolean(flag);
      if (panelOpen) syncPanelModeContext();
      backdrop.setAttribute('data-open', panelOpen ? 'true' : 'false');
    }

    const tabBtns = typeof panel.querySelectorAll === 'function' ? panel.querySelectorAll('.agy-p-tab') : [];
    const panes = typeof panel.querySelectorAll === 'function' ? panel.querySelectorAll('.agy-p-pane') : [];
    tabBtns.forEach(function (btn) {
      btn.onclick = function () {
        const t = btn.getAttribute('data-tab') || 'bg';
        activeTab = t;
        window.__agyLgPanelTab = t;
        tabBtns.forEach(function (b) { b.setAttribute('data-active', b === btn ? 'true' : 'false'); });
        panes.forEach(function (p) { p.setAttribute('data-active', p.getAttribute('data-pane') === t ? 'true' : 'false'); });
      };
    });

    const closeBtn = document.getElementById('agy-lg-p-close');
    if (closeBtn) closeBtn.onclick = function () { setOpen(false); };

    const prevBtn = document.getElementById('agy-lg-p-prev');
    const nextBtn = document.getElementById('agy-lg-p-next');
    if (prevBtn) prevBtn.onclick = function () { cycleWallpaper(-1); };
    if (nextBtn) nextBtn.onclick = function () { cycleWallpaper(1); };

    const wpSelect = document.getElementById('agy-lg-p-wp-select');
    if (wpSelect) {
      wpSelect.onchange = function () {
        if (!wpSelect.value) return;
        const m = getActiveMode();
        const f = m === 'light' ? 'imagePathLight' : 'imagePathDark';
        state.background.mode = 'image';
        state.background[f] = wpSelect.value;
        const bgPatch = { mode: 'image' };
        bgPatch[f] = wpSelect.value;
        enqueueConfigSave({ background: bgPatch }, true);
        wpSelect.blur();
      };
    }

    const pickFileBtn = document.getElementById('agy-lg-p-pick-file');
    const fileInput = document.getElementById('agy-lg-p-file-input');
    if (pickFileBtn && fileInput) {
      pickFileBtn.onclick = function () { fileInput.click(); };
      fileInput.onchange = function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        let resolvedPath = '';
        if (window.electronNative && typeof window.electronNative.getPathForFile === 'function') {
          try { resolvedPath = window.electronNative.getPathForFile(file) || ''; } catch (_) {}
        }
        if (!resolvedPath && typeof file.path === 'string') resolvedPath = file.path;
        if (!resolvedPath) return;
        const m = getActiveMode();
        const f = m === 'light' ? 'imagePathLight' : 'imagePathDark';
        state.background.mode = 'image';
        state.background[f] = resolvedPath;
        const bgPatch = { mode: 'image' };
        bgPatch[f] = resolvedPath;
        enqueueConfigSave({ background: bgPatch }, true);
        fileInput.value = '';
      };
    }

    const bgModeBtns = typeof panel.querySelectorAll === 'function' ? panel.querySelectorAll('.agy-p-bgmode') : [];
    bgModeBtns.forEach(function (btn) {
      btn.onclick = function () {
        const bm = btn.getAttribute('data-bgmode');
        state.background.mode = bm;
        bgModeBtns.forEach(function (b) {
          b.setAttribute('data-active', b === btn ? 'true' : 'false');
        });
        enqueueConfigSave({ background: { mode: bm } }, true);
      };
    });

    const toneInp = document.getElementById('agy-lg-p-tone');
    const toneValEl = document.getElementById('agy-lg-p-tone-v');
    if (toneInp) {
      toneInp.oninput = function () {
        const num = Number(toneInp.value);
        syncSliderFill(toneInp);
        if (toneValEl) toneValEl.textContent = Math.round(num * 100) + '%';
        const lightNow = getActiveMode() === 'light';
        if (lightNow) {
          state.background.veil = num;
          setRootStyleProp(document.documentElement, '--agy-lg-bg-veil', String(num));
          enqueueConfigSave({ background: { veil: num } }, false);
        } else {
          state.background.dim = num;
          setRootStyleProp(document.documentElement, '--agy-lg-bg-dim', String(num));
          enqueueConfigSave({ background: { dim: num } }, false);
        }
      };
    }

    function bindSlider(id, valId, cssVar, unit, fmt, onCommit) {
      const inp = document.getElementById(id);
      const valEl = document.getElementById(valId);
      if (!inp) return;
      inp.oninput = function () {
        const num = Number(inp.value);
        syncSliderFill(inp);
        if (valEl) valEl.textContent = fmt(num);
        if (cssVar && document.documentElement) {
          setRootStyleProp(document.documentElement, cssVar, num + (unit || ''));
        }
        onCommit(num);
      };
    }

    bindSlider('agy-lg-p-bgblur', 'agy-lg-p-bgblur-v', '--agy-lg-bg-blur', 'px', function (v) { return v + 'px'; }, function (v) {
      state.background.blurPx = v;
      enqueueConfigSave({ background: { blurPx: v } }, false);
    });
    bindSlider('agy-lg-p-gblur', 'agy-lg-p-gblur-v', '--agy-lg-blur', 'px', function (v) { return v + 'px'; }, function (v) {
      state.glass.blurPx = v;
      enqueueConfigSave({ glass: { blurPx: v } }, false);
    });

    const fontSizeInp = document.getElementById('agy-lg-p-fontsize');
    const fontSizeVal = document.getElementById('agy-lg-p-fontsize-v');
    if (fontSizeInp) {
      fontSizeInp.oninput = function () {
        const raw = Number(fontSizeInp.value);
        syncSliderFill(fontSizeInp);
        const eff = raw <= 12 ? 0 : raw;
        if (fontSizeVal) fontSizeVal.textContent = eff > 0 ? eff + 'px' : '原生';
        state.typography.fontSizePx = eff;
        applyLayoutAndTypographyAttrs(state);
        enqueueConfigSave({ typography: { fontSizePx: eff } }, false);
      };
    }

    const widthBtns = typeof panel.querySelectorAll === 'function' ? panel.querySelectorAll('.agy-p-width') : [];
    widthBtns.forEach(function (btn) {
      btn.onclick = function () {
        const w = Number(btn.getAttribute('data-w')) || 0;
        state.layout.contentMaxWidthPx = w;
        widthBtns.forEach(function (b) {
          b.setAttribute('data-active', b === btn ? 'true' : 'false');
        });
        applyLayoutAndTypographyAttrs(state);
        enqueueConfigSave({ layout: { contentMaxWidthPx: w } }, true);
      };
    });

    const fontSel = document.getElementById('agy-lg-p-font');
    if (fontSel) {
      fontSel.onchange = function () {
        state.typography.fontFamily = fontSel.value;
        applyLayoutAndTypographyAttrs(state);
        enqueueConfigSave({ typography: { fontFamily: fontSel.value } }, true);
        fontSel.blur();
      };
    }
    const monoSel = document.getElementById('agy-lg-p-mono');
    if (monoSel) {
      monoSel.onchange = function () {
        state.typography.monoFontFamily = monoSel.value;
        applyLayoutAndTypographyAttrs(state);
        enqueueConfigSave({ typography: { monoFontFamily: monoSel.value } }, true);
        monoSel.blur();
      };
    }

    const zenCb = document.getElementById('agy-lg-p-zen');
    if (zenCb) zenCb.onchange = function () { toggleZenMode(zenCb.checked); };
    const i18nCb = document.getElementById('agy-lg-p-i18n');
    if (i18nCb) i18nCb.onchange = function () { enqueueConfigSave({ localization: { enabled: i18nCb.checked } }, true); };
    const badgeCb = document.getElementById('agy-lg-p-badge');
    if (badgeCb) badgeCb.onchange = function () { enqueueConfigSave({ taskbarBadge: { enabled: badgeCb.checked } }, true); };
    const imgPrevCb = document.getElementById('agy-lg-p-imgprev');
    if (imgPrevCb) imgPrevCb.onchange = function () { enqueueConfigSave({ imagePreview: { enabled: imgPrevCb.checked } }, true); };

    const resetBtn = document.getElementById('agy-lg-p-reset');
    if (resetBtn) {
      resetBtn.onclick = function () {
        enqueueConfigSave({
          glass: { blurPx: 22, saturation: 1.45 },
          background: { blurPx: 0, dim: 0.20, veil: 0.08 },
          layout: { contentMaxWidthPx: 0, zenMode: false },
          typography: { fontFamily: '', monoFontFamily: '', fontSizePx: 0 },
        }, true);
      };
    }

    function onKeyDown(ev) {
      if (ev.key === 'Escape' && panelOpen) {
        ev.preventDefault();
        setOpen(false);
        return;
      }
      if (!ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const k = (ev.key || '').toLowerCase();
      if (k === 'g') {
        ev.preventDefault();
        setOpen(!panelOpen);
      } else if (k === 'z') {
        ev.preventDefault();
        toggleZenMode();
      } else if (ev.key === ']' || ev.code === 'BracketRight') {
        ev.preventDefault();
        cycleWallpaper(1);
      } else if (ev.key === '[' || ev.code === 'BracketLeft') {
        ev.preventDefault();
        cycleWallpaper(-1);
      }
    }

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', onKeyDown, true);
    }

    window.__agyLgControlPanel = {
      isOpen: function () { return panelOpen; },
      open: function () { setOpen(true); },
      close: function () { setOpen(false); },
      toggle: function () { setOpen(!panelOpen); },
      cycleWallpaper: cycleWallpaper,
      toggleZenMode: toggleZenMode,
      dispose: function () {
        if (typeof window.removeEventListener === 'function') {
          window.removeEventListener('keydown', onKeyDown, true);
        }
        if (saveTimer) window.clearTimeout(saveTimer);
      },
    };

    return { mounted: true, wallpaperCount: wallpapers.length, zenMode: Boolean(state.layout && state.layout.zenMode) };
  }
`;
}
