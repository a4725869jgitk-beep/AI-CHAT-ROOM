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
- **回覆很慢**（尤其 Grok，一則要等一兩分鐘）：多半是模型在「想」——看不見的推理 token 占了大部分時間，對話越長想得越久。到模型卡片「編輯」把思考強度調成 low 或 medium（Grok 不指定時是 high）；Claude、Codex 同理。開網路搜尋也會多花時間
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
| `PROVIDER_CLI_API_KEY_LOGIN` | Codex 是用 API key 登入（會走付費 API），App 不使用。PowerShell 執行 `codex logout`，再 `codex login` 用 ChatGPT 帳號登入；或 `Setup-Providers.cmd` 選 3 → codex 輸入 `LOGIN`。 |
| `PROVIDER_CLI_LOGIN_UNKNOWN` | 看不出 Codex 的登入方式（狀態訊息改了或查詢逾時），為了避免改走付費 API 沒有送出。`Setup-Providers.cmd` 選 3 → codex 看登入狀態；仍然如此請回報 Codex 版本。 |
| `MODEL_CHANGED` | 送出的同時模型設定剛被修改，這則沒有送出、不花費額度。再送一次即可。 |
| `SENDER_PERMISSION_CHANGED` | 送出前最後一次檢查時，發送的裝置已被撤銷，或成員的模型已不允許這台裝置（例如剛關掉手機權限）。沒有送出、不花費額度。 |
| `MODEL_SEARCH_USD_LIMIT` | 開網路搜尋的模型不能用金額上限（搜尋費用與結果長度沒有保證上限）。改用次數上限或不限制，或關掉網路搜尋。 |
| `PROVIDER_STREAM_INCOMPLETE` | 回覆沒收到完成訊號就中斷：已收到的文字保留但標成未完成，不會自動接話。按「重試」。 |
| `PROVIDER_REPLY_TRUNCATED` | 回覆達到「每則最多輸出 tokens」上限被截斷。「模型連線」→ 編輯 → 進階調高後重試。 |
| `PROVIDER_REPLY_FILTERED` | 服務商的內容過濾中止了回覆。換個說法或改用其他模型。 |
| `MODEL_EFFORT_INVALID` | 這個服務沒有你選的思考強度等級。改選清單裡的等級，或選「服務預設」。 |
| `MODEL_SEARCH_UNSUPPORTED` | 這個模型的服務還不支援網路搜尋（目前支援 OpenRouter、Claude Code、Codex CLI）。取消「網路搜尋」再儲存。 |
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

## 其他錯誤代碼（備份、圖片、人格、裝置、登入、系統）

這些代碼大多會直接顯示在畫面上。也可以在 App「說明」搜尋，或請 AI 代理執行 `Agent.cmd docs --search 代碼`。

