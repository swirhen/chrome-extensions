(() => {
  const CFG = globalThis.AGY_WEB_CONFIG;
  if (!CFG) return;

  const STYLE_ID = 'agy-web-powertools-style';
  const WIDGETS_CLASS = 'agy-web-composer-widgets';
  const OVERVIEW_ROOT_ID = 'agy-web-overview-root';
  const POPOVER_ID = 'agy-web-popover';
  const QUICK_TRIGGER_ID = 'agy-web-quick-trigger';
  const QUICK_POPOVER_ID = 'agy-web-quick-popover';
  const TELEMETRY_SOURCE = 'agy-web-powertools-telemetry';
  const I18N_EXCLUDE_SEL = [
    '[data-markdown-root]',
    '[data-testid="user-message-bubble"]',
    '[data-agy-web-no-i18n]',
    'code',
    'pre',
    'kbd',
    'samp',
    'textarea',
    'input',
    'select',
    '[contenteditable="true"]',
    'script',
    'style',
    'svg'
  ].join(',');

  const THINKING_TOGGLE_SEL = [
    '[data-testid*="thought"] button[aria-expanded]',
    '[data-testid*="thinking"] button[aria-expanded]',
    'button[data-testid*="thought"][aria-expanded]',
    'button[data-testid*="thinking"][aria-expanded]'
  ].join(',');

  const MCP_STEP_SEL = '[data-testid="mcp-tool-step"]';
  const MCP_ERROR_SEL = '[role="alert"],[data-testid*="error"],[data-status="error"],[data-error="true"],.text-destructive,.text-error';
  const STOP_BTN_SEL = 'button[aria-label*="Stop" i], button[title*="Stop" i], [data-testid*="stop-generating"], [data-testid="stop-button"]';

  const IS_WRAPPER_TOP = window.top === window && location.hostname === 'antigravity.google.com';
  const EXTRA_JA_DICT = {
    Pinned: 'ピン留め',
    'Pinned Actions': 'ピン留め操作',
    'Customize Sidebar': 'サイドバーをカスタマイズ',
    'Archive conversation': '会話をアーカイブ',
    'Create New Project': '新しいプロジェクトを作成',
    Plugins: 'プラグイン',
    'This Computer': 'このコンピュータ'
  };

  let settings = { ...CFG.DEFAULTS };
  let mergedDict = {};
  let isApplyingI18n = false;
  let rafScheduled = false;
  let wasRunning = false;
  let unreadCount = 0;
  let baseTitle = document.title;
  let latestTelemetry = null;
  let activePopoverType = null;
  let quotaRefreshState = { spinning: false, note: '' };
  let quotaRefreshTimer = null;
  let quotaNoteTimer = null;
  let overviewToolsExpanded = false;
  let localRunStartedAt = 0;
  let quickPopoverOpen = false;
  let quickPopoverTab = 'quota';
  let quickSettingsQuery = '';

  const originalTextMap = new WeakMap();
  const originalAttrMap = new WeakMap();
  const userCollapsedThinking = new WeakSet();
  const userExpandedMcp = new WeakSet();

  function buildDict() {
    const base = globalThis.AGY_WEB_JA_DICT || {};
    const custom = (settings.customDict && typeof settings.customDict === 'object')
      ? settings.customDict
      : {};
    mergedDict = { ...base, ...EXTRA_JA_DICT, ...custom };
  }

  function sanitizeFont(name) {
    if (typeof name !== 'string') return '';
    return name.replace(/[;{}<>]/g, '').trim();
  }

  function syncAttributesAndStyle() {
    const root = document.documentElement;
    const active = settings.enabled === true;

    const setFlag = (attr, cond) => {
      if (active && cond) root.setAttribute(attr, '1');
      else root.removeAttribute(attr);
    };

    setFlag('data-agy-web-compact', settings.compactLayout);
    setFlag('data-agy-web-bubble', settings.userBubbleEnabled);
    setFlag('data-agy-web-hide-voice', settings.hideVoiceButton);

    const uiFont = sanitizeFont(settings.uiFont);
    const codeFont = sanitizeFont(settings.codeFont);
    setFlag('data-agy-web-ui-font', Boolean(uiFont));
    setFlag('data-agy-web-code-font', Boolean(codeFont));

    if (active && settings.userBubbleEnabled) {
      const preset = CFG.BUBBLE_PRESETS[settings.userBubblePreset];
      const tint = settings.userBubblePreset === 'custom'
        ? (settings.userBubbleCustomColor || '#6366f1')
        : (preset ? preset.value : 'var(--primary)');
      const strength = Math.max(5, Math.min(60, Number(settings.userBubbleStrength) || 20));
      root.style.setProperty('--agy-web-bubble-tint', tint);
      root.style.setProperty('--agy-web-bubble-bg', `${strength}%`);
      root.style.setProperty('--agy-web-bubble-border', `${Math.min(80, strength + 18)}%`);
    } else {
      root.style.removeProperty('--agy-web-bubble-tint');
      root.style.removeProperty('--agy-web-bubble-bg');
      root.style.removeProperty('--agy-web-bubble-border');
    }

    if (active && uiFont) root.style.setProperty('--agy-web-ui-font', `"${uiFont}"`);
    else root.style.removeProperty('--agy-web-ui-font');

    if (active && codeFont) root.style.setProperty('--agy-web-code-font', `"${codeFont}"`);
    else root.style.removeProperty('--agy-web-code-font');

    let styleEl = document.getElementById(STYLE_ID);
    if (!active) {
      if (styleEl) styleEl.remove();
      return;
    }

    const themeCss = CFG.THEME_PRESETS[settings.themePreset]?.css || '';
    const customCss = typeof settings.customCss === 'string' ? settings.customCss : '';
    const combinedCss = [themeCss, customCss].filter(Boolean).join('\n\n');

    if (!combinedCss) {
      if (styleEl) styleEl.remove();
      return;
    }

    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      (document.head || root).appendChild(styleEl);
    }
    if (styleEl.textContent !== combinedCss) {
      styleEl.textContent = combinedCss;
    }
  }

  function isExcludedElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
    return Boolean(el.closest(I18N_EXCLUDE_SEL));
  }

  function translateDynamicText(trimmed) {
    const welcomeMatch = trimmed.match(/^Welcome back,\s*(.+?)\.\s*Where should we pick up\?$/);
    if (welcomeMatch) {
      return `おかえりなさい、${welcomeMatch[1]}。どこから始めますか？`;
    }
    const showMoreMatch = trimmed.match(/^Show\s+(\d+)\s+More$/i);
    if (showMoreMatch) {
      return `さらに ${showMoreMatch[1]} 件表示`;
    }
    return null;
  }

  function translateTextValue(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const translated = mergedDict[trimmed] || translateDynamicText(trimmed);
    if (!translated || translated === trimmed) return null;
    const lead = raw.match(/^\s*/)?.[0] || '';
    const trail = raw.match(/\s*$/)?.[0] || '';
    return `${lead}${translated}${trail}`;
  }

  function processI18n() {
    if (!document.body) return;
    const shouldTranslate = settings.enabled && settings.translateUi;
    isApplyingI18n = true;
    try {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent || isExcludedElement(parent)) continue;

        if (!shouldTranslate) {
          if (originalTextMap.has(node)) {
            const orig = originalTextMap.get(node);
            if (node.nodeValue !== orig) node.nodeValue = orig;
            originalTextMap.delete(node);
          }
          continue;
        }

        const current = node.nodeValue;
        if (!current || !current.trim()) continue;
        const next = translateTextValue(current);
        if (next && next !== current) {
          if (!originalTextMap.has(node)) originalTextMap.set(node, current);
          node.nodeValue = next;
        }
      }

      const attrEls = document.body.querySelectorAll('[placeholder], [aria-label], [title]');
      for (const el of attrEls) {
        if (el.closest('[data-agy-web-no-i18n], [data-markdown-root], [data-testid="user-message-bubble"]')) {
          continue;
        }
        for (const attr of ['placeholder', 'aria-label', 'title']) {
          const val = el.getAttribute(attr);
          if (!val) continue;

          if (!shouldTranslate) {
            const saved = originalAttrMap.get(el);
            if (saved && attr in saved) {
              el.setAttribute(attr, saved[attr]);
              delete saved[attr];
            }
            continue;
          }

          const translated = mergedDict[val.trim()] || translateDynamicText(val.trim());
          if (translated && translated !== val.trim()) {
            let saved = originalAttrMap.get(el);
            if (!saved) {
              saved = {};
              originalAttrMap.set(el, saved);
            }
            if (!(attr in saved)) saved[attr] = val;
            el.setAttribute(attr, translated);
          }
        }
      }
    } finally {
      isApplyingI18n = false;
    }
  }

  function processThinkingAndMcp() {
    if (!settings.enabled || !document.body) return;

    if (settings.autoExpandThinking) {
      const candidates = document.body.querySelectorAll(THINKING_TOGGLE_SEL);
      for (const btn of candidates) {
        if (userCollapsedThinking.has(btn)) continue;
        if (btn.getAttribute('aria-expanded') === 'false') {
          btn.click();
        }
      }
      // テキストベースのフォールバック ("Thought for ..." / "Thinking...")
      const buttons = document.body.querySelectorAll('button[aria-expanded="false"]');
      for (const btn of buttons) {
        if (userCollapsedThinking.has(btn)) continue;
        if (btn.closest(MCP_STEP_SEL)) continue;
        const text = (btn.textContent || '').trim();
        if (/^(Thought for|Thinking|思考中|思考プロセス)/i.test(text)) {
          btn.click();
        }
      }
    }

    if (settings.autoCollapseMcp) {
      const steps = document.body.querySelectorAll(MCP_STEP_SEL);
      for (const step of steps) {
        if (userExpandedMcp.has(step)) continue;
        if (step.querySelector(MCP_ERROR_SEL)) continue;
        // 承認待ち・実行中の可能性を保護
        const btnTexts = Array.from(step.querySelectorAll('button')).map((b) => (b.textContent || '').trim());
        if (btnTexts.some((t) => /^(Allow|Deny|Accept|Reject|許可|拒否|承認)/i.test(t))) continue;
        if (step.querySelector('.animate-spin, [aria-busy="true"]')) continue;

        const toggle = step.querySelector('button[aria-expanded="true"]');
        if (toggle) {
          toggle.click();
        }
      }
    }
  }

  function checkRunningState() {
    const running = Boolean(latestTelemetry?.progress?.isRunning) || Boolean(document.querySelector(STOP_BTN_SEL));
    const root = document.documentElement;
    if (settings.enabled && running) {
      root.setAttribute('data-agy-web-running', '1');
    } else {
      root.removeAttribute('data-agy-web-running');
    }

    if (!wasRunning && running) {
      localRunStartedAt = Date.now();
    }
    if (wasRunning && !running && settings.enabled) {
      if (document.hidden) {
        if (settings.unreadTitleBadge) {
          unreadCount += 1;
          if (window.top === window) {
            updateTitleBadge();
          } else {
            chrome.runtime.sendMessage({ type: 'set_unread_badge', count: unreadCount }).catch(() => {});
          }
        }
        if (settings.desktopNotification) {
          chrome.runtime.sendMessage({
            type: 'notify_complete',
            title: cleanTitle(baseTitle)
          }).catch(() => {});
        }
      }
    }
    wasRunning = running;
  }

  function cleanTitle(t) {
    return (t || 'Antigravity Web').replace(/^\(\d+\)\s+/, '');
  }

  function updateTitleBadge() {
    const clean = cleanTitle(document.title);
    baseTitle = clean;
    if (unreadCount > 0 && settings.enabled && settings.unreadTitleBadge) {
      const prefixed = `(${unreadCount}) ${clean}`;
      if (document.title !== prefixed) document.title = prefixed;
    } else if (document.title !== clean) {
      document.title = clean;
    }
  }

  function scheduleScan() {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      processI18n();
      processThinkingAndMcp();
      checkRunningState();
      renderTelemetryBar();
      renderOverviewWidgets();
      ensureTitlebarQuickButton();
    });
  }

  function exportCurrentConversationMarkdown() {
    const messages = document.querySelectorAll('[data-testid="user-input-step"], [data-testid="agent-response"]');
    const chunks = [];
    const title = cleanTitle(document.title);
    chunks.push(`# ${title}\n`);
    chunks.push(`_Exported at ${new Date().toISOString()}_\n`);

    if (messages.length > 0) {
      for (const el of messages) {
        const testId = el.getAttribute('data-testid');
        if (testId === 'user-input-step') {
          const bubble = el.querySelector('[data-testid="user-message-bubble"]') || el;
          const text = (bubble.innerText || '').trim();
          if (text) chunks.push(`## User\n\n${text}\n`);
        } else {
          const mdRoot = el.querySelector('[data-markdown-root]') || el;
          const text = (mdRoot.innerText || '').trim();
          if (text) chunks.push(`## Assistant\n\n${text}\n`);
        }
      }
    } else {
      const main = document.querySelector('main') || document.body;
      const fallback = (main.innerText || '').trim();
      if (fallback) chunks.push(fallback);
    }

    const content = chunks.join('\n---\n\n');
    const safeName = title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || 'antigravity-chat';
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, count: messages.length };
  }

  // ユーザーの手動トグル操作を記録して尊重する
  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest('button[aria-expanded]');
    if (!btn) return;

    const mcpStep = btn.closest(MCP_STEP_SEL);
    if (mcpStep) {
      if (btn.getAttribute('aria-expanded') === 'false') {
        userExpandedMcp.add(mcpStep);
      } else {
        userExpandedMcp.delete(mcpStep);
      }
      return;
    }

    if (btn.getAttribute('aria-expanded') === 'true') {
      userCollapsedThinking.add(btn);
    } else {
      userCollapsedThinking.delete(btn);
    }
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && unreadCount > 0) {
      unreadCount = 0;
      if (window.top === window) {
        updateTitleBadge();
      } else {
        chrome.runtime.sendMessage({ type: 'set_unread_badge', count: 0 }).catch(() => {});
      }
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message) return false;
    if (message.type === 'apply_unread_badge' && window.top === window) {
      unreadCount = Number(message.count) || 0;
      updateTitleBadge();
      return false;
    }
    if (message.type === 'export_markdown') {
      if (IS_WRAPPER_TOP) return false;
      const res = exportCurrentConversationMarkdown();
      sendResponse(res);
      return true;
    }
    return false;
  });

  function formatCompactNum(n) {
    const num = Number(n) || 0;
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return String(Math.round(num));
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function quotaToneColor(pct) {
    if (settings.mutedIndicators) return '';
    if (pct < 20) return 'var(--error, #ef4444)';
    if (pct < 50) return 'var(--warning, #f59e0b)';
    return 'var(--success, #22c55e)';
  }

  function contextToneColor(pct) {
    if (settings.mutedIndicators) return '';
    if (pct >= 85) return 'var(--error, #ef4444)';
    if (pct >= 65) return 'var(--warning, #f59e0b)';
    return 'var(--success, #22c55e)';
  }

  function contextRingSvg(fraction, strokeColor) {
    const r = 6.2;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(1, Number(fraction) || 0));
    const offset = c * (1 - clamped);
    const stroke = strokeColor || 'currentColor';
    return `<svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">` +
      `<circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-opacity="0.2" stroke-width="1.9"/>` +
      (clamped > 0
        ? `<circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round" ` +
          `stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 9 9)"/>`
        : '') +
      `</svg>`;
  }

  function quotaRingSvg(fraction, strokeColor) {
    const r = 6.5;
    const c = 40.84;
    const clamped = Math.max(0, Math.min(1, Number(fraction) || 0));
    const offset = c * (1 - clamped);
    const stroke = strokeColor || 'currentColor';
    return `<svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">` +
      `<circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-opacity="0.2" stroke-width="1.9"/>` +
      (clamped > 0
        ? `<circle cx="9" cy="9" r="${r}" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round" ` +
          `stroke-dasharray="${c}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 9 9)"/>`
        : '') +
      `<path d="M9.6 5.5L7.1 9.4H9.1L8.4 12.5L10.9 8.6H8.9Z" fill="${stroke}"/>` +
      `</svg>`;
  }

  function dualRingSvg(outerFrac, outerColor, innerFrac, innerColor) {
    const outerClamped = Math.max(0, Math.min(1, Number(outerFrac) || 0));
    const innerClamped = Math.max(0, Math.min(1, Number(innerFrac) || 0));
    const outerStroke = outerColor || 'currentColor';
    const innerStroke = innerColor || 'currentColor';
    const outerCirc = 46.5;
    const innerCirc = 25.76;
    const muted = Boolean(settings.mutedIndicators);
    return `<svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">` +
      `<circle cx="9" cy="9" r="7.4" fill="none" stroke="${outerStroke}" stroke-opacity="0.2" stroke-width="2"/>` +
      (outerClamped > 0
        ? `<circle cx="9" cy="9" r="7.4" fill="none" stroke="${outerStroke}" stroke-width="2" stroke-linecap="round" ` +
          `stroke-dasharray="${outerCirc}" stroke-dashoffset="${(outerCirc * (1 - outerClamped)).toFixed(2)}" transform="rotate(-90 9 9)"/>`
        : '') +
      `<circle cx="9" cy="9" r="4.1" fill="none" stroke="${innerStroke}" stroke-opacity="${muted ? 0.16 : 0.22}" stroke-width="2"/>` +
      (innerClamped > 0
        ? `<circle cx="9" cy="9" r="4.1" fill="none" stroke="${innerStroke}" stroke-opacity="${muted ? 0.72 : 1}" stroke-width="2" stroke-linecap="round" ` +
          `stroke-dasharray="${innerCirc}" stroke-dashoffset="${(innerCirc * (1 - innerClamped)).toFixed(2)}" transform="rotate(-90 9 9)"/>`
        : '') +
      `</svg>`;
  }

  function findModelSelectorFlexAnchor() {
    const modelBtn = (
      document.querySelector('.surface-composer-card [data-testid="model-selector-trigger"]') ||
      document.querySelector('[data-testid="model-selector-trigger"]') ||
      document.querySelector('button[aria-label*="Select model" i], button[aria-label*="モデルを選択" i]')
    );
    if (!modelBtn) return null;

    let fallback = null;
    let anchor = modelBtn;
    while (anchor.parentElement) {
      const parent = anchor.parentElement;
      if (parent.classList.contains('surface-composer-card')) break;
      const style = getComputedStyle(parent);
      const isRowFlex = style.display === 'flex' && !style.flexDirection.startsWith('column');
      if (isRowFlex) {
        if (!fallback) fallback = anchor;
        if (parent.children.length >= 2) return anchor;
      }
      anchor = parent;
    }
    return fallback || modelBtn;
  }

  function closePopover() {
    activePopoverType = null;
    const pop = document.getElementById(POPOVER_ID);
    if (pop) pop.remove();
    document.querySelectorAll('.agy-web-widget-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  function fmtShortResetTime(resetAt) {
    if (!resetAt) return '';
    const diff = resetAt - Date.now();
    if (diff <= 0) return '<1m';
    const mins = Math.floor(diff / 60000);
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
    if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
    return `${m}m`;
  }

  function formatQuotaGroupName(name) {
    const s = String(name || '').trim();
    if (/gemini/i.test(s)) return 'Gemini';
    if (/claude|gpt/i.test(s)) return 'Claude/GPT';
    return s || 'Quota';
  }

  function calcWeeklyPace(remainingFraction, resetAt) {
    if (!resetAt || remainingFraction >= 0.999) return null;
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;
    const remainingMs = Math.max(0, Math.min(WEEK_MS, resetAt - Date.now()));
    const elapsedMs = WEEK_MS - remainingMs;
    const dayIndex = Math.min(7, Math.max(1, Math.ceil(elapsedMs / DAY_MS)));
    const remainingPct = Math.round(remainingFraction * 100);
    const idealRemainingPct = (remainingMs / WEEK_MS) * 100;
    const deltaPct = Math.round(remainingPct - idealRemainingPct);
    const remainingDays = Math.max(0.1, remainingMs / DAY_MS);
    const dailyAvg = Math.round(remainingPct / remainingDays);
    return {
      dayIndex,
      idealPct: Math.max(0, Math.min(100, idealRemainingPct)),
      deltaPct,
      dailyAvg,
      sustainable: deltaPct >= 0
    };
  }

  function refreshIconSvg() {
    return `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65"/><path d="M13.5 2.8v2.7h-2.7"/></svg>`;
  }

  function buildPopoverHtml(type) {
    const data = latestTelemetry;
    if (type === 'context') {
      const ctx = data?.context;
      if (!ctx || !ctx.maxTokens) {
        return `<div class="agy-pop-body">` +
          `<div class="agy-pop-head"><span>コンテキスト使用率</span><span class="agy-pop-muted">未取得</span></div>` +
          `<div class="agy-pop-muted">会話を開くとコンテキスト情報が表示されます。</div>` +
          `</div>`;
      }
      const pct = Math.round((ctx.usedFraction || 0) * 100);
      const fillCls = pct >= 85 ? 'is-danger' : pct >= 65 ? 'is-warn' : '';
      return `<div class="agy-pop-body">` +
        `<div class="agy-pop-head"><span>コンテキスト使用率</span><span>${pct}%</span></div>` +
        `<div class="agy-pop-bar"><div class="agy-pop-fill ${fillCls}" style="width:${pct}%"></div></div>` +
        `<div class="agy-pop-row"><span class="agy-pop-muted">使用中 / 上限</span><span>${formatCompactNum(ctx.usedTokens)} / ${formatCompactNum(ctx.maxTokens)}</span></div>` +
        `<div class="agy-pop-row"><span class="agy-pop-muted">会話履歴</span><span>${formatCompactNum(ctx.conversationTokens)}</span></div>` +
        `<div class="agy-pop-row"><span class="agy-pop-muted">指示・システム</span><span>${formatCompactNum(ctx.instructionTokens)}</span></div>` +
        `<div class="agy-pop-row"><span class="agy-pop-muted">空き容量</span><span>${formatCompactNum(ctx.freeTokens)}</span></div>` +
        `<div class="agy-pop-row"><span class="agy-pop-muted">圧縮回数</span><span>${ctx.compactedCount || 0}</span></div>` +
        `</div>`;
    }

    if (type === 'quota') {
      const spinCls = quotaRefreshState.spinning ? ' is-spinning' : '';
      const noteHtml = quotaRefreshState.note ? `<span class="agy-q-refresh-note">${escapeHtml(quotaRefreshState.note)}</span>` : '';
      const headHtml = `<div class="agy-q-head">` +
        `<span>アカウントクォータ</span>` +
        `<span class="agy-q-head-right">${noteHtml}` +
        `<button type="button" class="agy-q-refresh-btn${spinCls}" data-agy-quota-refresh="1" title="クォータを更新" aria-label="クォータを更新">${refreshIconSvg()}</button>` +
        `</span>` +
        `</div>`;

      const qs = data?.quotaSummary;
      if (qs && Array.isArray(qs.groups) && qs.groups.length > 0) {
        const activeName = qs.activeGroupName || qs.groups[0].groupName;
        const groupsHtml = qs.groups.map((g, idx) => {
          const isActive = g.groupName === activeName || (idx === 0 && !activeName);
          const ordered = [
            ...g.buckets.filter((b) => b.windowKind === '5h'),
            ...g.buckets.filter((b) => b.windowKind === 'weekly'),
            ...g.buckets.filter((b) => b.windowKind !== '5h' && b.windowKind !== 'weekly')
          ];
          const bucketsHtml = ordered.map((b) => {
            const pct = Math.round((b.remainingFraction || 0) * 100);
            const reset = fmtShortResetTime(b.resetAt);
            const winLabel = b.windowKind === '5h' ? '5h' : b.windowKind === 'weekly' ? '週間' : b.windowKind === 'daily' ? '日次' : (b.window || b.label);
            const pace = b.windowKind === 'weekly' ? calcWeeklyPace(b.remainingFraction || 0, b.resetAt) : null;
            const fillCls = pct < 20 ? 'is-danger' : pct < 50 ? 'is-warn' : (isActive ? 'is-active' : '');
            const tickHtml = pace ? `<div class="agy-q-pace-tick" style="left:${pace.idealPct.toFixed(1)}%"></div>` : '';
            let paceHtml = '';
            if (pace) {
              const deltaText = pace.deltaPct >= 0 ? `余裕 +${pace.deltaPct}%` : `超過 ${pace.deltaPct}%`;
              const deltaCls = pace.deltaPct >= 0 ? 'agy-q-pace-ok' : pace.deltaPct >= -15 ? 'agy-q-pace-warn' : 'agy-q-pace-bad';
              const sustainText = pace.sustainable ? 'リセットまで持続見込み' : 'ペース超過（上限注意）';
              paceHtml = `<div class="agy-q-pace-meta">` +
                `<div class="agy-q-pace-line"><span class="agy-pop-muted">${pace.dayIndex} / 7 日目</span><span class="${deltaCls}">${deltaText}</span></div>` +
                `<div class="agy-q-pace-line"><span class="agy-pop-muted">残り日平均 ${pace.dailyAvg}%/日</span><span class="agy-pop-muted">${sustainText}</span></div>` +
                `</div>`;
            }
            return `<div class="agy-q-bucket">` +
              `<div class="agy-q-row-head">` +
              `<span class="agy-q-label">${escapeHtml(winLabel)}</span>` +
              `<span class="agy-q-right">${reset ? `<span class="agy-q-time">${escapeHtml(reset)}</span>` : ''}<span class="agy-q-pct">${pct}%</span></span>` +
              `</div>` +
              `<div class="agy-q-bar-wrap"><div class="agy-q-bar-fill ${fillCls}" style="width:${pct}%"></div>${tickHtml}</div>` +
              paceHtml +
              `</div>`;
          }).join('');

          return `<div class="agy-q-group">` +
            `<div class="agy-q-group-head"><span class="agy-q-dot${isActive ? ' is-active' : ''}"></span><span>${escapeHtml(formatQuotaGroupName(g.groupName))}</span></div>` +
            bucketsHtml +
            `</div>`;
        }).join('');

        return headHtml + groupsHtml;
      }

      const quotas = Array.isArray(data?.quotas) ? data.quotas : [];
      if (quotas.length === 0) {
        return headHtml + `<div class="agy-q-group"><div class="agy-pop-muted">クォータ情報がまだ取得されていません。</div></div>`;
      }
      const itemsHtml = quotas.slice(0, 8).map((q) => {
        const pct = Math.round((q.remainingFraction || 0) * 100);
        const fillCls = pct < 20 ? 'is-danger' : pct < 50 ? 'is-warn' : 'is-active';
        const reset = fmtShortResetTime(q.resetAt);
        return `<div class="agy-q-bucket">` +
          `<div class="agy-q-row-head"><span class="agy-q-label">${escapeHtml(q.label)}</span>` +
          `<span class="agy-q-right">${reset ? `<span class="agy-q-time">${escapeHtml(reset)}</span>` : ''}<span class="agy-q-pct">${pct}%</span></span></div>` +
          `<div class="agy-q-bar-wrap"><div class="agy-q-bar-fill ${fillCls}" style="width:${pct}%"></div></div>` +
          `</div>`;
      }).join('');
      return headHtml + `<div class="agy-q-group">${itemsHtml}</div>`;
    }

    return '';
  }

  function positionPopover(pop, anchorBtn) {
    const rect = anchorBtn.getBoundingClientRect();
    const popW = 276;
    const margin = 8;
    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = window.innerWidth - popW - margin;
    }
    if (left < margin) left = margin;
    pop.style.left = `${Math.round(left)}px`;

    // 一旦上向きに仮置きして実測高さで上下を調整
    pop.style.top = '0px';
    const popH = pop.offsetHeight || 200;
    const spaceAbove = rect.top - margin;
    const top = spaceAbove >= popH + 6 ? rect.top - popH - 6 : Math.min(window.innerHeight - popH - margin, rect.bottom + 6);
    pop.style.top = `${Math.max(margin, Math.round(top))}px`;
  }

  function renderPopover() {
    if (!activePopoverType || !document.body) return;
    const anchorBtn = document.querySelector(`.agy-web-widget-btn[data-agy-widget="${activePopoverType}"]`);
    if (!anchorBtn) {
      closePopover();
      return;
    }
    let pop = document.getElementById(POPOVER_ID);
    if (!pop) {
      pop = document.createElement('div');
      pop.id = POPOVER_ID;
      pop.setAttribute('data-agy-web-no-i18n', '1');
      document.body.appendChild(pop);
    }
    const html = buildPopoverHtml(activePopoverType);
    if (pop.dataset.agySig !== html) {
      pop.dataset.agySig = html;
      pop.innerHTML = html;
    }
    positionPopover(pop, anchorBtn);
  }

  function stepIconSvg(status) {
    if (status === 'done') {
      return `<span class="agy-ov-step-icon" style="color:#60a5fa"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="6"/><path d="M5.5 8.2L7.2 9.9L10.6 6.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    }
    if (status === 'in_progress') {
      return `<span class="agy-ov-step-icon is-spin" style="color:currentColor"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="6" stroke-opacity="0.25"/><path d="M8 2a6 6 0 0 1 6 6" stroke-linecap="round"/></svg></span>`;
    }
    if (status === 'failed') {
      return `<span class="agy-ov-step-icon" style="color:#ef4444"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="6"/><path d="M6 6l4 4M10 6l-4 4" stroke-linecap="round"/></svg></span>`;
    }
    return `<span class="agy-ov-step-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.65"><circle cx="8" cy="8" r="5.5"/></svg></span>`;
  }

  function fmtElapsed(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function findOverviewContentHost() {
    const panel = document.querySelector('[data-testid="overview-panel"]');
    if (!panel) return null;

    const trigger = panel.querySelector('[data-testid="overview-panel-customize-trigger"]');
    const rows = Array.from(panel.querySelectorAll('[data-testid^="overview-panel-row-"], [data-testid="subagent-group-collapsible"]'));

    const isNativeScroll = (node) => {
      if (!node || (trigger && node.contains(trigger))) return false;
      const ov = getComputedStyle(node).overflowY || '';
      const cls = String(node.className || '');
      return /^(auto|scroll|overlay)$/.test(ov) || /(?:^|\s)overflow(?:-y)?-(?:auto|scroll)(?:\s|$)/.test(cls);
    };

    let contentHost = null;
    if (rows.length > 0) {
      for (let node = rows[0].parentElement; node && node !== panel; node = node.parentElement) {
        if (rows.every((r) => node.contains(r)) && isNativeScroll(node)) {
          contentHost = node;
        }
      }
    }

    if (!contentHost) {
      const findBody = (node) => {
        if (!node || node.id === OVERVIEW_ROOT_ID || node === trigger) return null;
        if (isNativeScroll(node)) return node;
        for (const ch of node.children || []) {
          const hit = findBody(ch);
          if (hit) return hit;
        }
        return null;
      };
      for (const ch of panel.children || []) {
        const hit = findBody(ch);
        if (hit) {
          contentHost = hit;
          break;
        }
      }
    }

    return contentHost || panel;
  }

  function formatProgressPhase(phase, detail) {
    switch (phase) {
      case 'waiting': return detail ? `承認待ち: ${detail}` : '承認待ち';
      case 'tool': return detail ? `実行中: ${detail}` : 'ツール実行中';
      case 'streaming': return '回答を生成中';
      case 'thinking': return detail === 'waiting-model' ? 'モデル応答待ち' : '思考中';
      case 'retrying': return '再試行中';
      case 'background': return 'バックグラウンド処理中';
      case 'canceling': return '停止処理中';
      case 'complete': return '完了';
      case 'stopped': return '停止';
      default: return '待機中';
    }
  }

  function phaseIconSvg(phase) {
    if (phase === 'complete') return stepIconSvg('done');
    if (phase === 'waiting' || phase === 'retrying') {
      return `<span class="agy-ov-step-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="6"/><path d="M8 5v3.5" stroke-linecap="round"/><circle cx="8" cy="11" r="0.6" fill="currentColor"/></svg></span>`;
    }
    if (phase === 'streaming') {
      return `<span class="agy-ov-step-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="8" r="3.5"/></svg></span>`;
    }
    if (phase === 'idle' || phase === 'stopped') {
      return stepIconSvg('pending');
    }
    return stepIconSvg('in_progress');
  }

  function renderOverviewWidgets() {
    if (IS_WRAPPER_TOP || !document.body) return;
    const existing = document.getElementById(OVERVIEW_ROOT_ID);
    if (!settings.enabled || !settings.showOverviewWidgets) {
      if (existing) existing.remove();
      return;
    }

    const host = findOverviewContentHost();
    if (!host) {
      if (existing) existing.remove();
      return;
    }

    const data = latestTelemetry;
    const prog = data?.progress;
    const steps = Array.isArray(prog?.steps) ? prog.steps : [];
    const qs = data?.quotaSummary;
    const groups = Array.isArray(qs?.groups) ? qs.groups : [];
    const running = Boolean(prog?.isRunning) || Boolean(document.querySelector(STOP_BTN_SEL));

    if (steps.length === 0 && !running && groups.length === 0) {
      if (existing) existing.remove();
      return;
    }

    let root = existing;
    if (!root || root.parentElement !== host) {
      if (root) root.remove();
      root = document.createElement('div');
      root.id = OVERVIEW_ROOT_ID;
      root.setAttribute('data-agy-web-no-i18n', '1');
      host.appendChild(root);
    }

    const startTs = prog?.turnStartedAt || localRunStartedAt || 0;
    const elapsedText = startTs > 0 ? fmtElapsed(Date.now() - startTs) : '0:00';

    let progressHtml = '';
    if (steps.length > 0 || running) {
      const doneCount = steps.filter((s) => s.status === 'done' || s.status === 'skipped').length;
      const total = steps.length;
      const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
      const fallbackPhase = running
        ? (prog?.activeTool ? 'tool' : 'thinking')
        : (total > 0 && doneCount === total ? 'complete' : 'idle');
      const phase = prog?.phase || fallbackPhase;
      const phaseDetail = prog?.phaseDetail || prog?.activeTool || '';
      const statusText = formatProgressPhase(phase, phaseDetail);

      let dotBarHtml = '';
      let stepsListHtml = '';
      if (total > 0) {
        const totalDots = 16;
        const filledDots = Math.round((pct / 100) * totalDots);
        const dotsHtml = Array.from({ length: totalDots }, (_, i) => {
          if (i < filledDots) return '<span class="agy-ov-dot is-done"></span>';
          if (i === filledDots && running) return '<span class="agy-ov-dot is-active"></span>';
          return '<span class="agy-ov-dot"></span>';
        }).join('');
        dotBarHtml = `<div class="agy-ov-dot-bar">${dotsHtml}</div>`;

        const stepsHtml = steps.map((s) => {
          const cls = s.status === 'in_progress' ? 'is-active' : s.status === 'done' ? 'is-done' : '';
          return `<div class="agy-ov-step ${cls}" title="${escapeHtml(s.title)}">` +
            stepIconSvg(s.status) +
            `<span class="agy-ov-step-title">${escapeHtml(s.title)}</span>` +
            `</div>`;
        }).join('');
        stepsListHtml = `<div class="agy-ov-steps">${stepsHtml}</div>`;
      }

      const toolCount = Number(prog?.toolCount) || 0;
      const toolNames = Array.isArray(prog?.toolNames) ? prog.toolNames : [];
      const toolsListHtml = overviewToolsExpanded && toolNames.length > 0
        ? `<div class="agy-ov-tool-list">${toolNames.map((n) => `<span>${escapeHtml(n)}</span>`).join('')}</div>`
        : '';

      const badgeHtml = total > 0 ? `<span class="agy-ov-badge is-blue">${doneCount}/${total}</span>` : '';
      const pctHtml = total > 0 ? `<span class="agy-ov-pct">${pct}%</span>` : '';

      progressHtml = `<div class="agy-ov-section">` +
        `<div class="agy-ov-head"><span>タスク進捗</span>${badgeHtml}</div>` +
        `<div class="agy-ov-status-row is-phase-${escapeHtml(phase)}"><span class="agy-ov-status-left">${phaseIconSvg(phase)}<span class="agy-ov-status-text">${escapeHtml(statusText)}</span></span>${pctHtml}</div>` +
        dotBarHtml +
        stepsListHtml +
        `<div class="agy-ov-foot">` +
        `<button type="button" class="agy-ov-tools-btn" data-agy-ov-tools="1">ツール呼び出し ${toolCount} ${overviewToolsExpanded ? '⌄' : '›'}</button>` +
        `<span id="agy-web-overview-elapsed" data-start-ts="${startTs}">経過 ${elapsedText}</span>` +
        `</div>` +
        toolsListHtml +
        `</div>`;
    }

    let quotaHtml = '';
    if (groups.length > 0) {
      const rowsHtml = groups.map((g) => {
        const b5 = g.buckets.find((b) => b.windowKind === '5h');
        const bw = g.buckets.find((b) => b.windowKind === 'weekly');
        const pillFor = (b, lbl) => {
          if (!b) return '';
          const pct = Math.round((b.remainingFraction || 0) * 100);
          const barCls = pct < 20 ? 'is-danger' : pct < 50 ? 'is-warn' : '';
          const reset = fmtShortResetTime(b.resetAt);
          const title = reset ? `${lbl}: ${pct}% (${reset})` : `${lbl}: ${pct}%`;
          return `<span class="agy-ov-q-pill" title="${escapeHtml(title)}">` +
            `<span class="agy-ov-q-pill-label">${lbl}</span>` +
            `<span class="agy-ov-q-pill-pct">${pct}%</span>` +
            `<span class="agy-ov-q-pill-bar ${barCls}" style="width:${pct}%"></span>` +
            `</span>`;
        };
        const pills = `${pillFor(b5, '5h')}${pillFor(bw, '週間')}`;
        return `<div class="agy-ov-quota-row">` +
          `<span class="agy-ov-quota-name">${escapeHtml(formatQuotaGroupName(g.groupName))}</span>` +
          `<span class="agy-ov-quota-pills">${pills}</span>` +
          `</div>`;
      }).join('');

      quotaHtml = `<div class="agy-ov-section">` +
        `<div class="agy-ov-head"><span>クォータ</span><span class="agy-ov-badge">${groups.length}</span></div>` +
        rowsHtml +
        `</div>`;
    }

    const html = progressHtml + quotaHtml;
    const sig = `${progressHtml}|${quotaHtml}`;
    if (root.dataset.agySig !== sig) {
      root.dataset.agySig = sig;
      root.innerHTML = html;
    }
  }

  setInterval(() => {
    if (IS_WRAPPER_TOP || document.hidden) return;
    const el = document.getElementById('agy-web-overview-elapsed');
    if (!el) return;
    const running = Boolean(latestTelemetry?.progress?.isRunning) || Boolean(document.querySelector(STOP_BTN_SEL));
    if (!running) return;
    const startTs = Number(el.getAttribute('data-start-ts')) || 0;
    if (startTs > 0) {
      el.textContent = `経過 ${fmtElapsed(Date.now() - startTs)}`;
    }
  }, 1000);

  function quickTriggerIconSvg() {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
      `<path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/></svg>`;
  }

  function findTitlebarAnchor() {
    return (
      document.querySelector('[data-testid="titlebar-more-actions"]') ||
      document.querySelector('[data-testid="toggle-overview-panel"]') ||
      document.querySelector('button[aria-label*="概要パネル" i], button[aria-label*="Toggle Overview" i]')
    );
  }

  function closeQuickPopover() {
    quickPopoverOpen = false;
    const pop = document.getElementById(QUICK_POPOVER_ID);
    if (pop) pop.remove();
    const btn = document.getElementById(QUICK_TRIGGER_ID);
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function positionQuickPopover(pop, triggerBtn) {
    const rect = triggerBtn.getBoundingClientRect();
    const margin = 12;
    const popW = Math.min(430, window.innerWidth - margin * 2);
    let left = rect.right - popW;
    if (left < margin) left = margin;
    if (left + popW > window.innerWidth - margin) {
      left = window.innerWidth - popW - margin;
    }
    const top = Math.max(margin, Math.min(window.innerHeight - 160, rect.bottom + 8));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function qpSwitchRow(key, title, desc, keywords = '') {
    const checked = settings[key] ? 'checked' : '';
    const kw = escapeHtml(`${title} ${desc} ${keywords}`.toLowerCase());
    return `<div class="agy-qp-setting-row" data-qp-search="${kw}">` +
      `<div class="agy-qp-row-text"><div class="agy-qp-row-title">${escapeHtml(title)}</div>` +
      (desc ? `<div class="agy-qp-row-desc">${escapeHtml(desc)}</div>` : '') +
      `</div>` +
      `<label class="agy-qp-switch"><input type="checkbox" data-qp-key="${escapeHtml(key)}" ${checked}><span class="agy-qp-switch-track"></span></label>` +
      `</div>`;
  }

  function buildQuickSettingsHtml() {
    const themeOpts = Object.entries(CFG.THEME_PRESETS).map(([id, info]) => {
      const sel = (settings.themePreset || 'default') === id ? 'selected' : '';
      return `<option value="${escapeHtml(id)}" ${sel}>${escapeHtml(info.label)}</option>`;
    }).join('');

    const bubbleDots = Object.entries(CFG.BUBBLE_PRESETS).map(([id, info]) => {
      const active = (settings.userBubblePreset || 'accent') === id ? ' is-active' : '';
      const bg = id === 'accent' ? 'var(--primary, #6366f1)' : info.value;
      return `<button type="button" class="agy-qp-color-dot${active}" data-qp-bubble-preset="${escapeHtml(id)}" title="${escapeHtml(info.label)}" style="background:${bg}"></button>`;
    }).join('');
    const isCustomBubble = settings.userBubblePreset === 'custom';
    const customColorVal = escapeHtml(settings.userBubbleCustomColor || '#6366f1');
    const colorPickerHtml = `<input type="color" class="agy-qp-color-picker${isCustomBubble ? ' is-active' : ''}" data-qp-color="userBubbleCustomColor" value="${customColorVal}" title="カスタム色">`;

    const strengthVal = Math.max(5, Math.min(60, Number(settings.userBubbleStrength) || 20));

    return `<div class="agy-qp-settings-wrap">` +
      `<div class="agy-qp-search-row">` +
      `<input type="search" class="agy-qp-search" data-qp-search-input="1" placeholder="設定を検索..." value="${escapeHtml(quickSettingsQuery)}">` +
      `<button type="button" class="agy-qp-link-btn" data-qp-open-options="1">CSS / 辞書設定</button>` +
      `</div>` +

      `<div class="agy-qp-group" data-qp-group="1">` +
      `<div class="agy-qp-group-title">全般・外観</div>` +
      `<div class="agy-qp-card">` +
      qpSwitchRow('enabled', 'Powertools を有効にする', 'すべての拡張機能を一括で切り替えます', 'enable powertools') +
      qpSwitchRow('translateUi', 'UI 日本語化', 'メニューやラベルを日本語化（会話本文・コード除外）', 'i18n language') +
      qpSwitchRow('compactLayout', 'コンパクト表示', '会話の行間や余白を引き締めます', 'compact layout') +
      `<div class="agy-qp-setting-row" data-qp-search="テーマ theme preset カラー">` +
      `<div class="agy-qp-row-text"><div class="agy-qp-row-title">テーマプリセット</div><div class="agy-qp-row-desc">ライト/ダーク自動追従の配色テーマ</div></div>` +
      `<select class="agy-qp-select" data-qp-select="themePreset">${themeOpts}</select>` +
      `</div>` +
      qpSwitchRow('userBubbleEnabled', 'ユーザー吹き出し着色', '自分の送信メッセージに背景色と枠線を付けます', 'bubble color') +
      (settings.userBubbleEnabled
        ? `<div class="agy-qp-setting-row" data-qp-search="吹き出し色 濃さ カラーピッカー bubble tint">` +
          `<div class="agy-qp-row-text"><div class="agy-qp-row-title">吹き出しの色・濃さ (${strengthVal}%)</div>` +
          `<div class="agy-qp-colors" style="margin-top:5px">${bubbleDots}${colorPickerHtml}</div></div>` +
          `<input type="range" min="5" max="60" step="1" value="${strengthVal}" data-qp-range="userBubbleStrength" style="width:96px">` +
          `</div>`
        : '') +
      qpSwitchRow('hideVoiceButton', '音声ボタンを非表示', '入力欄の音声モード開始ボタンを隠します', 'voice hide') +
      `</div></div>` +

      `<div class="agy-qp-group" data-qp-group="1">` +
      `<div class="agy-qp-group-title">インジケータ・パネル</div>` +
      `<div class="agy-qp-card">` +
      qpSwitchRow('showTelemetryBar', '入力欄にコンテキスト・クォータ表示', 'モデル選択の右横に円環と残量を表示します', 'context quota composer') +
      qpSwitchRow('showOverviewWidgets', '概要パネルに進捗・クォータ表示', '右側パネル下部にタスク進捗とクォータを表示します', 'overview progress quota') +
      qpSwitchRow('compactIndicators', 'インジケータ縮小表示', '数値ラベルを隠してリングアイコンのみ表示します', 'compact icons') +
      qpSwitchRow('mutedIndicators', 'インジケータ静謐グレー表示', '緑/黄/赤の色分けをオフにしてモノクロにします', 'muted gray') +
      `</div></div>` +

      `<div class="agy-qp-group" data-qp-group="1">` +
      `<div class="agy-qp-group-title">自動操作・エフェクト・通知</div>` +
      `<div class="agy-qp-card">` +
      qpSwitchRow('autoExpandThinking', '思考ブロックを自動展開', '手動で閉じたブロックは尊重します', 'thinking expand') +
      qpSwitchRow('autoCollapseMcp', 'MCP カードを自動折りたたみ', 'エラー・承認待ち・実行中は保護します', 'mcp collapse') +
      qpSwitchRow('unreadTitleBadge', 'タブタイトル未読バッジ', '別タブ閲覧中の完了時に (N) を表示します', 'unread title badge') +
      qpSwitchRow('desktopNotification', '完了時デスクトップ通知', 'バックグラウンドで完了した際に通知を出します', 'notification') +
      `</div></div>` +

      `<div class="agy-qp-actions">` +
      `<button type="button" class="agy-qp-action-btn" data-qp-export-json="1">JSON 書き出し</button>` +
      `<button type="button" class="agy-qp-action-btn" data-qp-import-json="1">JSON 読み込み</button>` +
      `<input type="file" accept=".json,application/json" data-qp-import-file="1" style="display:none">` +
      `<button type="button" class="agy-qp-action-btn is-danger" data-qp-reset="1">初期設定に戻す</button>` +
      `</div>` +
      `</div>`;
  }

  function applyQuickSettingsFilter(pop) {
    const q = quickSettingsQuery.trim().toLowerCase();
    const groups = pop.querySelectorAll('[data-qp-group="1"]');
    for (const grp of groups) {
      let visibleCount = 0;
      const rows = grp.querySelectorAll('.agy-qp-setting-row');
      for (const row of rows) {
        const hay = row.getAttribute('data-qp-search') || '';
        const show = !q || hay.includes(q);
        row.style.display = show ? '' : 'none';
        if (show) visibleCount += 1;
      }
      grp.style.display = visibleCount > 0 ? '' : 'none';
    }
  }

  function renderQuickPopover() {
    if (!quickPopoverOpen || !document.body) return;
    const triggerBtn = document.getElementById(QUICK_TRIGGER_ID);
    if (!triggerBtn) {
      closeQuickPopover();
      return;
    }

    let pop = document.getElementById(QUICK_POPOVER_ID);
    if (!pop) {
      pop = document.createElement('div');
      pop.id = QUICK_POPOVER_ID;
      pop.setAttribute('data-agy-web-no-i18n', '1');
      document.body.appendChild(pop);
    }

    const activeEl = document.activeElement;
    const isEditingField = Boolean(
      quickPopoverTab === 'settings' &&
      activeEl instanceof Element &&
      pop.contains(activeEl) &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'SELECT' || activeEl.tagName === 'TEXTAREA')
    );

    const bodyHtml = quickPopoverTab === 'settings'
      ? buildQuickSettingsHtml()
      : buildPopoverHtml('quota');

    const sig = `${quickPopoverTab}|${bodyHtml}`;
    if (!isEditingField && pop.dataset.agySig !== sig) {
      pop.dataset.agySig = sig;
      const quotaActive = quickPopoverTab === 'quota' ? ' is-active' : '';
      const settingsActive = quickPopoverTab === 'settings' ? ' is-active' : '';
      pop.innerHTML =
        `<div class="agy-qp-header">` +
        `<span class="agy-qp-brand">${quickTriggerIconSvg()}<span>Agy Powertools</span></span>` +
        `<span class="agy-qp-tabs">` +
        `<button type="button" class="agy-qp-tab${quotaActive}" data-qp-tab="quota">クォータ</button>` +
        `<button type="button" class="agy-qp-tab${settingsActive}" data-qp-tab="settings">設定</button>` +
        `</span>` +
        `</div>` +
        `<div class="agy-qp-body">${bodyHtml}</div>`;

      if (quickPopoverTab === 'settings') {
        applyQuickSettingsFilter(pop);
      }
    }

    positionQuickPopover(pop, triggerBtn);
  }

  function ensureTitlebarQuickButton() {
    if (IS_WRAPPER_TOP || !document.body) return;
    const existing = document.getElementById(QUICK_TRIGGER_ID);
    if (!settings.enabled || !settings.showTitlebarQuickButton) {
      if (existing) existing.remove();
      closeQuickPopover();
      return;
    }

    const anchor = findTitlebarAnchor();
    if (!anchor) {
      if (existing) existing.remove();
      closeQuickPopover();
      return;
    }

    let btn = existing;
    if (!btn || btn.nextElementSibling !== anchor) {
      if (btn) btn.remove();
      btn = document.createElement('button');
      btn.id = QUICK_TRIGGER_ID;
      btn.type = 'button';
      btn.setAttribute('data-agy-web-no-i18n', '1');
      btn.setAttribute('aria-label', 'Agy Powertools クイック概要');
      btn.setAttribute('title', 'Agy Powertools クイック概要');
      btn.setAttribute('aria-expanded', String(quickPopoverOpen));
      btn.innerHTML = quickTriggerIconSvg();
      anchor.insertAdjacentElement('beforebegin', btn);
    } else {
      btn.setAttribute('aria-expanded', String(quickPopoverOpen));
    }

    if (quickPopoverOpen) {
      renderQuickPopover();
    }
  }

  function renderTelemetryBar() {
    if (IS_WRAPPER_TOP || !document.body) return;

    const existing = document.querySelector(`.${WIDGETS_CLASS}`);
    if (!settings.enabled || !settings.showTelemetryBar) {
      if (existing) existing.remove();
      closePopover();
      return;
    }

    const anchor = findModelSelectorFlexAnchor();
    if (!anchor) {
      if (existing) existing.remove();
      closePopover();
      return;
    }

    let container = existing;
    if (!container || container.previousElementSibling !== anchor) {
      if (container) container.remove();
      container = document.createElement('span');
      container.className = WIDGETS_CLASS;
      container.setAttribute('data-agy-web-no-i18n', '1');
      container.innerHTML =
        `<button type="button" class="agy-web-widget-btn" data-agy-widget="context" aria-expanded="false"></button>` +
        `<button type="button" class="agy-web-widget-btn" data-agy-widget="quota" aria-expanded="false"></button>`;
      anchor.insertAdjacentElement('afterend', container);
    }

    const data = latestTelemetry;
    const compact = Boolean(settings.compactIndicators);
    const muted = Boolean(settings.mutedIndicators);
    const ctxBtn = container.querySelector('[data-agy-widget="context"]');
    const quotaBtn = container.querySelector('[data-agy-widget="quota"]');

    if (ctxBtn) {
      const ctx = data?.context;
      const hasCtx = Boolean(ctx && ctx.maxTokens > 0);
      const frac = hasCtx ? (ctx.usedFraction || 0) : 0;
      const pct = Math.round(frac * 100);
      const color = hasCtx ? contextToneColor(pct) : '';
      const labelTitle = hasCtx ? `コンテキスト使用率 ${pct}%` : 'コンテキスト使用率';
      const sig = `ctx|${hasCtx ? pct : '--'}|${compact ? 1 : 0}|${muted ? 1 : 0}`;
      ctxBtn.classList.toggle('is-compact', compact);
      ctxBtn.setAttribute('aria-expanded', String(activePopoverType === 'context'));
      ctxBtn.setAttribute('aria-label', labelTitle);
      ctxBtn.setAttribute('title', labelTitle);
      if (ctxBtn.dataset.agySig !== sig) {
        ctxBtn.dataset.agySig = sig;
        const labelHtml = compact ? '' : `<span${color ? ` style="color:${color}"` : ''}>${hasCtx ? `${pct}%` : '--'}</span>`;
        ctxBtn.innerHTML = `${contextRingSvg(frac, color)}${labelHtml}`;
      }
    }

    if (quotaBtn) {
      const qs = data?.quotaSummary;
      const fiveH = qs?.fiveHour || null;
      const weekly = qs?.weekly || null;
      const quotas = Array.isArray(data?.quotas) ? data.quotas : [];
      quotaBtn.classList.toggle('is-compact', compact);
      quotaBtn.setAttribute('aria-expanded', String(activePopoverType === 'quota'));

      if (fiveH && weekly) {
        const p5 = Math.round(fiveH.remainingFraction * 100);
        const pw = Math.round(weekly.remainingFraction * 100);
        const c5 = quotaToneColor(p5);
        const cw = quotaToneColor(pw);
        const labelTitle = `5時間限額 ${p5}%, 週間限額 ${pw}%`;
        const sig = `dual|${p5}|${pw}|${compact ? 1 : 0}|${muted ? 1 : 0}`;
        quotaBtn.setAttribute('aria-label', labelTitle);
        quotaBtn.setAttribute('title', labelTitle);
        if (quotaBtn.dataset.agySig !== sig) {
          quotaBtn.dataset.agySig = sig;
          const labelHtml = compact
            ? ''
            : `<span><span${c5 ? ` style="color:${c5}"` : ''}>${p5}%</span><span class="agy-web-quota-slash">/</span><span${cw ? ` style="color:${cw}"` : ''}>${pw}%</span></span>`;
          quotaBtn.innerHTML = `${dualRingSvg(fiveH.remainingFraction, c5, weekly.remainingFraction, cw)}${labelHtml}`;
        }
      } else if (fiveH || weekly || quotas.length > 0) {
        const item = fiveH || weekly || quotas[0];
        const pct = Math.round((item.remainingFraction || 0) * 100);
        const color = quotaToneColor(pct);
        const labelTitle = `残りクォータ ${pct}%`;
        const sig = `single|${pct}|${compact ? 1 : 0}|${muted ? 1 : 0}`;
        quotaBtn.setAttribute('aria-label', labelTitle);
        quotaBtn.setAttribute('title', labelTitle);
        if (quotaBtn.dataset.agySig !== sig) {
          quotaBtn.dataset.agySig = sig;
          const labelHtml = compact ? '' : `<span${color ? ` style="color:${color}"` : ''}>${pct}%</span>`;
          quotaBtn.innerHTML = `${quotaRingSvg(item.remainingFraction, color)}${labelHtml}`;
        }
      } else {
        const sig = `empty|${compact ? 1 : 0}|${muted ? 1 : 0}`;
        quotaBtn.setAttribute('aria-label', 'モデルクォータ');
        quotaBtn.setAttribute('title', 'モデルクォータ');
        if (quotaBtn.dataset.agySig !== sig) {
          quotaBtn.dataset.agySig = sig;
          quotaBtn.innerHTML = `${quotaRingSvg(0, '')}${compact ? '' : '<span>--</span>'}`;
        }
      }
    }

    if (activePopoverType) {
      renderPopover();
    }
  }

  function toggleWidgetPopover(type) {
    closeQuickPopover();
    if (activePopoverType === type) {
      closePopover();
    } else {
      activePopoverType = type;
      renderTelemetryBar();
    }
  }

  function toggleQuickPopover() {
    closePopover();
    quickPopoverOpen = !quickPopoverOpen;
    if (quickPopoverOpen) {
      renderQuickPopover();
    } else {
      closeQuickPopover();
    }
    const btn = document.getElementById(QUICK_TRIGGER_ID);
    if (btn) btn.setAttribute('aria-expanded', String(quickPopoverOpen));
  }

  document.addEventListener('pointerdown', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const quickTrigger = target.closest(`#${QUICK_TRIGGER_ID}`);
    if (quickTrigger) {
      e.preventDefault();
      e.stopPropagation();
      toggleQuickPopover();
      return;
    }

    if (target.closest(`#${QUICK_POPOVER_ID}`)) {
      return;
    }

    const toolsBtn = target.closest('[data-agy-ov-tools="1"]');
    if (toolsBtn) {
      e.preventDefault();
      e.stopPropagation();
      overviewToolsExpanded = !overviewToolsExpanded;
      renderOverviewWidgets();
      return;
    }

    const refreshBtn = target.closest('[data-agy-quota-refresh="1"]');
    if (refreshBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (quotaRefreshState.spinning) return;
      clearTimeout(quotaRefreshTimer);
      clearTimeout(quotaNoteTimer);
      quotaRefreshState = { spinning: true, note: '' };
      if (activePopoverType === 'quota') renderPopover();
      if (quickPopoverOpen && quickPopoverTab === 'quota') renderQuickPopover();
      quotaRefreshTimer = setTimeout(() => {
        if (quotaRefreshState.spinning) {
          quotaRefreshState = { spinning: false, note: '' };
          if (activePopoverType === 'quota') renderPopover();
          if (quickPopoverOpen && quickPopoverTab === 'quota') renderQuickPopover();
        }
      }, 8000);
      window.postMessage({ source: 'agy-web-powertools-cmd', cmd: 'refresh_quota' }, '*');
      return;
    }

    const widgetBtn = target.closest('.agy-web-widget-btn[data-agy-widget]');
    if (widgetBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleWidgetPopover(widgetBtn.getAttribute('data-agy-widget'));
      return;
    }

    if (activePopoverType && !target.closest(`#${POPOVER_ID}`)) {
      closePopover();
    }
    if (quickPopoverOpen) {
      closeQuickPopover();
    }
  }, true);

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest(`#${QUICK_TRIGGER_ID}`) || target.closest('.agy-web-widget-btn[data-agy-widget]')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const pop = target.closest(`#${QUICK_POPOVER_ID}`);
    if (!pop) return;

    const tabBtn = target.closest('[data-qp-tab]');
    if (tabBtn) {
      quickPopoverTab = tabBtn.getAttribute('data-qp-tab') || 'quota';
      renderQuickPopover();
      return;
    }

    const refreshBtn = target.closest('[data-agy-quota-refresh="1"]');
    if (refreshBtn) {
      if (quotaRefreshState.spinning) return;
      clearTimeout(quotaRefreshTimer);
      clearTimeout(quotaNoteTimer);
      quotaRefreshState = { spinning: true, note: '' };
      renderQuickPopover();
      quotaRefreshTimer = setTimeout(() => {
        if (quotaRefreshState.spinning) {
          quotaRefreshState = { spinning: false, note: '' };
          if (quickPopoverOpen && quickPopoverTab === 'quota') renderQuickPopover();
        }
      }, 8000);
      window.postMessage({ source: 'agy-web-powertools-cmd', cmd: 'refresh_quota' }, '*');
      return;
    }

    const presetBtn = target.closest('[data-qp-bubble-preset]');
    if (presetBtn) {
      const val = presetBtn.getAttribute('data-qp-bubble-preset');
      void CFG.saveSettings({ userBubblePreset: val });
      return;
    }

    if (target.closest('[data-qp-open-options="1"]')) {
      chrome.runtime.sendMessage({ type: 'open_options' }).catch(() => {});
      return;
    }

    if (target.closest('[data-qp-export-json="1"]')) {
      void (async () => {
        const all = await CFG.loadSettings();
        const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'agy-web-powertools-settings.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      })();
      return;
    }

    if (target.closest('[data-qp-import-json="1"]')) {
      const fileInput = pop.querySelector('[data-qp-import-file="1"]');
      if (fileInput) fileInput.click();
      return;
    }

    if (target.closest('[data-qp-reset="1"]')) {
      if (confirm('すべての設定を初期状態に戻しますか？')) {
        void CFG.resetSettings();
      }
    }
  }, true);

  document.addEventListener('input', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const pop = target.closest(`#${QUICK_POPOVER_ID}`);
    if (!pop) return;

    if (target.matches('[data-qp-search-input="1"]')) {
      quickSettingsQuery = target.value || '';
      applyQuickSettingsFilter(pop);
      return;
    }
    if (target.matches('[data-qp-range]')) {
      const key = target.getAttribute('data-qp-range');
      const val = Number(target.value) || 20;
      if (key) {
        settings[key] = val;
        syncAttributesAndStyle();
        const titleEl = target.closest('.agy-qp-setting-row')?.querySelector('.agy-qp-row-title');
        if (titleEl) titleEl.textContent = `吹き出しの色・濃さ (${val}%)`;
      }
      return;
    }
    if (target.matches('[data-qp-color]')) {
      settings.userBubblePreset = 'custom';
      settings.userBubbleCustomColor = target.value;
      syncAttributesAndStyle();
    }
  }, true);

  document.addEventListener('change', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const pop = target.closest(`#${QUICK_POPOVER_ID}`);
    if (!pop) return;

    if (target.matches('input[type="checkbox"][data-qp-key]')) {
      const key = target.getAttribute('data-qp-key');
      if (key) void CFG.saveSettings({ [key]: target.checked });
      return;
    }
    if (target.matches('select[data-qp-select]')) {
      const key = target.getAttribute('data-qp-select');
      if (key) void CFG.saveSettings({ [key]: target.value });
      return;
    }
    if (target.matches('[data-qp-range]')) {
      const key = target.getAttribute('data-qp-range');
      const val = Number(target.value) || 20;
      if (key) void CFG.saveSettings({ [key]: val });
      return;
    }
    if (target.matches('[data-qp-color]')) {
      void CFG.saveSettings({ userBubblePreset: 'custom', userBubbleCustomColor: target.value });
      return;
    }
    if (target.matches('[data-qp-import-file="1"]')) {
      const file = target.files?.[0];
      target.value = '';
      if (!file) return;
      void (async () => {
        try {
          const data = JSON.parse(await file.text());
          if (!data || typeof data !== 'object' || Array.isArray(data)) return;
          await CFG.saveSettings(data);
        } catch {
          // 不正な JSON は無視
        }
      })();
    }
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (activePopoverType) closePopover();
      if (quickPopoverOpen) closeQuickPopover();
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && document.activeElement instanceof Element) {
      const widgetBtn = document.activeElement.closest('.agy-web-widget-btn[data-agy-widget]');
      if (widgetBtn) {
        e.preventDefault();
        e.stopPropagation();
        toggleWidgetPopover(widgetBtn.getAttribute('data-agy-widget'));
        return;
      }
      if (document.activeElement.id === QUICK_TRIGGER_ID) {
        e.preventDefault();
        e.stopPropagation();
        toggleQuickPopover();
      }
    }
  }, true);

  window.addEventListener('resize', () => {
    if (activePopoverType) renderPopover();
    if (quickPopoverOpen) renderQuickPopover();
  });

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.source === 'agy-web-powertools-quota-refresh') {
      if (e.data.status === 'start') return;
      clearTimeout(quotaRefreshTimer);
      clearTimeout(quotaNoteTimer);
      quotaRefreshState = {
        spinning: false,
        note: e.data.status === 'ok' ? '更新済み' : '更新不可'
      };
      if (activePopoverType === 'quota') renderPopover();
      if (quickPopoverOpen && quickPopoverTab === 'quota') renderQuickPopover();
      quotaNoteTimer = setTimeout(() => {
        quotaRefreshState = { spinning: false, note: '' };
        if (activePopoverType === 'quota') renderPopover();
        if (quickPopoverOpen && quickPopoverTab === 'quota') renderQuickPopover();
      }, e.data.status === 'ok' ? 2500 : 3000);
      return;
    }
    if (e.data.source !== TELEMETRY_SOURCE) return;
    const payload = e.data.payload;
    if (!payload || typeof payload !== 'object') return;
    latestTelemetry = payload;
    checkRunningState();
    renderTelemetryBar();
    renderOverviewWidgets();
    ensureTitlebarQuickButton();
  });

  chrome.storage.onChanged.addListener(async () => {
    settings = await CFG.loadSettings();
    buildDict();
    syncAttributesAndStyle();
    renderTelemetryBar();
    renderOverviewWidgets();
    ensureTitlebarQuickButton();
    scheduleScan();
  });

  async function init() {
    settings = await CFG.loadSettings();
    buildDict();
    syncAttributesAndStyle();
    renderTelemetryBar();
    renderOverviewWidgets();
    ensureTitlebarQuickButton();
    scheduleScan();

    const observer = new MutationObserver(() => {
      if (isApplyingI18n) return;
      scheduleScan();
    });
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }
  }

  init().catch((err) => {
    console.warn('[Agy Web Powertools] init failed:', err);
  });
})();
