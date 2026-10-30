# 手機連線：用手機進入家裡電腦上的 AI聊天室

主機（Windows 電腦）只聽本機 `127.0.0.1`，網路上的人連不到。手機要透過 **Tailscale** 建立的**私人 HTTPS 網址**連進來：只有登入同一個 Tailscale 帳號的裝置能打開。

> 給 AI 代理：安裝 Tailscale、登入帳號、在手機上掃 QR code 都要使用者本人做；你可以用 `Agent.cmd phone-setup` 完成電腦端的設定（先問使用者，同意後加 `--yes`）。

## 需要的東西

- 主機：Windows 版 Tailscale（免費的個人方案即可）
- 手機：Tailscale App（iPhone：App Store；Android：Google Play），**登入同一個帳號**
- AI聊天室 已經在主機上跑過一次（`Start.cmd`）

## 步驟

### 1. 安裝 Tailscale（使用者本人）

1. 主機：到 https://tailscale.com/download 下載 Windows 版，安裝後登入（可用 Google／Microsoft／Apple 帳號）
2. 手機：安裝 Tailscale App，用**同一個帳號**登入，打開連線開關
3. 在 Tailscale 的管理頁（login.tailscale.com）確認兩台裝置都在清單裡

### 2. 電腦端設定（Setup-Phone.cmd）

雙擊程式資料夾裡的 **`Setup-Phone.cmd`**。它會：

1. 找到 Tailscale、確認已連線，算出這台電腦的私人網址，例如 `https://my-pc.tail1234.ts.net`
2. 列出要做的事，等你輸入 `SETUP_PHONE` 才開始
3. 執行 `tailscale serve --bg 4327`：把這個私人網址轉到本機的 AI聊天室
4. 把網址加進 App 的允許清單（`%LOCALAPPDATA%\AIChatroom\data\network.json`；舊檔會先複製保留）

如果畫面說 **tailnet 還沒開啟 HTTPS**：照它給的 `https://login.tailscale.com/…` 連結，在瀏覽器按同意，再執行一次 `Setup-Phone.cmd`。

完成後**重新啟動主機**（關掉黑色視窗，再雙擊 `Start.cmd`），新網址才會生效。

AI 代理可以用：

```powershell
.\Agent.cmd phone-setup          # 只檢查並說明會做什麼（不改任何東西）
.\Agent.cmd phone-setup --yes    # 使用者同意後才執行
.\Agent.cmd stop; .\Agent.cmd start   # 若主機是 Agent.cmd 啟動的；否則請使用者重開 Start.cmd
```

### 3. 配對手機（掃 QR code）

1. 主機的 App：「裝置管理」→ 會看到「手機網址」→ 按「產生手機單次配對碼」
2. 出現 **QR code**：用手機相機掃描 → 打開聊天室並**自動配對**
3. 沒有自動進去：在手機瀏覽器打開手機網址，把畫面上的配對碼輸入配對頁
4. iPhone：Safari「分享 → 加入主畫面」，之後就像 App 一樣用；Android Chrome：選單「加到主畫面」

配對碼十分鐘有效、只能用一次。**只給自己的手機用**，不要傳給別人或貼到聊天。

## 手機能做什麼

- 可以：聊天、看紀錄、換服裝、搜尋
- 只能在主機做：加入或修改模型、人格、備份與還原、裝置管理、系統設定
- 真實模型：預設只有主機能觸發。要讓手機也能用某個模型，在主機「模型連線」編輯它，勾選「允許已配對的手機」，並先在主機成功送出一次

## 不要這樣做

- 不要用 Port forwarding、公開網址或 `0.0.0.0`：等於把聊天室開給全世界
- 不要用 `tailscale funnel`（那是公開網址），`Setup-Phone.cmd` 只用 `serve`（私人）
- 「同一個 Wi-Fi 用 `http://192.168.x.x`」不支援：沒有加密，同網路的人都看得到，手機的「加入主畫面」離線功能也需要 HTTPS

## 手動設定（不想用 Setup-Phone.cmd 時）

1. 在主機的命令提示字元：`tailscale serve --bg 4327`，記下它顯示的 `https://….ts.net` 網址
2. 關掉主機，在 `Start.cmd` 所在資料夾執行（只需第一次）：
   ```bat
   set CHATROOM_ORIGINS=http://127.0.0.1:4327,http://localhost:4327,https://my-pc.tail1234.ts.net
   Start.cmd
   ```
   看到 `來源設定已保存：…\network.json` 就完成了（已有 network.json 時不會被覆寫；這時請用 `Setup-Phone.cmd`，或自己編輯 network.json 的 `origins`）

## 常見狀況

| 狀況 | 怎麼做 |
|---|---|
| 「裝置管理」沒有手機網址 | 還沒執行 `Setup-Phone.cmd`，或執行後沒有重新啟動主機 |
| 手機打開網址轉圈或連不到 | 手機的 Tailscale 沒開、沒登入同一個帳號，或主機睡眠／關機 |
| 「未授權的 Host」「未授權的 Origin」 | 網址不在允許清單：重新執行 `Setup-Phone.cmd` 並重開主機 |
| 「配對碼無效或已過期」 | 碼超過十分鐘或用過了：在主機重新產生 |
| 「首次主機配對必須在本機完成」 | 你在手機輸入了主機自己的配對碼；手機請用「裝置管理」產生的碼 |
| 手機送出時說只允許主機送出 | 見上面「真實模型」那一條 |

主機和電腦上的 AI聊天室 本身的配對方式見 [`PAIRING.md`](PAIRING.md)。
