const notificationTabMap = new Map();

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message) return;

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

  if (message.type !== 'notify_complete') return;

  const title = typeof message.title === 'string' && message.title.trim()
    ? message.title.trim()
    : 'Antigravity Web';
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
    title: '応答が完了しました',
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
