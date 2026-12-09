# agy_web_powertools

Antigravity Web（`https://antigravity.google.com/` / 実体アプリ `https://antigravity.static.usercontent.goog/`）向けに、`agy-powertools` の機能を Chrome 拡張（Manifest V3）として再現するプロジェクト。

最終更新: 2026-12-09

---

## 1. 現在の進捗

### 実装済み・動作確認済み
- **日本語 UI 翻訳**: `agy-powertools/lib/locales/ja.mjs` 由来の辞書（`i18n_ja.js`、1,656 エントリ）＋ `content.js` の `EXTRA_JA_DICT` により UI を日本語化。ホーム画面のあいさつ（名前入り含む）は `HOME_GREETING_RULES` で訳し、名前が別要素に分かれている見出しは `translateSplitHomeGreetings` が見出し単位で訳す（訳文は本家 `lib/locales/wave4.mjs` 準拠）（Markdown 本文・コードブロック・入力欄は除外）。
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
  - 実行が終わったあとも `in_progress` のまま残ったステップは、スピナーではなく「中断」アイコン（`interrupted`）で描く。と **クォータ（5h / 週間ピル）** を表示。
- **タイトルバー クイック概要ポップオーバー**:
  - 右上の設定（`tune`）アイコンから 2 タブ構成（**クォータ** / **設定**）のポップオーバーを開閉。初期タブは **設定**（ページ表示中は最後に開いたタブを覚える）。設定タブは検索・グループカード・カラーピッカー・設定のエクスポート/インポート（JSON）/リセットに対応（ボタン名は設定ページと統一）。
  - 新規会話画面にはタイトルバーのボタン（`titlebar-more-actions` など）が無いため、アプリ本体の iframe（`model-selector-trigger` がある）であれば、ボタンを `body` 直下に `.is-floating`（`position: fixed; top: 6px; right: 84px`）で表示する。位置は会話画面のタイトルバー右端に合わせた固定値なので、Antigravity Web のレイアウトが変わったら見直すこと。
- **拡張機能ページ**:
  - ツールバーの拡張アイコン: クリックで設定ページを開く（`background.js` の `chrome.action.onClicked`）。以前のポップアップ（`popup.html` / `popup.js`）は、設定ページ・クイック概要と項目が揃っていなかったため 2026-12-09 に廃止した。
  - 設定ページ（`options.html` / `options.js`）: クイック概要の設定タブと同等の UI に統一し、`chrome.storage.onChanged` でリアルタイム同期。

### 未実装（今後対応予定）
- **会話の Markdown 出力**: いずれ**クイック概要**から呼べるようにする予定。
  - 出力処理（`content.js` の `exportCurrentConversationMarkdown`）と、それを呼ぶメッセージ `export_markdown` のハンドラはコードに残してあるので、削除しないこと。
  - 以前はツールバーのポップアップから呼んでいたが、ポップアップの廃止で呼び出し元が無くなり、現状は使えない。クイック概要の設定タブにあったボタンも、以前に削除済み。
  - クイック概要に付けるときは、`content.js` 内から直接 `exportCurrentConversationMarkdown()` を呼べばよい（同じフレーム内なのでメッセージ不要）。会話本体はアプリ iframe 側にあるので、トップラッパー（`IS_WRAPPER_TOP`）では動かないことに注意。付けたら実機で出力内容を確認し直す。
  - 付けるまでは README に記載しない。

### 見送り・削除した機能
- **統計ダッシュボード / 統計ボタン / トークン速度（tok/s）・JPY 換算**: Web 版単体での安定取得・実装を見送り、`dashboard.html` / `dashboard.js`、`telemetryStats`、`usdToJpyRate` を削除。
- **実行中ボーダー流光（`runningBeam`）**: 動作不安定のため設定値・スタイルとも削除。

### 本家から取り込んだ機能（2026-12-09）
- **入力欄クォータリング**（`composerQuotaHalo` / `composerQuotaHaloWindow`、既定オフ）: `.surface-composer-card` 内に `.agy-web-quota-halo`（SVG）を重ね、上辺中央から時計回りに残量ぶんの枠線を描く。値は `quotaSummary.fiveHour` / `weekly`（現在のモデルのグループ）。本家 `native-ui.js` の `composerQuotaHalo` 相当。
- **ターン所要時間**: `telemetry_bridge.js` がターン内ステップの最終時刻（`completedAt` 等が無ければ `createdAt` で近似）を `turnLastAt` として送る。概要パネルの進捗カードは実行中「経過」、終了後「所要」（開始〜最後のステップ）を表示する。
- **応答の停滞検出**（`stallDetection`、既定オン）: bridge がステップ数・最後のステップの状態・回答/思考テキスト長の変化した時刻を `lastActivityAt` として送り、`content.js` の `isStalled()` が実行中に 90 秒変化なしを停滞と判定（承認待ち・ツール実行中・バックグラウンド・停止処理中は除外）。概要パネルに「応答が停滞中」を出し、デスクトップ通知オンかつタブ非表示なら `notify_stall` で 1 回通知する。
  - このため bridge は非表示タブでも 5 秒間隔で状態を送るようにした（以前は非表示中は送らなかった）。
