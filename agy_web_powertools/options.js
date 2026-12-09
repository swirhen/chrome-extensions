(() => {
  const CFG = globalThis.AGY_WEB_CONFIG;
  if (!CFG) return;

  const CHECKBOX_KEYS = [
    'enabled',
    'translateUi',
    'compactLayout',
    'hideVoiceButton',
    'userBubbleEnabled',
    'autoExpandThinking',
    'autoCollapseMcp',
    'unreadTitleBadge',
    'desktopNotification',
    'showTelemetryBar',
    'showOverviewWidgets',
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
  const codeFontEl = document.getElementById('codeFont');
  const customCssEl = document.getElementById('customCss');
  const customDictEl = document.getElementById('customDict');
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
    syncBubbleControls(s);

    if (!skipTextFields) {
      if (document.activeElement !== uiFontEl) uiFontEl.value = s.uiFont || '';
      if (document.activeElement !== codeFontEl) codeFontEl.value = s.codeFont || '';
      if (document.activeElement !== customCssEl) customCssEl.value = s.customCss || '';
      if (document.activeElement !== customDictEl) {
        customDictEl.value = JSON.stringify(s.customDict || {}, null, 2);
      }
    }
  }

  function applyFilter() {
    const q = (searchInputEl.value || '').trim().toLowerCase();
    document.querySelectorAll('[data-group="1"]').forEach((grp) => {
      let visible = 0;
      grp.querySelectorAll('.setting-row').forEach((row) => {
        const hay = row.getAttribute('data-search') || '';
        const show = !q || hay.includes(q);
        if (row === bubbleColorRowEl && !document.getElementById('userBubbleEnabled').checked) {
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

  function collectTextSettings() {
    let parsedDict = {};
    const rawDict = customDictEl.value.trim();
    if (rawDict) {
      parsedDict = JSON.parse(rawDict);
      if (!parsedDict || typeof parsedDict !== 'object' || Array.isArray(parsedDict)) {
        throw new Error('カスタム辞書は JSON オブジェクト形式で入力してください');
      }
    }
    return {
      uiFont: uiFontEl.value.trim(),
      codeFont: codeFontEl.value.trim(),
      customCss: customCssEl.value,
      customDict: parsedDict
    };
  }

  async function init() {
    populateSelects();
    const current = await CFG.loadSettings();
    renderForm(current);
    applyFilter();

    for (const key of CHECKBOX_KEYS) {
      const el = document.getElementById(key);
      if (!el) continue;
      el.addEventListener('change', async () => {
        await saveQuickPatch({ [key]: el.checked });
        if (key === 'userBubbleEnabled') applyFilter();
      });
    }

    themeSelect.addEventListener('change', () => {
      void saveQuickPatch({ themePreset: themeSelect.value });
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

    document.getElementById('saveBtn').addEventListener('click', async () => {
      try {
        const patch = collectTextSettings();
        await CFG.saveSettings(patch);
        showStatus('テキスト設定を保存しました');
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
      showStatus('設定を書き出しました');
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
        showStatus('設定を読み込みました');
      } catch (err) {
        showStatus(`読み込みエラー: ${err.message}`, true);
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
