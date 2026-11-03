# 加入模型：讓成員接上真正的 AI

AI聊天室 **沒有預設的模型**。每一個模型都由使用者自己加入，再指定給成員使用。沒有指定模型的成員是「模擬回覆」，不連任何服務、不花錢，適合先熟悉介面。

> 給 AI 代理：本文件的每一步都有對應的 `Agent.cmd` 指令（見最後一節）。**API key 只能由使用者本人在 `Setup-Providers.cmd` 輸入**，你不能也不該經手。

## 1. 先決定要接哪一種

| 類型 | 適合 | 需要什麼 | 花費 |
|---|---|---|---|
| **API（OpenAI 相容）** | DeepSeek、Gemini、OpenRouter（含 Qwen、Llama 等開源模型）、OpenAI API、其他相容服務 | 該服務的 API key | 依 token 計費，帳單在服務商那邊 |
| **API・本機開源模型** | Ollama、LM Studio、vLLM 等在自己電腦上跑的模型 | 先安裝並啟動本機服務，不需要 key | 不另外花錢（用自己的電腦算） |
| **官方 CLI（訂閱）** | Claude Code（`claude`）、Grok CLI（`grok`，實驗性）、Codex CLI（`codex`，用 ChatGPT 方案） | 安裝官方 CLI 並用自己的訂閱帳號登入 | 用掉訂閱額度；超出方案額度或部分模型（如 Claude Fable）可能另扣點數，以服務商帳單為準 |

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
| Claude（訂閱） | （官方 CLI）`claude` | `sonnet`、`opus`、`haiku`、`fable`（⚠ 可能用到額外點數，見下方）或完整模型名稱 | 不需要 key；安裝 Claude Code，在一般終端機執行 `claude` 然後 `/login` |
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

### Claude Fable 與額外點數

