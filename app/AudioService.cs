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
