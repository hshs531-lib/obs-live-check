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
/* Windows 音量、靜音與預設麥克風。設定預設麥克風使用 Windows 未公開的介面，失敗時會如實回報。 */
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace LiveCheck {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DevEnum { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevEnum {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IDevList list);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDev dev);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IDev dev);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDev {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IStore store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevList {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int Item(int i, out IDev dev);
  }
  [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyClient { }
  [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicy {
    [PreserveSig] int GetMixFormat(IntPtr a, IntPtr b);
    [PreserveSig] int GetDeviceFormat(IntPtr a, int b, IntPtr c);
    [PreserveSig] int ResetDeviceFormat(IntPtr a);
    [PreserveSig] int SetDeviceFormat(IntPtr a, IntPtr b, IntPtr c);
    [PreserveSig] int GetProcessingPeriod(IntPtr a, int b, IntPtr c, IntPtr d);
    [PreserveSig] int SetProcessingPeriod(IntPtr a, IntPtr b);
    [PreserveSig] int GetShareMode(IntPtr a, IntPtr b);
    [PreserveSig] int SetShareMode(IntPtr a, IntPtr b);
    [PreserveSig] int GetPropertyValue(IntPtr a, int b, IntPtr c, IntPtr d);
    [PreserveSig] int SetPropertyValue(IntPtr a, int b, IntPtr c, IntPtr d);
    [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
  }
  [StructLayout(LayoutKind.Sequential)] struct PKey { public Guid fmt; public int pid; }
  [StructLayout(LayoutKind.Sequential)] struct PVar { public ushort vt; public ushort a; public ushort b; public ushort c; public IntPtr p; public IntPtr q; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IStore {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetAt(int i, out PKey k);
    [PreserveSig] int GetValue(ref PKey k, out PVar v);
  }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IEndVol {
    [PreserveSig] int RegisterNotify(IntPtr p);
    [PreserveSig] int UnregisterNotify(IntPtr p);
    [PreserveSig] int GetChannelCount(out int n);
    [PreserveSig] int SetLevel(float db, ref Guid ctx);
    [PreserveSig] int SetScalar(float v, ref Guid ctx);
    [PreserveSig] int GetLevel(out float db);
    [PreserveSig] int GetScalar(out float v);
    [PreserveSig] int SetChLevel(uint ch, float db, ref Guid ctx);
    [PreserveSig] int SetChScalar(uint ch, float v, ref Guid ctx);
    [PreserveSig] int GetChLevel(uint ch, out float db);
    [PreserveSig] int GetChScalar(uint ch, out float v);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
  }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISesMgr {
    [PreserveSig] int GetAudioSessionControl(IntPtr g, int f, out IntPtr o);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr g, int f, out IntPtr o);
    [PreserveSig] int GetSessionEnumerator(out ISesEnum e);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISesEnum {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s);
  }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISes2 {
    [PreserveSig] int GetState(out int s);
    [PreserveSig] int GetDisplayName(out IntPtr s);
    [PreserveSig] int SetDisplayName(IntPtr s, IntPtr g);
    [PreserveSig] int GetIconPath(out IntPtr s);
    [PreserveSig] int SetIconPath(IntPtr s, IntPtr g);
    [PreserveSig] int GetGroupingParam(out Guid g);
    [PreserveSig] int SetGroupingParam(IntPtr a, IntPtr b);
    [PreserveSig] int RegisterNotify(IntPtr p);
    [PreserveSig] int UnregisterNotify(IntPtr p);
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetProcessId(out int pid);
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleVol {
    [PreserveSig] int SetMasterVolume(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float v);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
  }
  public class Item { public string Kind; public string Id; public string Name; public float Volume; public bool Muted; }
  public static class Audio {
    static Guid ctx = Guid.Empty;
    static void Ck(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }
    static IDevEnum En() { return (IDevEnum)new DevEnum(); }
    static object Act(IDev d, Type t) { Guid g = t.GUID; object o; Ck(d.Activate(ref g, 23, IntPtr.Zero, out o)); return o; }
    static string NameOf(IDev d) {
      IStore s; Ck(d.OpenPropertyStore(0, out s));
      PKey k = new PKey(); k.fmt = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); k.pid = 14;
      PVar v; Ck(s.GetValue(ref k, out v));
      return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "";
    }
    static List<IDev> Defaults(int flow) {
      List<IDev> r = new List<IDev>(); List<string> seen = new List<string>();
      foreach (int role in new int[] { 0, 2 }) {
        IDev d; if (En().GetDefaultAudioEndpoint(flow, role, out d) < 0 || d == null) continue;
        string id; Ck(d.GetId(out id)); if (seen.Contains(id)) continue; seen.Add(id); r.Add(d);
      }
      return r;
    }
    static Item EndItem(string kind, IDev d) {
      IEndVol v = (IEndVol)Act(d, typeof(IEndVol)); Item i = new Item(); i.Kind = kind; i.Name = NameOf(d);
      Ck(d.GetId(out i.Id)); Ck(v.GetScalar(out i.Volume)); Ck(v.GetMute(out i.Muted)); return i;
    }
    static List<object> Sessions() {
      List<object> r = new List<object>();
      foreach (IDev d in Defaults(0)) {
        ISesEnum e; Ck(((ISesMgr)Act(d, typeof(ISesMgr))).GetSessionEnumerator(out e)); int n; Ck(e.GetCount(out n));
        for (int i = 0; i < n; i++) { object s; if (e.GetSession(i, out s) >= 0 && s != null) r.Add(s); }
      }
      return r;
    }
    public static Item[] Mics() {
      List<Item> r = new List<Item>(); IDevList l; Ck(En().EnumAudioEndpoints(1, 1, out l)); int n; Ck(l.GetCount(out n));
      for (int i = 0; i < n; i++) { IDev d; if (l.Item(i, out d) >= 0 && d != null) r.Add(EndItem("mic", d)); }
      return r.ToArray();
    }
    /* 被停用的麥克風（只能讀名稱） */
    public static string[] DisabledMics() {
      List<string> r = new List<string>(); IDevList l; if (En().EnumAudioEndpoints(1, 2, out l) < 0) return r.ToArray(); int n; Ck(l.GetCount(out n));
      for (int i = 0; i < n; i++) { IDev d; if (l.Item(i, out d) < 0 || d == null) continue; try { r.Add(NameOf(d)); } catch (Exception) { } }
      return r.ToArray();
    }
    /* role：0 一般預設，2 通訊預設 */
    public static string DefaultMic(int role) { IDev d; string id; if (En().GetDefaultAudioEndpoint(1, role, out d) < 0 || d == null) return ""; Ck(d.GetId(out id)); return id; }
    public static bool SetDefaultMic(string id, int role) { return ((IPolicy)new PolicyClient()).SetDefaultEndpoint(id, role) >= 0 && DefaultMic(role) == id; }
    public static Item[] Read(string micId) {
      List<Item> r = new List<Item>();
      foreach (IDev d in Defaults(0)) r.Add(EndItem("sys", d));
      if (!String.IsNullOrEmpty(micId)) { IDev m; if (En().GetDevice(micId, out m) >= 0 && m != null) r.Add(EndItem("mic", m)); }
      foreach (object s in Sessions()) {
        Item i = new Item(); i.Kind = "app"; int pid = 0;
        ((ISes2)s).GetSessionInstanceIdentifier(out i.Id); ((ISes2)s).GetProcessId(out pid);
        try { i.Name = pid == 0 ? "System" : System.Diagnostics.Process.GetProcessById(pid).ProcessName; } catch (Exception) { i.Name = "?"; }
        Ck(((ISimpleVol)s).GetMasterVolume(out i.Volume)); Ck(((ISimpleVol)s).GetMute(out i.Muted)); r.Add(i);
      }
      return r.ToArray();
    }
    public static bool Set(string kind, string id, float vol, bool mute) {
      if (kind == "app") {
        bool hit = false;
        foreach (object s in Sessions()) {
          string x; ((ISes2)s).GetSessionInstanceIdentifier(out x); if (x != id) continue;
          Ck(((ISimpleVol)s).SetMasterVolume(vol, ref ctx)); Ck(((ISimpleVol)s).SetMute(mute, ref ctx)); hit = true;
        }
        return hit;
      }
      IDev d; if (En().GetDevice(id, out d) < 0 || d == null) return false;
      IEndVol v = (IEndVol)Act(d, typeof(IEndVol)); Ck(v.SetScalar(vol, ref ctx)); Ck(v.SetMute(mute, ref ctx)); return true;
    }
  }
}