Fable 不一定包含在訂閱額度裡（以 [Claude 官方說明](https://support.claude.com/en/articles/15424964-claude-fable-models-on-your-plan) 為準）：
- Pro 方案、Team／Enterprise 的一般席位：從第一次使用就扣**額外用量點數（隨用隨付）**
- Max／Ultra、進階席位：每週最多一半的額度可以用在 Fable，超過後要另外用點數（也可以改用其他模型）
- 需要 Claude Code 2.1.255 以上（Fable 5.1）

App 在模型表單選 `fable` 時會顯示這段提醒。點數的扣款發生在 Claude 那邊，App 的使用上限只計次數，看不到點數花費。

## 4.5 思考強度與網路搜尋（每個模型自己選）

**思考強度**：表單上列出這類服務**可能**有的等級，預設「服務預設」。**實際支援哪些等級依模型而定**：選了模型不支援的等級，服務會回錯誤，改回「服務預設」或換一個等級即可。強度越高通常想得越久、用量越多。

電腦上若設了環境變數 `CLAUDE_CODE_EFFORT_LEVEL`，App 執行 Claude Code 時會把它拿掉，以這裡的設定為準（選「服務預設」就交給 Claude Code 自己決定）。

| 類型 | 可選等級 | 怎麼傳給服務 |
|---|---|---|
| API | none、minimal、low、medium、high、xhigh | `reasoning_effort`（OpenRouter 是 `reasoning.effort`）。不是每個模型都支援每個等級，不支援時服務商會回錯誤，改回「服務預設」即可 |
| Claude Code | low、medium、high、xhigh、max | `--effort` |
| Codex CLI | none、minimal、low、medium、high、xhigh、max | `model_reasoning_effort`（不是每個模型都支援全部等級） |
| Grok CLI | low、medium、high、xhigh | `--effort`。grok-4.7 不指定時是 high，一則短回覆常常先「想」上千到數千個看不見的推理 token、要等一到兩分鐘；聊天建議 **low** 或 **medium** |

**網路搜尋**（預設關閉）：開啟後，成員遇到最新消息、近期事件、價格、現任人物等可能已經改變的事，會先上網查再回答，並附上來源網址；不需要查的就直接回答。

| 類型 | 怎麼搜尋 | 花費 |
|---|---|---|
| OpenRouter | OpenRouter 的 web 外掛，固定用 Exa 引擎（每次最多 5 筆結果） | OpenRouter 另外收費（Exa 約每次 US$0.007，以 OpenRouter 當日公布的價格為準），搜尋結果也會增加輸入 token。搜尋費用和搜尋結果的長度都沒有服務商保證的上限，所以**開搜尋的模型不能用「金額上限」**（`MODEL_SEARCH_USD_LIMIT`），請用次數上限或不限制，並建議在 OpenRouter 網站替這把 key 設額度。實際扣款以 OpenRouter 回報為準，即使沒填單價也會顯示在卡片上 |
| Claude Code | 只開放 `WebSearch`、`WebFetch` 兩個工具，最多 6 輪；仍然不能執行指令、不能讀寫檔案、不載入你的設定和 MCP | 用你的 Claude 訂閱額度（搜尋會多用幾輪） |
| Codex CLI | 只開即時網路搜尋（`web_search="live"`），其他工具照樣全關 | 用你的 ChatGPT 方案額度 |
| 其他 API、Grok CLI | 還不支援 | — |

想讓 DeepSeek、Qwen 也能查資料：用 OpenRouter 加入那個模型（例如 `deepseek/…`、`qwen/…`），再勾「網路搜尋」。

### 用 Codex（ChatGPT 方案）時的登入檢查

Codex CLI 也可以用 API key 登入，那樣費用會走 OpenAI API，不是你的 ChatGPT 方案。所以 App 每次送出前都會先問 Codex 目前的登入方式：
- 狀態查詢正常結束（exit 0）、而且只印出 `Logged in using ChatGPT` 這一行 → 照常送出
- 用 API key 登入 → 不送出，回 `PROVIDER_CLI_API_KEY_LOGIN`（請 `codex logout` 再 `codex login` 用 ChatGPT 帳號登入）
- 其他情況（查詢失敗、逾時、輸出看不懂）→ 不送出，回 `PROVIDER_CLI_LOGIN_UNKNOWN`
App 不會替你登入、登出或切換登入方式。

### 回覆沒有正常結束時

Claude Code 要收到 `result`、Codex 要收到 `turn.completed`、API 要收到 `[DONE]` 或 `finish_reason`，才算回覆完成。沒收到就中斷時，已收到的文字（包括 Codex 一次送來、還沒顯示的文字）會保留但標成未完成（`PROVIDER_STREAM_INCOMPLETE`），不會接著自動接話，也不算「主機成功送出過一次」。回覆達到輸出上限會回 `PROVIDER_REPLY_TRUNCATED`。

Claude Code 需要 2.1.259 以上的版本（`--permission-prompts` 參數）；版本太舊會回 `PROVIDER_CLI_FLAG_UNSUPPORTED`，更新 Claude Code 即可。

## 4.6 訂閱只限自己使用

**訂閱只限自己使用**：Claude、ChatGPT（Codex）、Grok 的官方 CLI 是用你**自己的**訂閱、給你**自己**聊天用的。不要把它分享給別人用、不要架成給多人使用的服務，也不要替別人轉發請求，這可能違反服務條款、導致帳號被停用（例如 Anthropic 明文不允許透過 Free／Pro／Max 憑證替他人轉發請求）。想讓別人也能用，請改用各家的 API key。AI聊天室 只呼叫沒改過的官方 CLI，登入完全在官方流程內完成，從不讀取或保存你的帳號憑證。

## 4.7 服務地區與帳號風險（免責聲明）

- **AI聊天室 不檢查你在哪裡，也不阻擋任何國家或地區使用。** 它只是在你自己的電腦上，呼叫你自己設定的服務。
- 各服務商（例如 Anthropic、OpenAI、Google、xAI）都有自己的**支援國家／地區名單**和服務條款。在服務商不支援的地區使用、或用不符合條款的方式連線，可能違反該服務的條款，**帳號可能被限制、停用或封禁，已付的訂閱或點數也可能無法退回**。
- 要不要使用、在哪裡使用、怎麼連線，都由使用者自己判斷並自行承擔風險。**作者與貢獻者對任何帳號限制、停用、封禁、額度或金錢損失，以及其他後果，一概不負責**（本軟體依 MIT 授權「按現狀」提供，不附任何保證）。
- 本專案不提供、也不協助任何繞過地區限制的方法。
- 在你所在地區本來就能合法使用的選項：**本機模型**（Ollama、LM Studio，不需要連到任何服務商），以及在當地提供服務、有 OpenAI 相容 API 的服務商（例如 DeepSeek、阿里雲百煉／通義千問、智譜 GLM、月之暗面 Kimi；網址與模型 ID 以各服務商文件為準）。

> **简体中文：** AI聊天室 不检查你的所在地，也不阻止任何国家或地区使用。各服务商（Anthropic、OpenAI、Google、xAI 等）有各自的支持地区和服务条款；在不支持的地区使用可能违反其条款，**账号可能被限制、停用或封禁，已付费用可能无法退回**。是否使用及如何连接由使用者自行判断并承担风险，**作者与贡献者对任何账号封禁、额度或金钱损失及其他后果一概不负责**（MIT 授权，按现状提供，不附任何保证）。本项目不提供、也不协助绕过地区限制的方法。在当地可正常使用的选项：本机模型（Ollama、LM Studio），以及在当地提供服务、有 OpenAI 兼容 API 的服务商（如 DeepSeek、阿里云百炼／通义千问、智谱 GLM、月之暗面 Kimi，网址与模型 ID 以各服务商文档为准）。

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