| 代碼 | 說明與做法 |
|---|---|
| `CONTEXT_PREVIEW_BUSY` | 同時開了太多脈絡匯入預覽。等幾分鐘讓舊的預覽過期，或重新整理後再匯入一次。 |
| `EXPORT_MEMBER_INVALID` | 匯出房間紀錄時選的成員不正確。重新整理後再選一次。 |
| `EXPORT_RANGE_INVALID` | 匯出的起訖日期格式不對。用日期選擇器重新選。 |
| `MEDIA_CONFIRMATION_REQUIRED` | 刪除圖片要輸入確認字 DELETE_IMAGE。 |
| `MEDIA_IMAGE_INVALID` | 圖片檔損壞或不是真正的圖片。換一個檔案（PNG、JPEG、WebP、GIF）。 |
| `MEDIA_IMAGE_TOO_LARGE` | 圖片太大。先縮小或壓縮再上傳。 |
| `MEDIA_IN_USE` | 這張圖片正被頭像、立繪、服裝或背景使用。先在「外觀與圖片」改用別張，再刪除。 |
| `MEDIA_LABEL_INVALID` | 圖片名稱太長或有 < > 等不允許的符號。 |
| `MEDIA_LIBRARY_FULL` | 圖片庫已滿（張數或總大小達上限）。刪除不用的圖片再上傳。 |
| `MEDIA_NOT_FOUND` | 找不到這張圖片（可能已被刪除）。重新整理後再試。 |
| `MEDIA_OPERATION_INVALID` | 圖片操作不正確。重新整理後再試。 |
| `MEDIA_SETTINGS_CONFLICT` | 外觀設定剛被另一個視窗或裝置改過。重新整理，再改一次。 |
| `MEDIA_TARGET_INVALID` | 要套用圖片的成員或房間不存在（可能已封存或刪除）。重新整理後再選。 |
| `MEDIA_TYPE_UNSUPPORTED` | 不支援這種圖片格式。請用 PNG、JPEG、WebP 或 GIF。 |
| `MOCK_FAILURE` | 故障注入「模擬中途失敗」的結果（只發生在模擬成員）。把選項改回「正常」。 |
| `MOCK_TIMEOUT` | 故障注入「模擬逾時」的結果（只發生在模擬成員）。把選項改回「正常」。 |
| `PAID_API_DISABLED_NO_CONSENT` | 模擬回覆收到了付費設定，已擋下。重新指定成員使用的模型。 |
| `UNSUPPORTED_CAPABILITY` / `UNSUPPORTED_MODEL_OR_EFFORT` | 模擬回覆不支援這個模型或強度組合。「本次覆蓋」改回「各自預設強度」。 |
| `PERSONA_CONFIRMATION_REQUIRED` | 匯入或還原人格要輸入確認字 SAVE_PERSONAS。 |
| `PERSONA_IMPORT_INVALID` | 人格匯入的內容格式不對或太大。用「匯出人格」產生的 JSON，或貼純文字。 |
| `PERSONA_PREVIEW_BUSY` / `PERSONA_PREVIEW_EXPIRED` | 人格預覽太多或已過期。重新產生預覽再確認。 |
| `PERSONA_VERSION_CONFLICT` | 人格在預覽之後被改過。重新產生預覽再確認。 |
| `PERSONA_VERSION_NOT_FOUND` | 要還原的人格版本不存在。重新整理後再選。 |
| `PROVIDER_CLI_CONFIG_INVALID` | 官方 CLI 的登記檔損壞。Setup-Providers.cmd 選 3 重新登記。 |
| `PROVIDER_CLI_INVALID` / `PROVIDER_CLI_PATH_INVALID` | 登記的 CLI 名稱或路徑不正確（要是 claude.exe／grok.exe／codex.exe 的完整路徑）。Setup-Providers.cmd 選 3 重新登記。 |
| `PROVIDER_ERROR` | 模型服務回了無法分類的錯誤。稍後重試；持續發生請看服務商狀態頁。 |
| `PROVIDER_KEY_INDEX_INVALID` / `PROVIDER_KEY_INVALID` / `PROVIDER_KEY_PROVIDER_INVALID` | API key 的保存資料有問題。Setup-Providers.cmd 選 1 重新輸入那把 key（舊的加密檔保留）。 |
| `PROVIDER_QUEUE_FULL` / `PROVIDER_QUEUE_TIMEOUT` | 同一個模型同時有太多回覆在排隊，或排太久。等前面的回覆結束再送，或按「重試此成員」。 |
| `SESSION_COOKIE_MISSING` / `SESSION_COOKIE_INVALID` / `SESSION_DEVICE_NOT_FOUND` / `SESSION_EXPIRED` / `SESSION_REVOKED` / `SESSION_UNKNOWN` | 這台裝置的登入不存在、過期或已被撤銷。重新配對（見 PAIRING.md）。 |
| `SESSION_IDENTITY_INVALID` | 主機的身分資料損壞。用最近的備份還原到新資料夾，或回報問題。 |
| `SYSTEM_BACKUP_PATH_REQUIRED` | 還沒設定備份資料夾。到「備份與還原」先設定。 |
| `SYSTEM_BACKUP_BUSY` | 另一個備份、還原或刪除正在進行。等它完成再試。 |
| `SYSTEM_BACKUP_CHANGED` | 預覽之後備份資料夾裡的內容變了。重新產生預覽。 |
| `SYSTEM_BACKUP_DELETE_CONFIRMATION_REQUIRED` | 刪除備份要輸入確認字 DELETE_SELECTED_BACKUPS，份數也要正確。 |
| `SYSTEM_BACKUP_DELETE_PREVIEW_EXPIRED` / `SYSTEM_RESTORE_PREVIEW_EXPIRED` | 預覽已過期。重新產生預覽再確認。 |
| `SYSTEM_BACKUP_DELETE_UNEXPECTED` | 備份資料夾裡有 App 不認得的檔案，為了安全沒有刪除。自己確認那些檔案後再處理。 |
| `SYSTEM_BACKUP_DELETE_FAILED` | 有一份備份沒刪成（可能被其他程式開著）。關掉占用的程式再試。 |
| `SYSTEM_BACKUP_HASH_MISMATCH` / `SYSTEM_BACKUP_INVALID` | 備份檔不完整或被改過，不能用來還原。換另一份備份。 |
| `SYSTEM_BACKUP_LIMIT` | 備份資料夾裡的檔案太多。換一個專用的空資料夾。 |
| `SYSTEM_RESTORE_CONFIRMATION_REQUIRED` | 還原要輸入確認字 RESTORE_SYSTEM_BACKUP。 |
| `SYSTEM_DESTINATION_EXISTS` | 還原的目標資料夾已經存在。選一個還不存在的新資料夾。 |
| `SYSTEM_NETWORK_PATH_REJECTED` / `SYSTEM_PATH_UNSAFE` / `SYSTEM_VOLUME_UNVERIFIED` / `WINDOWS_LOCAL_PATH_REQUIRED` | 只能用這台電腦本機磁碟上的一般資料夾（不能是網路磁碟、捷徑或特殊路徑）。 |
| `SYSTEM_PATH_PROTECTED` | 不能把備份或還原放在程式資料夾或資料資料夾裡。選別的資料夾。 |
| `SYSTEM_SETTINGS_CONFLICT` / `SYSTEM_SETTINGS_INVALID` | 備份設定剛被改過或數值不正確（保留份數 1～50）。重新整理後再設定。 |
| `SYSTEM_BATCH_CHANGED` / `SYSTEM_BATCH_INVALID` / `SYSTEM_BATCH_EMPTY` | 批次記憶在預覽後變了、不存在，或沒有可處理的項目（看起來像密碼的內容會被略過）。重新產生預覽。 |
| `SYSTEM_BATCH_CONFIRMATION_REQUIRED` | 批次校對／批准要輸入 REVIEW_MEMORY_BATCH 或 APPROVE_MEMORY_BATCH。 |
| `SYSTEM_BATCH_REVIEW_REQUIRED` | 記憶要先校對才能批准。先執行批次校對。 |
| `SYSTEM_CANDIDATE_WITHDRAW_DENIED` | 這筆記憶已經批准或不存在，不能用「撤回候選」。已批准的請用「撤回」或「更正」。 |
| `SYSTEM_DEVICE_CONFIRMATION_REQUIRED` | 撤銷裝置要輸入確認字 REVOKE_SELECTED_DEVICES。 |
| `SYSTEM_DEVICE_SELECTION_CHANGED` / `SYSTEM_DEVICE_SELECTION_INVALID` | 選的裝置在預覽後變了，或選到了目前這台。重新選擇。 |
| `SYSTEM_PREVIEW_BUSY` / `SYSTEM_PREVIEW_EXPIRED` | 預覽太多或已過期。重新產生預覽再確認。 |
| `SYSTEM_PURGE_CONFIRMATION_REQUIRED` | 永久清除要輸入確認字 PURGE_RECYCLED_ROOMS，房間數也要正確。 |
| `SYSTEM_PURGE_CHANGED` / `SYSTEM_PURGE_INVALID` | 要清除的房間在預覽後變了，或不在回收區。重新整理後再選。 |
| `SYSTEM_PURGE_APPROVED_MEMORY` | 房間裡有已批准的長期記憶，不能永久清除。先撤回那些記憶。 |
| `SYSTEM_PURGE_REFERENCED` | 別的房間的記憶引用了這個房間的訊息，不能永久清除。先處理那些記憶。 |
| `SYSTEM_ROOM_BUSY` | 這個房間還有回覆在進行中。等它結束（或取消本輪）再操作。 |
| `SYSTEM_ROOM_CHANGED` / `SYSTEM_ROOM_INVALID` | 房間在預覽後變了或不存在。重新整理後再試。 |
| `SYSTEM_ROOM_CONFIRMATION_REQUIRED` | 刪除房間要輸入確認字 DELETE_ROOM。 |
| `SYSTEM_SELECTION_CHANGED` / `SYSTEM_SELECTION_INVALID` / `SYSTEM_SELECTION_EMPTY` / `SYSTEM_SELECTION_LIMIT` | 選取的訊息在預覽後變了、不正確、是空的，或超過 10000 則。重新選取。 |
| `SYSTEM_SELECTION_CONFIRMATION_REQUIRED` | 存成記憶候選要輸入確認字 SAVE_MEMORY_DRAFTS。 |
| `SYSTEM_SELECTION_SENSITIVE` | 選取的訊息裡有看起來像密碼或 API key 的內容，已擋下。取消勾選那則訊息。 |
| `SYSTEM_OPERATION_FAILED` | 系統操作失敗（沒有更詳細的代碼）。重試；持續發生請把黑色視窗的訊息一起回報。 |
| `DPAPI_FAILED` / `DPAPI_TIMEOUT` / `DPAPI_UNAVAILABLE` / `DPAPI_RESPONSE_LIMIT` / `WINDOWS_DPAPI_REQUIRED` | Windows 的金鑰加密（DPAPI）無法使用。確認是在同一個 Windows 帳號下執行；在 Windows 以外不能保存 key。 |
| `VAULT_CIPHER_INVALID` / `VAULT_DECRYPT_INVALID` / `VAULT_FILE_LIMIT` / `VAULT_ID_INVALID` / `VAULT_INPUT_INVALID` / `VAULT_INPUT_LIMIT` / `VAULT_PURPOSE_INVALID` / `VAULT_RECORD_INVALID` | 加密保存的 key 檔讀不出來（可能換了 Windows 帳號或檔案損壞）。Setup-Providers.cmd 選 1 重新輸入 key。 |
| `TAILSCALE_STATUS_UNREADABLE` | 讀不到 Tailscale 狀態。確認 Tailscale 已安裝、開啟並登入，再執行 Setup-Phone.cmd。 |
| `PHONE_SETUP_FAILED` / `PROVIDER_SETUP_FAILED` / `AGENT_FAILED` | Setup-Phone.cmd／Setup-Providers.cmd／Agent.cmd 遇到未分類的錯誤。重試；持續發生請把黑色視窗的訊息一起回報。 |
| `APP_WINDOW_URL_INVALID` | App 視窗的網址不正確（只開本機 127.0.0.1）。用 Open-App.cmd 重新打開。 |
| `INVALID_QUEUE_TIMEOUT` | 排隊等待時間的設定值不正確（1～300000 毫秒）。檢查進階環境變數設定。 |
| `UNSAFE_PATH` | 資料夾路徑包含捷徑或不是一般資料夾。改用一般資料夾。 |
