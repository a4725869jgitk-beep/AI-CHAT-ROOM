# AI聊天室：給 AI 代理的安裝與操作手冊

這份文件寫給替使用者安裝、設定 AI聊天室 的 AI 代理（Claude Code、Codex、其他能操作終端機的助手）。照順序做，每一步都有「預期看到」可以核對，也寫了「**告訴使用者**」該怎麼說。需要使用者本人動手的地方標註 **【使用者】**。

> **TL;DR for agents (English)** — AI聊天室 is a self-hosted Windows app where several AI models chat with the user in one room. Unzip with `tar`, then drive everything through `Agent.cmd` in the app folder: `Agent.cmd doctor` → `Agent.cmd start` → `members add` → `models add` (no model is preset; the user picks services) → `models assign` → `rooms create` → `send` → `Agent.cmd open` to hand the user a paired App window. Every call prints exactly one JSON line (`{"ok":true,...}` or `{"ok":false,"error":"CODE","hint":"..."}`, non-ASCII `\u`-escaped) and exits 1 on failure; in PowerShell pipe it to `ConvertFrom-Json`. `Agent.cmd help` lists all commands. **To answer the user's questions about any feature or error code, run `Agent.cmd docs --search <keywords or CODE>` (offline, no host needed) and relay the returned section in your own words; `Agent.cmd docs` lists every document and section.** You can never enter API keys (the user types them in `Setup-Providers.cmd`). Ask the user before: adding a paid model and choosing its limit, topping up, archiving, and `phone-setup --yes`. Read `docs/MODELS.md` for model settings and `docs/PHONE.md` for phones.

## 0. 先讀：代理必須遵守的規則

1. **絕對不要向使用者索取 API key、密碼或任何登入資訊，也不要叫他們貼到聊天裡。** API key 只能由使用者本人在 `Setup-Providers.cmd` 的黑色視窗輸入。`Agent.cmd` 沒有、也不會有輸入金鑰的指令。
2. **花錢之前先問。** 加入付費模型前，問使用者：用哪個服務、要不要設上限、上限多少（金額或次數）。加值、改上限也一樣。用真實模型試聊會花錢或用掉訂閱額度，先問。
3. **封存成員或模型前先問**，同意後才加 `--yes`。
4. **改網路設定前先問**：`Agent.cmd phone-setup --yes` 會開啟 Tailscale Serve 並修改允許清單。
5. 配對碼（`pairing-code.txt`、`phone-code` 的結果）等同一次性登入鑰匙：只給使用者本人，不要存檔、不要交給其他 AI。
6. 不要設定或匯出 `ANTHROPIC_API_KEY`、`XAI_API_KEY` 等環境變數（Claude／Grok 走使用者自己的訂閱 CLI；App 執行 CLI 時也會移除這些變數，避免改走 API 計費）。
7. 不要刪除 `%LOCALAPPDATA%\AIChatroom\data` 或裡面的任何檔案。升級、重裝都不需要動它。
8. 不要更改 Windows 安全性設定、執行原則（Execution Policy）、防火牆或 Defender。啟動腳本都以 `-ExecutionPolicy Bypass` 只對單次執行生效。
9. 不要把主機開放到網際網路（Port forwarding、公開網址、`tailscale funnel`）。手機只走私人 HTTPS（第 6 節）。
10. 回報結果時，只回報實際看到的輸出；看不到就說看不到。
11. **訂閱只限使用者本人使用。** 不要把 Claude／ChatGPT／Grok 的官方 CLI 設定成讓其他人使用、架成服務或替別人轉發請求；使用者想讓多人使用時，告訴他改用 API key。
12. **回答使用者的操作問題前，先查文件**：`.\Agent.cmd docs --search <功能或錯誤代碼>` 會回傳相符段落的全文（不需要主機在跑、不連網路），照它的內容用自己的話告訴使用者；不確定就說不確定，不要自己猜介面上的按鈕名稱。

## 1. 確認環境

在 PowerShell 執行：

```powershell
[Environment]::OSVersion.Version; $env:PROCESSOR_ARCHITECTURE; tar --version
```

預期看到：Windows 10（Build ≥ 17063）或 11、`AMD64`、`bsdtar 3.x`。`tar` 是 Windows 內建的。從原始碼安裝才需要 Node（v24.19 以上、v25 以下）。

