# agy_web_powertools

Antigravity Web（`https://antigravity.google.com/` / 実体アプリ `https://antigravity.static.usercontent.goog/`）向けに、`agy-powertools` の機能を Chrome 拡張（Manifest V3）として再現するプロジェクト。

最終更新: 2026-12-11

---

## 1. 現在の進捗

### 実装済み・動作確認済み
- **日本語 UI 翻訳**: 本家 `agy-powertools/lib/locales` 由来の辞書（`i18n_ja.js`、1,951 エントリと可変文言のパターン 66 件）＋ 本家に無い文言の独自辞書（`i18n_ja_extra.js`、878 エントリとパターン 39 件）＋ `content.js` の `EXTRA_JA_DICT` により UI を日本語化。ホーム画面のあいさつ（名前入り含む）は `HOME_GREETING_RULES` で訳し、名前が別要素に分かれている見出しは `translateSplitHomeGreetings` が見出し単位で訳す（訳文は本家 `lib/locales/wave4.mjs` 準拠）（Markdown 本文・コードブロック・入力欄は除外）。
- **レイアウト・テーマ・表示補助**:
  - コンパクトレイアウト、テーマプリセット（`default` / `warm-paper` / `morandi`）、カスタム CSS。
  - ユーザー吹き出しの背景色（プリセット・カラーピッカー・濃さスライダー）。
  - 思考（Thinking）ブロック自動展開、MCP カード自動折りたたみ。
  - UI フォント / コードフォント: `chrome.fontSettings.getFontList()` の一覧を `<datalist>` に入れた入力欄（入力で絞り込み可）。設定ページとクイック概要の両方にあり、確定（`change`）で即保存。content script からは API を呼べないので `background.js` の `get_font_list` メッセージ経由で取得する。
- **コンポーザー横インジケータ（テレメトリバー）**:
  - モデル選択の右横（同一 flex 行）に **コンテキスト使用率リング** と **クォータ（5h / 週間）デュアルリング** を表示。
  - クリックで詳細ポップオーバー（トークングループ別内訳、7日間ペース計算・残日平均・手動更新ボタンなど）を表示。
- **概要パネル下部ウィジェット**:
  - 「バックグラウンドタスク」の下に **タスク進捗**（3D パーティクルなし、`update_steps` の3段階パース＋11フェーズ判定 `waiting` / `tool` / `streaming` / `thinking` / `retrying` / `background` / `canceling` / `complete` / `ended` / `stopped` / `idle`）
  - `ended`（終了（未完了ステップあり））: 実行は終わったが `in_progress` のステップが残り、ターン最後のステップがツール呼び出しなしの `plannerResponse`（エージェントが回答を書き終えて、ステップの完了更新だけ漏れた）の場合。それ以外で `in_progress` が残る場合は `stopped`（停止）。
  - 実行が終わったあとも `in_progress` のまま残ったステップは、スピナーではなく「中断」アイコン（`interrupted`）で描く。`update_steps` が無い通常タスクでも完了後に「タスク進捗」欄を残して「完了」と表示し、タスク進捗（`showOverviewProgress`）とクォータ（`showOverviewQuota`）は個別にオン/オフできる。
- **タイトルバー クイック概要ポップオーバー**:
  - 右上の設定（`tune`）アイコンから 2 タブ構成（**クォータ** / **設定**）のポップオーバーを開閉。初期タブは **設定**（ページ表示中は最後に開いたタブを覚える）。設定タブは検索・グループカード・カラーピッカー・設定のエクスポート/インポート（JSON）/リセットに対応（ボタン名は設定ページと統一）。またフッターの「会話を Markdown で保存」ボタンから `exportCurrentConversationMarkdown()` を直接呼んで会話を `.md` 保存できる（中身の作り方は下の「本家から取り込んだ機能（2026-12-11）」を参照）。
  - 新規会話画面にはタイトルバーのボタン（`titlebar-more-actions` など）が無いため、アプリ本体の iframe（`model-selector-trigger` がある）であれば、ボタンを `body` 直下に `.is-floating`（`position: fixed; top: 6px; right: 84px`）で表示する。位置は会話画面のタイトルバー右端に合わせた固定値なので、Antigravity Web のレイアウトが変わったら見直すこと。
