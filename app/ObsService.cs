/** 版本紀錄 直播前檢查台 
 * 版本：20261228_v5
 *
 * ── 近 5 版更新概要 ──
 * 20261228_v5（2026-12-28）
 *   ・新增 Microsoft Store 用的安裝套件，已在 Windows 實際安裝測試
 *   ・改寫 Windows 封鎖程式時的處理方式，優先引導手動調整
 *   ・新增隱私權說明頁
 * 20261228_v4（2026-12-28）
 *   ・新增免安裝的 Windows 應用程式，開啟後自動調整音量
 *   ・多支麥克風時倒數 5 秒，沒有動作用預設，改選則設為預設
 *   ・應用程式自動開啟 OBS、啟用連線功能並登入，不必輸入密碼
 *   ・OBS 麥克風跟著 Windows 預設；測試後預設改變時要求重測
 *   ・麥克風被停用、沒有安裝 OBS 或 Zoom 時直接說明
 * 20261228_v3（2026-12-28）
 *   ・麥克風預設 100%，並設為 Windows 預設麥克風；系統與程式維持 80%
 *   ・只用一個鏡頭開 Zoom 或 Teams 時不需要 OBS，第一次照圖設定，之後不再顯示
 *   ・錄影、試錄 10 秒、YouTube 串流按鈕，開播前要再確認
 *   ・OBS 連線步驟補上套用，15 秒未偵測到時列出排除方法
 *   ・修正重新開啟鏡頭後沿用舊判讀結果
 * 20261228_v2（2026-12-28）
 *   ・進入畫面、聲音、匯入頁時自動開啟鏡頭與麥克風、偵測 OBS
 *   ・已允許就不再詢問；第一次可選允許或這次不用，下次再提醒
 *   ・被封鎖、被占用、Windows 權限關閉時顯示原因與步驟，解除後自動再試
 *   ・新增使用這台電腦的前鏡頭、其餘都不使用按鈕
 * 20261228_v1（2026-12-28）
 *   ・四路畫面與麥克風獨立測試，紅黃綠燈總檢查
 *   ・環境準備小工具：系統、麥克風、各程式音量 80% 並解除靜音，可還原
 *   ・一鍵匯入 OBS：單機全畫面、筆電＋講者、四分割，原有設定不變
 *   ・換 USB 孔後重新對應裝置，場景與版面不變
 *   ・下載可匯入 OBS 的設定檔，不含串流金鑰
 */
/* 找到並開啟 OBS，啟用它內建的連線功能。密碼只讀進記憶體供本機連線，不另外儲存、不外傳。 */
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace LiveCheck {
  public static class ObsService {
    public static string ConfigFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "obs-studio", "plugin_config", "obs-websocket", "config.json");
    public static string FindExe() {
      var roots = new List<string>();
      foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        try { using (var k = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view).OpenSubKey(@"SOFTWARE\OBS Studio")) if (k != null) roots.Add(k.GetValue("") as string); } catch (Exception) { }
      roots.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "obs-studio"));
      return roots.Where(r => !string.IsNullOrEmpty(r)).Select(r => Path.Combine(r, "bin", "64bit", "obs64.exe")).FirstOrDefault(File.Exists);
    }
    static Process[] Running() { return Process.GetProcessesByName("obs64"); }

    static Dictionary<string, object> Read() {
      if (!File.Exists(ConfigFile)) return new Dictionary<string, object>();
      try { return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(ConfigFile)) ?? new Dictionary<string, object>(); } catch (Exception) { throw new Exception("讀不懂 OBS 的連線設定檔，請改用手動連線。"); }
    }
    static T Get<T>(Dictionary<string, object> d, string k, T def) { object v; return d.TryGetValue(k, out v) && v is T ? (T)v : def; }

    /* 只在 OBS 關閉時修改；OBS 開著時改了也會被它蓋掉 */
    public static bool Enable() {
      var d = Read(); bool auth = Get(d, "auth_required", true);
      if (Get(d, "server_enabled", false) && (!auth || Get(d, "server_password", "") != "")) return false;
      d["server_enabled"] = true; d["first_load"] = false; if (!d.ContainsKey("server_port")) d["server_port"] = 4455; if (!d.ContainsKey("alerts_enabled")) d["alerts_enabled"] = false; d["auth_required"] = auth;
      if (auth && Get(d, "server_password", "") == "") d["server_password"] = NewPassword();
      Directory.CreateDirectory(Path.GetDirectoryName(ConfigFile)); string tmp = ConfigFile + ".new"; File.WriteAllText(tmp, new JavaScriptSerializer().Serialize(d), new UTF8Encoding(false));
      if (File.Exists(ConfigFile)) File.Replace(tmp, ConfigFile, ConfigFile + ".live-check.bak"); else File.Move(tmp, ConfigFile);
      return true;
    }
    static string NewPassword() {
      const string A = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"; var b = new byte[20]; using (var r = RandomNumberGenerator.Create()) r.GetBytes(b); return new string(b.Select(x => A[x % A.Length]).ToArray());
    }

    /* state：missing 沒安裝、restart 要重開才能連線、ready 可以連線 */
    public static object Prepare() {
      string exe = FindExe(); if (exe == null) return new { state = "missing" };
      if (Running().Length > 0) { if (!Get(Read(), "server_enabled", false)) return new { state = "restart" }; return Info(false); }
      Enable(); Start(exe); return Info(true);
    }
    static object Info(bool started) { var d = Read(); return new { state = "ready", started, port = Get(d, "server_port", 4455), password = Get(d, "auth_required", true) ? Get(d, "server_password", "") : "" }; }
    static void Start(string exe) { Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = true }); }
    public static object Restart() {
      foreach (var p in Running()) p.CloseMainWindow();
      for (int i = 0; i < 60 && Running().Length > 0; i++) System.Threading.Thread.Sleep(250);
      if (Running().Length > 0) throw new Exception("OBS 還沒關閉。請先停止錄影或直播，手動關閉 OBS 後再試。");
      return Prepare();
    }
  }
}
