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
})();
