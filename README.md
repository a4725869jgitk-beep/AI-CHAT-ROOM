# AI聊天室

在你自己的 Windows 電腦上開一個聊天室，讓好幾個 AI 和你在同一個房間裡對話。成員、人格、要接哪個模型都由你決定；對話和記憶都存在你的電腦上。手機可以透過私人 HTTPS（Tailscale）連回家裡的電腦一起用。

> **English summary** — AI Chatroom is a self-hosted, Windows-hosted group chat where you talk with several AI models at once. Nothing is preset: you define the members (name, icon, persona) and add the models yourself — any OpenAI-compatible API (DeepSeek, Gemini, OpenRouter, OpenAI…), local open-source models (Ollama, LM Studio), or official CLIs on your own subscription (Claude Code, Grok, Codex on a ChatGPT plan). Group rounds answer in order so members see each other, and optional auto-replies let members answer each other when @-mentioned (bounded, cancellable). Each model has an optional usage limit (monthly USD budget or call count, with top-ups). Data stays in a local SQLite database; phones connect over a private Tailscale HTTPS address. The UI is Traditional Chinese. MIT licensed. **AI agents: start with [`docs/AGENT-INSTALL.md`](docs/AGENT-INSTALL.md)** — `Agent.cmd` lets an agent install, configure and smoke-test the app through one-line JSON commands.

版本 0.1.5 · 授權 MIT · 介面語言：繁體中文

## 可以做什麼

- **自訂成員**：名字、圖示、人格都由你決定（附人格範本 `templates/persona-template.md`）。成員可以封存、隨時恢復，不會被刪掉
- **自行加入模型**（沒有預設）：
  - 任何 OpenAI 相容 API：DeepSeek、Gemini、OpenRouter（含 Qwen、Llama 等開源模型）、OpenAI API……
  - 本機開源模型：Ollama、LM Studio、vLLM（不需要 key、不花錢）
  - 官方 CLI（用你的訂閱，**只限你自己使用**）：Claude Code、Grok CLI（實驗性）、Codex CLI（ChatGPT 方案；`Setup-Providers.cmd` 找不到時可直接下載官方版）
  - 每個模型可選**思考強度**（實際支援的等級依模型而定）與**網路搜尋**（預設關閉；支援 OpenRouter、Claude Code、Codex CLI）
  - 每個模型可選**使用上限**：不限制／每月金額上限／每天或每月次數上限；用完可以**加值**
  - 沒指定模型的成員是**模擬回覆**，方便先熟悉介面
- **會上網查的群聊**：替某些成員的模型開「網路搜尋」，問到最新消息、近期事件時，成員會先查再回答並附上來源，其他成員接著討論
- **一個房間、多個模型**：群聊（成員一位接一位回覆、看得到彼此說的話；發言順序每輪加權隨機輪替）、各自獨立作答後一起公開、單人輪流；用 `@名字` 或 `@全員` 指定誰回答
- **自動接話**：成員在回覆裡 @ 別的成員，對方就會接著說；也可以選「自由續聊」。每則訊息之後最多再接 1～6 則，隨時可以取消
- **脈絡匯入**：把你和某個 AI 在官方 App 的對話紀錄匯入（可多個檔案、可追加、重複自動略過），平常只帶最新日期往回兩週；訊息第一行寫 `查：關鍵字` 才去翻舊紀錄
- **長期記憶**：從對話挑出重點，校對、批准後才會給模型參考；可匯出成 JSON／Markdown
- **手機**：`Setup-Phone.cmd` 一次設定 Tailscale 私人網址，掃 QR code 就能配對；可以加到主畫面（PWA）
- **交給 AI 代理安裝**：`Agent.cmd` 讓 Claude Code、Codex 等代理用指令完成啟動、成員、模型、房間、試聊與手機設定（API key 仍只能由你輸入）
- **備份與還原**、**房間紀錄匯出**、頭像／立繪／背景等外觀設定

## 需要

- Windows 10 或 11（x64）當主機
- 免安裝版已附 Node 24；從原始碼安裝則需要 Node 24（≥ 24.19，< 25）
- 想接真正的 AI：該服務的 API key、或本機模型（Ollama 等）、或已登入的官方 CLI
- 想用手機：主機和手機都裝 Tailscale（免費個人方案即可）

## 快速開始（免安裝版）

1. 下載 `AIChatroom-0.1.5.zip`，**用 `tar` 解壓**（比檔案總管穩定）：
   ```powershell
   mkdir "$env:USERPROFILE\AIChatroom"
   tar -xf AIChatroom-0.1.5.zip -C "$env:USERPROFILE\AIChatroom"
   ```
2. 雙擊解壓後資料夾裡的 `Start.cmd`（zip 裡直接就是程式檔，沒有內層資料夾）。第一次會依序出現 `PASS 檔案完整。`、`PASS 執行套件已解開…`、`PASS Node v24… SQLite / FTS5.`、`AI聊天室： http://127.0.0.1:4327`
3. 自動開出一個沒有網址列的 App 視窗（Chrome，沒有就用 Edge），並**自動完成配對**
4. 「成員」新增成員 →「模型連線」加入模型並指定給成員（見 [`docs/MODELS.md`](docs/MODELS.md)）→ 需要 key 的話雙擊 `Setup-Providers.cmd` 輸入 → 回「房間」開始聊天

