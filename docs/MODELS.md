# 加入模型：讓成員接上真正的 AI

AI聊天室 **沒有預設的模型**。每一個模型都由使用者自己加入，再指定給成員使用。沒有指定模型的成員是「模擬回覆」，不連任何服務、不花錢，適合先熟悉介面。

> 給 AI 代理：本文件的每一步都有對應的 `Agent.cmd` 指令（見最後一節）。**API key 只能由使用者本人在 `Setup-Providers.cmd` 輸入**，你不能也不該經手。

## 1. 先決定要接哪一種

| 類型 | 適合 | 需要什麼 | 花費 |
|---|---|---|---|
| **API（OpenAI 相容）** | DeepSeek、Gemini、OpenRouter（含 Qwen、Llama 等開源模型）、OpenAI API、其他相容服務 | 該服務的 API key | 依 token 計費，帳單在服務商那邊 |
| **API・本機開源模型** | Ollama、LM Studio、vLLM 等在自己電腦上跑的模型 | 先安裝並啟動本機服務，不需要 key | 不另外花錢（用自己的電腦算） |
| **官方 CLI（訂閱）** | Claude Code（`claude`）、Grok CLI（`grok`，實驗性）、Codex CLI（`codex`，用 ChatGPT 方案） | 安裝官方 CLI 並用自己的訂閱帳號登入 | 用掉訂閱額度，不另外計費 |

ChatGPT Plus／Pro 這類**聊天訂閱不能拿來接 API**；要用 OpenAI 的模型，請到 platform.openai.com 另外申請 API key（API 計費和訂閱是分開的）。

## 2. 在 App 加入模型

只能在 **Windows 主機本機**的 App 視窗操作：

1. 左側「模型連線」→「＋ 加入模型」
2. 「從範例填入」選一個最接近的服務（網址和模型 ID 會先填好，之後都能改）
3. 確認或修改：
   - **名稱**：顯示用，例如「DeepSeek」「我的 Ollama」
   - **API 網址（base URL）**：服務商文件上的 base URL。App 會自動接上 `/chat/completions`。外部服務必須是 `https://`；本機服務可以用 `http://127.0.0.1:埠號`
   - **模型 ID**：服務商文件上的模型名稱（大小寫要一致）
   - **API key**：需要／不需要（本機模型選「不需要」）。同一個服務加好幾個模型時，可以選「沿用『某模型』的 key」，key 只要輸入一次
   - **價格**（選填）：每百萬 token 的美元價格，照服務商官網填。用來估算花費；要用「金額上限」時必填
   - **使用上限**（見第 4 節）
   - **允許已配對的手機使用**：預設關閉
4. 按「加入」

### 常見服務怎麼填

| 服務 | API 網址 | 模型 ID 例子 | 去哪裡拿 key |
|---|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` | platform.deepseek.com → API keys |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.8-flash` | Google AI Studio → Get API key（免費層的內容可能被 Google 用來改進產品；專案綁帳單後是付費層） |
| OpenRouter | `https://openrouter.ai/api/v1` | `qwen/qwen-plus`、`meta-llama/…` | openrouter.ai → Keys（建議在 OpenRouter 也替 key 設額度上限） |
| OpenAI API | `https://api.openai.com/v1` | 見 OpenAI 官方模型列表 | platform.openai.com → API keys |
| Ollama（本機） | `http://127.0.0.1:11434/v1` | `ollama list` 看到的名稱，例如 `qwen2.5:7b` | 不需要；先 `ollama pull <模型>` |
| LM Studio（本機） | `http://127.0.0.1:1234/v1` | LM Studio「Developer／Local Server」頁顯示的 ID | 不需要；先載入模型並開啟 Local Server |
| Claude（訂閱） | （官方 CLI）`claude` | `sonnet`、`opus`、`haiku` | 不需要 key；安裝 Claude Code，在一般終端機執行 `claude` 然後 `/login` |
| Grok（訂閱，實驗性） | （官方 CLI）`grok` | `default` | 不需要 key；安裝 Grok CLI 並 `grok login` |
| ChatGPT（Codex CLI，訂閱） | （官方 CLI）`codex` | `default`（由 Codex 決定），或你的 ChatGPT 方案可用的模型 ID | 不需要 key；`Setup-Providers.cmd` 選 `3` → `3`（codex）登記，找不到可直接下載官方版，並用 ChatGPT 帳號登入（`codex login`）。登入由 Codex 自己續期 |

模型 ID 和價格常常更新，**一律以服務商官網為準**。

## 3. 輸入 API key（只有使用者本人）

1. 雙擊程式資料夾裡的 **`Setup-Providers.cmd`**
2. 畫面上的清單就是你在 App 加入的模型（同步、唯讀讀取），會顯示每個模型的 key 狀態和使用它的成員
3. 選 `1`，選模型，貼上 key（黑色視窗按右鍵貼上；只會顯示 `*`）
4. 回到 App「模型連線」按「重新整理」，卡片會顯示「API key 已設定 …最後四碼」