- **拡張機能ページ**:
  - ツールバーの拡張アイコン: クリックで設定ページを開く（`background.js` の `chrome.action.onClicked`）。以前のポップアップ（`popup.html` / `popup.js`）は、設定ページ・クイック概要と項目が揃っていなかったため 2026-12-09 に廃止した。
  - 設定ページ（`options.html` / `options.js`）: クイック概要の設定タブと同等の UI に統一し、`chrome.storage.onChanged` でリアルタイム同期。

### 見送り・削除した機能
- **統計ダッシュボード / 統計ボタン / トークン速度（tok/s）・JPY 換算**: Web 版単体での安定取得・実装を見送り、`dashboard.html` / `dashboard.js`、`telemetryStats`、`usdToJpyRate` を削除。
- **実行中ボーダー流光（`runningBeam`）**: 動作不安定のため設定値・スタイルとも削除。
- **タブタイトル未読バッジ（`unreadTitleBadge`）**: Web アプリ化（独立ウィンドウ）での視認性・用途が薄いため設定値・処理とも削除。

### 本家から取り込んだ機能（2026-12-09）
- **入力欄クォータリング**（`composerQuotaHalo` / `composerQuotaHaloWindow`、既定オフ）: `.surface-composer-card` 内に `.agy-web-quota-halo`（SVG）を重ね、上辺中央から時計回りに残量ぶんの枠線を描く。値は `quotaSummary.fiveHour` / `weekly`（現在のモデルのグループ）。本家 `native-ui.js` の `composerQuotaHalo` 相当。
- **ターン所要時間**: `telemetry_bridge.js` がターン内ステップの最終時刻（`completedAt` 等が無ければ `createdAt` で近似）を `turnLastAt` として送る。概要パネルの進捗カードは実行中「経過」、終了後「所要」（開始〜最後のステップ）を表示する。
- **応答の停滞検出**（`stallDetection`、既定オン）: bridge がステップ数・最後のステップの状態・回答/思考テキスト長の変化した時刻を `lastActivityAt` として送り、`content.js` の `isStalled()` が実行中に 90 秒変化なしを停滞と判定（承認待ち・ツール実行中・バックグラウンド・停止処理中は除外）。概要パネルに「応答が停滞中」を出し、デスクトップ通知オンかつタブ非表示・非フォーカス（`document.hidden || !document.hasFocus()`）なら `notify_stall` で 1 回通知する。
  - このため bridge は非表示タブでも 5 秒間隔で状態を送るようにした（以前は非表示中は送らなかった）。
- **ホーム画面のあいさつ翻訳**: 上記「日本語 UI 翻訳」を参照。
- あいさつ翻訳とクォータリングは、2026-12-09 にユーザーが実機で表示を確認済み。ターン所要時間と停滞検出は実際の応答が必要なため、実機確認は未実施。

### 本家から取り込んだ機能（2026-12-11）
モックのページ（本物の Lexical 0.21 ＋ 偽の React Context）で動作を確認済み。Antigravity Web の実機確認は未実施。
- **会話の Markdown 保存**: `content.js` が `export_markdown` を `postMessage` し、`page_actions.js` が `service.getCascadeTrajectory({ cascadeId })`（足りなければ `getCascadeTrajectorySteps({ cascadeId, stepOffset })` を繰り返す）で全ステップを取って元の Markdown を組み立てる。対象は `userInput` / `plannerResponse` / `notifyUser` だけで、思考・ツール実行は含めない。取れないときは画面上の発言の文字を拾う従来方式に戻し、ボタンに「表示中の発言だけを保存しました」と出す。
- **下書き保存**（`draftPersistence`、既定オン）: `content.js` が入力欄の DOM を読み、`chrome.storage.local` の `draft:conv:<会話 ID>` / `draft:home` に保存する（7 日・65,536 文字まで）。アプリ本体にも下書き保存（実験フラグ `enable-input-draft-persistence`）があるので、入力欄が 1 秒空のままのときだけ復元する。書き込みは合成した `paste` イベントで Lexical に渡す。メンションは文字としてだけ戻る。オフにすると保存済みの下書きを消す。
- **長文貼り付けの添付化**（`pasteAsFile` / `pasteAsFileThreshold`、既定オフ・2,000 文字）: `page_actions.js` が capture の `paste` を受け、入力欄の `inputBoxRef.current.attachFiles()` に `pasted-N.txt` を渡す。1MB 超・添付 5 個以上・モデルが `text/plain` 非対応・Ctrl+Shift+V のときは変換しない。合成イベント（`isTrusted` が false）は無視するので、下書きの復元とはぶつからない。
- **会話の目次を常に表示**（`keepTurnOutline`、既定オン）: アプリは左余白が 40px 未満だと `[data-testid="conversation-navigator"]` に `.invisible` と `aria-hidden` を付ける。CSS で表示に戻し、`aria-hidden` は `syncTurnOutline()` が外す。本家のように `--conversation-nav-reserve` で余白を広げると、アプリの判定と行き来して点滅するおそれがあるため、レイアウトは動かさない。この状態ではアプリのホバーカードが開かないので、`page_actions.js` が `title` に発言の冒頭を入れる。

