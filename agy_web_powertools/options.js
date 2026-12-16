(() => {
  const CFG = globalThis.AGY_WEB_CONFIG;
  if (!CFG) return;

  const CHECKBOX_KEYS = [
    'enabled',
    'translateUi',
    'compactLayout',
    'userBubbleEnabled',
    'autoExpandThinking',
    'autoCollapseMcp',
    'desktopNotification',
    'stallDetection',
    'draftPersistence',
    'pasteAsFile',
    'keepTurnOutline',
    'keepOverviewOpen',
    'sidebarRunningGroup',
    'composerQuotaHalo',
    'showTelemetryBar',
    'showOverviewProgress',
    'showOverviewQuota',
    'showTitlebarQuickButton',
    'compactIndicators',
    'mutedIndicators'
  ];

  const statusEl = document.getElementById('status');
  const searchInputEl = document.getElementById('searchInput');
  const strengthEl = document.getElementById('userBubbleStrength');
  const strengthValEl = document.getElementById('strengthVal');
  const themeSelect = document.getElementById('themePreset');
  const bubbleDotsEl = document.getElementById('bubbleDots');
  const bubbleColorRowEl = document.getElementById('bubbleColorRow');
  const bubbleColorEl = document.getElementById('userBubbleCustomColor');
  const uiFontEl = document.getElementById('uiFont');
  const uiFontWeightEl = document.getElementById('uiFontWeight');
  const codeFontEl = document.getElementById('codeFont');
  const customCssEl = document.getElementById('customCss');
  const fontListEl = document.getElementById('fontList');
  const haloWindowEl = document.getElementById('composerQuotaHaloWindow');
  const haloWindowRowEl = document.getElementById('haloWindowRow');
  const pasteThresholdEl = document.getElementById('pasteAsFileThreshold');
  const pasteThresholdRowEl = document.getElementById('pasteThresholdRow');
  // 親のトグルがオフのときは隠す行 → 親の設定キー
  const DEPENDENT_ROWS = [
    [() => bubbleColorRowEl, 'userBubbleEnabled'],
    [() => haloWindowRowEl, 'composerQuotaHalo'],
    [() => pasteThresholdRowEl, 'pasteAsFile']
  ];
  const importFileEl = document.getElementById('importFile');

  function showStatus(msg, isError = false) {
    statusEl.textContent = msg;
    statusEl.style.color = isError ? 'var(--danger)' : 'var(--primary)';
    if (msg) {
      setTimeout(() => {
        if (statusEl.textContent === msg) statusEl.textContent = '';
      }, 2500);
    }
  }

  function populateSelects() {
    for (const [id, info] of Object.entries(CFG.THEME_PRESETS)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = info.label;
      themeSelect.appendChild(opt);
    }

    for (const [id, info] of Object.entries(CFG.BUBBLE_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-dot';
      btn.setAttribute('data-bubble-preset', id);
      btn.title = info.label;
      btn.style.background = id === 'accent' ? 'var(--primary)' : info.value;
      bubbleDotsEl.insertBefore(btn, bubbleColorEl);
    }
  }

  function syncBubbleControls(s) {
    const enabled = Boolean(s.userBubbleEnabled);
    bubbleColorRowEl.style.display = enabled ? '' : 'none';
    const preset = s.userBubblePreset || 'accent';
    bubbleDotsEl.querySelectorAll('.color-dot').forEach((dot) => {
      dot.classList.toggle('is-active', dot.getAttribute('data-bubble-preset') === preset);
    });
    bubbleColorEl.classList.toggle('is-active', preset === 'custom');
    if (document.activeElement !== bubbleColorEl) {
      bubbleColorEl.value = s.userBubbleCustomColor || '#6366f1';
    }
    const strength = Math.max(5, Math.min(60, Number(s.userBubbleStrength) || 20));
    if (document.activeElement !== strengthEl) {
      strengthEl.value = String(strength);
      strengthValEl.textContent = String(strength);
    }
  }

  function renderForm(s, skipTextFields = false) {
    for (const key of CHECKBOX_KEYS) {
      const el = document.getElementById(key);
      if (el) el.checked = Boolean(s[key]);
    }
    themeSelect.value = s.themePreset || 'default';
    haloWindowEl.value = s.composerQuotaHaloWindow || 'auto';
    pasteThresholdEl.value = String(s.pasteAsFileThreshold || 2000);
    syncBubbleControls(s);

    // フォントは即保存なので、クイック概要など他の画面での変更も反映する
    if (document.activeElement !== uiFontEl) uiFontEl.value = s.uiFont || '';
    if (uiFontWeightEl) uiFontWeightEl.value = String(s.uiFontWeight || 0);
    if (document.activeElement !== codeFontEl) codeFontEl.value = s.codeFont || '';
    // カスタム CSS は保存ボタン式なので、編集途中の内容を上書きしない
    if (!skipTextFields && document.activeElement !== customCssEl) {
      customCssEl.value = s.customCss || '';
    }
  }

  // インストール済みフォントを datalist に入れる（入力で絞り込める選択欄になる）
  async function populateFontList() {
    try {
      const fonts = await chrome.fontSettings.getFontList();
      fontListEl.replaceChildren(...fonts.map((f) => {
        const opt = document.createElement('option');
        opt.value = f.fontId;
        if (f.displayName && f.displayName !== f.fontId) opt.label = f.displayName;
        return opt;
      }));
    } catch {
      // 一覧が取れなくても手入力はできる
    }
  }

  function applyFilter() {
    const q = (searchInputEl.value || '').trim().toLowerCase();
    document.querySelectorAll('[data-group="1"]').forEach((grp) => {
      let visible = 0;
      grp.querySelectorAll('.setting-row').forEach((row) => {
        const hay = row.getAttribute('data-search') || '';
        const show = !q || hay.includes(q);
        const dep = DEPENDENT_ROWS.find(([getRow]) => getRow() === row);
        if (dep && !document.getElementById(dep[1]).checked) {
          row.style.display = 'none';
          return;
        }
        row.style.display = show ? '' : 'none';
        if (show) visible += 1;
      });
      grp.style.display = visible > 0 ? '' : 'none';
    });
  }

  async function saveQuickPatch(patch) {
    await CFG.saveSettings(patch);
    showStatus('保存しました');
  }

  async function init() {
    populateSelects();
    // 各行の見出しを、スイッチや選択欄の読み上げ名にする
    document.querySelectorAll('.setting-row').forEach((row) => {
      const title = row.querySelector('.row-title')?.textContent.trim();
      row.querySelectorAll('input:not([type="color"]), select').forEach((el) => {
        if (title && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', title);
      });
    });
    void populateFontList();
    const current = await CFG.loadSettings();
    renderForm(current);
    applyFilter();

    for (const key of CHECKBOX_KEYS) {
      const el = document.getElementById(key);
      if (!el) continue;
      el.addEventListener('change', async () => {
        await saveQuickPatch({ [key]: el.checked });
        if (DEPENDENT_ROWS.some(([, parentKey]) => parentKey === key)) applyFilter();
      });
    }

    themeSelect.addEventListener('change', () => {
      void saveQuickPatch({ themePreset: themeSelect.value });
    });

    haloWindowEl.addEventListener('change', () => {
      void saveQuickPatch({ composerQuotaHaloWindow: haloWindowEl.value });
    });

    pasteThresholdEl.addEventListener('change', () => {
      void saveQuickPatch({ pasteAsFileThreshold: Number(pasteThresholdEl.value) });
    });

    bubbleDotsEl.addEventListener('click', (e) => {
      const dot = e.target instanceof Element ? e.target.closest('.color-dot[data-bubble-preset]') : null;
      if (!dot) return;
      const preset = dot.getAttribute('data-bubble-preset');
      if (preset) void saveQuickPatch({ userBubblePreset: preset });
    });

    bubbleColorEl.addEventListener('change', () => {
      void saveQuickPatch({ userBubblePreset: 'custom', userBubbleCustomColor: bubbleColorEl.value });
    });

    strengthEl.addEventListener('input', () => {
      strengthValEl.textContent = strengthEl.value;
    });
    strengthEl.addEventListener('change', () => {
      void saveQuickPatch({ userBubbleStrength: Number(strengthEl.value) || 20 });
    });

    searchInputEl.addEventListener('input', applyFilter);

    // フォントは選択・入力の確定（change）で即保存する
    for (const [el, key] of [[uiFontEl, 'uiFont'], [codeFontEl, 'codeFont']]) {
      el.addEventListener('change', () => {
        void saveQuickPatch({ [key]: el.value.trim() });
      });
    }
    if (uiFontWeightEl) {
      uiFontWeightEl.addEventListener('change', () => {
        void saveQuickPatch({ uiFontWeight: Number(uiFontWeightEl.value) || 0 });
      });
    }

    document.getElementById('saveBtn').addEventListener('click', async () => {
      try {
        await CFG.saveSettings({ customCss: customCssEl.value });
        showStatus('カスタム CSS を保存しました');
      } catch (err) {
        showStatus(err.message, true);
      }
    });

    document.getElementById('exportJsonBtn').addEventListener('click', async () => {
      const all = await CFG.loadSettings();
      const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'agy-web-powertools-settings.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showStatus('設定をエクスポートしました');
    });

    document.getElementById('importJsonBtn').addEventListener('click', () => {
      importFileEl.click();
    });

    importFileEl.addEventListener('change', async () => {
      const file = importFileEl.files?.[0];
      importFileEl.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw new Error('不正な JSON 形式です');
        }
        await CFG.saveSettings(data);
        const reloaded = await CFG.loadSettings();
        renderForm(reloaded);
        applyFilter();
        showStatus('設定をインポートしました');
      } catch (err) {
        showStatus(`インポートエラー: ${err.message}`, true);
      }
    });

    document.getElementById('resetBtn').addEventListener('click', async () => {
      if (!confirm('すべての設定を初期状態に戻しますか？')) return;
      const defaults = await CFG.resetSettings();
      renderForm(defaults);
      applyFilter();
      showStatus('初期設定に戻しました');
    });

    chrome.storage.onChanged.addListener(async () => {
      const latest = await CFG.loadSettings();
      renderForm(latest, true);
      applyFilter();
    });
  }

  init().catch((err) => {
    showStatus(`初期化エラー: ${err.message}`, true);
  });
})();
