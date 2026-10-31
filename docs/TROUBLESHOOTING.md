# AI聊天室：疑難排解

## 先做這三件事

1. **看黑色視窗（主機）最後幾行**：大部分問題都會在那裡用一句話說明
2. **記下 App 上的錯誤代碼**：例如 `PROVIDER_KEY_MISSING`。下面「錯誤代碼對照」有每個代碼的意思和做法
3. **跑一次 `Check.cmd`**：最後一行是 `PASS self-check.` 代表程式本身沒壞

## 請你的 AI 幫忙時，可以這樣問

把下面這段貼給你的 AI（Claude、ChatGPT……），再附上截圖：

```
我在用 AI聊天室 0.1.4（Windows 本機的多人 AI 聊天 App，原始碼與說明在 docs/ 資料夾）。
問題：〈發生了什麼、你按了什麼〉
主機黑色視窗最後幾行：〈貼上或截圖〉
App 上的錯誤：〈代碼或訊息〉
我已經試過：〈例如重新啟動、Check.cmd 的結果〉
請依照 docs/TROUBLESHOOTING.md 和 docs/AGENT-INSTALL.md 幫我判斷，不要叫我貼 API key。
```

**不要提供**：API key、配對碼、`agent-token.txt`、`%LOCALAPPDATA%\AIChatroom\data` 裡的檔案。

## 啟動時（黑色視窗）

| 看到的訊息 | 原因 | 怎麼做 |
|---|---|---|
| `runtime 分段檔不完整：需要 N 個…` | Node 分段檔沒有全部放進 `runtime\` | 把 `node.exe.part1`～`partN` 都放進程式資料夾的 `runtime\` 再啟動 |
| `Node 執行檔 SHA-256 驗證失敗…` | 分段檔下載不完整或被改過 | 重新下載分段檔（舊的保留沒關係） |
| `解壓縮不完整：N 個檔案有問題…` | 檔案總管只解了一部分，或解壓還沒結束 | 等解壓完全結束；仍失敗就換一個**新的空資料夾**，用 `tar -xf 壓縮檔.zip -C 目標資料夾` 重解 |
| `執行套件 runtime\node_modules.tar.gz 的 SHA-256 不符…` | 壓縮檔不完整 | 重新下載並用 `tar` 解壓到新資料夾 |
| `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '…'` | `node_modules` 不完整（舊的解壓方式） | 免安裝版：直接再執行一次 `Start.cmd`（會自動補）；原始碼版：`npm ci` |
| `主機連接埠正在使用；請先停止舊版…` | 已經有一個主機在跑（或其他程式占用 4327） | 關掉另一個黑色視窗；或 `set CHATROOM_PORT=4337` 後再啟動 |
| `Unsupported future schema: stop before modifying data` | 用舊版程式開了新版資料 | 改用較新的版本；資料沒有被改動 |
| `Restore incomplete: preserve new folder…` | 上次還原沒完成 | 不要用這個資料夾啟動；照「備份與還原」頁的說明重新還原到新資料夾 |
| `無法讀取來源設定 …network.json` | 手機來源設定檔格式錯誤 | 打開 `data\network.json` 核對；同資料夾的 `network.json.before-…` 是 `Setup-Phone.cmd` 改之前的備份 |
| `已把 0.1.x 的資料庫複製成 chatroom.sqlite…` | 從 0.1.0～0.1.2 升級，只會出現一次 | 不用處理；原本的 `institute.sqlite` 保留未動，確認新版正常後可由你自己決定是否刪除 |
| `資料庫需要升級到新的結構…` | 用新版開了較舊的資料 | 照畫面輸入 `MIGRATE_SCHEMA`；會先備份。要用舊版時從那份備份還原到新資料夾 |
| `找不到 Chrome 或 Edge…` | 沒有 Chromium 瀏覽器 | 用任何瀏覽器開 `http://127.0.0.1:4327`；或安裝 Edge／Chrome |
| 沒出現 App 視窗，也沒有錯誤 | 設了 `CHATROOM_OPEN_APP=0`，或瀏覽器被其他設定擋住 | 雙擊 `Open-App.cmd`，或直接用瀏覽器開網址 |
| 視窗一閃就關 | 用了「以系統管理員身分」或從壓縮檔裡直接執行 | 先完整解壓，再以一般身分雙擊 `Start.cmd` |

