(() => {
  const DEFAULTS = {
    enabled: true,
    translateUi: true,
    compactLayout: true,
    userBubbleEnabled: false,
    userBubblePreset: 'accent',
    userBubbleCustomColor: '#6366f1',
    userBubbleStrength: 20,
    autoExpandThinking: false,
    autoCollapseMcp: false,
    desktopNotification: false,
    stallDetection: true,
    draftPersistence: true,
    pasteAsFile: false,
    pasteAsFileThreshold: 2000,
    keepTurnOutline: true,
    keepOverviewOpen: false,
    sidebarRunningGroup: false,
    composerQuotaHalo: false,
    composerQuotaHaloWindow: 'auto',
    showTelemetryBar: true,
    showOverviewProgress: true,
    showOverviewQuota: true,
    showTitlebarQuickButton: true,
    compactIndicators: false,
    mutedIndicators: false,
    themePreset: 'default',
    uiFont: '',
    uiFontWeight: 0,
    codeFont: '',
    customCss: ''
  };

  // 廃止した設定キー（ストレージに残っていれば background.js が削除する）
  const LEGACY_SYNC_KEYS = ['hideVoiceButton', 'showOverviewWidgets', 'unreadTitleBadge'];
  const LEGACY_LOCAL_KEYS = ['customDict'];

  const BUBBLE_PRESETS = {
    accent: { label: 'アクセントカラー', value: 'var(--primary)' },
    slate: { label: 'スレート', value: '#52647A' },
    ocean: { label: 'オーシャン', value: '#2F6FB8' },
    sage: { label: 'セージ', value: '#3D7A62' },
    amber: { label: 'アンバー', value: '#B46927' },
    rose: { label: 'ローズ', value: '#A84B68' }
  };

  const LIGHT_SEL = ':root, body, body[data-agy-theme] {';
  const DARK_SEL = ':root.dark, :root.dark body, :root.dark body[data-agy-theme], body.dark, body[data-agy-theme].dark {';

  const THEME_PRESETS = {
    default: {
      label: 'デフォルト',
      css: ''
    },
    'warm-paper': {
      label: 'ウォームペーパー (暖紙)',
      css: [
        LIGHT_SEL,
        '  --background: #FAF7F2 !important;',
        '  --foreground: #2A2520 !important;',
        '  --card: #FFFFFF !important;',
        '  --card-foreground: #2A2520 !important;',
        '  --card-border: #E6DDD0 !important;',
        '  --popover: #FFFDF9 !important;',
        '  --popover-foreground: #2A2520 !important;',
        '  --sidebar: #F2EDE4 !important;',
        '  --sidebar-foreground: #322C26 !important;',
        '  --sidebar-secondary: #EAE2D6 !important;',
        '  --sidebar-accent: #E8DFD2 !important;',
        '  --sidebar-border: #DFD5C6 !important;',
        '  --secondary: #EFE8DC !important;',
        '  --muted: #F1EBE1 !important;',
        '  --muted-foreground: #6E655A !important;',
        '  --accent: #EAE1D3 !important;',
        '  --border: #E2D9CB !important;',
        '  --input: #D8CEBF !important;',
        '  --primary: #D97757 !important;',
        '  --primary-foreground: #FFFDF9 !important;',
        '  --ring: #D97757 !important;',
        '}',
        DARK_SEL,
        '  --background: #24221E !important;',
        '  --foreground: #EFE9DF !important;',
        '  --card: #2C2924 !important;',
        '  --card-foreground: #EFE9DF !important;',
        '  --card-border: #3E3931 !important;',
        '  --popover: #302C27 !important;',
        '  --popover-foreground: #EFE9DF !important;',
        '  --sidebar: #1B1916 !important;',
        '  --sidebar-foreground: #E5DDD2 !important;',
        '  --sidebar-secondary: #26231F !important;',
        '  --sidebar-accent: #312D27 !important;',
        '  --sidebar-border: #38332C !important;',
        '  --secondary: #302C26 !important;',
        '  --muted: #2B2822 !important;',
        '  --muted-foreground: #A69C8F !important;',
        '  --accent: #35302A !important;',
        '  --border: #3C372F !important;',
        '  --input: #474138 !important;',
        '  --primary: #D98A63 !important;',
        '  --primary-foreground: #1B1916 !important;',
        '  --ring: #D98A63 !important;',
        '}'
      ].join('\n')
    },
    morandi: {
      label: 'モランディ (静謐グリーン)',
      css: [
        LIGHT_SEL,
        '  --background: #EFF3F1 !important;',
        '  --foreground: #222B2A !important;',
        '  --card: #F8FAF9 !important;',
        '  --card-foreground: #222B2A !important;',
        '  --card-border: #D2DDD8 !important;',
        '  --popover: #FAFDFB !important;',
        '  --popover-foreground: #222B2A !important;',
        '  --sidebar: #E3E9E6 !important;',
        '  --sidebar-foreground: #293332 !important;',
        '  --sidebar-secondary: #D8E1DD !important;',
        '  --sidebar-accent: #D7E1DC !important;',
        '  --sidebar-border: #CBD6D1 !important;',
        '  --secondary: #DFE7E3 !important;',
        '  --muted: #E3EBE7 !important;',
        '  --muted-foreground: #5C6B68 !important;',
        '  --accent: #D8E2DD !important;',
        '  --border: #CFDAD5 !important;',
        '  --input: #C4D1CB !important;',
        '  --primary: #5A7D7C !important;',
        '  --primary-foreground: #F8FAF9 !important;',
        '  --ring: #5A7D7C !important;',
        '}',
        DARK_SEL,
        '  --background: #181D20 !important;',
        '  --foreground: #E3EAEB !important;',
        '  --card: #20262A !important;',
        '  --card-foreground: #E3EAEB !important;',
        '  --card-border: #303A40 !important;',
        '  --popover: #242B30 !important;',
        '  --popover-foreground: #E3EAEB !important;',
        '  --sidebar: #13171A !important;',
        '  --sidebar-foreground: #D7E0E2 !important;',
        '  --sidebar-secondary: #1B2125 !important;',
        '  --sidebar-accent: #242C31 !important;',
        '  --sidebar-border: #2B343A !important;',
        '  --secondary: #242B30 !important;',
        '  --muted: #1F2529 !important;',
        '  --muted-foreground: #96A6AA !important;',
        '  --accent: #273036 !important;',
        '  --border: #30393F !important;',
        '  --input: #3B464D !important;',
        '  --primary: #6E9B99 !important;',
        '  --primary-foreground: #121719 !important;',
        '  --ring: #6E9B99 !important;',
        '}'
      ].join('\n')
    }
  };

  const LOCAL_KEYS = ['customCss'];

  function splitSettings(all) {
    const syncPart = {};
    const localPart = {};
    for (const key of Object.keys(DEFAULTS)) {
      const val = key in all ? all[key] : DEFAULTS[key];
      if (LOCAL_KEYS.includes(key)) {
        localPart[key] = val;
      } else {
        syncPart[key] = val;
      }
    }
    return { syncPart, localPart };
  }

  async function loadSettings() {
    const { syncPart: syncDefaults, localPart: localDefaults } = splitSettings(DEFAULTS);
    const [syncData, localData] = await Promise.all([
      chrome.storage.sync.get(syncDefaults),
      chrome.storage.local.get(localDefaults)
    ]);
    return { ...DEFAULTS, ...syncData, ...localData };
  }

  async function saveSettings(partial) {
    const syncPatch = {};
    const localPatch = {};
    for (const [k, v] of Object.entries(partial)) {
      if (!(k in DEFAULTS)) continue;
      if (LOCAL_KEYS.includes(k)) {
        localPatch[k] = v;
      } else {
        syncPatch[k] = v;
      }
    }
    const ops = [];
    if (Object.keys(syncPatch).length > 0) ops.push(chrome.storage.sync.set(syncPatch));
    if (Object.keys(localPatch).length > 0) ops.push(chrome.storage.local.set(localPatch));
    await Promise.all(ops);
  }

  async function resetSettings() {
    const { syncPart, localPart } = splitSettings(DEFAULTS);
    await Promise.all([
      chrome.storage.sync.set(syncPart),
      chrome.storage.local.set(localPart)
    ]);
    return { ...DEFAULTS };
  }

  globalThis.AGY_WEB_CONFIG = {
    DEFAULTS,
    BUBBLE_PRESETS,
    THEME_PRESETS,
    LOCAL_KEYS,
    LEGACY_SYNC_KEYS,
    LEGACY_LOCAL_KEYS,
    loadSettings,
    saveSettings,
    resetSettings
  };
})();
