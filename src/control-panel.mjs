/**
 * Returns browser-side source defining `mountOrUpdateControlPanel(payload)` and
 * `teardownControlPanel()` for the in-app Liquid Glass Quick Control Panel (Alt+G),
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

    const state = JSON.parse(JSON.stringify(payload.currentConfig || {}));
    state.glass = state.glass || {};
    state.background = state.background || {};
    state.layout = state.layout || {};
    state.typography = state.typography || {};
    state.localization = state.localization || {};
    state.taskbarBadge = state.taskbarBadge || {};
    state.imagePreview = state.imagePreview || {};
    const wallpapers = Array.isArray(payload.availableWallpapers) ? payload.availableWallpapers : [];
    let toastTimer = 0;
    let saveTimer = 0;
    let panelOpen = wasOpen;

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

    function showToast(msg) {
      let el = document.getElementById('agy-lg-toast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'agy-lg-toast';
        document.body.appendChild(el);
      }
      el.textContent = msg;
      el.setAttribute('data-show', 'true');
      if (toastTimer) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(function () {
        el.setAttribute('data-show', 'false');
      }, 2200);
    }

    function setStatusText(text) {
      const node = document.getElementById('agy-lg-p-status-text');
      if (node) node.textContent = text;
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
        setStatusText('已同步到 config.json');
      };
      if (saveTimer) window.clearTimeout(saveTimer);
      if (immediate) {
        commit();
      } else {
        setStatusText('正在保存...');
        saveTimer = window.setTimeout(commit, 220);
      }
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

    function getActiveMode() {
      return (document.documentElement && document.documentElement.getAttribute('data-agy-lg-mode')) || 'dark';
    }

    function cycleWallpaper(delta) {
      if (!wallpapers.length) {
        showToast('assets/backgrounds/ 暂无可切换壁纸');
        return;
      }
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
      enqueueConfigSave({ background: Object.assign({ mode: 'image' }, (function () { var o = {}; o[field] = nextRel; return o; })()) }, true);
      const shortName = nextRel.split('/').pop();
      showToast((mode === 'light' ? '浅色壁纸：' : '深色壁纸：') + shortName);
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
      showToast(next ? '已进入专注模式（Alt+Z 退出）' : '已退出专注模式');
    }

    // Floating exit pill for Zen Mode
    let zenPill = document.getElementById('agy-lg-zen-pill');
    if (!zenPill) {
      zenPill = document.createElement('button');
      zenPill.id = 'agy-lg-zen-pill';
      zenPill.type = 'button';
      zenPill.textContent = '退出专注 (Alt+Z)';
      document.body.appendChild(zenPill);
    }
    zenPill.onclick = function () { toggleZenMode(false); };

    // Build / refresh Control Panel DOM
    let backdrop = document.getElementById('agy-lg-panel-backdrop');
    if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    backdrop = document.createElement('div');
    backdrop.id = 'agy-lg-panel-backdrop';
    backdrop.setAttribute('data-open', panelOpen ? 'true' : 'false');

    const panel = document.createElement('div');
    panel.id = 'agy-lg-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Liquid Glass 控制面板');

    const mode = getActiveMode();
    const wpField = mode === 'light' ? 'imagePathLight' : 'imagePathDark';
    const curWp = (state.background && (state.background[wpField] || state.background.imagePath)) || '';
    const normCurWp = curWp.replace(/\\\\/g, '/').toLowerCase();
    const wpMatched = wallpapers.some(function (w) { return w.toLowerCase() === normCurWp; });
    const wpBaseOptions = wallpapers.map(function (w) {
      const label = w.split('/').pop();
      const selected = w.toLowerCase() === normCurWp ? ' selected' : '';
      return '<option value="' + w.replace(/"/g, '&quot;') + '"' + selected + '>' + label + '</option>';
    });
    if (curWp && !wpMatched) {
      const customName = curWp.replace(/\\\\/g, '/').split('/').pop() || curWp;
      wpBaseOptions.unshift('<option value="' + curWp.replace(/"/g, '&quot;') + '" selected>自定义：' + customName + '</option>');
    }
    const wpOptions = wpBaseOptions.join('');

    const curWidth = (state.layout && state.layout.contentMaxWidthPx) || 0;
    const curFont = (state.typography && state.typography.fontFamily) || '';
    const curMono = (state.typography && state.typography.monoFontFamily) || '';
    const curFontSize = (state.typography && state.typography.fontSizePx) || 0;

    const fontPresets = [
      ['', '跟随系统原生'],
      ['"HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif', 'HarmonyOS Sans SC'],
      ['"MiSans", "Microsoft YaHei UI", sans-serif', 'MiSans'],
      ['"LXGW WenKai", "KaiTi", serif', '霞鹜文楷 (LXGW WenKai)'],
      ['"Microsoft YaHei UI", "Segoe UI", sans-serif', '微软雅黑 UI'],
      ['"PingFang SC", "Segoe UI", sans-serif', '苹方 / PingFang SC'],
    ];
    const monoPresets = [
      ['', '跟随系统原生'],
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

    panel.innerHTML = [
      '<div class="agy-p-head">',
      '  <div><div class="agy-p-title">Liquid Glass 控制面板</div><div class="agy-p-sub" id="agy-lg-p-sub-text">当前主题：' + (mode === 'light' ? '浅色模式' : '深色模式') + ' · 修改实时热生效</div></div>',
      '  <button type="button" class="agy-p-close" id="agy-lg-p-close" title="关闭 (Esc)">×</button>',
      '</div>',

      '<div class="agy-p-sec">',
      '  <div class="agy-p-sec-title"><span>壁纸与背景</span><span>Alt+[ / Alt+]</span></div>',
      '  <div class="agy-p-row">',
      '    <select id="agy-lg-p-wp-select">' + (wpOptions || '<option value="">（无内置壁纸）</option>') + '</select>',
      '  </div>',
      '  <div class="agy-p-btn-row" style="margin-bottom:8px;">',
      '    <button type="button" class="agy-p-btn" id="agy-lg-p-prev">◀ 上一张</button>',
      '    <button type="button" class="agy-p-btn" id="agy-lg-p-next">下一张 ▶</button>',
      '    <button type="button" class="agy-p-btn" id="agy-lg-p-pick-file">选择本机图片…</button>',
      '    <input type="file" id="agy-lg-p-file-input" accept="image/*" style="display:none;" />',
      '  </div>',
      '  <div class="agy-p-btn-row">',
      '    <button type="button" class="agy-p-btn agy-p-bgmode" data-bgmode="image" data-active="' + (state.background.mode === 'image') + '">图片壁纸</button>',
      '    <button type="button" class="agy-p-btn agy-p-bgmode" data-bgmode="aurora-ribbons" data-active="' + (state.background.mode === 'aurora-ribbons') + '">流光丝带</button>',
      '    <button type="button" class="agy-p-btn agy-p-bgmode" data-bgmode="ambient" data-active="' + (state.background.mode === 'ambient') + '">极简极光</button>',
      '  </div>',
      '</div>',

      '<div class="agy-p-sec">',
      '  <div class="agy-p-sec-title"><span>光学与通透度</span></div>',
      '  <div class="agy-p-row"><span>深色压暗</span><input type="range" id="agy-lg-p-dim" min="0" max="0.7" step="0.02" value="' + state.background.dim + '"><span class="agy-p-val" id="agy-lg-p-dim-v">' + Math.round(state.background.dim * 100) + '%</span></div>',
      '  <div class="agy-p-row"><span>浅色柔雾</span><input type="range" id="agy-lg-p-veil" min="0" max="0.7" step="0.02" value="' + state.background.veil + '"><span class="agy-p-val" id="agy-lg-p-veil-v">' + Math.round(state.background.veil * 100) + '%</span></div>',
      '  <div class="agy-p-row"><span>背景散景</span><input type="range" id="agy-lg-p-bgblur" min="0" max="24" step="1" value="' + state.background.blurPx + '"><span class="agy-p-val" id="agy-lg-p-bgblur-v">' + state.background.blurPx + 'px</span></div>',
      '  <div class="agy-p-row"><span>玻璃模糊</span><input type="range" id="agy-lg-p-gblur" min="0" max="42" step="1" value="' + state.glass.blurPx + '"><span class="agy-p-val" id="agy-lg-p-gblur-v">' + state.glass.blurPx + 'px</span></div>',
      '</div>',

      '<div class="agy-p-sec">',
      '  <div class="agy-p-sec-title"><span>宽屏阅读与字体</span></div>',
      '  <div class="agy-p-btn-row" style="margin-bottom:9px;">',
      '    <button type="button" class="agy-p-btn agy-p-width" data-w="0" data-active="' + (curWidth === 0) + '">原生宽度</button>',
      '    <button type="button" class="agy-p-btn agy-p-width" data-w="980" data-active="' + (curWidth === 980) + '">宽屏 980</button>',
      '    <button type="button" class="agy-p-btn agy-p-width" data-w="1160" data-active="' + (curWidth === 1160) + '">超宽 1160</button>',
      '    <button type="button" class="agy-p-btn agy-p-width" data-w="1360" data-active="' + (curWidth === 1360) + '">全景 1360</button>',
      '  </div>',
      '  <div class="agy-p-row"><span>正文字体</span><select id="agy-lg-p-font">' + buildOptions(fontPresets, curFont) + '</select></div>',
      '  <div class="agy-p-row"><span>代码字体</span><select id="agy-lg-p-mono">' + buildOptions(monoPresets, curMono) + '</select></div>',
      '  <div class="agy-p-row"><span>正文字号</span><input type="range" id="agy-lg-p-fontsize" min="12" max="18" step="1" value="' + (curFontSize >= 13 ? curFontSize : 12) + '"><span class="agy-p-val" id="agy-lg-p-fontsize-v">' + (curFontSize >= 13 ? curFontSize + 'px' : '原生') + '</span></div>',
      '</div>',

      '<div class="agy-p-sec">',
      '  <div class="agy-p-sec-title"><span>增强功能开关</span></div>',
      '  <label class="agy-p-toggle"><span>沉浸专注模式（隐藏侧栏与概览 · Alt+Z）</span><input type="checkbox" id="agy-lg-p-zen"' + (state.layout && state.layout.zenMode ? ' checked' : '') + '></label>',
      '  <label class="agy-p-toggle"><span>简体中文离线汉化</span><input type="checkbox" id="agy-lg-p-i18n"' + (state.localization.enabled ? ' checked' : '') + '></label>',
      '  <label class="agy-p-toggle"><span>Windows 任务栏已完成数字角标</span><input type="checkbox" id="agy-lg-p-badge"' + (state.taskbarBadge.enabled ? ' checked' : '') + '></label>',
      '  <label class="agy-p-toggle"><span>高清图片预览防糊（2560px）</span><input type="checkbox" id="agy-lg-p-imgprev"' + (state.imagePreview.enabled ? ' checked' : '') + '></label>',
      '</div>',

      '<div class="agy-p-status">',
      '  <span id="agy-lg-p-status-text">Alt+G 开关面板 · Alt+Z 专注</span>',
      '  <button type="button" class="agy-p-btn" id="agy-lg-p-reset">恢复推荐参数</button>',
      '</div>',
    ].join('');

    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);

    function syncPanelModeHeader() {
      const m = getActiveMode();
      const sub = document.getElementById('agy-lg-p-sub-text');
      if (sub) {
        sub.textContent = '当前主题：' + (m === 'light' ? '浅色模式' : '深色模式') + ' · 修改实时热生效';
      }
      const sel = document.getElementById('agy-lg-p-wp-select');
      if (sel) {
        const f = m === 'light' ? 'imagePathLight' : 'imagePathDark';
        const cur = (state.background && (state.background[f] || state.background.imagePath)) || '';
        const norm = cur.replace(/\\\\/g, '/').toLowerCase();
        const match = wallpapers.find(function (w) { return w.toLowerCase() === norm; });
        if (match) sel.value = match;
      }
    }

    function setOpen(flag) {
      panelOpen = Boolean(flag);
      if (panelOpen) syncPanelModeHeader();
      backdrop.setAttribute('data-open', panelOpen ? 'true' : 'false');
    }

    if (typeof backdrop.addEventListener === 'function') {
      backdrop.addEventListener('click', function (ev) {
        if (ev.target === backdrop) setOpen(false);
      });
    }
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
        showToast('已切换壁纸：' + wpSelect.value.split('/').pop());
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
        if (!resolvedPath) {
          showToast('未能获取本机路径，请将图片放入 assets/backgrounds/');
          return;
        }
        const m = getActiveMode();
        const f = m === 'light' ? 'imagePathLight' : 'imagePathDark';
        state.background.mode = 'image';
        state.background[f] = resolvedPath;
        const bgPatch = { mode: 'image' };
        bgPatch[f] = resolvedPath;
        enqueueConfigSave({ background: bgPatch }, true);
        showToast('已应用本机壁纸：' + file.name);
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

    function bindSlider(id, valId, cssVar, unit, fmt, onCommit) {
      const inp = document.getElementById(id);
      const valEl = document.getElementById(valId);
      if (!inp) return;
      inp.oninput = function () {
        const num = Number(inp.value);
        if (valEl) valEl.textContent = fmt(num);
        if (cssVar && document.documentElement) {
          setRootStyleProp(document.documentElement, cssVar, num + (unit || ''));
        }
        onCommit(num);
      };
    }

    bindSlider('agy-lg-p-dim', 'agy-lg-p-dim-v', '--agy-lg-bg-dim', '', function (v) { return Math.round(v * 100) + '%'; }, function (v) {
      state.background.dim = v;
      enqueueConfigSave({ background: { dim: v } }, false);
    });
    bindSlider('agy-lg-p-veil', 'agy-lg-p-veil-v', '--agy-lg-bg-veil', '', function (v) { return Math.round(v * 100) + '%'; }, function (v) {
      state.background.veil = v;
      enqueueConfigSave({ background: { veil: v } }, false);
    });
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
      fontSizeInp.min = '12';
      fontSizeInp.oninput = function () {
        const raw = Number(fontSizeInp.value);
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
        showToast(w > 0 ? '正文宽度已设为 ' + w + 'px' : '已恢复原生正文宽度');
      };
    });

    const fontSel = document.getElementById('agy-lg-p-font');
    if (fontSel) {
      fontSel.onchange = function () {
        state.typography.fontFamily = fontSel.value;
        applyLayoutAndTypographyAttrs(state);
        enqueueConfigSave({ typography: { fontFamily: fontSel.value } }, true);
      };
    }
    const monoSel = document.getElementById('agy-lg-p-mono');
    if (monoSel) {
      monoSel.onchange = function () {
        state.typography.monoFontFamily = monoSel.value;
        applyLayoutAndTypographyAttrs(state);
        enqueueConfigSave({ typography: { monoFontFamily: monoSel.value } }, true);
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
        const rec = {
          glass: { blurPx: 22, saturation: 1.45 },
          background: { blurPx: 0, dim: 0.20, veil: 0.08 },
          layout: { contentMaxWidthPx: 0, zenMode: false },
          typography: { fontFamily: '', monoFontFamily: '', fontSizePx: 0 },
        };
        enqueueConfigSave(rec, true);
        showToast('已恢复推荐默认参数');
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
        if (toastTimer) window.clearTimeout(toastTimer);
        if (saveTimer) window.clearTimeout(saveTimer);
      },
    };

    return { mounted: true, wallpaperCount: wallpapers.length, zenMode: Boolean(state.layout && state.layout.zenMode) };
  }
`;
}