## 配對與手機

| 情況 | 怎麼做 |
|---|---|
| 「配對碼無效或已過期」 | 配對碼十分鐘有效、只能用一次。主機：雙擊 `Open-App.cmd`（會自動配對）；手機：在主機「裝置管理」重新產生 |
| 「首次主機配對必須在本機完成」 | 主機本人第一次配對要在主機上開 `http://127.0.0.1:4327` |
| 「裝置管理」沒有手機網址 | 還沒執行 `Setup-Phone.cmd`，或執行後沒有重新啟動主機（見 `docs/PHONE.md`） |
| 「未授權的 Host」「未授權的 Origin」（403） | 手機用的網址不在允許清單：重新執行 `Setup-Phone.cmd` 並重開主機；不要放寬成任意網址 |
| 手機打不開網址 | 手機的 Tailscale 沒開、沒登入同一個帳號，或主機睡眠／關機 |
| `Setup-Phone.cmd` 說 tailnet 還沒開啟 HTTPS | 用瀏覽器打開它給的 `login.tailscale.com` 連結按同意，再執行一次 |
| 手機送出時說「只允許在 Windows 主機本機送出」 | 這是預設安全設定。主機「模型連線」編輯那個模型，勾選「允許已配對的手機」，並先在主機成功送出一次 |
| 系統設定、人格、備份、模型按鈕不能用 | 這些只能在主機本機視窗操作（安全設計） |
| 「裝置管理」出現「本機 AI 代理（Agent.cmd）」 | 有 AI 代理用 `Agent.cmd` 操作過這台主機。不認識就撤銷；要恢復按「重新允許本機 AI 代理」。完全關閉：`set CHATROOM_AGENT_ACCESS=0` 再啟動 |
| AI 代理說 `Agent.cmd` 失敗 | 請它照 `docs/AGENT-INSTALL.md` 第 9 節的錯誤代碼處理；`Agent.cmd doctor` 會列出缺什麼 |

## 模型

- **卡片顯示「缺 API key」**：執行 `Setup-Providers.cmd` 選 1，選那個模型輸入；輸入時畫面只會出現 `*`
- **Setup-Providers.cmd 的清單是空的**：先在 App「模型連線」按「＋ 加入模型」；清單和 App 同步
- **「官方 CLI 未登記」**：先在一般終端機確認 `claude`／`grok` 能用並已登入，再 `Setup-Providers.cmd` 選 3
- **換了 Windows 帳號後 key 讀不到**（`PROVIDER_KEY_UNREADABLE`）：金鑰只有原本的 Windows 帳號能解開，請重新輸入
- **本機模型（Ollama、LM Studio）連不到**（`PROVIDER_NETWORK_ERROR`）：確認它正在執行、網址的埠號正確（Ollama `11434`、LM Studio `1234`），模型 ID 和它顯示的一樣
- **上限用完**（`MODEL_BUDGET_EXCEEDED`／`MODEL_CALL_LIMIT`）：卡片上「加值」，或等下個週期
- **想看花了多少**：每張模型卡片顯示本月用量；房間裡的「本室調用紀錄」有每一則的細節
- 詳細設定見 `docs/MODELS.md`

## 資料與備份

- 資料位置：`%LOCALAPPDATA%\AIChatroom\data`（`chatroom.sqlite` 是資料庫）
- 「備份與還原」頁：先設定備份資料夾，再建立備份；還原會到新資料夾，不會覆蓋原資料
- 不小心刪掉房間或訊息：先看「封存／回收房間」與「訊息回收區」，多半可以復原