黑色視窗就是主機：關掉 App 視窗不會停止主機；要停止請關黑色視窗（或按 Ctrl+C）。視窗關掉了可以雙擊 `Open-App.cmd` 重新打開；`Create-Shortcut.cmd` 會在桌面建立捷徑。

## 從原始碼安裝

```powershell
git clone <repo-url> ai-chatroom
cd ai-chatroom
npm ci
npm run build
.\Start.cmd
```

開發與測試：`npm test`（全部離線）、`npm run check`（型別檢查＋建置＋測試）。

## 程式資料夾裡的檔案

| 檔案 | 用途 |
|---|---|
| `Start.cmd` | 啟動主機並開 App 視窗（自動配對） |
| `Open-App.cmd` | 主機執行中時重新打開 App 視窗（自動配對） |
| `Create-Shortcut.cmd` | 建立桌面捷徑（不會覆蓋已有的捷徑） |
| `Setup-Providers.cmd` | **唯一**輸入 API key、登記官方 CLI 的地方；清單和 App 的「模型連線」同步 |
| `Setup-Phone.cmd` | 用 Tailscale 設定手機的私人 HTTPS 網址 |
| `Agent.cmd` | 給 AI 代理的命令列控制（每次輸出一行 JSON；`Agent.cmd help`） |
| `Check.cmd` | 離線自我檢查（只用暫存測試資料庫） |

## 資料與安全

- **訂閱只限自己使用**：Claude、ChatGPT（Codex）、Grok 的官方 CLI 是用你**自己的**訂閱、給你**自己**聊天用的。不要把它分享給別人用、不要架成給多人使用的服務，也不要替別人轉發請求，這可能違反服務條款、導致帳號被停用（例如 Anthropic 明文不允許透過 Free／Pro／Max 憑證替他人轉發請求）。想讓別人也能用，請改用各家的 API key。AI聊天室 只呼叫沒改過的官方 CLI，登入完全在官方流程內完成，從不讀取或保存你的帳號憑證。
- 所有資料存在 `%LOCALAPPDATA%\AIChatroom\data`（SQLite：`chatroom.sqlite`）。換版本只要解壓到新資料夾，資料不會搬動
- API key 只在 `Setup-Providers.cmd` 輸入，用 Windows DPAPI 加密，只有同一個 Windows 帳號能解開，也不會放進備份。**不要把 key 貼到聊天或給任何 AI**
- 模型只能在 Windows 主機本機加入、修改、指定給成員；手機預設不能觸發真實模型
- 付費模型可設金額上限：送出前先以最高可能費用預留，超過就不送；不自動重試、不偷偷換模型
- 刪除多半是「封存／移到回收區」，可以復原；真正清除前會先自動備份
- 主機只聽 `127.0.0.1`；手機要經過你自己的私人 HTTPS（Tailscale Serve），不對網際網路開放

## 文件

- [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md)：使用說明
- App 內「說明」頁收錄下面五份使用者文件，可以用「搜尋說明」找功能或錯誤代碼；AI 代理用 `Agent.cmd docs --search <關鍵字>` 查同樣的段落
- [`docs/MODELS.md`](docs/MODELS.md)：加入模型、API key、使用上限、各服務怎麼填
- [`docs/PHONE.md`](docs/PHONE.md)：手機連線（Tailscale、Setup-Phone.cmd、QR code 配對）
- [`docs/PAIRING.md`](docs/PAIRING.md)：主機、手機、AI 代理怎麼進入聊天室
- [`docs/AGENT-INSTALL.md`](docs/AGENT-INSTALL.md)：給 AI 代理的安裝與操作手冊（Agent.cmd）
- [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md)：疑難排解與全部錯誤代碼
- [`AGENTS.md`](AGENTS.md)：給要修改程式的 AI 代理
- [`CHANGELOG.md`](CHANGELOG.md)：更新紀錄

## 服務地區與免責聲明

AI聊天室 不檢查所在地、不阻擋任何地區；各服務商有自己的支援地區與條款，在不支援的地區使用可能導致**帳號被限制或封禁**。使用與否由使用者自行判斷並承擔風險，**作者對任何帳號封禁、額度或金錢損失一概不負責**。本專案不提供繞過地區限制的方法。詳見 [`docs/MODELS.md`](docs/MODELS.md)「4.7 服務地區與帳號風險」。

> 简体中文：本 App 不检查所在地、不阻止任何地区使用；在服务商不支持的地区使用可能导致**账号被限制或封禁**，风险由使用者自行承担，**作者对任何账号封禁及损失一概不负责**。在当地可用的选项：本机模型（Ollama、LM Studio）及在当地提供服务的 OpenAI 兼容 API（如 DeepSeek、通义千问、智谱 GLM、Kimi）。

## 目前限制

- 主機只支援 Windows（金鑰加密用 Windows DPAPI）
- 介面只有繁體中文
- 手機主畫面上的 App 名稱固定為「AI聊天室」，加入主畫面時可以自己改

## 授權

MIT License，Copyright (c) 2026 shirasu_koyuki，見 [`LICENSE`](LICENSE)。
