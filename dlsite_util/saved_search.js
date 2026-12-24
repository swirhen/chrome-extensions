(() => {
  const SELECT_ATTR = 'data-dlsite-saved-search-select';
  const ACTIVE_CLASS = 'dlsite-util-saved-search-active';
  // 新ヘッダー（トップページなど）と旧ヘッダー（検索結果・ジャンルページなど）の両方に対応する。
  const ANCHOR_SELECTOR = '.header-search-area__detail, .headerCore-sub .detailedSearch';
  const API_URL = '/api/users/maniax/fetchUserFavoriteSearchWords';
  const EDIT_URL = 'https://www.dlsite.com/maniax/mypage/searchword';

  const PLACEHOLDER_LABEL = '保存した検索条件';
  const LOADING_LABEL = '読み込み中…';
  const EMPTY_LABEL = '保存した検索条件なし';
  const ERROR_LABEL = '読み込めません';
  const EDIT_LABEL = '保存した検索条件を編集…';
  const REFRESH_INTERVAL_MS = 30000;
  const GAP_PX = 10;

  const state = {
    status: 'idle',
    groups: [],
    lastFetchedAt: 0
  };

  let inflight = null;
  let positionRaf = 0;

  /** @type {Map<Element, HTMLSelectElement>} */
  const overlays = new Map();

  /**
   * 連続する空白・改行を半角スペース1つに正規化して前後をトリムする。
   * @param {string | null | undefined} text
   * @returns {string}
   */
  function normalizeText(text) {
    if (text == null) return '';
    return String(text).replace(/\s+/g, ' ').trim();
  }

  /**
   * API の件数を、表示に使える正の整数に変換する。0・空・不正値は null にする。
   * @param {unknown} value
   * @returns {number | null}
   */
  function normalizeCount(value) {
    if (value == null || value === '') return null;
    const n = Number(String(value).replace(/,/g, ''));
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.floor(n);
  }

  /**
   * 選択肢に表示するラベルを作る。件数がある場合だけ末尾に括弧付きで付ける。
   * @param {{ name: string, count: number | null }} item
   * @returns {string}
   */
  function formatOptionLabel(item) {
    const name = normalizeText(item?.name);
    const count = normalizeCount(item?.count);
    return count == null ? name : `${name} (${count.toLocaleString('ja-JP')})`;
  }

  /**
   * 保存条件の URL を、DLsite の http(s) URL に解決する。それ以外の URL は空文字にする。
   * @param {unknown} rawUrl
   * @param {string} [baseOrigin]
   * @returns {string}
   */
  function resolveSavedSearchUrl(rawUrl, baseOrigin = 'https://www.dlsite.com') {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';

    try {
      const url = new URL(rawUrl.trim(), baseOrigin);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';

      const host = url.hostname.toLowerCase();
      if (host !== 'dlsite.com' && !host.endsWith('.dlsite.com')) return '';

      return url.href;
    } catch {
      return '';
    }
  }

  /**
   * fetchUserFavoriteSearchWords の応答を、プルダウン表示用のフォルダー配列に整える。
   * @param {unknown} raw
   * @returns {Array<{ key: string, label: string, options: Array<{ name: string, url: string, count: number | null }> }>}
   */
  function normalizeGroups(raw) {
    if (!Array.isArray(raw)) return [];

    const groups = [];
    for (const folder of raw) {
      if (!folder || typeof folder !== 'object') continue;

      const items = Array.isArray(folder.data) ? folder.data : [];
      const options = [];

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;

        const name = normalizeText(item.name);
        const url = resolveSavedSearchUrl(item.url);
        if (!name || !url) continue;

        options.push({
          name,
          url,
          count: normalizeCount(item.count)
        });
      }

      if (options.length === 0) continue;

      groups.push({
        key: folder.folder_key == null ? '' : String(folder.folder_key),
        label: normalizeText(folder.folder_name),
        options
      });
    }

    return groups;
  }

  /**
   * 選択中の値を保ったまま、select の中身を現在の状態に合わせて作り直す。
   * @param {HTMLSelectElement} select
   */
  function renderSelect(select) {
    const previousValue = select.value;
    const hasGroups = state.groups.length > 0;

    let placeholderLabel = PLACEHOLDER_LABEL;
    let title = '保存した検索条件を選ぶ';

    if (!hasGroups) {
      if (state.status === 'loading' || state.status === 'idle') {
        placeholderLabel = LOADING_LABEL;
        title = '保存した検索条件を読み込み中';
      } else if (state.status === 'error') {
        placeholderLabel = ERROR_LABEL;
        title = '保存した検索条件を読み込めませんでした';
      } else {
        placeholderLabel = EMPTY_LABEL;
        title = '保存した検索条件はありません';
      }
    }

    select.replaceChildren();

    const placeholder = new Option(placeholderLabel, '', true, true);
    placeholder.disabled = true;
    select.add(placeholder);

    for (const group of state.groups) {
      const addOption = (parent) => {
        for (const item of group.options) {
          parent.appendChild(new Option(formatOptionLabel(item), item.url));
        }
      };

      if (group.label) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.label;
        addOption(optgroup);
        select.appendChild(optgroup);
      } else {
        addOption(select);
      }
    }

    // 保存条件がない場合や取得中でも、最下段の編集ページへの項目は選べるようにする。
    select.add(new Option(EDIT_LABEL, EDIT_URL));
    select.disabled = false;
    select.title = title;
    select.setAttribute('aria-label', PLACEHOLDER_LABEL);

    if (hasGroups && previousValue) {
      select.value = previousValue;
    }
  }

  /**
   * ヘッダーの外側に置くプルダウン要素を作る。
   * @returns {HTMLSelectElement}
   */
  function createSelect() {
    const select = document.createElement('select');
    select.className = 'dlsite-saved-search-select';
    select.setAttribute(SELECT_ATTR, '');
    select.style.visibility = 'hidden';
    renderSelect(select);

    select.addEventListener('change', () => {
      const url = select.value;
      if (!url) return;
      window.location.assign(url);
    });

    return select;
  }

  /**
   * すべてのプルダウンの表示を最新の状態に更新する。
   */
  function updateSelects() {
    for (const select of overlays.values()) {
      renderSelect(select);
    }
  }

  /**
   * こだわり条件ボタンの左隣に来るよう、各プルダウンの位置を合わせる。
   */
  function positionOverlays() {
    positionRaf = 0;

    for (const [anchor, select] of overlays) {
      const anchorRect = anchor.getBoundingClientRect();
      const anchorVisible = anchor.isConnected
        && anchorRect.width > 0
        && anchorRect.height > 0;

      if (!anchorVisible) {
        select.style.display = 'none';
        select.style.visibility = 'hidden';
        continue;
      }

      select.style.display = '';
      const selectRect = select.getBoundingClientRect();
      if (selectRect.width === 0) continue;

      const left = anchorRect.left - GAP_PX - selectRect.width;
      const top = anchorRect.top + (anchorRect.height - selectRect.height) / 2;
      select.style.left = `${Math.round(left)}px`;
      select.style.top = `${Math.round(top)}px`;
      select.style.visibility = 'visible';
    }
  }

  function schedulePosition() {
    if (positionRaf) return;
    positionRaf = requestAnimationFrame(positionOverlays);
  }

  /**
   * 検索ボックスと「こだわり条件」ボタンの間に表示するプルダウンを用意する。
   * Nuxt/Vue が管理するヘッダー内は書き換えず、body 直下に置いて位置だけを合わせる。
   * @returns {boolean} 新しく用意したプルダウンがあるかどうか
   */
  function ensureOverlays() {
    const anchors = Array.from(document.querySelectorAll(ANCHOR_SELECTOR));
    const current = new Set(anchors);

    for (const [anchor, select] of overlays) {
      if (anchor.isConnected && current.has(anchor)) continue;
      select.remove();
      overlays.delete(anchor);
    }

    let added = false;
    const mountPoint = document.body || document.documentElement;

    for (const anchor of anchors) {
      if (overlays.has(anchor)) continue;

      const select = createSelect();
      select.classList.add('dlsite-saved-search-select--overlay');
      mountPoint.appendChild(select);
      overlays.set(anchor, select);
      added = true;
    }

    document.documentElement.classList.toggle(ACTIVE_CLASS, overlays.size > 0);

    if (added) schedulePosition();

    return added;
  }

  /**
   * 保存した検索条件を取得して、すべてのプルダウンに反映する。
   * @param {{ silent?: boolean }} [options]
   * @returns {Promise<void>}
   */
  function loadSavedSearches({ silent = false } = {}) {
    if (inflight) return inflight;

    if (!silent || state.groups.length === 0) {
      state.status = 'loading';
      updateSelects();
    }

    inflight = (async () => {
      try {
        const response = await fetch(API_URL, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
          }
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();
        state.status = 'ready';
        state.groups = normalizeGroups(data);
      } catch (error) {
        console.warn('[dlsite-saved-search] 保存した検索条件を取得できませんでした', error);
        state.status = 'error';
      } finally {
        state.lastFetchedAt = Date.now();
        inflight = null;
        updateSelects();
      }
    })();

    return inflight;
  }

  /**
   * 拡張機能の初期化と、ヘッダーが再描画されたときの追従を開始する。
   */
  function init() {
    const added = ensureOverlays();
    if (added && state.status === 'idle') {
      loadSavedSearches();
    }

    let rafScheduled = false;
    const observer = new MutationObserver(() => {
      if (rafScheduled) return;
      rafScheduled = true;
      requestAnimationFrame(() => {
        rafScheduled = false;
        const addedNow = ensureOverlays();
        schedulePosition();
        if (addedNow && (state.status === 'idle' || state.status === 'error')) {
          loadSavedSearches();
        }
      });
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener('scroll', schedulePosition, { passive: true, capture: true });
    window.addEventListener('resize', schedulePosition, { passive: true });
    window.addEventListener('load', schedulePosition);
    document.fonts?.ready.then(schedulePosition);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (overlays.size === 0) return;
      if (Date.now() - state.lastFetchedAt < 5000) return;
      loadSavedSearches({ silent: true });
    });

    window.addEventListener('focus', () => {
      if (overlays.size === 0) return;
      if (Date.now() - state.lastFetchedAt < REFRESH_INTERVAL_MS) return;
      loadSavedSearches({ silent: true });
    });

    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      if (overlays.size === 0) return;
      loadSavedSearches({ silent: true });
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizeText,
      normalizeCount,
      formatOptionLabel,
      resolveSavedSearchUrl,
    normalizeGroups,
    EDIT_URL,
    EDIT_LABEL
    };
  } else if (typeof document !== 'undefined') {
    init();
  }
})();
