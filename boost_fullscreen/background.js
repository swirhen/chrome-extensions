'use strict';

// タブの音声が tabCapture で取得されている間、Chrome はページの全画面要求を
// タブの中だけで処理し、ウィンドウを全画面にしない。
// そこで、ページが全画面なのにウィンドウがそうなっていないときだけ、
// F11 と同じ全画面に切り替え、ページの全画面が終わったら元に戻す。

// 通常の全画面処理でウィンドウの状態が変わり終わるのを待つ時間
const SETTLE_MS = 150;

const keyOf = (windowId) => `window-${windowId}`;

// 切り替えと復帰が入れ違わないよう、届いた順に 1 つずつ処理する
let queue = Promise.resolve();
const enqueue = (task) => {
  queue = queue.then(task).catch((error) => {
    console.warn('ウィンドウの切り替えに失敗しました', error);
  });
  return queue;
};

const enter = async (tabId, windowId) => {
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  const { state } = await chrome.windows.get(windowId);
  // 通常どおり全画面になった場合と、利用者が先に F11 を押していた場合は何もしない
  if (state === 'fullscreen') {
    return;
  }
  // Service Worker が停止しても戻せるように、元の状態を保存しておく
  await chrome.storage.session.set({ [keyOf(windowId)]: { tabId, state } });
  await chrome.windows.update(windowId, { state: 'fullscreen' });
};

const restore = async (windowId, isTarget) => {
  const key = keyOf(windowId);
  const saved = (await chrome.storage.session.get(key))[key];
  if (!saved || !isTarget(saved.tabId)) {
    return;
  }
  await chrome.storage.session.remove(key);
  const { state } = await chrome.windows.get(windowId);
  // 途中で利用者が F11 で解除していたら、その状態を優先する
  if (state === 'fullscreen') {
    await chrome.windows.update(windowId, { state: saved.state });
  }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'page-fullscreen' || !sender.tab) {
    return false;
  }
  const { id: tabId, windowId } = sender.tab;
  enqueue(() => (message.active
    ? enter(tabId, windowId)
    : restore(windowId, (savedTabId) => savedTabId === tabId)
  )).then(() => sendResponse());
  // 処理が終わるまで Service Worker を生かしておく
  return true;
});

// 別のタブに切り替えたら、通常の全画面と同じように解除する
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  enqueue(() => restore(windowId, (savedTabId) => savedTabId !== tabId));
});

chrome.tabs.onRemoved.addListener((tabId, { windowId, isWindowClosing }) => {
  enqueue(() => (isWindowClosing
    ? chrome.storage.session.remove(keyOf(windowId))
    : restore(windowId, (savedTabId) => savedTabId === tabId)));
});
