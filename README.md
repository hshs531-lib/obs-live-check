# 直播前檢查台

開播前先測好三台 USB 攝影機、筆電擷取卡與麥克風，再把設定一鍵匯入 OBS。適用 Windows、Chrome 或 Edge、OBS 28 以上。

Windows 應用程式：https://github.com/hshs531-lib/obs-live-check/releases/latest

網頁版：https://hshs531-lib.github.io/obs-live-check/

- 影像與聲音只在使用者的電腦處理，不上傳。
- 不儲存 OBS 連線密碼，不處理串流金鑰。
- `tools/prep.ps1` 是環境準備小工具的原始碼，`tools/live-check-prep.zip` 是打包後的下載檔。
- `app/` 是 Windows 應用程式的原始碼（.NET Framework 4.8 與 WebView2），由 GitHub Actions 建置並在 Windows 上測試。
- 應用程式會讀取本機 OBS 的連線密碼，只用來連到同一台電腦的 OBS，不儲存、不上傳。
- `app/store/` 是 Microsoft Store 安裝套件的設定；`privacy.html` 是隱私權說明。
