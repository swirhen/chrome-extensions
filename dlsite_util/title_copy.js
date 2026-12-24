(() => {
  const BUTTON_ATTR = 'data-dlsite-title-copy-btn';
  const DEFAULT_LABEL = 'コピー';
  const COPIED_LABEL = 'コピー済';
  const ERROR_LABEL = '失敗';
  const FEEDBACK_MS = 1500;

  /**
   * 連続する空白・改行を半角スペース1つに正規化して前後をトリムする。
   * @param {string | null | undefined} text
   * @returns {string}
   */
  function normalizeText(text) {
    if (!text) return '';
    return String(text).replace(/\s+/g, ' ').trim();
  }

  /**
   * 販売日文字列から YYMMDD 形式を生成する。
   * @param {string | null | undefined} raw
   * @returns {string}
   */
  function formatReleaseDate(raw) {
    const s = normalizeText(raw);
    if (!s) return '';

    const jpMatch = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    const sepMatch = jpMatch || s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (!sepMatch) return '';

    const yy = sepMatch[1].slice(-2);
    const mm = sepMatch[2].padStart(2, '0');
    const dd = sepMatch[3].padStart(2, '0');
    return `${yy}${mm}${dd}`;
  }

  /**
   * コピー用の整形済み文字列を組み立てる。
   * @param {{ dateYYMMDD: string, creator: string, title: string }} data
   * @returns {string}
   */
  function buildCopyText({ dateYYMMDD, creator, title }) {
    const prefix = [
      dateYYMMDD ? `[${dateYYMMDD}]` : '',
      creator ? `[${creator}]` : ''
    ].join('');

    if (prefix && title) return `${prefix} ${title}`;
    return prefix || title || '';
  }

  /**
   * 詳細値要素から表示テキストを抽出する。
   * @param {Element | null | undefined} el
   * @returns {string}
   */
  function extractValueText(el) {
    if (!el) return '';

    const makerName = el.querySelector('.c-productInfo__makerName');
    if (makerName) {
      const text = normalizeText(makerName.textContent);
      if (text) return text;
    }

    const links = Array.from(el.querySelectorAll('a'))
      .map((a) => normalizeText(a.textContent))
      .filter(Boolean);
    if (links.length > 0) {
      return links.join(', ');
    }

    return normalizeText(el.textContent);
  }

  /**
   * 商品情報テーブル・定義リストから項目名 -> 値要素の Map を作る。
   * @param {Document} doc
   * @returns {Map<string, Element>}
   */
  function getInfoMap(doc) {
    const map = new Map();

    for (const item of doc.querySelectorAll('.c-productInfo__item')) {
      const keyEl = item.querySelector('dt.c-productInfo__key, dt');
      const valEl = item.querySelector('dd.c-productInfo__value, dd');
      const key = normalizeText(keyEl?.textContent);
      if (key && valEl && !map.has(key)) {
        map.set(key, valEl);
      }
    }

    // 旧 UI（table#work_maker / table#work_outline）のフォールバック
    for (const row of doc.querySelectorAll('table#work_maker tr, table#work_outline tr')) {
      const keyEl = row.querySelector('th');
      const valEl = row.querySelector('td');
      const key = normalizeText(keyEl?.textContent);
      if (key && valEl && !map.has(key)) {
        map.set(key, valEl);
      }
    }

    return map;
  }

  /**
   * 現在の商品ページ DOM からタイトル・販売日・サークル名/作者名を抽出する。
   * @param {Document} doc
   * @returns {{ title: string, dateYYMMDD: string, creator: string }}
   */
  function extractWorkData(doc) {
    const titleEl = doc.querySelector('#work_name') || doc.querySelector('h1.headline__title');
    const title = normalizeText(titleEl?.textContent);

    const infoMap = getInfoMap(doc);

    const dateEl = infoMap.get('販売日') || infoMap.get('配信開始日');
    const dateYYMMDD = formatReleaseDate(extractValueText(dateEl));

    const creatorKeys = ['サークル名', '作者', '著者', 'ブランド名', '出版社名'];
    let creator = '';
    for (const key of creatorKeys) {
      const text = extractValueText(infoMap.get(key));
      if (text) {
        creator = text;
        break;
      }
    }

    if (!creator) {
      creator = normalizeText(doc.querySelector('.c-productInfo__makerName')?.textContent);
    }

    return { title, dateYYMMDD, creator };
  }

  /**
   * 文字列をクリップボードへコピーする。
   * @param {string} text
   * @returns {Promise<void>}
   */
  async function copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch {
        // Clipboard API が拒否された場合は execCommand へフォールバック
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();

    const ok = document.execCommand('copy');
    textarea.remove();
    if (!ok) {
      throw new Error('クリップボードへのコピーに失敗しました');
    }
  }

  /**
   * タイトル横にコピーボタンを設置する（未設置の場合のみ）。
   */
  function ensureButton() {
    const titleEl = document.querySelector('#work_name');
    if (!titleEl) return;

    const container = titleEl.parentElement;
    if (container?.querySelector(`[${BUTTON_ATTR}]`)) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dlsite-title-copy-btn';
    btn.setAttribute(BUTTON_ATTR, 'true');
    btn.setAttribute('aria-label', '作品情報をコピー');
    btn.textContent = DEFAULT_LABEL;

    let resetTimer = null;

    btn.addEventListener('click', async () => {
      const data = extractWorkData(document);
      const text = buildCopyText(data);
      if (!text) return;

      if (resetTimer !== null) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }

      try {
        await copyToClipboard(text);
        btn.textContent = COPIED_LABEL;
        btn.dataset.state = 'copied';
      } catch {
        btn.textContent = ERROR_LABEL;
        btn.dataset.state = 'error';
      }

      resetTimer = setTimeout(() => {
        btn.textContent = DEFAULT_LABEL;
        delete btn.dataset.state;
        resetTimer = null;
      }, FEEDBACK_MS);
    });

    titleEl.insertAdjacentElement('afterend', btn);
  }

  /**
   * 拡張機能の初期化と DOM 再描画への追従を開始する。
   */
  function init() {
    ensureButton();

    let rafScheduled = false;
    const observer = new MutationObserver(() => {
      if (rafScheduled) return;
      rafScheduled = true;
      requestAnimationFrame(() => {
        rafScheduled = false;
        ensureButton();
      });
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizeText,
      formatReleaseDate,
      buildCopyText,
      extractWorkData
    };
  } else if (typeof document !== 'undefined') {
    init();
  }
})();
