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
/* 音量準備與還原：系統與各程式 80%、麥克風 100%。原本的狀態存在本機，與「還原音量.bat」共用同一份紀錄。 */
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace LiveCheck {
  public class Backup { public List<Item> items { get; set; } public string def0 { get; set; } public string def2 { get; set; } }
  public static class AudioService {
    public static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "obs-live-check");
    static string BackupFile { get { return Path.Combine(Dir, "volume-backup.json"); } }
    static float Target(string kind) { return kind == "mic" ? 1f : .8f; }
    public static bool HasBackup { get { return File.Exists(BackupFile); } }

    public static object List() {
      string def = Audio.DefaultMic(0);
      return new { mics = Audio.Mics().Select(m => new { id = m.Id, name = m.Name, isDefault = m.Id == def, muted = m.Muted }).ToArray(), disabled = Audio.DisabledMics(), backup = HasBackup };
    }

    /* micId 空白時使用目前的 Windows 預設麥克風 */
    public static object Prepare(string micId) {
      var mics = Audio.Mics(); string def0 = Audio.DefaultMic(0), def2 = Audio.DefaultMic(2);
      if (string.IsNullOrEmpty(micId)) micId = def0;
      var mic = mics.FirstOrDefault(m => m.Id == micId) ?? mics.FirstOrDefault(); micId = mic == null ? "" : mic.Id;
      var before = Audio.Read(micId); Save(before, def0, def2, micId);
      bool isDef = micId != "";
      if (isDef) foreach (int role in new[] { 0, 1, 2 }) {
        if (Audio.DefaultMic(role) == micId) continue;
        try { if (!Audio.SetDefaultMic(micId, role)) isDef = false; } catch (Exception) { isDef = false; }
      }
      foreach (var i in before) try { Audio.Set(i.Kind, i.Id, Target(i.Kind), false); } catch (Exception) { /* 程式剛好關閉 */ }
      var after = Audio.Read(micId);
      return new { sys = Low(after, "sys"), mic = Low(after, "mic"), apps = Low(after, "app"), n = after.Count(i => i.Kind == "app"), def = isDef ? "1" : "0", micName = mic == null ? "" : mic.Name, output = after.Where(i => i.Kind == "sys").Select(i => i.Name).FirstOrDefault() ?? "" };
    }
    static int Low(Item[] all, string kind) {
      var x = all.Where(i => i.Kind == kind).ToArray(); if (x.Length == 0) return -1; if (x.Any(i => i.Muted)) return 0;
      return (int)Math.Round(x.OrderByDescending(i => Math.Abs(i.Volume - Target(kind))).First().Volume * 100);
    }
    static Backup Load() { try { return new JavaScriptSerializer().Deserialize<Backup>(File.ReadAllText(BackupFile)); } catch (Exception) { return null; } }
    /* 還沒還原時保留最早的紀錄；超過 12 小時才視為新的一次 */
    static void Save(Item[] now, string def0, string def2, string micId) {
      Directory.CreateDirectory(Dir); Backup b = HasBackup && File.GetLastWriteTime(BackupFile) > DateTime.Now.AddHours(-12) ? Load() : null;
      if (b == null || b.items == null) b = new Backup { items = now.ToList(), def0 = def0, def2 = def2 };
      else b.items.AddRange(now.Where(i => !b.items.Any(o => o.Kind == i.Kind && o.Id == i.Id)));
      File.WriteAllText(BackupFile, new JavaScriptSerializer().Serialize(b), new UTF8Encoding(false));
    }
    public static int Restore() {
      var b = Load(); if (b == null || b.items == null) return 0; int miss = 0;
      foreach (var i in b.items) try { if (!Audio.Set(i.Kind, i.Id, i.Volume, i.Muted)) miss++; } catch (Exception) { miss++; }
      foreach (int role in new[] { 0, 1, 2 }) {
        string id = role == 2 ? b.def2 : b.def0; if (string.IsNullOrEmpty(id) || Audio.DefaultMic(role) == id) continue;
        try { if (!Audio.SetDefaultMic(id, role)) miss++; } catch (Exception) { miss++; }
      }
      File.Delete(BackupFile); return miss;
    }
  }
}