- key 用 Windows DPAPI 加密保存，只有同一個 Windows 帳號能解開；**不會**放進備份
- 換 key：再選 `1` 輸入新的（舊的加密檔保留不刪）
- 停用 key：選 `2`（加密檔保留；也建議到服務商網站撤銷）
- 官方 CLI：選 `3` 登記 `claude.exe`／`grok.exe`／`codex.exe` 的位置（要先安裝並登入）
  - **Codex**（用 ChatGPT 方案）：選 `3` → `3`。會自動找 PATH、npm 全域安裝、之前在這裡下載過的 `codex.exe`；找不到時輸入 `D`，再輸入 `INSTALL_CODEX`，就會從 npm 官方套件庫下載最新的 Windows 版（約 180 MB，下載後核對官方 sha512，放在資料夾旁的 `tools\codex\版本`）。畫面會顯示登入狀態；還沒用 ChatGPT 登入時可輸入 `LOGIN` 開瀏覽器登入（和 Codex App 共用同一個登入）
  - Codex 在本 App 只做純聊天：關掉指令、網路搜尋、圖片和子代理，不讀你自己的 Codex 設定，在空資料夾唯讀、不留紀錄執行；成員的人格會取代 Codex 原本「寫程式助手」的指示。若出現 `PROVIDER_CLI_INSTRUCTIONS_REJECTED`，重新登記時選「相容模式」（人格改放在訊息前面）
  - 下載或解開失敗時，黑色視窗會顯示 `FAIL CODEX_DOWNLOAD_FAILED`（連不到 npm 官方套件庫）、`FAIL CODEX_INTEGRITY_MISMATCH`（下載內容和官方 sha512 不符，不會解開）或 `FAIL CODEX_UNPACK_FAILED`（Windows 的 tar 解不開）；可以稍後再試，或改用 `npm install -g @openai/codex` 自行安裝後再登記

## 4. 使用上限（每個模型自己選）

| 選項 | 做什麼 | 適合 |
|---|---|---|
| **不限制** | App 不擋。付費 API 的花費只受服務商那邊的額度限制 | 本機開源模型；或已經在服務商設好額度的人 |
| **金額上限** | 每月最多花多少美元。送出前先以「可能的最高費用」預留，超過就不送 | 有填價格的付費 API |
| **次數上限** | 每天或每月最多幾次 | 官方 CLI（訂閱）、不知道價格的服務 |

- 用完時成員會回覆錯誤（`MODEL_BUDGET_EXCEEDED`／`MODEL_CALL_LIMIT`），**沒有送出、沒有扣款**
- 想繼續用：卡片上輸入數字按 **「加值」**（金額或次數），只加在**這個月（或今天）**；下個週期回到原本的設定
- 估算以你填的價格為準，實際扣款以服務商帳單為準；OpenRouter 會回報實際扣款，App 會改用它

## 5. 指定給成員

- 「模型連線」卡片上「讓成員使用…」選成員 → 指定；或在「成員」頁的成員卡片改「使用的模型」
- 一個模型可以給好幾位成員用；成員之間的模型可以不同
- 改回模擬：卡片上成員旁的 ×，或成員卡片選「模擬回覆」

## 6. 暫停、修改、封存

- **暫停**：使用它的成員暫時不能回覆，設定都保留；「恢復使用」即可
- **編輯**：網址、模型 ID、價格、上限、手機權限都可以改（類型不能改）
- **封存**：要先把使用它的成員改到別的模型；輸入 `ARCHIVE_MODEL` 確認。用量紀錄和 key 都保留，可以「還原」

## 7. 用 Agent.cmd 操作（給 AI 代理）

```powershell
.\Agent.cmd models examples
.\Agent.cmd models add --label "DeepSeek" --url https://api.deepseek.com --model deepseek-flash --price-in 0.3 --price-out 1.2 --limit usd --usd 5
.\Agent.cmd models add --label "DeepSeek Pro" --url https://api.deepseek.com --model deepseek-v4-pro --key-from "DeepSeek" --limit calls --calls 50 --per day
.\Agent.cmd models add --label "我的 Ollama" --url http://127.0.0.1:11434/v1 --model qwen2.5:7b --no-key
.\Agent.cmd models add --label "Claude" --cli claude --model sonnet --limit calls --calls 120 --per day
.\Agent.cmd models list
.\Agent.cmd models assign "小花" "DeepSeek"
.\Agent.cmd models topup "DeepSeek" --amount 5
.\Agent.cmd models pause "DeepSeek"     # resume / archive --yes / restore
```

`models list` 的 `key` 欄位：`set`（已設定）、`missing`（請使用者到 Setup-Providers.cmd 輸入）、`borrowed`／`borrowed-missing`（沿用別的模型的 key）、`not-needed`、`cli-registered`／`cli-not-registered`。`todo` 欄位直接寫出要請使用者做什麼。

**先問使用者再做**：要接哪個服務、要不要付費、選哪種上限和數字、要不要加值、要不要封存。

## 8. 出問題時

| 卡片上的狀態／錯誤 | 怎麼做 |
|---|---|
| 缺 API key | `Setup-Providers.cmd` 選 1 |
| 官方 CLI 未登記 | 安裝並登入官方 CLI，`Setup-Providers.cmd` 選 3 |
| `PROVIDER_AUTH_FAILED` | key 錯了、過期，或網址填成別家的 |
| `PROVIDER_INVALID_REQUEST` | 模型 ID 打錯或不存在；或本機服務版本太舊，不支援串流用量回報 |
| `PROVIDER_NETWORK_ERROR` | 本機模型沒開、埠號錯；或網路不通 |
| `MODEL_BUDGET_EXCEEDED`／`MODEL_CALL_LIMIT` | 上限用完：加值，或等下個週期 |
| `PROVIDER_LOCAL_OWNER_ONLY` | 手機送出但這個模型沒開放手機：編輯模型勾選「允許已配對的手機」，並先在主機成功送出一次 |

完整錯誤代碼見 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)。
