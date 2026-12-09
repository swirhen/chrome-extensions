(() => {
  const CFG = globalThis.AGY_WEB_CONFIG;
  if (!CFG) return;

  const TOGGLE_KEYS = [
    'enabled',
    'translateUi',
    'compactLayout',
    'userBubbleEnabled',
    'autoExpandThinking',
    'autoCollapseMcp',
    'unreadTitleBadge',
    'desktopNotification',
    'showTelemetryBar',
    'showOverviewWidgets',
    'compactIndicators'
  ];

  const controlsEl = document.getElementById('controls');
  const themeSelect = document.getElementById('themePreset');
  const statusEl = document.getElementById('status');
  const exportBtn = document.getElementById('exportMdBtn');
  const openOptionsBtn = document.getElementById('openOptionsBtn');

  function setStatus(text) {
    statusEl.textContent = text;
    if (text) {
      setTimeout(() => {
        if (statusEl.textContent === text) statusEl.textContent = '';
      }, 2500);
    }
  }

  function updateDisabledState(enabled) {
    if (enabled) controlsEl.classList.remove('disabled-hint');
    else controlsEl.classList.add('disabled-hint');
  }

  async function init() {
    for (const [id, info] of Object.entries(CFG.THEME_PRESETS)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = info.label;
      themeSelect.appendChild(opt);
    }

    const settings = await CFG.loadSettings();
    for (const key of TOGGLE_KEYS) {
      const el = document.getElementById(key);
      if (el) el.checked = Boolean(settings[key]);
    }
    themeSelect.value = settings.themePreset || 'default';
    updateDisabledState(Boolean(settings.enabled));

    for (const key of TOGGLE_KEYS) {
      const el = document.getElementById(key);
      if (!el) continue;
      el.addEventListener('change', async () => {
        const val = el.checked;
        await CFG.saveSettings({ [key]: val });
        if (key === 'enabled') updateDisabledState(val);
        setStatus('保存しました');
      });
    }

    themeSelect.addEventListener('change', async () => {
      await CFG.saveSettings({ themePreset: themeSelect.value });
      setStatus('テーマを変更しました');
    });

    exportBtn.addEventListener('click', async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        setStatus('アクティブなタブが見つかりません');
        return;
      }
      try {
        const res = await chrome.tabs.sendMessage(tab.id, { type: 'export_markdown' });
        if (res && res.ok) setStatus(`保存しました (${res.count} メッセージ)`);
        else setStatus('会話内容を取得できませんでした');
      } catch {
        setStatus('Antigravity Web のタブで実行してください');
      }
    });

    openOptionsBtn.addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });
  }

  init().catch((err) => {
    setStatus(`エラー: ${err.message}`);
  });
})();