### 本家から取り込んだ機能（2026-12-14、v2.20.6 / v2.21.0-beta.8 追従）
- **単一チルダ（`~`）取り消し線の修正**（#618）: `page_actions.js`（MAIN world）が React Fiber から元の Markdown を読み、`scanMarkdownDelSpans` で単一チルダ由来の `<del>` に `data-agy-single-tilde="1"` を付与。`content.css` で取り消し線を外し前後に `~` を補う。
- **日本語辞書（`i18n_ja.js`）追従**: 本家 `v2.21.0-beta.8` の `wave4.mjs` 追加分（`Steer` / `Sending…` / `Reply sent` 等）を取り込み。
- **下書き保存の堅牢化**（#516, #580, #606）: 上限超過時に既存下書きを削除しない保護、送信直後の同一内容再保存ガード、非同期復元レースの世代番号ガードを追加。
- **タスク進捗の並列ツール・ターン境界修正**（#576）: `telemetry_bridge.js` で並列実行中ツールが `waiting-model` に隠れないよう修正し、`content.js` で会話切替時に経過/所要タイマーをリセット。
- **インジケータ数値のガタつき防止・フォント統一**（#596, #601）: `content.css` で `tabular-nums` と `font-family: inherit` を統一。
- **2026-12-16 追従・修正**:
  - 概要パネルのタスク進捗上の二重境界線を修正（`#agy-web-overview-root .agy-ov-section:first-child` の `border-top` を除去）。
  - **サイドバー「実行中 / 未読」グループ表示**（`sidebarRunningGroup`、既定オフ）: `telemetry_bridge.js` が Redux の `trajectorySummaries` から実行中・承認待ち・未読会話を抽出し、`content.js` が `[data-testid="conversation-list-sidebar"]` 上部に表示。
  - **概要パネルの展開維持**（`keepOverviewOpen`、既定オフ、PR #654/#664 の狭幅ガード付き）: `page_actions.js` が会話切替時に概要パネルの開閉状態を引き継ぐ（`presentation === 'dropdown'` または `breakpoint === 'small'` の狭幅時は自動で開かない）。
  - **UI フォントの太さ調整**（`uiFontWeight`、既定 `0`）と本家 `v2.21.0-beta.11` の `ja.mjs` 差分を取り込み。

---

## 2. ファイル構成

```text
agy_web_powertools/
├── manifest.json         # MV3 定義（all_frames: true、MAIN world ブリッジ設定）
├── defaults.js           # AGY_WEB_CONFIG（DEFAULTS, BUBBLE_PRESETS, THEME_PRESETS, storage 読み書き）
├── background.js         # Service Worker（通知、options 起動）
├── telemetry_bridge.js   # world: "MAIN" で動作。React Fiber / Redux / CloudCodeService から状態抽出
├── page_actions.js       # world: "MAIN" で動作。Markdown 用の全ステップ取得、長文貼り付けの添付化、目次のツールチップ
├── content.js            # UI 翻訳、DOM 監視、コンポーザー/概要/クイック概要/出力ロジック
├── content.css           # テーマ変数・ウィジェット・ポップオーバー用スタイル
├── i18n_ja.js            # 日本語翻訳辞書（本家由来。1,951 エントリ＋パターン）
├── i18n_ja_extra.js      # 本家に無い文言の日本語訳（独自。訳を足すときはここ）
├── options.html / options.js # 拡張設定ページ（クイック概要設定タブとデザイン統一）
├── icons/                # icon_16.png, icon_48.png, icon_128.png
├── README.md             # ユーザー向け概要
└── AGENTS.md             # 本ファイル（進捗・AI 向け開発メモ）
```