## 2. 安裝

### 2A. 免安裝版（建議）

```powershell
$zip  = "$env:USERPROFILE\Downloads\AIChatroom-0.1.4.zip"   # 使用者下載的位置
$dest = "$env:USERPROFILE\AIChatroom-0.1.4"                  # 每個版本一個新資料夾
New-Item -ItemType Directory -Force $dest | Out-Null
tar -xf $zip -C $dest
```

- **請用 `tar`，不要用檔案總管解壓**（檔案總管遇到大量小檔案可能只解一部分）
- zip 裡直接就是程式檔，沒有內層資料夾
- 發布頁若另外附 `node.exe.part1…N` 分段檔，一併下載並放進 `$dest\runtime\`（第一次執行時自動組合並核對 SHA-256）。沒有 `runtime\node.exe` 也沒有分段檔時，會改用電腦上已安裝的 Node 24

### 2B. 從原始碼（開發者）

```powershell
git clone <repo-url> ai-chatroom
cd ai-chatroom
npm ci
npm run build
```

## 3. 啟動、成員、房間

以下都在程式資料夾（有 `Start.cmd` 的那一層）執行。

```powershell
cd $dest
.\Agent.cmd doctor | ConvertFrom-Json | Select-Object -ExpandProperty checks
.\Agent.cmd start
```

- `doctor` 不需要主機在執行。第一次執行任何 `Agent.cmd` 指令時，會先核對解壓縮的檔案、解開執行套件（約 10～30 秒；這些訊息印在 stderr，stdout 只有 JSON）
- `start` 預期：`{"ok":true,"started":true,"url":"http://127.0.0.1:4327","version":"0.1.4",…}`。主機在背景執行、不開視窗，紀錄在 `%LOCALAPPDATA%\AIChatroom\data\agent-host.log`。已經有主機在跑（使用者雙擊過 `Start.cmd`）會回 `"alreadyRunning":true`
- 之後的指令都透過這次啟動產生的代理金鑰（`data\agent-token.txt`，每次啟動都換新、只接受本機請求），代理不需要看它

```powershell
.\Agent.cmd app-name "我的聊天室"                     # 選做；只影響顯示，不會送給模型
.\Agent.cmd members add --name "小花" --marker "🌸" --persona-file .\persona-小花.md
.\Agent.cmd members add --name "阿岩" --persona "你是阿岩，說話簡短直接。"
.\Agent.cmd rooms create "大廳"
.\Agent.cmd send "大廳" --text "大家好，自我介紹一下" --members all
```

- 成員的名字、圖示、人格都**問使用者想要什麼**；可參考 `templates\persona-template.md` 寫成 UTF-8 文字檔再用 `--persona-file` 匯入
- 人格裡不可以有 API key 或密碼（會被拒絕：`MEMBER_PERSONA_SENSITIVE`）
- 這時 `send` 的回覆都是 `"simulated":true`（模擬回覆，不花錢），用來確認安裝正常
- 之後要改：`members update <成員> --name … --marker …`、`members persona <成員> --persona-file …`（舊版本都保留）、`members archive <成員> --yes`（先問使用者）、`members restore <成員>`、`members list`、`rooms list`
- `<成員>`、`<房間>`、`<模型>` 可以填 id 或完整名稱

## 4. 加入模型（讓成員接上真正的 AI）

**沒有預設的模型。** 先跟使用者確認要用哪些服務，再照 [`MODELS.md`](MODELS.md) 加入。三種類型：

| 類型 | 例子 | 使用者要做的事 |
|---|---|---|
| API（需要 key） | DeepSeek、Gemini、OpenRouter、OpenAI API | 到服務商網站建立 API key，**自己**在 `Setup-Providers.cmd` 輸入 |
| API・本機開源模型 | Ollama、LM Studio | 安裝並啟動本機服務、下載模型；不需要 key |
| 官方 CLI（訂閱） | Claude Code、Grok CLI、Codex CLI（ChatGPT 方案） | 安裝官方 CLI、用訂閱帳號登入，在 `Setup-Providers.cmd` 選 3 登記（Codex 找不到時可在那裡直接下載官方版） |

```powershell
.\Agent.cmd models examples                       # 範例網址與模型 ID（沒有價格）
.\Agent.cmd models add --label "DeepSeek" --url https://api.deepseek.com --model deepseek-flash --price-in 0.3 --price-out 1.2 --limit usd --usd 5
.\Agent.cmd models add --label "我的 Ollama" --url http://127.0.0.1:11434/v1 --model qwen2.5:7b --no-key
.\Agent.cmd models add --label "Claude" --cli claude --model sonnet --limit calls --calls 120 --per day
.\Agent.cmd models add --label "ChatGPT" --cli codex --model default --limit calls --calls 120 --per day
.\Agent.cmd models add --label "Qwen 搜尋" --url https://openrouter.ai/api/v1 --model qwen/qwen-plus --key-from "OpenRouter" --search --effort low --limit usd --usd 5 --price-in 0.65 --price-out 1.56
.\Agent.cmd models list
```

- **思考強度**：`--effort <等級>`（`--effort default` 改回服務預設）。API：none／minimal／low／medium／high／xhigh；claude：low／medium／high／xhigh／max；codex：none～max；grok：low／medium／high／xhigh（不指定時 grok-4.7 用 high，一則回覆可能要一兩分鐘；聊天建議 low 或 medium）
- **網路搜尋**：`--search`／`--no-search`（預設關閉）。只支援 OpenRouter、claude、codex；OpenRouter 的搜尋另外收費，**開之前先問使用者**

用 ChatGPT 方案（Codex CLI）時：

> **告訴使用者**：「請雙擊 `Setup-Providers.cmd`，選 3，再選 3（codex）。如果畫面說找不到 codex.exe，輸入 D，再輸入 INSTALL_CODEX，它會從 npm 官方套件庫下載 OpenAI 的 Codex CLI（約 180 MB，會核對官方 sha512）。畫面若說還沒用 ChatGPT 登入，輸入 LOGIN，在跳出的瀏覽器用你的 ChatGPT 帳號登入。登入之後 Codex 會自己續期，不用再管。」

- **上限（每個模型自己選）**：`--limit none`（不限制，適合本機模型）、`--limit usd --usd <每月美元>`（需要 `--price-in`／`--price-out`，每百萬 token 美元，照服務商官網）、`--limit calls --calls <次數> --per day|month`
- 同一個服務多個模型：`--key-from "<已加入的模型>"` 沿用它的 key，使用者只要輸入一次
- 價格和模型 ID 以服務商官網為準；不確定就問使用者，或請使用者打開官網確認

`models list` 的 `key`／`todo` 欄位告訴你還缺什麼。缺 key 時：

> **告訴使用者**：「請雙擊程式資料夾裡的 `Setup-Providers.cmd`，選 1，選『DeepSeek』，把你在 DeepSeek 網站建立的 API key 貼上（按右鍵貼上，畫面只會出現星號）。key 不要貼到聊天裡，我也不需要看到。」

使用者輸入完後，`models list` 會顯示 `"key":"set"`、`"ready":true`。再指定給成員：

```powershell
.\Agent.cmd models assign "小花" "DeepSeek"
.\Agent.cmd send "大廳" --text "測試一下" --members "小花"     # 會花錢：先問使用者
```

其他操作：`models update <模型> --calls 80`、`models topup <模型> --amount 5`（加值：先問）、`models pause|resume <模型>`、`models archive <模型> --yes`（要先 `models assign <成員> mock` 讓使用中的成員改回模擬）、`models restore <模型>`。

預設只有主機能觸發真實模型。使用者想用手機也能用某個模型時：`models update <模型> --allow-phones`（要先在主機成功送出一次）。

### 查說明（給代理回答使用者問題用）

```powershell
.\Agent.cmd docs                              # 所有文件與章節標題
.\Agent.cmd docs --search 網路搜尋              # 相符段落的全文（依相關度排序，最多 6 段）
.\Agent.cmd docs --search PROVIDER_CLI_NOT_SET  # 錯誤代碼也能查
.\Agent.cmd docs --doc MODELS --search Fable    # 只查某一份文件
```

結果的 `results[].text` 就是 App「說明」頁同一段文字（App 裡也能用「搜尋說明」查同樣的內容）。

## 5. 交給使用者

```powershell
.\Agent.cmd open
```

在這台電腦開出 App 視窗並**自動配對**（使用者不需要輸入配對碼）。建議也幫使用者建立桌面捷徑：`.\Create-Shortcut.cmd`（不會覆蓋已有的捷徑）。

> **告訴使用者**：「已經開好 AI聊天室 的視窗。之後要用就雙擊桌面的捷徑（或程式資料夾的 `Start.cmd`）；黑色視窗就是主機，關掉它聊天室就會停止。模型在『模型連線』頁管理，上限用完時可以按『加值』。」

## 6. 手機（選做）

完整說明見 [`PHONE.md`](PHONE.md)。

1. **【使用者】** 主機安裝 Windows 版 Tailscale 並登入；手機安裝 Tailscale App，登入**同一個帳號**
2. 檢查並說明：`.\Agent.cmd phone-setup`（不改任何東西；回傳會做什麼、手機網址）
3. 使用者同意後：`.\Agent.cmd phone-setup --yes`。若回傳 `enableLink`，請使用者用瀏覽器打開那個連結同意開啟 HTTPS，再執行一次
4. 重新啟動主機讓允許清單生效：主機是 `Agent.cmd start` 開的就 `.\Agent.cmd stop` 再 `.\Agent.cmd start`；否則請使用者關掉黑色視窗再雙擊 `Start.cmd`
5. 配對：

> **告訴使用者**：「在主機的聊天室視窗打開『裝置管理』，按『產生手機單次配對碼』，用手機相機掃畫面上的 QR code，就會自動登入。配對碼十分鐘內有效、只能用一次，請不要傳給別人。」

（使用者無法看主機畫面時，可用 `.\Agent.cmd phone-code`，把回傳的 `pairUrl` 只給使用者本人。）

## 7. 狀態、停止、權限

```powershell
.\Agent.cmd status      # 主機、成員、房間、模型概況
.\Agent.cmd stop        # 只會停止由 Agent.cmd start 啟動的主機
```

- 使用者用 `Start.cmd` 開的主機，`stop` 會回 `HOST_STARTED_BY_USER`：請使用者自己關黑色視窗；使用者同意由你停止時才加 `--force`
- 本機 AI 代理在 App 的「裝置管理」顯示為「本機 AI 代理（Agent.cmd）」，使用者可以隨時撤銷（之後指令會回 `AGENT_ACCESS_REVOKED`），也可以按「重新允許本機 AI 代理」恢復。代理不能自己恢復
- 使用者想完全關閉命令列控制：`set CHATROOM_AGENT_ACCESS=0` 再啟動主機

## 8. 驗證、升級、移除

- **驗證**：`Check.cmd`，預期最後一行 `PASS self-check.`。它只用暫存測試資料庫，不碰使用者資料、不連任何模型服務
- **升級**：`Agent.cmd stop`（或請使用者關掉黑色視窗）→ 新版本解壓到**新的**資料夾 → 在新資料夾 `Agent.cmd start`。資料在 `%LOCALAPPDATA%\AIChatroom\data`，新舊版共用；0.1.0～0.1.2 的資料庫會自動複製成新檔名（原檔保留）。舊資料夾確認沒問題後再由使用者自己刪
- **備份**：App「備份與還原」先設定備份資料夾，再按建立備份。還原一律還原到新資料夾。API key 不在備份裡
- **移除程式**：刪掉程式資料夾即可。資料資料夾要不要刪，**一定先問使用者**，並建議先備份

## 9. Agent.cmd 錯誤代碼

| `error` | 意思 | 怎麼做 |
|---|---|---|
| `NOT_BUILT` | 原始碼版還沒建置 | `npm ci`、`npm run build` |
| `PREPARE_FAILED` | 檔案核對或解開套件失敗 | 看 stderr 的訊息，對照 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)；通常是解壓不完整，用 `tar` 解到新資料夾 |
| `SQLITE_CHECK_FAILED` | Node 版本不對 | 用免安裝版附的 `runtime\node.exe`（`Agent.cmd` 會自動用），或安裝 Node 24.19+ |
| `HOST_NOT_STARTED` | 這個資料夾還沒啟動過主機 | `Agent.cmd start` |
| `HOST_UNREACHABLE` | 主機沒有在執行 | `Agent.cmd start` |
| `HOST_START_TIMEOUT` | 主機沒有在時限內啟動 | `hint` 附上紀錄檔最後幾行；常見是連接埠被占用（另一個主機在跑） |
| `HOST_STARTED_BY_USER` | 要停的主機是使用者開的 | 請使用者關黑色視窗；同意後才 `stop --force` |
| `HOST_PID_UNKNOWN`／`HOST_STOP_FAILED`／`HOST_STOP_TIMEOUT` | 停不下來 | 請使用者關掉主機的黑色視窗 |
| `HOST_WITHOUT_AGENT_SUPPORT` | 4327 上跑的是不支援 Agent.cmd 的舊版主機 | 請使用者關掉舊主機的黑色視窗，再 `Agent.cmd start` |
| `AGENT_TOKEN_INVALID` | 金鑰不符 | 主機剛重新啟動：再執行一次。仍失敗：可能是另一個資料夾的主機占用 4327 |
| `AGENT_ACCESS_REVOKED` | 使用者撤銷了代理 | 請使用者在「裝置管理」按「重新允許本機 AI 代理」 |
| `AGENT_ACCESS_DISABLED` | 主機以 `CHATROOM_AGENT_ACCESS=0` 啟動 | 由使用者決定是否開放 |
| `CONFIRMATION_REQUIRED` | 少了 `--yes` | 先取得使用者同意 |
| `MEMBER_REQUIRED`／`MEMBER_NOT_FOUND`／`MEMBER_NAME_REQUIRED` | 成員沒指定或名字對不上 | `members list` |
| `MODEL_REQUIRED`／`MODEL_NOT_FOUND` | 模型沒指定或名稱對不上 | `models list` |
| `ROOM_NOT_FOUND`／`ROOM_TITLE_REQUIRED` | 房間對不上或沒給名稱 | `rooms list` |
| `DOC_NOT_FOUND` | `docs --doc` 的文件名稱打錯 | 照 `hint` 用列出的名稱（例如 `MODELS`），或不加 `--doc` 搜尋全部 |
| `TEXT_REQUIRED`／`NO_MEMBERS`／`PERSONA_REQUIRED`／`PERSONA_FILE_UNREADABLE`／`AMOUNT_REQUIRED`／`OPTION_VALUE_REQUIRED` | 指令少了參數 | 照 `hint` 補上；`Agent.cmd help` |
| `SOME_REPLIES_FAILED` | 有成員沒回成功 | `replies[].text` 是錯誤說明，對照 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) |
| `TURN_STILL_RUNNING` | 等待時間到了還在回覆 | 加大 `--wait`，或之後在 App 看 |
| `PHONE_NOT_READY` | Tailscale 沒裝、沒開或沒登入 | 照 `hint` 請使用者處理 |
| `WINDOWS_ONLY` | 在 Windows 以外執行了只支援 Windows 的指令 | 在 Windows 主機上執行 |
| `UNKNOWN_COMMAND` | 指令打錯 | `Agent.cmd help` |
| 其他大寫代碼（`MODEL_*`、`PROVIDER_*`…） | App 本身的錯誤 | 見 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) 的「錯誤代碼對照」 |

## 10. 環境變數（進階）

| 變數 | 預設 | 用途 |
|---|---|---|
| `CHATROOM_DATA` | `%LOCALAPPDATA%\AIChatroom\data` | 資料資料夾 |
| `CHATROOM_PORT` | `4327` | 本機連接埠 |
| `CHATROOM_HOST` | `127.0.0.1` | 只能是 `127.0.0.1` 或 `localhost` |
| `CHATROOM_OPEN_APP` | `1`（Start.cmd） | `0` = 不自動開 App 視窗 |
| `CHATROOM_APP_BROWSER` | （Chrome 優先） | `edge` = 改用 Edge 開 App 視窗 |
| `CHATROOM_ORIGINS` | 本機兩個網址 | 允許的來源（逗號分隔、完整 Origin）；第一次會存成 `network.json`，之後不會被覆寫（手機網址請用 `Setup-Phone.cmd` 加） |
| `CHATROOM_AGENT_ACCESS` | （開啟） | `0` = 這次啟動不允許 `Agent.cmd` 操作 |

## 11. 出問題時

看 [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)。附上：`Agent.cmd doctor` 的輸出、`agent-host.log` 最後幾十行、App 上的錯誤訊息、版本號。**不需要、也不要**提供 API key、配對碼、`agent-token.txt` 或 `data` 資料夾裡的其他檔案。
