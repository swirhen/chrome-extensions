(() => {
  const SOURCE_TAG = 'agy-web-powertools-telemetry';
  const MAX_FIBER_NODES = 6000;
  const POLL_MS = 1500;
  const SPEED_TTL_MS = 30000;
  const QUOTA_TTL_MS = 180000;
  const QUOTA_RETRY_MS = 60000;

  let lastConversationId = '';
  let lastOutputTokens = 0;
  let lastOutputTs = 0;
  let liveTokPerSec = 0;
  let lastSpeedTs = 0;
  let cloudCodeServiceRef = null;
  let quotaRefreshFn = null;
  let reduxStoreRef = null;
  let reduxQuotaTs = 0;
  let quotaSummaryCache = null;
  let quotaFetchedAt = 0;
  let quotaInFlight = false;

  function toNum(v) {
    if (typeof v === 'bigint') return Number(v);
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    }
    return 0;
  }

  function getConversationId() {
    const m = location.pathname.match(/\/c\/([^/?#]+)/);
    return m ? m[1] : 'home';
  }

  function getFiberRoot() {
    const rootEl = document.getElementById('root') || document.body;
    if (!rootEl) return null;
    for (const key of Object.keys(rootEl)) {
      if (key.startsWith('__reactContainer$') || key.startsWith('__reactFiber$')) {
        const val = rootEl[key];
        if (val && typeof val === 'object') {
          return val.current || val;
        }
      }
    }
    for (const el of rootEl.children || []) {
      for (const key of Object.keys(el)) {
        if (key.startsWith('__reactFiber$')) return el[key];
      }
    }
    return null;
  }

  function extractTokenBucket(bucket) {
    if (!bucket || typeof bucket !== 'object') return null;
    const inputTokens = toNum(bucket.input?.tokens);
    const cacheReadTokens = toNum(bucket.cacheRead?.tokens);
    const outputTokens = toNum(bucket.output?.tokens);
    const thinkingTokens = toNum(bucket.thinking?.tokens);
    const responseTokens = toNum(bucket.response?.tokens);
    const estimatedCostUsd = toNum(bucket.estimatedCostUsd);
    const generationCount = toNum(bucket.generationCount);

    if (
      inputTokens === 0 &&
      cacheReadTokens === 0 &&
      outputTokens === 0 &&
      thinkingTokens === 0 &&
      estimatedCostUsd === 0
    ) {
      return null;
    }

    return {
      inputTokens,
      cacheReadTokens,
      outputTokens,
      thinkingTokens,
      responseTokens,
      estimatedCostUsd,
      generationCount
    };
  }

  function mergeBuckets(list) {
    const out = {
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      responseTokens: 0,
      estimatedCostUsd: 0,
      generationCount: 0
    };
    let hit = false;
    for (const b of list) {
      const e = extractTokenBucket(b);
      if (!e) continue;
      hit = true;
      out.inputTokens += e.inputTokens;
      out.cacheReadTokens += e.cacheReadTokens;
      out.outputTokens += e.outputTokens;
      out.thinkingTokens += e.thinkingTokens;
      out.responseTokens += e.responseTokens;
      out.estimatedCostUsd += e.estimatedCostUsd;
      out.generationCount += e.generationCount;
    }
    return hit ? out : null;
  }

  function extractCostSummary(cs) {
    if (!cs || typeof cs !== 'object') return null;
    if (cs.total && typeof cs.total === 'object') {
      const cum = extractTokenBucket(cs.total.cumulativeTotal);
      if (cum) return cum;
      const sub = extractTokenBucket(cs.total.subagent);
      if (sub) return sub;
    }
    if (cs.turnCosts && typeof cs.turnCosts === 'object') {
      const turns = Object.values(cs.turnCosts).map((t) => t?.turn || t?.cumulativeTotal).filter(Boolean);
      const merged = mergeBuckets(turns);
      if (merged) return merged;
    }
    return null;
  }

  function parseResetTime(rt) {
    if (!rt) return null;
    if (rt instanceof Date) return rt.getTime();
    if (typeof rt === 'number') return rt > 1e12 ? rt : rt * 1000;
    if (typeof rt === 'string') {
      const parsed = Date.parse(rt);
      return Number.isNaN(parsed) ? null : parsed;
    }
    if (typeof rt === 'object' && rt.seconds !== undefined) {
      return toNum(rt.seconds) * 1000 + Math.floor(toNum(rt.nanos) / 1e6);
    }
    return null;
  }

  function extractQuotaEntry(obj, quotaMap) {
    if (!obj || typeof obj !== 'object' || quotaMap.size >= 20) return;
    const qi = obj.quotaInfo && typeof obj.quotaInfo === 'object' ? obj.quotaInfo : obj;
    let remainingFraction;
    if (typeof qi.remainingFraction === 'number') {
      remainingFraction = qi.remainingFraction;
    } else if (qi.remaining && qi.remaining.case === 'remainingFraction' && typeof qi.remaining.value === 'number') {
      remainingFraction = qi.remaining.value;
    }
    if (typeof remainingFraction !== 'number' || !Number.isFinite(remainingFraction)) return;

    const label = String(obj.label || qi.displayName || obj.modelId || obj.modelAlias || '').trim();
    const key = label || `quota-${quotaMap.size + 1}`;
    if (quotaMap.has(key)) return;

    quotaMap.set(key, {
      label: key,
      remainingFraction: Math.max(0, Math.min(1, remainingFraction)),
      resetAt: parseResetTime(qi.resetTime),
      window: qi.window ? String(qi.window) : ''
    });
  }

  function extractSliceUsage(s) {
    const sum = {
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      responseTokens: 0,
      estimatedCostUsd: 0,
      generationCount: 0
    };
    let hit = false;

    const gens = Array.isArray(s.generatorMetadatasInSlice) ? s.generatorMetadatasInSlice : [];
    for (const g of gens) {
      const u = g?.chatModel?.usage || g?.usage;
      if (!u || typeof u !== 'object') continue;
      const inp = toNum(u.inputTokens ?? u.promptTokens ?? u.input?.tokens);
      const cache = toNum(u.cacheReadTokens ?? u.cachedContentTokenCount ?? u.cacheRead?.tokens);
      const out = toNum(u.outputTokens ?? u.completionTokens ?? u.candidatesTokenCount ?? u.output?.tokens);
      const think = toNum(u.thinkingTokens ?? u.thoughtsTokenCount ?? u.thinking?.tokens);
      const cost = toNum(u.estimatedCostUsd);
      if (inp > 0 || cache > 0 || out > 0 || think > 0 || cost > 0) {
        hit = true;
        sum.inputTokens += inp;
        sum.cacheReadTokens += cache;
        sum.outputTokens += out;
        sum.thinkingTokens += think;
        sum.estimatedCostUsd += cost;
        sum.generationCount += 1;
      }
    }

    if (hit) return sum;

    const steps = Array.isArray(s.trajectorySlice?.stepsInSlice) ? s.trajectorySlice.stepsInSlice : [];
    for (const st of steps) {
      const mu = st?.metadata?.generatorModel?.usage || st?.metadata?.usage;
      if (!mu || typeof mu !== 'object') continue;
      const inp = toNum(mu.inputTokens ?? mu.promptTokens);
      const cache = toNum(mu.cacheReadTokens ?? mu.cachedContentTokenCount);
      const out = toNum(mu.outputTokens ?? mu.completionTokens ?? mu.candidatesTokenCount);
      const think = toNum(mu.thinkingTokens ?? mu.thoughtsTokenCount);
      const cost = toNum(mu.estimatedCostUsd);
      if (inp > 0 || cache > 0 || out > 0 || think > 0 || cost > 0) {
        hit = true;
        sum.inputTokens += inp;
        sum.cacheReadTokens += cache;
        sum.outputTokens += out;
        sum.thinkingTokens += think;
        sum.estimatedCostUsd += cost;
        sum.generationCount += 1;
      }
    }

    return hit ? sum : null;
  }

  function isUserInputStep(st) {
    if (!st || typeof st !== 'object') return false;
    if (st.step?.case === 'userInput') return true;
    const t = String(st.type ?? '').toUpperCase();
    return t.includes('USER_INPUT') || st.type === 1;
  }

  function isStepTerminal(st) {
    if (!st || typeof st !== 'object') return true;
    const s = String(st.status ?? '').toUpperCase();
    if (s.includes('RUNNING') || s.includes('WAITING') || s.includes('PENDING')) return false;
    // CortexStepStatus: RUNNING=2, WAITING=4 など
    if (st.status === 2 || st.status === 4) return false;
    return true;
  }

  const MD_STEP_STATUS = {
    ' ': 'pending',
    '>': 'in_progress',
    x: 'done',
    X: 'done',
    '-': 'skipped',
    '!': 'failed'
  };
  const MD_STEP_RE = /^\s*[-*]\s+\[([ >xX\-!])\]\s+(.+?)\s*$/;

  function normalizeStepArray(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const out = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      // Protobuf Struct (fields.title.kind.value) または通常オブジェクトの両対応
      const title = item.title ?? item.fields?.title?.kind?.value ?? item.fields?.title?.stringValue;
      const status = item.status ?? item.fields?.status?.kind?.value ?? item.fields?.status?.stringValue ?? 'pending';
      if (typeof title === 'string' && title.trim()) {
        out.push({ title: title.trim(), status: String(status) });
      }
    }
    return out.length > 0 ? out : null;
  }

  function extractStepsFromUpdateStep(st) {
    if (!st || st.error) return null;
    const genericVal = st.step?.case === 'generic' ? st.step.value : null;

    // 1. stepRenderInfo.markdown
    const md = genericVal?.result?.stepRenderInfo?.markdown;
    if (typeof md === 'string' && md.trim()) {
      const parsed = [];
      for (const line of md.split('\n')) {
        const m = MD_STEP_RE.exec(line);
        if (m) {
          parsed.push({
            title: m[2].trim(),
            status: MD_STEP_STATUS[m[1]] || 'pending'
          });
        }
      }
      if (parsed.length > 0) return parsed;
    }

    // 2. generic step args.steps
    const argsSteps = genericVal?.args?.steps ?? genericVal?.args?.fields?.steps?.kind?.value?.values;
    const fromGenericArgs = normalizeStepArray(argsSteps);
    if (fromGenericArgs) return fromGenericArgs;

    // 3. metadata.toolCall.argumentsJson
    const rawJson = st.metadata?.toolCall?.argumentsJson;
    if (typeof rawJson === 'string' && rawJson.trim()) {
      try {
        const parsedJson = JSON.parse(rawJson);
        const fromJson = normalizeStepArray(parsedJson?.steps);
        if (fromJson) return fromJson;
      } catch {
        // 無視
      }
    }

    return null;
  }

  function normalizeRunStatus(val) {
    if (typeof val === 'number') return val;
    const s = String(val ?? '').toUpperCase();
    if (s.includes('RUNNING')) return 2;
    if (s.includes('CANCEL')) return 3;
    if (s.includes('WAIT')) return 4;
    if (s.includes('IDLE')) return 1;
    return 0;
  }

  // ターン最後のステップが「ツール呼び出しなしの回答」なら、キャンセルではなく通常終了とみなす
  function isTurnEndedNaturally(slice) {
    const last = Array.isArray(slice) && slice.length > 0 ? slice[slice.length - 1] : null;
    if (!last || last.step?.case !== 'plannerResponse') return false;
    const st = String(last.status ?? '').toUpperCase();
    if (st.includes('CANCEL') || st.includes('ERROR') || st.includes('FAIL')) return false;
    const val = last.step?.value || {};
    const hasResponse = Boolean(val.response || val.modifiedResponse);
    const hasToolCalls = Array.isArray(val.toolCalls) && val.toolCalls.length > 0;
    return hasResponse && !hasToolCalls;
  }

  function resolveProgressPhase(s, slice, taskSteps, activeTool) {
    const runStatus = normalizeRunStatus(s?.status);
    const fullyIdle = s?.fullyIdle !== false;
    const isCanceling = runStatus === 3;
    const isRunning = runStatus === 2 || runStatus === 4 || (runStatus === 1 && !fullyIdle);

    if (isCanceling) {
      return { isRunning: true, phase: 'canceling', phaseDetail: '' };
    }

    if (isRunning) {
      if (runStatus === 1 && !fullyIdle) {
        return { isRunning: true, phase: 'background', phaseDetail: '' };
      }

      const lastStep = slice.length > 0 ? slice[slice.length - 1] : null;
      const lastStatus = normalizeRunStatus(lastStep?.status);
      const lastCase = lastStep?.step?.case || '';
      const lastToolName = String(lastStep?.metadata?.toolCall?.name || '').trim();

      if (lastStatus === 4) {
        return { isRunning: true, phase: 'waiting', phaseDetail: lastToolName || activeTool || '' };
      }
      if (lastCase !== 'plannerResponse' && lastCase !== 'userInput' && lastCase !== 'errorMessage' && lastStatus === 2 && lastToolName) {
        return { isRunning: true, phase: 'tool', phaseDetail: lastToolName };
      }
      if (lastCase === 'plannerResponse') {
        const val = lastStep?.step?.value || {};
        const hasResponse = Boolean(val.response || val.modifiedResponse);
        const hasThinking = Boolean(val.thinking);
        const hasToolCalls = Array.isArray(val.toolCalls) && val.toolCalls.length > 0;
        if (hasResponse && !hasToolCalls) {
          return { isRunning: true, phase: 'streaming', phaseDetail: '' };
        }
        if (hasThinking && !hasResponse) {
          return { isRunning: true, phase: 'thinking', phaseDetail: 'thinking' };
        }
        if (activeTool) {
          return { isRunning: true, phase: 'tool', phaseDetail: activeTool };
        }
        return { isRunning: true, phase: 'thinking', phaseDetail: 'waiting-model' };
      }
      if (lastCase === 'errorMessage') {
        return { isRunning: true, phase: 'retrying', phaseDetail: '' };
      }
      if (activeTool) {
        return { isRunning: true, phase: 'tool', phaseDetail: activeTool };
      }
      return { isRunning: true, phase: 'thinking', phaseDetail: 'waiting-model' };
    }

    const steps = Array.isArray(taskSteps) ? taskSteps : [];
    const doneCount = steps.filter((x) => x.status === 'done' || x.status === 'skipped').length;
    if (steps.length > 0 && doneCount === steps.length) {
      return { isRunning: false, phase: 'complete', phaseDetail: '' };
    }
    if (steps.some((x) => x.status === 'in_progress')) {
      // エージェントが回答を書き終えてターンを閉じた（ステップの完了更新だけ漏れた）場合は「停止」と区別する
      if (isTurnEndedNaturally(slice)) {
        return { isRunning: false, phase: 'ended', phaseDetail: '' };
      }
      return { isRunning: false, phase: 'stopped', phaseDetail: '' };
    }
    if (isTurnEndedNaturally(slice)) {
      return { isRunning: false, phase: 'complete', phaseDetail: '' };
    }
    if (slice.some((st) => !isUserInputStep(st))) {
      const lastStep = slice[slice.length - 1];
      const st = String(lastStep?.status ?? '').toUpperCase();
      if (st.includes('CANCEL') || st.includes('ERROR') || st.includes('FAIL')) {
        return { isRunning: false, phase: 'stopped', phaseDetail: '' };
      }
      return { isRunning: false, phase: 'complete', phaseDetail: '' };
    }
    return { isRunning: false, phase: 'idle', phaseDetail: '' };
  }

  // 応答の停滞検出用: ステップ数・最後のステップの状態・回答/思考の長さが変わった最後の時刻を覚える
  let activitySig = '';
  let activityAt = 0;
  function trackActivity(rawSteps) {
    const last = rawSteps.length > 0 ? rawSteps[rawSteps.length - 1] : null;
    const val = last?.step?.value || {};
    const textLen = (val.response?.length || 0) + (val.modifiedResponse?.length || 0) + (val.thinking?.length || 0);
    const toolCount = Array.isArray(val.toolCalls) ? val.toolCalls.length : 0;
    const sig = `${lastConversationId}|${rawSteps.length}|${last?.step?.case || ''}|${String(last?.status ?? '')}|${textLen}|${toolCount}`;
    if (sig !== activitySig) {
      activitySig = sig;
      activityAt = Date.now();
    }
    return activityAt;
  }

  function extractProgressFromState(s) {
    const trajSteps = Array.isArray(s?.trajectorySlice?.stepsInSlice) ? s.trajectorySlice.stepsInSlice : [];
    const directSteps = Array.isArray(s?.stepsInSlice) ? s.stepsInSlice : [];
    const rawSteps = trajSteps.length >= directSteps.length ? trajSteps : directSteps;
    if (rawSteps.length === 0) return null;

    let turnStartIdx = 0;
    for (let i = rawSteps.length - 1; i >= 0; i--) {
      if (isUserInputStep(rawSteps[i])) {
        turnStartIdx = i;
        break;
      }
    }
    if (turnStartIdx === 0 && rawSteps.length > 60) {
      turnStartIdx = rawSteps.length - 60;
    }

    const slice = rawSteps.slice(turnStartIdx);
    let taskSteps = null;
    const toolCalls = [];
    let turnStartedAt = null;
    // ターンの最後のステップの時刻（終了後の所要時間に使う。完了時刻が無ければ作成時刻で近似）
    let turnLastAt = null;

    for (let i = 0; i < slice.length; i++) {
      const st = slice[i];
      if (!turnStartedAt && st?.metadata?.createdAt) {
        const ts = parseResetTime(st.metadata.createdAt);
        if (ts) turnStartedAt = ts;
      }
      const md = st?.metadata;
      const lastTs = parseResetTime(md?.completedAt || md?.finishedAt || md?.lastUpdatedAt || md?.createdAt);
      if (lastTs && (!turnLastAt || lastTs > turnLastAt)) turnLastAt = lastTs;
      const tc = st?.metadata?.toolCall;
      if (!tc || typeof tc !== 'object') continue;
      const name = String(tc.name || '').trim();
      if (!name) continue;

      if (name === 'update_steps') {
        const extracted = extractStepsFromUpdateStep(st);
        if (extracted) taskSteps = extracted;
        continue;
      }

      if (name === 'update_focus') continue;
      toolCalls.push({
        name,
        done: isStepTerminal(st)
      });
    }

    let activeTool = '';
    for (let i = toolCalls.length - 1; i >= 0; i--) {
      if (!toolCalls[i].done) {
        activeTool = toolCalls[i].name;
        break;
      }
    }

    const phaseInfo = resolveProgressPhase(s, slice, taskSteps, activeTool);
    if (!taskSteps && toolCalls.length === 0 && !phaseInfo.isRunning && phaseInfo.phase === 'idle') return null;

    const toolNames = toolCalls.slice(-30).map((t) => t.name);
    if (activeTool && !toolNames.includes(activeTool)) {
      toolNames.unshift(activeTool);
    }

    return {
      steps: taskSteps || [],
      toolCount: toolCalls.length,
      toolNames,
      activeTool,
      turnStartedAt,
      turnLastAt,
      lastActivityAt: trackActivity(rawSteps),
      isRunning: phaseInfo.isRunning,
      phase: phaseInfo.phase,
      phaseDetail: phaseInfo.phaseDetail
    };
  }

  function inspectCandidateObject(obj, state, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 2) return;

    try {
      if (typeof obj.getState === 'function') {
        const s = obj.getState();
        if (s && typeof s === 'object') {
          if (!state.context && s.contextWindowUsage) {
            const cwu = s.contextWindowUsage;
            const usedTokens = toNum(cwu.estimatedTokensUsed);
            const maxTokens = toNum(cwu.maxContextTokens);
            if (maxTokens > 0 || usedTokens > 0) {
              const groups = Array.isArray(cwu.tokenGroups) ? cwu.tokenGroups : [];
              let convTokens = 0;
              let groupSum = 0;
              for (const g of groups) {
                const n = toNum(g?.numTokens);
                groupSum += n;
                // CHAT_MESSAGES 相当を優先抽出
                if (g?.type === 1 || String(g?.type || '').includes('CHAT')) {
                  convTokens += n;
                }
              }
              convTokens = Math.min(convTokens || groupSum, usedTokens);
              state.context = {
                usedTokens,
                maxTokens,
                usedFraction: maxTokens > 0 ? Math.min(1, usedTokens / maxTokens) : 0,
                conversationTokens: convTokens,
                instructionTokens: Math.max(0, usedTokens - convTokens),
                freeTokens: Math.max(0, maxTokens - usedTokens),
                groupTokens: groupSum,
                compactedCount: Array.isArray(s.compactedAtStepIndices) ? s.compactedAtStepIndices.length : 0
              };
            }
          }
          if (!state.usage && s.costSummary) {
            const u = extractCostSummary(s.costSummary);
            if (u) state.usage = u;
          }
          if (!state.usage) {
            const su = extractSliceUsage(s);
            if (su) state.usage = su;
          }
          if (!state.progress) {
            const prog = extractProgressFromState(s);
            if (prog) state.progress = prog;
          }
        }
      }

      if (!state.usage && obj.costSummary) {
        const u = extractCostSummary(obj.costSummary);
        if (u) state.usage = u;
      }
      if (!state.usage && (obj.turnCosts || obj.total?.cumulativeTotal)) {
        const u = extractCostSummary(obj);
        if (u) state.usage = u;
      }

      if (obj.quotaInfo || obj.remainingFraction !== undefined || obj.remaining?.case === 'remainingFraction') {
        extractQuotaEntry(obj, state.quotaMap);
      }

      if (!cloudCodeServiceRef) {
        const coreCandidate = obj.core || obj.value?.core;
        if (coreCandidate?.cloudCodeService && typeof coreCandidate.cloudCodeService.retrieveUserQuotaSummary === 'function') {
          cloudCodeServiceRef = coreCandidate.cloudCodeService;
        } else if (typeof obj.retrieveUserQuotaSummary === 'function') {
          cloudCodeServiceRef = obj;
        } else if (obj.value && typeof obj.value.retrieveUserQuotaSummary === 'function') {
          cloudCodeServiceRef = obj.value;
        }
      }

      if (!quotaRefreshFn && typeof obj.refreshQuota === 'function') {
        quotaRefreshFn = () => obj.refreshQuota();
      }

      const storeCandidate = obj.store || obj.value?.store;
      if (storeCandidate && typeof storeCandidate.getState === 'function') {
        if (!reduxStoreRef) reduxStoreRef = storeCandidate;
        readQuotaFromStore(storeCandidate);
      } else if (!quotaSummaryCache && typeof obj.getQuotaEntry === 'function') {
        const parsed = parseQuotaSummaryResponse(obj.getQuotaEntry()?.data);
        if (parsed) quotaSummaryCache = parsed;
      }

      if (depth === 0) {
        if (obj.cascadeContext?.state?.agentStateProvider) {
          inspectCandidateObject(obj.cascadeContext.state.agentStateProvider, state, depth + 1);
        }
        const configs = obj.cascadeModelConfigData?.clientModelConfigs
          || obj.userStatus?.cascadeModelConfigData?.clientModelConfigs
          || obj.models;
        if (Array.isArray(configs)) {
          for (const m of configs.slice(0, 24)) {
            extractQuotaEntry(m, state.quotaMap);
          }
        }
        const qWindows = obj.quotaWindows || obj.userStatus?.quotaWindows;
        if (Array.isArray(qWindows)) {
          for (const q of qWindows.slice(0, 20)) {
            extractQuotaEntry(q, state.quotaMap);
          }
        }
      }
    } catch {
      // 読み取り専用探索のため個別プロパティエラーは無視
    }
  }

  function scanFiberTree() {
    const root = getFiberRoot();
    if (!root) return null;

    const visited = new Set();
    const queue = [root];
    let count = 0;

    const state = {
      context: null,
      usage: null,
      progress: null,
      quotaMap: new Map()
    };

    while (queue.length > 0 && count < MAX_FIBER_NODES) {
      const node = queue.shift();
      if (!node || typeof node !== 'object' || visited.has(node)) continue;
      visited.add(node);
      count += 1;

      try {
        if (node.memoizedProps && typeof node.memoizedProps === 'object') {
          inspectCandidateObject(node.memoizedProps, state, 0);
        }
        let hook = node.memoizedState;
        let hookGuard = 0;
        while (hook && typeof hook === 'object' && hookGuard < 40) {
          hookGuard += 1;
          const val = hook.memoizedState;
          if (val && typeof val === 'object') {
            inspectCandidateObject(val, state, 0);
            if (val.current && typeof val.current === 'object') {
              inspectCandidateObject(val.current, state, 1);
            }
          }
          hook = hook.next;
        }
      } catch {
        // 無視
      }

      if (node.child) queue.push(node.child);
      if (node.sibling) queue.push(node.sibling);
    }

    return {
      context: state.context,
      usage: state.usage,
      progress: state.progress,
      quotas: Array.from(state.quotaMap.values())
    };
  }

  function classifyQuotaWindow(winStr, labelStr) {
    const w = `${winStr || ''} ${labelStr || ''}`.toLowerCase();
    if (w.includes('weekly') || w.includes('week')) return 'weekly';
    if (w.includes('daily') || w.includes('day')) return 'daily';
    if (/\b5\s*h\b|five\s*hour|^\s*\d+\s*h\s*$/.test(w)) return '5h';
    return 'other';
  }

  function parseQuotaSummaryResponse(res) {
    const root = res?.response || res;
    const rawGroups = Array.isArray(root?.groups) ? root.groups : [];
    const groups = [];
    const allBuckets = [];

    for (const g of rawGroups) {
      const groupName = String(g?.displayName || g?.groupId || 'Quota').trim();
      const rawBuckets = Array.isArray(g?.buckets) && g.buckets.length > 0 ? g.buckets : [g];
      const buckets = [];

      for (const b of rawBuckets) {
        let frac;
        if (typeof b?.remainingFraction === 'number') {
          frac = b.remainingFraction;
        } else if (b?.remaining?.case === 'remainingFraction' && typeof b.remaining.value === 'number') {
          frac = b.remaining.value;
        }
        if (typeof frac !== 'number' || !Number.isFinite(frac)) continue;
        const clamped = Math.max(0, Math.min(1, frac));
        const label = String(b?.displayName || b?.description || b?.bucketId || groupName).trim();
        const win = String(b?.window || '').trim();
        const kind = classifyQuotaWindow(win, label);
        const item = {
          groupName,
          label,
          window: win,
          windowKind: kind,
          remainingFraction: clamped,
          resetAt: parseResetTime(b?.resetTime)
        };
        buckets.push(item);
        allBuckets.push(item);
      }

      if (buckets.length > 0) {
        groups.push({ groupName, buckets });
      }
    }

    if (allBuckets.length === 0) return null;

    const modelText = (
      document.querySelector('[data-testid="model-selector-trigger"]')?.textContent ||
      document.querySelector('button[aria-label*="Select model" i]')?.textContent ||
      ''
    ).toLowerCase();

    let preferredGroup = groups[0];
    if (modelText) {
      const isGemini = modelText.includes('gemini');
      const isClaudeOrGpt = modelText.includes('claude') || modelText.includes('gpt');
      const matched = groups.find((g) => {
        const gn = g.groupName.toLowerCase();
        if (isGemini) return gn.includes('gemini');
        if (isClaudeOrGpt) return gn.includes('claude') || gn.includes('gpt');
        return false;
      });
      if (matched) preferredGroup = matched;
    }

    const pickByKind = (kind) =>
      preferredGroup.buckets.find((b) => b.windowKind === kind) ||
      allBuckets.find((b) => b.windowKind === kind) ||
      null;

    return {
      activeGroupName: preferredGroup.groupName,
      fiveHour: pickByKind('5h'),
      weekly: pickByKind('weekly'),
      groups,
      buckets: allBuckets
    };
  }

  function readQuotaFromStore(store, force = false) {
    if (!store || typeof store.getState !== 'function') return false;
    try {
      const st = store.getState();
      const queries = st?.modelQuotaApi?.queries;
      if (!queries || typeof queries !== 'object') return false;
      for (const entry of Object.values(queries)) {
        const ts = toNum(entry?.fulfilledTimeStamp);
        if (!force && quotaSummaryCache && ts > 0 && ts <= reduxQuotaTs) continue;
        const parsed = parseQuotaSummaryResponse(entry?.data);
        if (parsed) {
          quotaSummaryCache = parsed;
          if (ts > 0) reduxQuotaTs = ts;
          return true;
        }
      }
    } catch {
      // 無視
    }
    return false;
  }

  async function fetchQuotaSummaryIfNeeded(force = false) {
    if (!cloudCodeServiceRef || quotaInFlight) return;
    const now = Date.now();
    const ttl = quotaSummaryCache ? QUOTA_TTL_MS : QUOTA_RETRY_MS;
    if (!force && quotaFetchedAt > 0 && now - quotaFetchedAt < ttl) return;

    quotaInFlight = true;
    try {
      const res = await cloudCodeServiceRef.retrieveUserQuotaSummary(Boolean(force));
      const parsed = parseQuotaSummaryResponse(res);
      if (parsed) {
        quotaSummaryCache = parsed;
        setTimeout(collectAndEmit, 0);
      }
      quotaFetchedAt = Date.now();
    } catch {
      quotaFetchedAt = Date.now();
    } finally {
      quotaInFlight = false;
    }
  }

  async function forceRefreshQuota() {
    if (quotaInFlight) return;
    quotaInFlight = true;
    window.postMessage({ source: 'agy-web-powertools-quota-refresh', status: 'start' }, '*');

    let method = 'none';
    let ok = false;
    try {
      if (!cloudCodeServiceRef && !quotaRefreshFn && !reduxStoreRef) {
        scanFiberTree();
      }
      if (cloudCodeServiceRef) {
        const res = await cloudCodeServiceRef.retrieveUserQuotaSummary(true);
        const parsed = parseQuotaSummaryResponse(res);
        if (parsed) {
          quotaSummaryCache = parsed;
          ok = true;
          method = 'cloudCode';
        }
      }
      if (!ok && quotaRefreshFn) {
        await quotaRefreshFn();
        if (readQuotaFromStore(reduxStoreRef, true) || quotaSummaryCache) {
          ok = true;
          method = 'redux';
        }
      }
      if (!ok && reduxStoreRef && readQuotaFromStore(reduxStoreRef, true)) {
        ok = true;
        method = 'redux';
      }
      quotaFetchedAt = Date.now();
    } catch {
      quotaFetchedAt = Date.now();
    } finally {
      quotaInFlight = false;
      window.postMessage({
        source: 'agy-web-powertools-quota-refresh',
        status: ok ? 'ok' : 'error',
        method,
        updatedAt: Date.now()
      }, '*');
      collectAndEmit();
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'agy-web-powertools-cmd') return;
    if (e.data.cmd === 'refresh_quota') {
      void forceRefreshQuota();
    }
  });

  // 非表示タブでも、完了通知と停滞検出のために間引いて（5 秒ごと）状態を送る
  const HIDDEN_POLL_MS = 5000;
  let lastHiddenEmitAt = 0;

  function collectAndEmit() {
    if (document.hidden) {
      const nowHidden = Date.now();
      if (nowHidden - lastHiddenEmitAt < HIDDEN_POLL_MS) return;
      lastHiddenEmitAt = nowHidden;
    }
    const conversationId = getConversationId();
    if (conversationId !== lastConversationId) {
      lastConversationId = conversationId;
      lastOutputTokens = 0;
      lastOutputTs = 0;
      liveTokPerSec = 0;
      lastSpeedTs = 0;
    }

    const scanned = scanFiberTree();
    if (!scanned) return;
    void fetchQuotaSummaryIfNeeded();

    const now = Date.now();
    const outTokens = scanned.usage?.outputTokens || 0;
    if (outTokens > 0) {
      if (lastOutputTokens > 0 && outTokens > lastOutputTokens && lastOutputTs > 0) {
        const dt = (now - lastOutputTs) / 1000;
        if (dt >= 0.3 && dt <= 15) {
          liveTokPerSec = Math.round((outTokens - lastOutputTokens) / dt);
          lastSpeedTs = now;
        }
      }
      lastOutputTokens = outTokens;
      lastOutputTs = now;
    }
    if (lastSpeedTs > 0 && now - lastSpeedTs > SPEED_TTL_MS) {
      liveTokPerSec = 0;
    }

    const title = (document.title || 'Antigravity').replace(/^\(\d+\)\s+/, '');
    const sidebarActivity = extractSidebarActivity(conversationId);
    window.postMessage({
      source: SOURCE_TAG,
      payload: {
        conversationId,
        title,
        timestamp: now,
        context: scanned.context,
        usage: scanned.usage,
        progress: scanned.progress,
        liveTokPerSec,
        quotas: scanned.quotas,
        quotaSummary: quotaSummaryCache,
        sidebarActivity
      }
    }, '*');
  }

  function extractSidebarActivity(activeId) {
    if (!reduxStoreRef || typeof reduxStoreRef.getState !== 'function') return { running: [], unread: [] };
    try {
      const s = reduxStoreRef.getState();
      const summaries = s?.trajectorySummaries?.summaries;
      if (!summaries || typeof summaries !== 'object') return { running: [], unread: [] };
      const running = [];
      const unread = [];
      for (const [id, summary] of Object.entries(summaries)) {
        if (!id || !summary || summary.annotations?.archived || summary.killed) continue;
        const meta = summary.trajectoryMetadata || {};
        if (meta.parentTrajectoryId || summary.parentConversationId || summary.parentTrajectoryId) continue;
        const st = Number(summary.status || 0);
        const waiting = Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0;
        const isRunning = st === 2 || st === 3 || st === 4 || waiting || Boolean(summary.hasRunningSubagents || summary.hasActiveChildren);
        const title = String(summary.annotations?.title || summary.summary || id).trim() || id;
        const sec = Number(summary.lastModifiedTime?.seconds || meta.createdAt?.seconds || summary.createdTime?.seconds || 0);
        const updatedAtMs = sec > 0 ? sec * 1000 : 0;
        if (isRunning) {
          const status = waiting || st === 4 ? 'waiting' : st === 3 ? 'stopping' : 'running';
          running.push({ id, title, status, updatedAtMs });
        } else if (!summary.notFullyIdle) {
          const markedAsUnread = Boolean(summary.annotations?.markedAsUnread);
          const modified = Number(summary.lastModifiedTime?.seconds || 0);
          const viewed = Number(summary.annotations?.lastUserViewTime?.seconds || 0);
          if (markedAsUnread || (id !== activeId && modified > 0 && viewed > 0 && modified > viewed)) {
            unread.push({ id, title, status: 'unread', updatedAtMs });
          }
        }
      }
      running.sort((a, b) => (b.updatedAtMs - a.updatedAtMs) || a.id.localeCompare(b.id));
      unread.sort((a, b) => (b.updatedAtMs - a.updatedAtMs) || a.id.localeCompare(b.id));
      return { running: running.slice(0, 20), unread: unread.slice(0, 20) };
    } catch {
      return { running: [], unread: [] };
    }
  }

  setInterval(collectAndEmit, POLL_MS);
  setTimeout(collectAndEmit, 800);
})();