---

## 3. AI 向け開発おぼえがき

### 3.1 クロスオリジン iframe 構造（最重要）
- ブラウザのアドレスバー URL は `https://antigravity.google.com/r/...`（トップラッパー）。
- **実際のアプリ UI は iframe 内の `https://antigravity.static.usercontent.goog/web/...` で動作している**。
- このため `manifest.json` では以下が必須:
  - `content_scripts` に `"all_frames": true` を設定し、`antigravity.google.com` と `antigravity.static.usercontent.goog` の両方にマッチさせる。
  - `telemetry_bridge.js` と `page_actions.js` は `"world": "MAIN"` で `antigravity.static.usercontent.goog` にのみ注入する。
- `content.js` は `IS_WRAPPER_TOP`（`window.top === window && location.hostname === 'antigravity.google.com'`）でトップラッパーと iframe 内を判別している。
  - Markdown 出力などはトップラッパー側では無視する。
- **動作確認の分担**: 拡張の再読み込みと Antigravity Web のリロードはユーザーが行い、その後の表示・動作の確認を AI が行う（nxtg731c の Chrome を cua-driver-mcp で見る）。

### 3.2 React 内部状態の抽出（`telemetry_bridge.js`）
- `#root` 配下の React Fiber ツリーを BFS 走査して内部状態を取得している。
- **Agent 状態 (`agentStateProvider.getState()`)**:
  - `contextWindowUsage`: `estimatedTokensUsed`, `maxContextTokens`, `tokenGroups`, `compactedAtStepIndices`
  - `status` (`CascadeRunStatus`: `1=IDLE, 2=RUNNING, 3=CANCELING, 4=WAITING`), `fullyIdle`
  - `trajectorySlice.stepsInSlice` / `stepsInSlice`
- **タスク進捗 (`update_steps`) の 3 段階パース順**（本家 `main.js` 準拠）:
  1. `step.value.result.stepRenderInfo.markdown`（`/^\s*[-*]\s+\[([ >xX\-!])\]\s+(.+?)\s*$/`）
  2. `step.value.args.steps`
  3. `metadata.toolCall.argumentsJson`
- **クォータ取得 (`cloudCodeService` / Redux)**:
  - Context Provider の `memoizedProps.value.core.cloudCodeService` を取得し、`retrieveUserQuotaSummary(forceRefresh)` を呼ぶ。
  - **注意**: `retrieveUserQuotaSummary` の引数はオブジェクト `{}` ではなく **boolean**（`false` / `true`）。
  - Redux store の `modelQuotaApi.queries[...].data` もキャッシュ源として参照している。
  - 手動更新時は `refresh_quota` メッセージで `forceRefresh = true` を発火する。

### 3.3 DOM 挿入アンカーとレイアウト崩れ防止
Antigravity Web の DOM クラス名はビルドで変わりやすいため、`data-testid` を基点に探索している:
- **コンポーザー横ウィジェット (`findModelSelectorFlexAnchor`)**:
  - `[data-testid="model-selector-trigger"]` から親へ辿り、`display: flex` かつ子要素 2 つ以上の行コンテナを見つけて `afterend` に `.agy-web-composer-widgets` を挿入。
  - 改行を防ぐため `.surface-composer-card :has(> .agy-web-composer-widgets)` に `flex-wrap: nowrap !important` を適用。
- **概要パネル下部 (`findOverviewContentHost`)**:
  - `[data-testid="overview-panel"]` 内で、すべての `[data-testid^="overview-panel-row-"]` を含み、かつ `[data-testid="overview-panel-customize-trigger"]` を含まない最外の `overflow-y: auto | scroll` 要素をホストとして選択し、「バックグラウンドタスク」の下に表示する。
- **タイトルバー (`findTitlebarAnchor`)**:
  - `[data-testid="titlebar-more-actions"]` または `[data-testid="toggle-overview-panel"]` の `beforebegin` に挿入。

