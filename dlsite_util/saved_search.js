(() => {
  const ACTIVE_CLASS = 'dlsite-util-list-dropdowns-active';
  const RESERVE_VAR = '--dlsite-util-list-reserve';
  // 新ヘッダー（トップページなど）と旧ヘッダー（検索結果・ジャンルページなど）の両方に対応する。
  const ANCHOR_SELECTOR = '.header-search-area__detail, .headerCore-sub .detailedSearch';

  const FOLLOW_API_URL = '/api/users/maniax/fetchUserFavoriteFollowList';
  const SEARCH_API_URL = '/api/users/maniax/fetchUserFavoriteSearchWords';
  const FOLLOW_EDIT_URL = 'https://www.dlsite.com/maniax/mypage/followlist';
  const EDIT_URL = 'https://www.dlsite.com/maniax/mypage/searchword';

  const FOLLOW_EDIT_LABEL = 'フォローリストを編集…';
  const EDIT_LABEL = '保存した検索条件を編集…';
  const GAP_PX = 10;
  const REFRESH_INTERVAL_MS = 30000;

  const DROPDOWN_CONFIGS = [
    {
      id: 'follow',
      attr: 'data-dlsite-follow-list-select',
      className: 'dlsite-util-select--follow',
      placeholder: 'フォローリスト',
      loadingLabel: '読み込み中…',
      emptyLabel: 'フォローリストなし',
      errorLabel: '読み込めません',
      apiUrl: FOLLOW_API_URL,
      stateKey: 'follow',
      footerOption: { label: FOLLOW_EDIT_LABEL, url: FOLLOW_EDIT_URL }
    },
    {
      id: 'search',
      attr: 'data-dlsite-saved-search-select',
      className: 'dlsite-util-select--search',
      placeholder: '保存した検索条件',
      loadingLabel: '読み込み中…',
      emptyLabel: '保存した検索条件なし',
      errorLabel: '読み込めません',
      apiUrl: SEARCH_API_URL,
      stateKey: 'search',
      footerOption: { label: EDIT_LABEL, url: EDIT_URL }
    }
  ];

  const LIST_CONFIGS = DROPDOWN_CONFIGS.filter((config) => config.stateKey);
  const CONFIG_BY_ID = new Map(DROPDOWN_CONFIGS.map((config) => [config.id, config]));

  function createListState() {
    return {
      status: 'idle',
      groups: [],
      lastFetchedAt: 0,
      inflight: null
    };
  }

  const listStates = {
    follow: createListState(),
    search: createListState()
  };

  let positionRaf = 0;

  /** @type {Map<Element, Map<string, HTMLSelectElement>>} */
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
   * リスト項目の URL を、DLsite の http(s) URL に解決する。それ以外の URL は空文字にする。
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
   * fetchUserFavoriteFollowList / fetchUserFavoriteSearchWords の応答を、
   * プルダウン表示用のフォルダー配列に整える。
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
   * 選択中の値を、その値を持つ選択肢が残っていれば復元する。
   * @param {HTMLSelectElement} select
   * @param {string} previousValue
   */
  function restoreSelectedValue(select, previousValue) {
    if (!previousValue) return;
    const exists = Array.from(select.options)
      .some((option) => !option.disabled && option.value === previousValue);
    if (exists) select.value = previousValue;
  }

  /**
   * 選択中の値を保ったまま、select の中身を現在の状態に合わせて作り直す。
   * @param {HTMLSelectElement} select
   * @param {object} config
   */
  function renderSelect(select, config) {
    const previousValue = select.value;
    select.replaceChildren();

    const addPlaceholder = (label) => {
      const placeholder = new Option(label, '', true, true);
      placeholder.disabled = true;
      select.add(placeholder);
    };

    let title = `${config.placeholder}を選ぶ`;

    const listState = listStates[config.stateKey];
    const hasGroups = listState.groups.length > 0;
    let placeholderLabel = config.placeholder;

    if (!hasGroups) {
      if (listState.status === 'loading' || listState.status === 'idle') {
        placeholderLabel = config.loadingLabel;
        title = `${config.placeholder}を読み込み中`;
      } else if (listState.status === 'error') {
        placeholderLabel = config.errorLabel;
        title = `${config.placeholder}を読み込めませんでした`;
      } else {
        placeholderLabel = config.emptyLabel;
        title = `${config.placeholder}はありません`;
      }
    }

    addPlaceholder(placeholderLabel);

    for (const group of listState.groups) {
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

    if (config.footerOption) {
      select.add(new Option(config.footerOption.label, config.footerOption.url));
    }

    // 保存条件がない場合や取得中でも、最下段の編集ページへの項目は選べるようにする。
    select.disabled = !hasGroups && !config.footerOption;
    select.title = title;
    select.setAttribute('aria-label', config.placeholder);
    restoreSelectedValue(select, previousValue);
  }

  /**
   * ヘッダーの外側に置くプルダウン要素を作る。
   * @param {object} config
   * @returns {HTMLSelectElement}
   */
  function createSelect(config) {
    const select = document.createElement('select');
    select.className = `dlsite-util-select dlsite-util-select--overlay ${config.className}`;
    select.setAttribute(config.attr, '');
    select.style.visibility = 'hidden';
    renderSelect(select, config);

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
    for (const selects of overlays.values()) {
      for (const [id, select] of selects) {
        renderSelect(select, CONFIG_BY_ID.get(id));
      }
    }
  }

  /**
   * こだわり条件ボタンの左隣から左へ向かって、各プルダウンの位置を合わせる。
   * CSS で非表示になっているプルダウンは幅 0 として扱い、場所を空けない。
   */
  function positionOverlays() {
    positionRaf = 0;

    for (const [anchor, selects] of overlays) {
      let anchorRect = anchor.getBoundingClientRect();
      const anchorVisible = anchor.isConnected
        && anchorRect.width > 0
        && anchorRect.height > 0;

      if (!anchorVisible) {
        for (const select of selects.values()) {
          select.style.display = 'none';
          select.style.visibility = 'hidden';
        }
        continue;
      }

      const visible = [];
      for (const config of DROPDOWN_CONFIGS) {
        const select = selects.get(config.id);
        if (!select) continue;

        select.style.display = '';
        const rect = select.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          select.style.visibility = 'hidden';
          continue;
        }

        visible.push({ select, width: rect.width, height: rect.height });
      }

      const totalWidth = visible.reduce((sum, item) => sum + item.width, 0);
      const reserve = Math.ceil(totalWidth + GAP_PX * (visible.length + 1));
      document.documentElement.style.setProperty(RESERVE_VAR, `${reserve}px`);

      anchorRect = anchor.getBoundingClientRect();
      let right = anchorRect.left - GAP_PX;

      for (let i = visible.length - 1; i >= 0; i -= 1) {
        const { select, width, height } = visible[i];
        const left = right - width;
        const top = anchorRect.top + (anchorRect.height - height) / 2;
        select.style.left = `${Math.round(left)}px`;
        select.style.top = `${Math.round(top)}px`;
        select.style.visibility = 'visible';
        right = left - GAP_PX;
      }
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

    for (const [anchor, selects] of overlays) {
      if (anchor.isConnected && current.has(anchor)) continue;
      for (const select of selects.values()) {
        select.remove();
      }
      overlays.delete(anchor);
    }

    let added = false;
    const mountPoint = document.body || document.documentElement;

    for (const anchor of anchors) {
      let selects = overlays.get(anchor);
      if (!selects) {
        selects = new Map();
        overlays.set(anchor, selects);
      }

      for (const config of DROPDOWN_CONFIGS) {
        if (selects.has(config.id)) continue;

        const select = createSelect(config);
        mountPoint.appendChild(select);
        selects.set(config.id, select);
        added = true;
      }
    }

    const active = overlays.size > 0;
    document.documentElement.classList.toggle(ACTIVE_CLASS, active);
    if (!active) {
      document.documentElement.style.removeProperty(RESERVE_VAR);
    }

    if (added) schedulePosition();

    return added;
  }

  /**
   * 1 つのリストを取得して、対応するプルダウンに反映する。
   * @param {object} config
   * @param {{ silent?: boolean }} [options]
   * @returns {Promise<void>}
   */
  function loadList(config, { silent = false } = {}) {
    const listState = listStates[config.stateKey];
    if (listState.inflight) return listState.inflight;

    if (!silent || listState.groups.length === 0) {
      listState.status = 'loading';
      updateSelects();
    }

    listState.inflight = (async () => {
      try {
        const response = await fetch(config.apiUrl, {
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
        listState.status = 'ready';
        listState.groups = normalizeGroups(data);
      } catch (error) {
        console.warn(`[dlsite-util] ${config.placeholder}を取得できませんでした`, error);
        listState.status = 'error';
      } finally {
        listState.lastFetchedAt = Date.now();
        listState.inflight = null;
        updateSelects();
      }
    })();

    return listState.inflight;
  }

  function loadMissingLists({ retryErrors = false } = {}) {
    for (const config of LIST_CONFIGS) {
      const listState = listStates[config.stateKey];
      if (listState.status !== 'idle' && !(retryErrors && listState.status === 'error')) continue;
      loadList(config, { silent: listState.groups.length > 0 });
    }
  }

  function refreshLists(minIntervalMs) {
    for (const config of LIST_CONFIGS) {
      const listState = listStates[config.stateKey];
      if (listState.inflight) continue;
      if (minIntervalMs > 0 && Date.now() - listState.lastFetchedAt < minIntervalMs) continue;
      loadList(config, { silent: true });
    }
  }

  /**
   * 拡張機能の初期化と、ヘッダーが再描画されたときの追従を開始する。
   */
  function init() {
    const added = ensureOverlays();
    if (added) {
      loadMissingLists();
    }

    let rafScheduled = false;
    const observer = new MutationObserver(() => {
      if (rafScheduled) return;
      rafScheduled = true;
      requestAnimationFrame(() => {
        rafScheduled = false;
        const addedNow = ensureOverlays();
        schedulePosition();
        if (addedNow) {
          loadMissingLists({ retryErrors: true });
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
      refreshLists(5000);
    });

    window.addEventListener('focus', () => {
      if (overlays.size === 0) return;
      refreshLists(REFRESH_INTERVAL_MS);
    });

    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      if (overlays.size === 0) return;
      refreshLists(0);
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
      EDIT_LABEL,
      FOLLOW_EDIT_URL,
      FOLLOW_EDIT_LABEL
    };
  } else if (typeof document !== 'undefined') {
    init();
  }
})();
