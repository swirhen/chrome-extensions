(() => {
  'use strict';

  const notify = (active) => {
    // 拡張の更新直後など、接続先がないときの失敗は無視してよい
    try {
      chrome.runtime.sendMessage({ type: 'page-fullscreen', active }).catch(() => {});
    } catch {
      // 拡張が更新・削除され、このページのスクリプトだけが残っている
    }
  };

  // iframe 内の要素が全画面になった場合も、最上位の document でこのイベントが起きる
  document.addEventListener('fullscreenchange', () => {
    notify(document.fullscreenElement !== null);
  });

  // 全画面のままページを離れると fullscreenchange が届かないことがある
  window.addEventListener('pagehide', () => {
    if (document.fullscreenElement) {
      notify(false);
    }
  });
})();