### 3.4 イベント・再描画・ストレージの落とし穴
- **クリック無反応の回避**:
  - ポーリングや `MutationObserver` で UI を毎度作り直すとクリックイベントが失われる。描画要素には `dataset.agySig` でシグネチャを持たせ、差分がある時だけ更新する。
  - React 側のイベント干渉を避けるため、インジケータやクイック概要ボタンのトグルには **capture フェーズの `pointerdown`** を使用している。キーボード操作は `click`（`detail === 0`）で受ける。
- **カラーピッカー / スライダーの入力保護**:
  - `<input type="color">` や `<input type="range">` は `input` イベントで CSS 変数プレビューのみ行い、`change` イベントでのみ `CFG.saveSettings` を呼ぶ。
  - ポップオーバーや設定フォーム内の入力要素にフォーカスがある間は、再描画による `innerHTML` / `value` の上書きをスキップする。
- **`chrome.storage.sync` の容量制限**:
  - 1 アイテムあたり 8KB 制限があるため、サイズが大きくなりやすい `customCss` は `chrome.storage.local` に分離している。

### 3.6 設定 UI の役割分担
- **設定ページ（`options.html`）**: 全設定を置く。カスタム CSS は保存ボタン式なので、ここだけに置く。
- **クイック概要の設定タブ（`content.js` の `buildQuickSettingsHtml`）**: カスタム CSS と「クイック概要ボタンの表示」（オフにすると戻れなくなる）以外のすべて。
- **アイコンの画像**: 元データは `agy_web_powertools/store/icon.svg`。ストアの規約に触れるため、Antigravity などの公式ロゴは使わない。
- **ツールバーの拡張アイコン**: 設定ページを開くだけ。ポップアップは廃止したので、設定の入口を増やすときはクイック概要か設定ページに足すこと。
- 廃止した設定（`hideVoiceButton`: Web 版に音声ボタンが無かった / `customDict`: 不要 / `showOverviewWidgets`: `showOverviewProgress` と `showOverviewQuota` へ分割移行 / `unreadTitleBadge`: 削除）は、`defaults.js` の `LEGACY_*_KEYS` に挙げてあり、`background.js` の `onInstalled` でストレージから削除する。

### 3.7 日本語訳の足し方
- 独自の訳は `i18n_ja_extra.js` に足す。`i18n_ja.js` は本家の `getLocalePack('ja')` の `entries` / `patterns` から作り直すもの（2026-12-11 に本家 2477f92 から更新）なので、直接書き足さない。同じキーがあれば `EXTRA_JA_DICT` → `i18n_ja.js` → `i18n_ja_extra.js` の順に優先する。
- キーは本体の文言と完全一致（引用符 `'` と `’`、`...` と `…` も区別）。数や名前が入るものはパターンに書く。本体の JS（`https://antigravity.static.usercontent.goog/web/<版>/` の `main.js`）を検索して、実在する文言か確かめる。
- 本家の Swarm・統計など独自画面専用のパターン（`^From …$`、`^Last N$` など）は、Web 版で誤って当たるため取り込んでいない。
- 会話の題名（`isConversationTitle`）・端末・エディタの中身・プロジェクト名は訳さない。`New Conversation` などの既定の題名だけは訳す。
- 文言で要素を探しているコード（`STOP_BTN_SEL`、思考ブロックの展開、MCP カードの承認待ち判定）は、訳したあとの文言でも当たるようにする。
- Google 社内向け（CitC・Cider など）と開発者向けの文言は訳していない。

### 3.5 ビルド・検証メモ
- **構文チェック**: 変更後は対象 JS に対して `node --check <file>` を実行する。
- **実機確認**: `chrome://extensions/` で拡張を再読み込みしたあと、Antigravity Web タブもリロードして確認する（Service Worker と content script の両方を作り直すため）。
- **リリース ZIP 生成 (`../build-release.ps1`)**:
  - 親ディレクトリの `build-release.ps1` は `$excludedFileNames`（`README.md` / `AGENTS.md` / `LICENSE`）を ZIP から除外する。LICENSE はリポジトリ直下のものを別途同梱する。本家の MIT 表記（`THIRD_PARTY_NOTICES.txt`）は ZIP に必ず含める。検証時に `README.md` / `AGENTS.md` が ZIP に含まれていればエラーにする。
