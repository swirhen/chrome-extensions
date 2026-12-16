// world: "MAIN" で動き、アプリの React 内部（Context の値）を使う操作をまとめる。
//   1. 会話の Markdown 出力（全ステップを取得して元の Markdown を組み立てる）
//   2. 長文の貼り付けを .txt 添付に変換
//   3. 常時表示にした目次の項目へ、発言の冒頭をツールチップとして付ける
// 設定は content.js が <html> の data 属性で渡す。
(() => {
  const CMD_SOURCE = 'agy-web-powertools-cmd';
  const EXPORT_SOURCE = 'agy-web-powertools-export';
  const PASTE_ATTR = 'data-agy-web-paste-file';
  const OUTLINE_ATTR = 'data-agy-web-keep-outline';
  // アプリ側の上限に合わせる（テキスト添付は 1MB、添付は 5 個まで）
  const PASTE_MAX_BYTES = 1048576;
  const PASTE_MAX_ATTACHMENTS = 5;

  // ---- React の Context を読む ----

  function fiberOf(el) {
    if (!el) return null;
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    return key ? el[key] : null;
  }

  // 要素から親へ辿り、条件に合う Context Provider の値を返す（tag 10 = ContextProvider）
  function findContextValue(el, test) {
    for (let node = fiberOf(el); node; node = node.return) {
      if (node.tag !== 10) continue;
      const value = node.memoizedProps?.value;
      if (!value || typeof value !== 'object') continue;
      try {
        if (test(value)) return value;
      } catch {
        // 読めない値は飛ばす
      }
    }
    return null;
  }

  function getConversationId() {
    const m = location.pathname.match(/\/c\/([^/?#]+)/);
    return m ? m[1] : '';
  }

  function findAnchor() {
    return document.querySelector('[data-testid="conversation-view"] [data-testid="agent-input-box"]')
      || document.querySelector('[data-testid="agent-input-box"]')
      || document.querySelector('[data-testid="conversation-view"]');
  }

  // ---- 1. Markdown 出力 ----

  async function fetchAllSteps(conversationId) {
    const service = findContextValue(findAnchor(), (v) => typeof v.getCascadeTrajectory === 'function');
    if (!service) return null;
    const res = await service.getCascadeTrajectory({ cascadeId: conversationId });
    const first = res?.trajectory?.steps;
    if (!Array.isArray(first)) return null;
    const steps = [...first];
    const total = Number(res.numTotalSteps) || steps.length;
    // 1 回で全部返らないときは続きを取る
    while (steps.length < total && typeof service.getCascadeTrajectorySteps === 'function') {
      const page = await service.getCascadeTrajectorySteps({ cascadeId: conversationId, stepOffset: steps.length });
      if (!page?.steps?.length) break;
      steps.push(...page.steps);
    }
    return { steps, partial: steps.length < total };
  }

  function baseName(uri) {
    const last = String(uri || '').split(/[/\\]/).filter(Boolean).pop() || '';
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  }

  // @メンションなど、文字以外の入力項目の表示名
  function mentionLabel(item) {
    const v = item?.scopeItem?.value;
    if (!v || typeof v !== 'object') return '';
    if (item.scopeItem.case === 'slashCommand') return v.info?.name ? `/${v.info.name}` : '';
    const name = v.displayName || v.title || v.nodeName || v.ruleName || v.name
      || baseName(v.absoluteUri || v.uri) || v.relativePath || v.url || item.scopeItem.case;
    return name ? `@${name}` : '';
  }

  function userText(value) {
    const items = Array.isArray(value?.items) ? value.items : [];
    let text = items.map((it) => {
      if (it?.chunk?.case === 'text') return String(it.chunk.value || '');
      if (it?.chunk?.case === 'item') return mentionLabel(it.chunk.value);
      return '';
    }).join('').trim();
    if (!text) text = String(value?.userResponse || '').trim();
    const files = (Array.isArray(value?.media) ? value.media : [])
      .map((m) => String(m?.description || baseName(m?.uri) || m?.mimeType || '').trim())
      .filter(Boolean);
    if (files.length > 0) text = [text, `_添付: ${files.join(', ')}_`].filter(Boolean).join('\n\n');
    return text;
  }

  // 途中で終わったコードブロックが、以降の発言を巻き込まないように閉じる
  function closeFences(text) {
    const src = text.replace(/\r\n?/g, '\n');
    let open = null;
    for (const line of src.split('\n')) {
      const m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (!m) continue;
      if (!open) {
        if (m[1][0] === '`' && m[2].includes('`')) continue;
        open = m[1];
      } else if (m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim()) {
        open = null;
      }
    }
    return open ? `${src}\n${open}` : src;
  }

  function stepsToBlocks(steps) {
    const blocks = [];
    const push = (role, text) => {
      const clean = closeFences(String(text || '').trim());
      if (!clean) return;
      const last = blocks[blocks.length - 1];
      if (last && last.role === role && role === 'Assistant') last.parts.push(clean);
      else blocks.push({ role, parts: [clean] });
    };
    for (const st of steps) {
      const value = st?.step?.value;
      switch (st?.step?.case) {
        case 'userInput':
          push('User', userText(value));
          break;
        case 'plannerResponse':
          push('Assistant', value?.modifiedResponse || value?.response);
          break;
        case 'notifyUser':
          push('Assistant', value?.message);
          break;
        default:
          break;
      }
    }
    return blocks;
  }

  async function exportMarkdown() {
    const conversationId = getConversationId();
    if (!conversationId) return { ok: false, reason: 'no-conversation' };
    const fetched = await fetchAllSteps(conversationId);
    const blocks = fetched ? stepsToBlocks(fetched.steps) : [];
    if (blocks.length === 0) return { ok: false, reason: 'no-data' };
    return {
      ok: true,
      body: blocks.map((b) => `## ${b.role}\n\n${b.parts.join('\n\n')}\n`).join('\n---\n\n'),
      count: blocks.length,
      partial: fetched.partial
    };
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.source !== CMD_SOURCE || e.data.cmd !== 'export_markdown') return;
    const { requestId } = e.data;
    exportMarkdown()
      .catch(() => ({ ok: false, reason: 'error' }))
      .then((result) => window.postMessage({ source: EXPORT_SOURCE, requestId, ...result }, '*'));
  });

  // ---- 2. 長文の貼り付けを添付に変換 ----

  // Ctrl+Shift+V（書式なし貼り付け）は、変換せずにそのまま貼る手段として残す
  let plainPasteAt = 0;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') plainPasteAt = e.shiftKey ? Date.now() : 0;
  }, true);

  function findInputBox(editable) {
    const ctx = findContextValue(editable, (v) => typeof v.inputBoxRef?.current?.attachFiles === 'function');
    const box = ctx?.inputBoxRef?.current;
    if (!box) return null;
    // 別の入力欄（脇の質問欄など）への貼り付けを、会話の入力欄に添付しない
    const card = typeof box.getInputCardElement === 'function' ? box.getInputCardElement() : null;
    const owns = card ? card.contains(editable) : Boolean(editable.closest('[data-testid="agent-input-box"]'));
    return owns ? box : null;
  }

  // モデルが text/plain の添付を受け付けると分かるときだけ変換する
  // （受け付けないとアプリがエラーを出して、貼り付けた文章が入らないため）
  function modelAcceptsText(editable) {
    const ctx = findContextValue(editable, (v) => Boolean(v.cascadeContext?.state?.selectedModel));
    const map = ctx?.cascadeContext.state.selectedModel.supportedMimeTypes;
    if (!map) return true;
    return (typeof map.get === 'function' ? map.get('text/plain') : map['text/plain']) === true;
  }

  function pasteAsText(editable, text) {
    if (!editable.isConnected) return;
    const data = new DataTransfer();
    data.setData('text/plain', text);
    editable.focus();
    editable.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }

  document.addEventListener('paste', (e) => {
    const threshold = Number(document.documentElement.getAttribute(PASTE_ATTR)) || 0;
    // isTrusted でないものは、下書きの復元や上の pasteAsText による貼り付け
    if (threshold <= 0 || !e.isTrusted || e.defaultPrevented) return;
    if (Date.now() - plainPasteAt < 1000) return;
    const editable = e.target instanceof Element ? e.target.closest('[contenteditable="true"]') : null;
    const clip = e.clipboardData;
    if (!editable || !clip || clip.files.length > 0) return;
    const text = clip.getData('text/plain');
    if (text.length < threshold) return;

    const box = findInputBox(editable);
    if (!box || !modelAcceptsText(editable)) return;
    const current = box.getMediaAttachments?.();
    const attached = Array.isArray(current) ? current : [];
    if (attached.length >= PASTE_MAX_ATTACHMENTS) return;

    const used = new Set(attached.map((m) => String(m?.description || '').toLowerCase()));
    let seq = 1;
    while (used.has(`pasted-${seq}.txt`)) seq += 1;
    const file = new File([text], `pasted-${seq}.txt`, { type: 'text/plain' });
    if (file.size > PASTE_MAX_BYTES) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    Promise.resolve()
      .then(() => box.attachFiles([file]))
      .catch(() => pasteAsText(editable, text));
  }, true);

  // ---- 3. 目次のツールチップ ----

  // 狭い幅ではアプリのホバーカードが開かないため、代わりに title で発言の冒頭を見せる
  function syncOutlineTitles() {
    const nav = document.querySelector('[data-testid="conversation-navigator"]');
    if (!nav) return;
    const active = document.documentElement.hasAttribute(OUTLINE_ATTR) && nav.classList.contains('invisible');
    const buttons = nav.querySelectorAll('button[data-turn-index]');
    if (!active) {
      for (const btn of buttons) btn.removeAttribute('title');
      return;
    }
    const turns = findContextValue(nav, (v) => typeof v.jumpTo === 'function' && Array.isArray(v.turns))?.turns;
    const state = findContextValue(nav, (v) => typeof v.cascadeContext?.state?.agentStateProvider?.getState === 'function')
      ?.cascadeContext.state.agentStateProvider.getState();
    const steps = state?.trajectorySlice?.stepsInSlice || [];
    const textByStep = new Map();
    for (const st of steps) {
      if (st?.step?.case !== 'userInput') continue;
      const index = st.metadata?.sourceTrajectoryStepInfo?.stepIndex;
      if (index !== undefined) textByStep.set(Number(index), st.step.value);
    }
    for (const btn of buttons) {
      const i = Number(btn.dataset.turnIndex);
      const value = textByStep.get(Number(turns?.[i]?.startStepIndex));
      const head = value ? userText({ ...value, media: [] }).replace(/\s+/g, ' ').slice(0, 80) : '';
      const title = head ? `${i + 1}. ${head}` : `${i + 1} 番目の発言`;
      if (btn.title !== title) btn.title = title;
    }
  }

  setInterval(() => {
    if (document.hidden) return;
    try {
      syncOutlineTitles();
    } catch {
      // ツールチップは補助なので、読めなくても何もしない
    }
  }, 1500);

  // ---- 4. 単一チルダ (~) 取り消し線の修正 (#618) ----
  const ENABLED_ATTR = 'data-agy-web-enabled';
  const isExtEnabled = () => document.documentElement.hasAttribute(ENABLED_ATTR);
  const singleTildeCache = new WeakMap();
  const pendingSingleTildeRoots = new Set();
  let singleTildeTimer = null;

  function normalizeSingleTildeText(raw) {
    return String(raw || '')
      .replace(/\\([\\`*_{}[\]()#+\-.!~<>])/g, '$1')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(\*\*|__|\*|_)([\s\S]*?)\1/g, '$2')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function scanMarkdownDelSpans(markdown) {
    const src = String(markdown || '');
    if (!src.includes('~') && !/<del\b/i.test(src)) return [];
    const spans = [];
    const stack = [];
    const n = src.length;
    const isSpace = (ch) => !ch || /\s/.test(ch);
    const isPunct = (ch) => Boolean(ch && /[\p{P}\p{S}]/u.test(ch));
    const isCjk = (ch) => Boolean(ch && /[\u3000-\u9fff\uf900-\ufaff\uac00-\ud7af]/u.test(ch));
    const isTableDelimLine = (line) => /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)+\|?\s*$/.test(line);
    let i = 0;
    let atLineStart = true;
    let fenceChar = '';
    let fenceLen = 0;
    let lineIsHeading = false;
    let inTableRow = false;

    while (i < n) {
      const ch = src[i];
      if (atLineStart) {
        let j = i;
        while (j < n && (src[j] === ' ' || src[j] === '\t' || src[j] === '>')) j++;
        if (fenceChar) {
          let k = j;
          while (k < n && src[k] === fenceChar) k++;
          let rest = k;
          while (rest < n && (src[rest] === ' ' || src[rest] === '\t')) rest++;
          if (k - j >= fenceLen && (rest === n || src[rest] === '\n' || src[rest] === '\r')) {
            fenceChar = '';
            fenceLen = 0;
          }
          const nl = src.indexOf('\n', i);
          i = nl === -1 ? n : nl + 1;
          continue;
        }
        if (src[j] === '`' || src[j] === '~') {
          let k = j;
          while (k < n && src[k] === src[j]) k++;
          if (k - j >= 3) {
            const nl = src.indexOf('\n', k);
            const info = src.slice(k, nl === -1 ? n : nl);
            if (src[j] === '~' || !info.includes('`')) {
              fenceChar = src[j];
              fenceLen = k - j;
              stack.length = 0;
              lineIsHeading = false;
              inTableRow = false;
              i = nl === -1 ? n : nl + 1;
              continue;
            }
          }
        }
        const nl = src.indexOf('\n', j);
        const lineRest = src.slice(j, nl === -1 ? n : nl).replace(/\r$/, '');
        if (/^#{1,6}(?:\s|$)/.test(lineRest)) {
          stack.length = 0;
          lineIsHeading = true;
          inTableRow = false;
        } else if (/^([-*_])(?:\s*\1){2,}\s*$/.test(lineRest)) {
          stack.length = 0;
          lineIsHeading = false;
          inTableRow = false;
        } else if (lineRest.startsWith('|') || (inTableRow && lineRest.includes('|'))) {
          stack.length = 0;
          lineIsHeading = false;
          inTableRow = true;
        } else if (lineRest.includes('|') && nl !== -1) {
          const nextNl = src.indexOf('\n', nl + 1);
          const nextLine = src.slice(nl + 1, nextNl === -1 ? n : nextNl).replace(/\r$/, '').replace(/^[\s>]+/, '');
          if (isTableDelimLine(nextLine)) {
            stack.length = 0;
            lineIsHeading = false;
            inTableRow = true;
          } else if (lineIsHeading || inTableRow) {
            stack.length = 0;
            lineIsHeading = false;
            inTableRow = false;
          }
        } else if (lineIsHeading || inTableRow) {
          stack.length = 0;
          lineIsHeading = false;
          inTableRow = false;
        }
        atLineStart = false;
      }
      if (fenceChar) {
        const nl = src.indexOf('\n', i);
        i = nl === -1 ? n : nl + 1;
        atLineStart = true;
        continue;
      }
      if (ch === '\n') {
        if (lineIsHeading || inTableRow) stack.length = 0;
        let k = i + 1;
        while (k < n && (src[k] === ' ' || src[k] === '\t' || src[k] === '\r')) k++;
        if (k < n && src[k] === '\n') stack.length = 0;
        atLineStart = true;
        i++;
        continue;
      }
      if (ch === '\\' && i + 1 < n) { i += 2; continue; }
      if (inTableRow && ch === '|') { stack.length = 0; i++; continue; }
      if (ch === '`') {
        let k = i;
        while (k < n && src[k] === '`') k++;
        const tickLen = k - i;
        let close = k;
        let found = -1;
        while (close < n) {
          if (src[close] === '`') {
            let end = close;
            while (end < n && src[end] === '`') end++;
            if (end - close === tickLen) { found = end; break; }
            close = end;
          } else {
            close++;
          }
        }
        i = found !== -1 ? found : k;
        continue;
      }
      if (ch === '$') {
        let k = i;
        while (k < n && src[k] === '$') k++;
        const dollarLen = k - i;
        if (dollarLen === 1 || dollarLen === 2) {
          let close = k;
          let found = -1;
          while (close < n) {
            if (src[close] === '\\' && close + 1 < n) { close += 2; continue; }
            if (dollarLen === 1 && src[close] === '\n') {
              let bn = close + 1;
              while (bn < n && (src[bn] === ' ' || src[bn] === '\t' || src[bn] === '\r')) bn++;
              if (bn < n && src[bn] === '\n') break;
            }
            if (src[close] === '$') {
              let end = close;
              while (end < n && src[end] === '$') end++;
              if (end - close === dollarLen) { found = end; break; }
              close = end;
            } else {
              close++;
            }
          }
          i = found !== -1 ? found : k;
          continue;
        }
        i = k;
        continue;
      }
      if (ch === ']' && src[i + 1] === '(') {
        let p = i + 2;
        let depth = 1;
        while (p < n && depth > 0) {
          if (src[p] === '\\' && p + 1 < n) { p += 2; continue; }
          if (src[p] === '\n') {
            let bn = p + 1;
            while (bn < n && (src[bn] === ' ' || src[bn] === '\t' || src[bn] === '\r')) bn++;
            if (bn < n && src[bn] === '\n') break;
          }
          if (src[p] === '(') depth++;
          else if (src[p] === ')') depth--;
          p++;
        }
        if (depth === 0) { i = p; continue; }
      }
      if (ch === '<') {
        if (/^<del(?:\s[^>]*)?>/i.test(src.slice(i, i + 64))) {
          const openMatch = /^<del(?:\s[^>]*)?>/i.exec(src.slice(i));
          const closeIdx = openMatch ? src.slice(i + openMatch[0].length).search(/<\/del\s*>/i) : -1;
          if (openMatch && closeIdx !== -1) {
            const inner = src.slice(i + openMatch[0].length, i + openMatch[0].length + closeIdx);
            const closeEnd = src.indexOf('>', i + openMatch[0].length + closeIdx) + 1;
            spans.push({ kind: 'html', text: normalizeSingleTildeText(inner) });
            i = closeEnd > i ? closeEnd : i + openMatch[0].length;
            continue;
          }
        } else {
          const autoMatch = /^<[a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*>/.exec(src.slice(i, i + 512));
          if (autoMatch) { i += autoMatch[0].length; continue; }
        }
      }
      if (ch === '~') {
        let k = i;
        while (k < n && src[k] === '~') k++;
        const runLen = k - i;
        if (runLen === 1 || runLen === 2) {
          const prev = i > 0 ? src[i - 1] : '';
          const next = k < n ? src[k] : '';
          const allowCjk = runLen === 2;
          const canOpen = !isSpace(next) && (!isPunct(next) || isSpace(prev) || isPunct(prev) || (allowCjk && isCjk(prev)));
          const canClose = !isSpace(prev) && (!isPunct(prev) || isSpace(next) || isPunct(next) || (allowCjk && isCjk(next)));
          let matchedIdx = -1;
          if (canClose) {
            for (let s = stack.length - 1; s >= 0; s--) {
              if (stack[s].len === runLen && i > stack[s].bodyStart) { matchedIdx = s; break; }
            }
          }
          if (matchedIdx !== -1) {
            const opener = stack[matchedIdx];
            stack.length = matchedIdx;
            const inner = src.slice(opener.bodyStart, i);
            spans.push({ kind: runLen === 1 ? 'single' : 'double', text: normalizeSingleTildeText(inner) });
          } else if (canOpen) {
            stack.push({ len: runLen, bodyStart: k });
          }
        }
        i = k;
        continue;
      }
      i++;
    }
    return spans;
  }

  function readMarkdownSourceForRoot(root) {
    if (!root) return null;
    try {
      let fiber = fiberOf(root);
      for (let depth = 0; fiber && depth < 8; depth++, fiber = fiber.return) {
        if (typeof fiber.memoizedProps?.markdown === 'string') return fiber.memoizedProps.markdown;
      }
    } catch {
      // 無視
    }
    return null;
  }

  function fixSingleTildeInRoot(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const dels = [...root.querySelectorAll('del')].filter((el) => !el.closest?.('code, pre'));
    if (!dels.length) {
      const prev = singleTildeCache.get(root);
      if (prev) prev.applied = false;
      return;
    }
    if (!isExtEnabled()) {
      for (const del of dels) del.removeAttribute?.('data-agy-single-tilde');
      const prev = singleTildeCache.get(root);
      if (prev) prev.applied = false;
      return;
    }
    const markdown = readMarkdownSourceForRoot(root);
    if (typeof markdown !== 'string') return;
    let cached = singleTildeCache.get(root);
    if (cached && cached.markdown === markdown && cached.applied && cached.dels?.length === dels.length && dels.every((el, idx) => el === cached.dels[idx])) {
      return;
    }
    if (!cached || cached.markdown !== markdown) {
      cached = { markdown, spans: scanMarkdownDelSpans(markdown), dels: [], applied: false };
      singleTildeCache.set(root, cached);
    }
    const spans = cached.spans;
    if (!spans.length) {
      for (const del of dels) del.removeAttribute?.('data-agy-single-tilde');
      cached.dels = dels;
      cached.applied = true;
      return;
    }
    let cursor = 0;
    const exactCount = spans.length === dels.length;
    for (let idx = 0; idx < dels.length; idx++) {
      const del = dels[idx];
      const domText = normalizeSingleTildeText(del.textContent);
      let matched = null;
      for (let s = cursor; s < spans.length; s++) {
        if (spans[s].text === domText) {
          matched = spans[s];
          cursor = s + 1;
          break;
        }
      }
      if (!matched && exactCount && cursor === idx) {
        matched = spans[idx];
        cursor = idx + 1;
      }
      if (matched?.kind === 'single') del.setAttribute?.('data-agy-single-tilde', '1');
      else del.removeAttribute?.('data-agy-single-tilde');
    }
    cached.dels = dels;
    cached.applied = true;
  }

  function fixSingleTildeInScope(scope = document) {
    if (!scope || typeof scope.querySelectorAll !== 'function') return;
    if (!isExtEnabled()) {
      for (const del of scope.querySelectorAll('[data-agy-single-tilde]')) {
        del.removeAttribute?.('data-agy-single-tilde');
        const mdRoot = del.closest?.('[data-markdown-root]');
        const prev = mdRoot && singleTildeCache.get(mdRoot);
        if (prev) prev.applied = false;
      }
      return;
    }
    const rootsSet = new Set();
    if (scope.matches?.('[data-markdown-root]')) rootsSet.add(scope);
    for (const del of scope.querySelectorAll('[data-markdown-root] del')) {
      const mdRoot = del.closest?.('[data-markdown-root]');
      if (mdRoot) rootsSet.add(mdRoot);
    }
    for (const mdRoot of rootsSet) fixSingleTildeInRoot(mdRoot);
  }

  function queueSingleTildeRoot(target) {
    if (!target) return;
    pendingSingleTildeRoots.add(target);
    if (singleTildeTimer !== null) return;
    singleTildeTimer = setTimeout(() => {
      singleTildeTimer = null;
      const targets = [...pendingSingleTildeRoots];
      pendingSingleTildeRoots.clear();
      if (!isExtEnabled()) return;
      for (const t of targets) {
        if (t === document) fixSingleTildeInScope(document);
        else if (t.isConnected !== false) fixSingleTildeInRoot(t);
      }
    }, 0);
  }

  const tildeObserver = new MutationObserver((records) => {
    if (!isExtEnabled()) return;
    for (const record of records) {
      if (record.type !== 'childList') continue;
      const mdRoot = record.target?.closest?.('[data-markdown-root]');
      if (mdRoot) {
        if (singleTildeCache.has(mdRoot)) {
          queueSingleTildeRoot(mdRoot);
        } else {
          for (const node of record.addedNodes || []) {
            if (node?.nodeType === 1 && (node.tagName === 'DEL' || node.querySelector?.('del'))) {
              queueSingleTildeRoot(mdRoot);
              break;
            }
          }
        }
      } else {
        for (const node of record.addedNodes || []) {
          if (node?.nodeType === 1 && (node.matches?.('[data-markdown-root]') || node.querySelector?.('[data-markdown-root] del'))) {
            queueSingleTildeRoot(node.matches?.('[data-markdown-root]') ? node : document);
            break;
          }
        }
      }
    }
  });
  if (document.body) {
    tildeObserver.observe(document.body, { childList: true, subtree: true });
  }
  new MutationObserver(() => fixSingleTildeInScope(document)).observe(document.documentElement, {
    attributes: true,
    attributeFilter: [ENABLED_ATTR]
  });
  fixSingleTildeInScope(document);
  // ---- 5. 会話切替時に概要パネルの展開を維持（狭幅オーバーレイ防止、#654） ----
  const KEEP_OVERVIEW_ATTR = 'data-agy-web-keep-overview';
  let overviewSnapshot = { id: '', open: false };

  function syncKeepOverview() {
    const panel = findContextValue(
      findAnchor() || document.querySelector('[data-testid="overview-panel"]'),
      (v) => v?.cascadeId && typeof v.togglePanel === 'function' && typeof v.setOverlayOpen === 'function'
    );
    if (!panel) return;
    if (!document.documentElement.hasAttribute(KEEP_OVERVIEW_ATTR)) {
      overviewSnapshot = { id: panel.cascadeId, open: Boolean(panel.isPanelVisible) };
      return;
    }
    if (overviewSnapshot.id && overviewSnapshot.id !== panel.cascadeId) {
      if (overviewSnapshot.open && !panel.isPanelVisible) {
        if (panel.presentation !== 'dropdown' && panel.breakpoint !== 'small') {
          try {
            panel.togglePanel();
          } catch {
            // 無視
          }
        }
      }
    }
    overviewSnapshot = { id: panel.cascadeId, open: Boolean(panel.isPanelVisible) };
  }

  setInterval(() => {
    if (document.hidden) return;
    try {
      syncKeepOverview();
    } catch {
      // 無視
    }
  }, 800);
  window.addEventListener('popstate', () => {
    setTimeout(syncKeepOverview, 250);
  });
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest('a[href^="/c/"]') : null;
    if (t) {
      setTimeout(syncKeepOverview, 250);
      setTimeout(syncKeepOverview, 800);
    }
  }, true);
})();