- **ホーム画面のあいさつ翻訳**: 上記「日本語 UI 翻訳」を参照。
- あいさつ翻訳とクォータリングは、2026-12-09 にユーザーが実機で表示を確認済み。ターン所要時間と停滞検出は実際の応答が必要なため、実機確認は未実施。

### 未検証（最終確認待ち）
- **タブタイトル未読バッジ (`unreadTitleBadge`)** および **完了時デスクトップ通知 (`desktopNotification`)**: バックグラウンド状態での応答完了トリガーを含めた実機動作確認が未完了。
- **直近の修正（カラーピッカー数値入力欄の挙動修正・クイック概要設定タブの JSON 保存/読み込み）**: 拡張リロード後の Chrome 実機再確認が未完了（`node --check` は全 JS で通過）。

---

## 2. ファイル構成

```text
agy_web_powertools/
├── manifest.json         # MV3 定義（all_frames: true、MAIN world ブリッジ設定）
├── defaults.js           # AGY_WEB_CONFIG（DEFAULTS, BUBBLE_PRESETS, THEME_PRESETS, storage 読み書き）
├── background.js         # Service Worker（通知、トップフレームへの未読バッジ中継、options 起動）
├── telemetry_bridge.js   # world: "MAIN" で動作。React Fiber / Redux / CloudCodeService から状態抽出
├── content.js            # UI 翻訳、DOM 監視、コンポーザー/概要/クイック概要/出力ロジック
├── content.css           # テーマ変数・ウィジェット・ポップオーバー用スタイル
├── i18n_ja.js            # 日本語翻訳辞書（1,656 エントリ）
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
  - `telemetry_bridge.js` は `"world": "MAIN"` で `antigravity.static.usercontent.goog` にのみ注入する。
- `content.js` は `IS_WRAPPER_TOP`（`window.top === window && location.hostname === 'antigravity.google.com'`）でトップラッパーと iframe 内を判別している。
  - `document.title` の未読バッジ `(N)` はトップウィンドウのみ変更可能なため、iframe 側 → `background.js`（`set_unread_badge`）→ `frameId: 0`（`apply_unread_badge`）で中継する。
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
  - React 側のイベント干渉を避けるため、インジケータやクイック概要ボタンのトグルには **capture フェーズの `pointerdown`** を使用している。
- **カラーピッカー / スライダーの入力保護**:
  - `<input type="color">` や `<input type="range">` は `input` イベントで CSS 変数プレビューのみ行い、`change` イベントでのみ `CFG.saveSettings` を呼ぶ。
  - ポップオーバーや設定フォーム内の入力要素にフォーカスがある間は、再描画による `innerHTML` / `value` の上書きをスキップする。
- **`chrome.storage.sync` の容量制限**:
  - 1 アイテムあたり 8KB 制限があるため、サイズが大きくなりやすい `customCss` は `chrome.storage.local` に分離している。

### 3.6 設定 UI の役割分担
- **設定ページ（`options.html`）**: 全設定を置く。カスタム CSS は保存ボタン式なので、ここだけに置く。
- **クイック概要の設定タブ（`content.js` の `buildQuickSettingsHtml`）**: カスタム CSS と「クイック概要ボタンの表示」（オフにすると戻れなくなる）以外のすべて。
- **ツールバーの拡張アイコン**: 設定ページを開くだけ。ポップアップは廃止したので、設定の入口を増やすときはクイック概要か設定ページに足すこと。
- 廃止した設定（`hideVoiceButton`: Web 版に音声ボタンが無かった / `customDict`: 不要）は、`defaults.js` の `LEGACY_*_KEYS` に挙げてあり、`background.js` の `onInstalled` でストレージから削除する。

### 3.5 ビルド・検証メモ
- **構文チェック**: 変更後は対象 JS に対して `node --check <file>` を実行する。
- **実機確認**: `chrome://extensions/` で拡張を再読み込みしたあと、Antigravity Web タブもリロードして確認する（Service Worker と content script の両方を作り直すため）。
- **リリース ZIP 生成 (`../build-release.ps1`)**:
  - 親ディレクトリの `build-release.ps1` は `$excludedFileNames`（`README.md` / `AGENTS.md` / `LICENSE`）を ZIP から除外する。LICENSE はリポジトリ直下のものを別途同梱する。検証時に `README.md` / `AGENTS.md` が ZIP に含まれていればエラーにする。
