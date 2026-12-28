# Microsoft Store 上架資料（草稿）

## 由你操作
1. 到 https://storedeveloper.microsoft.com 註冊。個人與機構帳號之後不能互換。
2. 在 Partner Center 新增應用程式，保留名稱「直播前檢查台」。
3. 到「產品管理」→「產品識別」，提供以下三項（不是密碼）：
   - Package/Identity/Name
   - Package/Identity/Publisher（CN= 開頭）
   - Package/Properties/PublisherDisplayName
4. 收到正式套件後上傳，貼上以下內容並送審。

## 簡短說明
開播前先檢查攝影機、麥克風和音量，再把設定交給 OBS、Zoom 或 Teams。

## 完整說明
直播、錄影或線上會議前，照步驟檢查一次，減少沒有畫面、沒有聲音的狀況。

- 同時檢查最多四路畫面：三台攝影機加一台筆電擷取卡。
- 自動調整系統、程式與麥克風音量並解除靜音，結束後可以還原。
- 說話五秒鐘，就知道聲音是否太小、破音或被靜音。
- 自動在 OBS 建立場景，原有設定不變。
- 更換 USB 孔後可重新對應，場景和版面不變。
- 只用一個鏡頭開 Zoom 或 Teams 時，不需要 OBS。

使用多鏡頭、錄影或串流功能時，需要另外安裝 OBS Studio 28 以上版本。本程式與 OBS Project、Zoom、Microsoft Teams、YouTube 沒有隸屬關係。

## 其他欄位
- **類別**：公用程式與工具
- **價格**：免費
- **隱私權政策網址**：https://hshs531-lib.github.io/obs-live-check/privacy.html （專案轉移帳號後要更換）
- **搜尋字詞**：直播、OBS、攝影機測試、麥克風測試、錄影

## runFullTrust 用途說明（送審時填寫）
This is a packaged .NET Framework desktop app. It needs full trust to (1) read and set the Windows master, app and microphone volume and the default microphone through Core Audio, and restore them afterwards; (2) find and start OBS Studio, and enable its built-in WebSocket server for a connection on the same computer; (3) open Zoom, Teams and Windows Settings when the user clicks a button. It does not collect or send personal data.

## 給審查人員的說明
The app can be reviewed without OBS: tick only "Teams", choose one camera, mark the others as "not used", speak for five seconds, then continue. No sign-in is required. Volume changes are restored when the app is closed and "Yes" is chosen.

## 待你確認
- 隱私權說明與上述文字是否符合你的單位需求。這不是法律意見，必要時請單位的個資窗口過目。
