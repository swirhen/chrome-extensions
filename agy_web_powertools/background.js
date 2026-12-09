importScripts('defaults.js');

const notificationTabMap = new Map();

// 更新時に、廃止した設定キーをストレージから消す
chrome.runtime.onInstalled.addListener(() => {
  const CFG = globalThis.AGY_WEB_CONFIG;
  if (!CFG) return;
  chrome.storage.sync.remove(CFG.LEGACY_SYNC_KEYS).catch(() => {});
  chrome.storage.local.remove(CFG.LEGACY_LOCAL_KEYS).catch(() => {});
});

// ツールバーのアイコンは設定ページを開くだけ（ポップアップは廃止。設定はクイック概要か設定ページで行う）
chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return;

  // content script からは chrome.fontSettings を呼べないため、ここで一覧を返す
  if (message.type === 'get_font_list') {
    chrome.fontSettings.getFontList()
      .then((fonts) => sendResponse({
        ok: true,
        fonts: fonts.map((f) => ({ id: f.fontId, name: f.displayName }))
      }))
      .catch(() => sendResponse({ ok: false, fonts: [] }));
    return true;
  }

  if (message.type === 'open_options') {
    chrome.runtime.openOptionsPage().catch(() => {});
    return;
  }

  if (message.type === 'set_unread_badge') {
    if (sender.tab && typeof sender.tab.id === 'number') {
      chrome.tabs.sendMessage(
        sender.tab.id,
        { type: 'apply_unread_badge', count: Number(message.count) || 0 },
        { frameId: 0 }
      ).catch(() => {});
    }
    return;
  }

  if (message.type !== 'notify_complete' && message.type !== 'notify_stall') return;

  const title = typeof message.title === 'string' && message.title.trim()
    ? message.title.trim()
    : 'Antigravity Web';
  const heading = message.type === 'notify_stall'
    ? `応答が止まっているようです（${Number(message.seconds) || 90} 秒更新なし）`
    : '応答が完了しました';
  const notifId = `agy-web-done-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (sender.tab && typeof sender.tab.id === 'number') {
    notificationTabMap.set(notifId, {
      tabId: sender.tab.id,
      windowId: sender.tab.windowId
    });
  }

  chrome.notifications.create(notifId, {
    type: 'basic',
    iconUrl: 'icons/icon_128.png',
    title: heading,
    message: title
  });
});

chrome.notifications.onClicked.addListener((notifId) => {
  const target = notificationTabMap.get(notifId);
  notificationTabMap.delete(notifId);
  chrome.notifications.clear(notifId);

  if (!target) return;
  if (typeof target.windowId === 'number') {
    chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
  }
  chrome.tabs.update(target.tabId, { active: true }).catch(() => {});
});

chrome.notifications.onClosed.addListener((notifId) => {
  notificationTabMap.delete(notifId);
});