## 錯誤代碼對照

以下由程式內的說明自動整理（`app/error-text.ts`）。

| 代碼 | 說明與做法 |
|---|---|
| `PROVIDER_LOCAL_OWNER_ONLY` | 這個模型目前只允許在 Windows 主機本機送出。要讓手機也能用：在主機「模型連線」編輯這個模型，勾選「允許已配對的手機」，並先在主機成功送出一次。 |
| `PROVIDER_KEY_MISSING` | 這個模型還沒有 API key。請在主機執行 Setup-Providers.cmd，選 1 輸入它的 key。 |
| `PROVIDER_KEY_UNREADABLE` | API key 無法解密，可能換了 Windows 帳號。請用 Setup-Providers.cmd 重新輸入。 |
| `PROVIDER_KEY_WINDOWS_ONLY` | API key 只能在 Windows 主機上使用。 |
| `PROVIDER_AUTH_FAILED` | 服務拒絕了這把 key（無效、過期或被撤銷），也可能是 API 網址填錯。請到服務商網站確認後，用 Setup-Providers.cmd 重新輸入。 |
| `PROVIDER_PAYMENT_REQUIRED` | 服務端餘額不足或 key 的額度已用完。請到該服務網站確認餘額或額度。 |
| `PROVIDER_RATE_LIMITED` | 服務端暫時限制請求次數。稍等一下再按「重試此成員」。 |
| `PROVIDER_INVALID_REQUEST` | 服務不接受這個請求：常見原因是模型 ID 打錯、這個模型不存在，或本機服務不支援串流用量回報。請到「模型連線」核對模型 ID。 |
| `PROVIDER_SERVER_ERROR` | 服務端暫時故障。稍後再按「重試此成員」。 |
| `PROVIDER_HTTP_ERROR` | 服務回應了非預期的狀態。請截圖，交給維護者或你的 AI 助手檢查。 |
| `PROVIDER_NETWORK_ERROR` | 連不到這個模型的 API 網址。外部服務請檢查網路；本機模型（Ollama、LM Studio）請確認它正在執行、網址和連接埠正確。 |
| `PROVIDER_TIMEOUT` | 回覆時間太長，已停止等待。可能已經扣款，請勿連續重試。 |
| `PROVIDER_IDLE_TIMEOUT` | 服務太久沒有送出新內容，已停止等待。可能已經扣款，請勿連續重試。 |
| `PROVIDER_STREAM_INTERRUPTED` | 回覆傳到一半中斷了。這次以最高可能費用記帳。 |
| `PROVIDER_STREAM_INVALID` | 服務回傳的格式不正確。請截圖，交給維護者或你的 AI 助手檢查。 |
| `PROVIDER_STREAM_ERROR` | 服務在回覆途中回報錯誤。 |
| `PROVIDER_EMPTY_REPLY` | 服務沒有回覆任何文字。 |
| `PROVIDER_BYTE_LIMIT` | 回覆內容過大，已停止接收。 |
| `PROVIDER_CLI_NOT_SET` | 還沒登記官方 CLI。請在主機執行 Setup-Providers.cmd 選 3 登記。 |
| `PROVIDER_CLI_MISSING` | 登記的官方 CLI 找不到了（可能被移動或更新路徑）。請用 Setup-Providers.cmd 重新登記。 |
| `PROVIDER_CLI_START_FAILED` | 無法啟動官方 CLI。 |
| `PROVIDER_CLI_FAILED` | 官方 CLI 執行失敗。請先在一般終端機確認它能正常使用、已登入。 |
| `PROVIDER_CLI_REPORTED_ERROR` | 官方 CLI 回報錯誤，常見原因是尚未登入或訂閱額度暫時用完。 |
| `PROVIDER_CLI_NOT_LOGGED_IN` | 官方 CLI 尚未登入或登入已失效。請在 PowerShell 輸入 claude（Claude Code）、grok login（Grok）或 codex login（Codex），用訂閱帳號登入後再試。 |
| `PROVIDER_CLI_INSTRUCTIONS_REJECTED` | Codex 不接受本 App 換上的成員人格指示。請執行 Setup-Providers.cmd，選 3 → codex，重新登記時改用「相容模式」，再按「重試此成員」。 |
| `FOLLOW_UP_INVALID` | 自動接話的設定不正確（模式要是關閉／被 @ 才接／自由續聊，則數 1～6，成員最多 6 位）。重新整理頁面後再送一次。 |
| `PROVIDER_CLI_LIMIT` | 訂閱額度暫時用完或服務忙碌，請稍後再試。 |
| `PROVIDER_CLI_FLAG_UNSUPPORTED` | 官方 CLI 版本太舊，不認得本 App 用的參數。Claude Code 請在 PowerShell 輸入 claude update；Grok 請重新安裝 Grok CLI；Codex 請用 Setup-Providers.cmd 選 3 → codex → D 下載最新版。 |
| `PROVIDER_CLI_MODEL_UNAVAILABLE` | 這個模型目前不能用（可能方案不含），請在「模型連線」改選其他模型。 |
| `PROVIDER_WINDOWS_ONLY` | 官方 CLI 只會在 Windows 主機上執行。 |
| `MODEL_NOT_FOUND` | 找不到這個模型，可能已被封存。請到「模型連線」確認，或替成員改選別的模型。 |
| `MODEL_ARCHIVED` | 這個模型已封存。到「模型連線」的已封存清單還原，或替成員改選別的模型。 |
| `MODEL_PAUSED` | 這個模型目前暫停中。到「模型連線」按「恢復使用」，或替成員改選別的模型。 |
| `MODEL_BUDGET_EXCEEDED` | 這個模型本月的金額上限已用完，這次沒有送出。可以在「模型連線」按「加值」，或下個月自動恢復。 |
| `MODEL_CALL_LIMIT` | 這個模型的使用次數已達上限，這次沒有送出。可以在「模型連線」按「加值」，或等下個週期（明天／下個月）自動恢復。 |
| `MODEL_LIMIT_REACHED` | 模型最多 50 個（含已封存）。 |
| `MODEL_INVALID` | 模型設定格式不正確。 |
| `MODEL_LABEL_INVALID` | 名稱不能空白、最多 40 字，也不能有 < > 等特殊符號。 |
| `MODEL_LABEL_TAKEN` | 已經有同名的模型，換個名稱。 |
| `MODEL_KIND_INVALID` | 類型只能是 API 或官方 CLI。 |
| `MODEL_KIND_FIXED` | 加入後不能改類型；請另外加入一個模型。 |
| `MODEL_URL_INVALID` | API 網址格式不正確。請填服務商文件上的 base URL，例如 https://api.example.com/v1（不要包含帳號、密碼或 ? 後面的參數）。 |
| `MODEL_URL_NOT_HTTPS` | 外部服務的網址必須是 https://。只有本機服務（127.0.0.1、localhost）可以用 http://。 |
| `MODEL_ID_INVALID` | 模型 ID 不正確：只能有英數字和 . _ : / @ + -，最多 120 字。 |
| `MODEL_KEY_MODE_INVALID` | 請選擇「需要 API key」或「不需要」。 |
| `MODEL_KEY_REF_INVALID` | 只能沿用「自己有 key 的 API 模型」的 key。 |
| `MODEL_KEY_SHARED` | 還有其他模型沿用這個模型的 key。請先把它們改成用自己的 key，或一起封存。 |
| `MODEL_CLI_INVALID` | 官方 CLI 只支援 claude 或 grok。 |
| `MODEL_PRICE_INVALID` | 價格要填 0～1000 的數字（每百萬 token 美元）；官方 CLI 不需要價格。 |
| `MODEL_PRICE_INCOMPLETE` | 輸入和輸出的價格要一起填，或都留空。 |
| `MODEL_MAX_OUTPUT_INVALID` | 最多輸出 tokens 要是 64～65536 的整數。 |
| `MODEL_LIMIT_INVALID` | 使用上限設定不正確：金額 0.5～10000 美元（最多兩位小數），次數 1～100000 次，週期是每天或每月。 |
| `MODEL_LIMIT_USD_NEEDS_API` | 官方 CLI 沒有金額可算，請改用次數上限或不限制。 |
| `MODEL_LIMIT_USD_NEEDS_PRICES` | 金額上限需要先填輸入和輸出的價格。 |
| `MODEL_IN_USE` | 還有成員在用這個模型。先在卡片上讓那些成員改回模擬或改用別的模型，再封存。 |
| `MODEL_TOPUP_NO_LIMIT` | 這個模型沒有設上限，不需要加值。 |
| `MODEL_TOPUP_INVALID` | 加值要填正數：金額最多兩位小數，次數要是整數。 |
| `MODEL_CONFIRMATION_REQUIRED` | 請輸入確認字 ARCHIVE_MODEL。 |
| `MODEL_LOCAL_OWNER_REQUIRED` | 模型只能在 Windows 主機本機的視窗新增、修改或指定。 |
| `PROVIDER_LOCAL_OWNER_REQUIRED` | 改用真實模型只能在 Windows 主機本機的視窗操作。 |
| `MEMBER_NAME_TAKEN` | 已經有同名的成員，換個名字吧。 |
| `MEMBER_NAME_INVALID` | 名字不能是空白，也不能含特殊符號（< >）。 |
| `MEMBER_MARKER_INVALID` | 圖示請用 1～4 個字或 emoji。 |
| `MEMBER_LIMIT` | 成員最多 30 位（含已封存）。 |
| `MEMBER_ARCHIVED` | 這位成員已封存。到「成員」恢復後才能聊天。 |
| `MEMBER_BUSY` | 這位成員還在回覆，等回覆結束再封存。 |
| `MEMBER_CONFIRMATION_REQUIRED` | 請輸入確認字 ARCHIVE_MEMBER。 |
| `MEMBER_PERSONA_SENSITIVE` | 人格裡看起來有 API key 或密碼，請刪掉後再保存。 |
| `AGENT_TOKEN_INVALID` | 本機 AI 代理的金鑰不符（主機重新啟動過會換新）。讓代理重新執行一次指令即可；只接受這台電腦本機的請求。 |
| `AGENT_ACCESS_REVOKED` | 本機 AI 代理已被撤銷。要再讓它操作，請到主機的「裝置管理」按「重新允許本機 AI 代理」。 |
| `AGENT_CANNOT_REALLOW_ITSELF` | 本機 AI 代理不能自己恢復權限，必須由你在主機的「裝置管理」按。 |
| `DEVICE_LOCAL_OWNER_REQUIRED` | 這個操作只能在 Windows 主機本機進行。 |
| `CONTEXT_TEXT_INVALID` | 脈絡檔是空的、超過 8 MB，或含有無法處理的字元。 |
| `CONTEXT_FILE_INVALID` | 只接受 .txt 或 .md 檔。 |
| `CONTEXT_MEMBER_INVALID` | 成員不存在。 |
| `CONTEXT_PREVIEW_EXPIRED` | 預覽已過期（10 分鐘），請重新選檔。 |
| `CONTEXT_VERSION_CONFLICT` | 這位成員的脈絡在預覽後已經變更，請重新預覽。 |
| `CONTEXT_CONFIRMATION_REQUIRED` | 確認字不正確。 |
| `CONTEXT_VERSION_NOT_FOUND` | 找不到這個版本。 |
| `CANCELLED` | 已取消。 |
| `HOST_RESTART` | 主機重新啟動時這則回覆尚未完成，未自動重送。 |
| `CONNECTOR_ERROR` | 連接器發生未分類的錯誤。 |
